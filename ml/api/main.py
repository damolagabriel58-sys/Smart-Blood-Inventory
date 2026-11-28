from __future__ import annotations

import os
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import psycopg
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.append(str(ROOT_DIR))

from src.inventory_rules import project_shortage, recommend_replenishment  # noqa: E402
from src.predict import seasonal_naive_7d  # noqa: E402
from schemas import (  # noqa: E402
    AlertsResponse,
    DailyPrediction,
    ExpiryAlert,
    ForecastResponse,
    ForecastRunRequest,
    ForecastRunResponse,
    LowStockAlert,
    ProjectedShortageAlert,
    RecommendationsResponse,
    ReplenishmentRecommendation,
)

load_dotenv()

MODEL_VERSION = os.environ.get("MODEL_VERSION", "seasonal-naive-v1")
DATABASE_URL = os.environ.get("DATABASE_URL", "")
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get("ALLOWED_ORIGINS", "http://localhost:5173").split(",")
    if origin.strip()
]

app = FastAPI(title="Smart Blood Bank AI & Intelligence API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


def get_conn() -> psycopg.Connection:
    if not DATABASE_URL:
        raise HTTPException(status_code=503, detail="DATABASE_URL is not configured")
    return psycopg.connect(DATABASE_URL)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "model_version": MODEL_VERSION}


@app.get("/forecasts", response_model=ForecastResponse)
def get_forecasts(
    origin: date = Query(...),
    blood_group: str = Query(...),
    blood_component: str = Query(...),
) -> ForecastResponse:
    with get_conn() as conn:
        cat_row = conn.execute(
            "SELECT id FROM blood_categories WHERE blood_group = %s AND blood_component = %s",
            (blood_group, blood_component),
        ).fetchone()
        if not cat_row:
            raise HTTPException(status_code=404, detail="Unknown blood_group/blood_component")
        category_id = cat_row[0]

        history_rows = conn.execute(
            """
            SELECT request_date, units_requested
            FROM daily_requests
            WHERE category_id = %s AND request_date <= %s AND request_date > %s
            ORDER BY request_date ASC
            """,
            (category_id, origin, origin - timedelta(days=30)),
        ).fetchall()

    preds = seasonal_naive_7d(history_rows, origin)
    daily_predictions = [DailyPrediction(**p) for p in preds]
    total_7d = round(sum(p.predicted_units for p in daily_predictions), 2)

    return ForecastResponse(
        origin=origin,
        blood_group=blood_group,
        blood_component=blood_component,
        model_version=MODEL_VERSION,
        generated_at=datetime.now(timezone.utc),
        stale=len(history_rows) == 0,
        data_source="synthetic_demo",
        daily_predictions=daily_predictions,
        total_next_7_days=total_7d,
    )


@app.post("/forecast-runs", response_model=ForecastRunResponse, status_code=201)
def run_forecasts(payload: ForecastRunRequest) -> ForecastRunResponse:
    with get_conn() as conn:
        categories = conn.execute("SELECT id FROM blood_categories ORDER BY id").fetchall()
        with conn.transaction():
            run_id = conn.execute(
                """
                INSERT INTO forecast_runs (origin_date, model_version, data_source)
                VALUES (%s, %s, 'synthetic_demo')
                RETURNING run_id::TEXT
                """,
                (payload.origin, MODEL_VERSION),
            ).fetchone()[0]

            for (category_id,) in categories:
                history_rows = conn.execute(
                    """
                    SELECT request_date, units_requested
                    FROM daily_requests
                    WHERE category_id = %s AND request_date <= %s AND request_date > %s
                    ORDER BY request_date ASC
                    """,
                    (category_id, payload.origin, payload.origin - timedelta(days=30)),
                ).fetchall()
                preds = seasonal_naive_7d(history_rows, payload.origin)
                with conn.cursor() as cur:
                    cur.executemany(
                        """
                        INSERT INTO forecast_values (run_id, category_id, target_date, horizon, predicted_units)
                        VALUES (%s, %s, %s, %s, %s)
                        """,
                        [
                            (run_id, category_id, p["date"], p["horizon"], p["predicted_units"])
                            for p in preds
                        ],
                    )

    return ForecastRunResponse(
        run_id=run_id,
        origin=payload.origin,
        model_version=MODEL_VERSION,
        categories_processed=len(categories),
    )


@app.get("/alerts", response_model=AlertsResponse)
def get_alerts(
    as_of: date = Query(default_factory=date.today),
    blood_group: str | None = Query(default=None),
    blood_component: str | None = Query(default=None),
) -> AlertsResponse:
    low_stock: list[LowStockAlert] = []
    projected_shortages: list[ProjectedShortageAlert] = []
    expiry_alerts: list[ExpiryAlert] = []

    with get_conn() as conn:
        summary_rows = conn.execute(
            """
            SELECT bc.id, bc.blood_group, bc.blood_component,
                   COUNT(bu.unit_id) FILTER (WHERE bu.status = 'available' AND bu.expiry_at > %s)::INT AS available_units,
                   sp.minimum_stock, sp.near_expiry_days
            FROM blood_categories bc
            JOIN stock_policies sp ON sp.category_id = bc.id
            LEFT JOIN blood_units bu ON bu.category_id = bc.id
            WHERE (%s::TEXT IS NULL OR bc.blood_group = %s)
              AND (%s::TEXT IS NULL OR bc.blood_component = %s)
            GROUP BY bc.id, bc.blood_group, bc.blood_component, sp.minimum_stock, sp.near_expiry_days
            ORDER BY bc.id
            """,
            (as_of, blood_group, blood_group, blood_component, blood_component),
        ).fetchall()

        for cat_id, bg, comp, avail, min_thresh, near_days in summary_rows:
            if avail < min_thresh:
                low_stock.append(
                    LowStockAlert(
                        category_id=cat_id,
                        blood_group=bg,
                        blood_component=comp,
                        available_units=avail,
                        minimum_threshold=min_thresh,
                    )
                )

            history_rows = conn.execute(
                """
                SELECT request_date, units_requested
                FROM daily_requests
                WHERE category_id = %s AND request_date <= %s AND request_date > %s
                ORDER BY request_date ASC
                """,
                (cat_id, as_of, as_of - timedelta(days=30)),
            ).fetchall()
            preds = seasonal_naive_7d(history_rows, as_of)
            projections = project_shortage(
                opening_stock=avail,
                daily_forecasts=[(str(p["date"]), float(p["predicted_units"])) for p in preds],
            )
            for proj in projections:
                if proj.unmet_demand > 0:
                    projected_shortages.append(
                        ProjectedShortageAlert(
                            date=date.fromisoformat(proj.date),
                            blood_group=bg,
                            blood_component=comp,
                            expected_deficit=proj.unmet_demand,
                            assumption=f"Zero scheduled receipts; {MODEL_VERSION} demand forecast",
                        )
                    )

        exp_rows = conn.execute(
            """
            SELECT bu.unit_id, bc.blood_group, bc.blood_component, bu.expiry_at,
                   (bu.expiry_at - %s)::INT AS days_remaining
            FROM blood_units bu
            JOIN blood_categories bc ON bc.id = bu.category_id
            JOIN stock_policies sp ON sp.category_id = bc.id
            WHERE bu.status = 'available'
              AND bu.expiry_at <= %s + sp.near_expiry_days
              AND (%s::TEXT IS NULL OR bc.blood_group = %s)
              AND (%s::TEXT IS NULL OR bc.blood_component = %s)
            ORDER BY bu.expiry_at ASC
            LIMIT 100
            """,
            (as_of, as_of, blood_group, blood_group, blood_component, blood_component),
        ).fetchall()

        for unit_id, bg, comp, exp_at, days_rem in exp_rows:
            severity = "expired" if days_rem <= 0 else ("critical" if days_rem <= 2 else "warning")
            expiry_alerts.append(
                ExpiryAlert(
                    unit_id=unit_id,
                    blood_group=bg,
                    blood_component=comp,
                    expiry_at=exp_at,
                    days_remaining=days_rem,
                    severity=severity,
                )
            )

    return AlertsResponse(
        as_of=as_of,
        low_stock=low_stock,
        projected_shortages=projected_shortages,
        expiry_alerts=expiry_alerts,
    )


@app.get("/recommendations", response_model=RecommendationsResponse)
def get_recommendations(
    as_of: date = Query(default_factory=date.today),
    blood_group: str | None = Query(default=None),
    blood_component: str | None = Query(default=None),
) -> RecommendationsResponse:
    recs: list[ReplenishmentRecommendation] = []
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT bc.id, bc.blood_group, bc.blood_component,
                   COUNT(bu.unit_id) FILTER (WHERE bu.status = 'available' AND bu.expiry_at > %s)::INT AS available_units,
                   COUNT(bu.unit_id) FILTER (
                       WHERE bu.status = 'available' AND bu.expiry_at > %s AND bu.expiry_at <= %s + 7
                   )::INT AS expiring_7d,
                   sp.safety_stock, sp.lead_time_days
            FROM blood_categories bc
            JOIN stock_policies sp ON sp.category_id = bc.id
            LEFT JOIN blood_units bu ON bu.category_id = bc.id
            WHERE (%s::TEXT IS NULL OR bc.blood_group = %s)
              AND (%s::TEXT IS NULL OR bc.blood_component = %s)
            GROUP BY bc.id, bc.blood_group, bc.blood_component, sp.safety_stock, sp.lead_time_days
            ORDER BY bc.id
            """,
            (as_of, as_of, as_of, blood_group, blood_group, blood_component, blood_component),
        ).fetchall()

        for cat_id, bg, comp, avail, expiring_7d, safety_stock, lead_time in rows:
            history_rows = conn.execute(
                """
                SELECT request_date, units_requested
                FROM daily_requests
                WHERE category_id = %s AND request_date <= %s AND request_date > %s
                ORDER BY request_date ASC
                """,
                (cat_id, as_of, as_of - timedelta(days=30)),
            ).fetchall()
            preds = seasonal_naive_7d(history_rows, as_of)
            demand_7d = round(sum(float(p["predicted_units"]) for p in preds), 2)
            rec_units = recommend_replenishment(
                forecast_demand_7d=demand_7d,
                current_eligible_stock=avail,
                expected_incoming_supply=0,
                expected_losses=expiring_7d,
                safety_stock=safety_stock,
            )
            recs.append(
                ReplenishmentRecommendation(
                    category_id=cat_id,
                    blood_group=bg,
                    blood_component=comp,
                    forecast_demand_7d=demand_7d,
                    current_eligible_stock=avail,
                    expected_incoming_supply=0,
                    expected_losses=expiring_7d,
                    safety_stock=safety_stock,
                    recommended_units=rec_units,
                    lead_time_days=lead_time,
                )
            )

    return RecommendationsResponse(as_of=as_of, model_version=MODEL_VERSION, recommendations=recs)
