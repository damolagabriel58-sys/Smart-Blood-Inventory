from __future__ import annotations

import asyncio
import json
import os
import sys
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import psycopg
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.append(str(ROOT_DIR))

from src.inventory_rules import project_shortage, recommend_replenishment, simulate_policy_comparison  # noqa: E402
from src.predict import (  # noqa: E402
    MODEL_FILES,
    forecast_7d,
    forecast_7d_batch,
    forecast_7d_multi_origins,
    get_model_provenance,
)
from schemas import (  # noqa: E402
    AlertsResponse,
    AutomationConfigUpdate,
    AutomationRunSummary,
    AutomationStatusResponse,
    DailyPrediction,
    ExpiryAlert,
    ForecastComparisonResponse,
    ForecastResponse,
    ForecastRunRequest,
    ForecastRunResponse,
    HistoricalDemandPoint,
    KpiSummaryResponse,
    LowStockAlert,
    ModelSeries,
    PolicyMetrics,
    PolicySimulationResponse,
    ProjectedShortageAlert,
    RecommendationsResponse,
    ReplenishmentRecommendation,
    SimulationTimelinePoint,
)

load_dotenv()

MODEL_VERSION = os.environ.get("MODEL_VERSION", "gradient-boosting-v3")
DATABASE_URL = os.environ.get("DATABASE_URL", "")
ALLOWED_ORIGINS = [
    origin.strip().rstrip("/")
    for origin in os.environ.get("ALLOWED_ORIGINS", "http://localhost:5173").split(",")
    if origin.strip()
]
ALLOWED_ORIGIN_REGEX = os.environ.get("ALLOWED_ORIGIN_REGEX") or None
DEFAULT_ORIGIN_DATE = date(2026, 10, 31)

_automation_cfg: dict[str, object] = {
    "enabled": True,
    "interval_minutes": 60,
    "auto_dispose_expired": False,
    "default_model": "gradient_boosting",
    "as_of": DEFAULT_ORIGIN_DATE,
    "next_run_at": None,
}
_automation_history: list[AutomationRunSummary] = []


def _execute_automation_sweep(trigger: str) -> AutomationRunSummary:
    as_of = _automation_cfg["as_of"]
    assert isinstance(as_of, date)
    model_key = str(_automation_cfg["default_model"])
    auto_dispose = bool(_automation_cfg["auto_dispose_expired"])
    _, model_version_label = MODEL_FILES[model_key]

    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT bc.id, bc.blood_group, bc.blood_component,
                   COUNT(bu.unit_id) FILTER (WHERE bu.status = 'available' AND bu.expiry_at > %s)::INT AS available_units,
                   COUNT(bu.unit_id) FILTER (
                       WHERE bu.status = 'available' AND bu.expiry_at > %s AND bu.expiry_at <= %s + 7
                   )::INT AS expiring_7d,
                   sp.minimum_stock, sp.safety_stock
            FROM blood_categories bc
            JOIN stock_policies sp ON sp.category_id = bc.id
            LEFT JOIN blood_units bu ON bu.category_id = bc.id
            GROUP BY bc.id, bc.blood_group, bc.blood_component, sp.minimum_stock, sp.safety_stock
            ORDER BY bc.id
            """,
            (as_of, as_of, as_of),
        ).fetchall()

        all_history = conn.execute(
            """
            SELECT category_id, request_date, units_requested
            FROM daily_requests
            WHERE request_date <= %s AND request_date > %s
            ORDER BY category_id, request_date ASC
            """,
            (as_of, as_of - timedelta(days=30)),
        ).fetchall()
        history_by_cat: dict[int, list[tuple[date, int]]] = {}
        for h_cat_id, req_date, units_req in all_history:
            history_by_cat.setdefault(h_cat_id, []).append((req_date, units_req))

        expired_disposed = 0
        low_stock_count = 0
        recommended_total = 0

        with conn.transaction():
            if auto_dispose:
                exp_rows = conn.execute(
                    """
                    SELECT unit_id
                    FROM blood_units
                    WHERE status = 'available' AND expiry_at <= %s
                    FOR UPDATE
                    """,
                    (as_of,),
                ).fetchall()
                for (uid,) in exp_rows:
                    conn.execute(
                        "UPDATE blood_units SET status = 'expired' WHERE unit_id = %s",
                        (uid,),
                    )
                    conn.execute(
                        """
                        INSERT INTO disposal_events (unit_id, disposed_at, reason)
                        VALUES (%s, %s, 'Expired')
                        ON CONFLICT (unit_id) DO NOTHING
                        """,
                        (uid, as_of),
                    )
                expired_disposed = len(exp_rows)

            run_id = conn.execute(
                """
                INSERT INTO forecast_runs (origin_date, model_version, data_source)
                VALUES (%s, %s, 'automation_scheduler')
                RETURNING run_id::TEXT
                """,
                (as_of, model_version_label),
            ).fetchone()[0]

            batch_items = [
                (cat_id, bg, comp, history_by_cat.get(cat_id, []))
                for cat_id, bg, comp, _avail, _exp7d, _min_s, _safe_s in rows
            ]
            preds_by_cat = forecast_7d_batch(batch_items, as_of, model_name=model_key)

            for cat_id, bg, comp, avail, expiring_7d, min_stock, safety_stock in rows:
                if avail < min_stock:
                    low_stock_count += 1
                preds = preds_by_cat.get(cat_id, [])
                demand_7d = round(sum(float(p["predicted_units"]) for p in preds), 2)
                rec_units = recommend_replenishment(
                    forecast_demand_7d=demand_7d,
                    current_eligible_stock=avail,
                    expected_incoming_supply=0,
                    expected_losses=expiring_7d,
                    safety_stock=safety_stock,
                )
                recommended_total += rec_units
                with conn.cursor() as cur:
                    cur.executemany(
                        """
                        INSERT INTO forecast_values (run_id, category_id, target_date, horizon, predicted_units)
                        VALUES (%s, %s, %s, %s, %s)
                        """,
                        [
                            (run_id, cat_id, p["date"], p["horizon"], p["predicted_units"])
                            for p in preds
                        ],
                    )

            urgent_expiry_count = conn.execute(
                """
                SELECT COUNT(*)::INT
                FROM blood_units
                WHERE status = 'available' AND expiry_at <= %s + 3
                """,
                (as_of,),
            ).fetchone()[0]

            details_json = json.dumps(
                {
                    "trigger": trigger,
                    "model_version": model_version_label,
                    "low_stock_count": low_stock_count,
                    "urgent_expiry_count": urgent_expiry_count,
                    "recommended_units_total": recommended_total,
                    "expired_units_disposed": expired_disposed,
                }
            )
            conn.execute(
                """
                INSERT INTO audit_events (actor, action, entity_type, entity_id, details)
                VALUES ('automation_scheduler', 'AUTOMATION_SWEEP', 'forecast_runs', %s, %s::jsonb)
                """,
                (run_id, details_json),
            )

    summary = AutomationRunSummary(
        ran_at=datetime.now(timezone.utc),
        trigger=trigger,
        as_of=as_of,
        model_version=model_version_label,
        forecast_run_id=run_id,
        categories_forecasted=len(rows),
        expired_units_disposed=expired_disposed,
        low_stock_count=low_stock_count,
        urgent_expiry_count=urgent_expiry_count,
        recommended_units_total=recommended_total,
        status="completed",
        message=(
            f"Forecasted {len(rows)} categories via {model_version_label}; "
            f"{low_stock_count} low-stock alerts, {recommended_total} units recommended"
        ),
    )
    _automation_history.insert(0, summary)
    del _automation_history[20:]
    return summary


async def _automation_loop() -> None:
    while True:
        interval = int(_automation_cfg["interval_minutes"])
        _automation_cfg["next_run_at"] = datetime.now(timezone.utc) + timedelta(minutes=interval)
        await asyncio.sleep(interval * 60)
        if not bool(_automation_cfg["enabled"]):
            continue
        try:
            await asyncio.to_thread(_execute_automation_sweep, "scheduled")
        except Exception as exc:  # noqa: BLE001
            _automation_history.insert(
                0,
                AutomationRunSummary(
                    ran_at=datetime.now(timezone.utc),
                    trigger="scheduled",
                    as_of=_automation_cfg["as_of"],  # type: ignore[arg-type]
                    model_version=MODEL_VERSION,
                    forecast_run_id=None,
                    categories_forecasted=0,
                    expired_units_disposed=0,
                    low_stock_count=0,
                    urgent_expiry_count=0,
                    recommended_units_total=0,
                    status="failed",
                    message=str(exc),
                ),
            )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    task = asyncio.create_task(_automation_loop())
    try:
        yield
    finally:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass


app = FastAPI(title="Smart Blood Bank AI & Intelligence API", version="0.2.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_origin_regex=ALLOWED_ORIGIN_REGEX,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH"],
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
    model: str = Query(default="gradient_boosting"),
) -> ForecastResponse:
    if model not in MODEL_FILES:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown model '{model}'. Valid options: {list(MODEL_FILES.keys())}",
        )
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

    preds = forecast_7d(history_rows, origin, blood_group, blood_component, model_name=model)
    daily_predictions = [DailyPrediction(**p) for p in preds]
    recent_history = [
        HistoricalDemandPoint(date=req_date, actual_units=int(units_req))
        for req_date, units_req in history_rows[-10:]
    ]
    total_7d = round(sum(p.predicted_units for p in daily_predictions), 2)
    _, model_version_label = MODEL_FILES[model]

    return ForecastResponse(
        origin=origin,
        blood_group=blood_group,
        blood_component=blood_component,
        model_version=model_version_label,
        generated_at=datetime.now(timezone.utc),
        stale=len(history_rows) == 0,
        data_source="supabase_v3",
        recent_history=recent_history,
        daily_predictions=daily_predictions,
        total_next_7_days=total_7d,
    )


@app.post("/forecast-runs", response_model=ForecastRunResponse, status_code=201)
def run_forecasts(payload: ForecastRunRequest) -> ForecastRunResponse:
    if payload.model not in MODEL_FILES:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown model '{payload.model}'. Valid options: {list(MODEL_FILES.keys())}",
        )
    _, model_version_label = MODEL_FILES[payload.model]
    with get_conn() as conn:
        categories = conn.execute(
            "SELECT id, blood_group, blood_component FROM blood_categories ORDER BY id"
        ).fetchall()
        all_history = conn.execute(
            """
            SELECT category_id, request_date, units_requested
            FROM daily_requests
            WHERE request_date <= %s AND request_date > %s
            ORDER BY category_id, request_date ASC
            """,
            (payload.origin, payload.origin - timedelta(days=30)),
        ).fetchall()
        history_by_cat: dict[int, list[tuple[date, int]]] = {}
        for h_cat_id, req_date, units_req in all_history:
            history_by_cat.setdefault(h_cat_id, []).append((req_date, units_req))

        with conn.transaction():
            run_id = conn.execute(
                """
                INSERT INTO forecast_runs (origin_date, model_version, data_source)
                VALUES (%s, %s, 'supabase_v3')
                RETURNING run_id::TEXT
                """,
                (payload.origin, model_version_label),
            ).fetchone()[0]

            batch_items = [
                (category_id, bg, comp, history_by_cat.get(category_id, []))
                for category_id, bg, comp in categories
            ]
            preds_by_cat = forecast_7d_batch(batch_items, payload.origin, model_name=payload.model)

            for category_id, bg, comp in categories:
                preds = preds_by_cat.get(category_id, [])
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
        model_version=model_version_label,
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

        all_history = conn.execute(
            """
            SELECT category_id, request_date, units_requested
            FROM daily_requests
            WHERE request_date <= %s AND request_date > %s
            ORDER BY category_id, request_date ASC
            """,
            (as_of, as_of - timedelta(days=30)),
        ).fetchall()
        history_by_cat: dict[int, list[tuple[date, int]]] = {}
        for h_cat_id, req_date, units_req in all_history:
            history_by_cat.setdefault(h_cat_id, []).append((req_date, units_req))

        batch_items = [
            (cat_id, bg, comp, history_by_cat.get(cat_id, []))
            for cat_id, bg, comp, _avail, _min_thresh, _near_days in summary_rows
        ]
        preds_by_cat = forecast_7d_batch(batch_items, as_of)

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

            preds = preds_by_cat.get(cat_id, [])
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
    model: str = Query(default="gradient_boosting"),
) -> RecommendationsResponse:
    if model not in MODEL_FILES:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown model '{model}'. Valid options: {list(MODEL_FILES.keys())}",
        )
    _, model_version_label = MODEL_FILES[model]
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

        all_history = conn.execute(
            """
            SELECT category_id, request_date, units_requested
            FROM daily_requests
            WHERE request_date <= %s AND request_date > %s
            ORDER BY category_id, request_date ASC
            """,
            (as_of, as_of - timedelta(days=30)),
        ).fetchall()
        history_by_cat: dict[int, list[tuple[date, int]]] = {}
        for h_cat_id, req_date, units_req in all_history:
            history_by_cat.setdefault(h_cat_id, []).append((req_date, units_req))

        batch_items = [
            (cat_id, bg, comp, history_by_cat.get(cat_id, []))
            for cat_id, bg, comp, _avail, _exp7d, _safe, _lead in rows
        ]
        preds_by_cat = forecast_7d_batch(batch_items, as_of, model_name=model)

        for cat_id, bg, comp, avail, expiring_7d, safety_stock, lead_time in rows:
            preds = preds_by_cat.get(cat_id, [])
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

    return RecommendationsResponse(as_of=as_of, model_version=model_version_label, recommendations=recs)


def _pct_change(current: int, previous: int) -> float | None:
    if previous <= 0:
        return None
    return round(((current - previous) / previous) * 100, 1)


@app.get("/kpis", response_model=KpiSummaryResponse)
def get_kpis(
    as_of: date = Query(default_factory=date.today),
    start_date: date = Query(default=date(2024, 1, 1)),
) -> KpiSummaryResponse:
    cur_start = as_of - timedelta(days=29)
    prev_end = cur_start - timedelta(days=1)
    prev_start = prev_end - timedelta(days=29)

    with get_conn() as conn:
        req_row = conn.execute(
            """
            SELECT COALESCE(SUM(units_requested), 0)::BIGINT,
                   COALESCE(SUM(units_issued), 0)::BIGINT
            FROM daily_requests
            WHERE request_date BETWEEN %s AND %s
            """,
            (start_date, as_of),
        ).fetchone()
        total_requested = int(req_row[0])
        total_issued = int(req_row[1])
        fulfillment_rate = round((total_issued / total_requested) * 100, 2) if total_requested > 0 else 0.0

        rec_cur, rec_prev = conn.execute(
            """
            SELECT
              COUNT(*) FILTER (WHERE receipt_at BETWEEN %s AND %s)::INT,
              COUNT(*) FILTER (WHERE receipt_at BETWEEN %s AND %s)::INT
            FROM blood_units
            """,
            (cur_start, as_of, prev_start, prev_end),
        ).fetchone()

        iss_cur, iss_prev = conn.execute(
            """
            SELECT
              COUNT(*) FILTER (WHERE issued_at BETWEEN %s AND %s)::INT,
              COUNT(*) FILTER (WHERE issued_at BETWEEN %s AND %s)::INT
            FROM issue_events
            """,
            (cur_start, as_of, prev_start, prev_end),
        ).fetchone()

        wst_cur, wst_prev = conn.execute(
            """
            SELECT
              COUNT(*) FILTER (WHERE disposed_at BETWEEN %s AND %s)::INT,
              COUNT(*) FILTER (WHERE disposed_at BETWEEN %s AND %s)::INT
            FROM disposal_events
            """,
            (cur_start, as_of, prev_start, prev_end),
        ).fetchone()

    return KpiSummaryResponse(
        as_of=as_of,
        fulfillment_rate=fulfillment_rate,
        total_requested=total_requested,
        total_issued=total_issued,
        received_trend_pct=_pct_change(rec_cur, rec_prev),
        issued_trend_pct=_pct_change(iss_cur, iss_prev),
        wasted_trend_pct=_pct_change(wst_cur, wst_prev),
    )


@app.get("/forecasts/compare", response_model=ForecastComparisonResponse)
def compare_forecasts(
    origin: date = Query(...),
    blood_group: str = Query(...),
    blood_component: str = Query(...),
) -> ForecastComparisonResponse:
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

    recent_history = [
        HistoricalDemandPoint(date=req_date, actual_units=int(units_req))
        for req_date, units_req in history_rows[-10:]
    ]

    series: list[ModelSeries] = []
    for model_key in ("gradient_boosting", "sarimax", "random_forest"):
        prov = get_model_provenance(model_key)
        preds = forecast_7d(history_rows, origin, blood_group, blood_component, model_name=model_key)
        daily = [DailyPrediction(**p) for p in preds]
        total_7d = round(sum(p.predicted_units for p in daily), 2)
        series.append(
            ModelSeries(
                model_key=str(prov["model_key"]),
                label=str(prov["label"]),
                model_version=str(prov["model_version"]),
                artifact_file=str(prov["artifact_file"]),
                dataset=str(prov["dataset"]),
                cutoff=str(prov["cutoff"]),
                mae=prov["mae"],  # type: ignore[arg-type]
                rmse=prov["rmse"],  # type: ignore[arg-type]
                wape_pct=prov["wape_pct"],  # type: ignore[arg-type]
                r2=prov["r2"],  # type: ignore[arg-type]
                daily_predictions=daily,
                total_next_7_days=total_7d,
            )
        )

    return ForecastComparisonResponse(
        origin=origin,
        blood_group=blood_group,
        blood_component=blood_component,
        recent_history=recent_history,
        models=series,
    )


def _current_automation_status() -> AutomationStatusResponse:
    return AutomationStatusResponse(
        enabled=bool(_automation_cfg["enabled"]),
        interval_minutes=int(_automation_cfg["interval_minutes"]),
        auto_dispose_expired=bool(_automation_cfg["auto_dispose_expired"]),
        default_model=str(_automation_cfg["default_model"]),
        as_of=_automation_cfg["as_of"],  # type: ignore[arg-type]
        next_run_at=_automation_cfg["next_run_at"],  # type: ignore[arg-type]
        last_run=_automation_history[0] if _automation_history else None,
        history=_automation_history[:10],
    )


@app.get("/automation/status", response_model=AutomationStatusResponse)
def get_automation_status() -> AutomationStatusResponse:
    return _current_automation_status()


@app.patch("/automation/config", response_model=AutomationStatusResponse)
def update_automation_config(payload: AutomationConfigUpdate) -> AutomationStatusResponse:
    if payload.default_model is not None:
        if payload.default_model not in MODEL_FILES:
            raise HTTPException(
                status_code=400,
                detail=f"Unknown model '{payload.default_model}'. Valid options: {list(MODEL_FILES.keys())}",
            )
        _automation_cfg["default_model"] = payload.default_model
    if payload.enabled is not None:
        _automation_cfg["enabled"] = payload.enabled
    if payload.interval_minutes is not None:
        _automation_cfg["interval_minutes"] = payload.interval_minutes
        _automation_cfg["next_run_at"] = datetime.now(timezone.utc) + timedelta(minutes=payload.interval_minutes)
    if payload.auto_dispose_expired is not None:
        _automation_cfg["auto_dispose_expired"] = payload.auto_dispose_expired
    if payload.as_of is not None:
        _automation_cfg["as_of"] = payload.as_of
    return _current_automation_status()


@app.post("/automation/run", response_model=AutomationRunSummary, status_code=201)
def trigger_automation_now() -> AutomationRunSummary:
    return _execute_automation_sweep("manual")


@app.get("/simulation/policy-comparison", response_model=PolicySimulationResponse)
def simulate_policies(
    as_of: date = Query(default=DEFAULT_ORIGIN_DATE),
    blood_group: str = Query(default="O+"),
    blood_component: str = Query(default="Red blood cells"),
    model: str = Query(default="gradient_boosting"),
    days: int = Query(default=60, ge=14, le=180),
    lead_time_days: int | None = Query(default=None, ge=1, le=7),
    safety_stock: int | None = Query(default=None, ge=0, le=100),
) -> PolicySimulationResponse:
    if model not in MODEL_FILES:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown model '{model}'. Valid options: {list(MODEL_FILES.keys())}",
        )
    _, model_version_label = MODEL_FILES[model]
    start_window = as_of - timedelta(days=days - 1)
    history_fetch_start = start_window - timedelta(days=35)

    with get_conn() as conn:
        cat_row = conn.execute(
            """
            SELECT bc.id, sp.minimum_stock, sp.safety_stock, sp.lead_time_days,
                   COUNT(bu.unit_id) FILTER (WHERE bu.status = 'available' AND bu.expiry_at > %s)::INT
            FROM blood_categories bc
            JOIN stock_policies sp ON sp.category_id = bc.id
            LEFT JOIN blood_units bu ON bu.category_id = bc.id
            WHERE bc.blood_group = %s AND bc.blood_component = %s
            GROUP BY bc.id, sp.minimum_stock, sp.safety_stock, sp.lead_time_days
            """,
            (as_of, blood_group, blood_component),
        ).fetchone()
        if not cat_row:
            raise HTTPException(status_code=404, detail="Unknown blood_group/blood_component")
        cat_id, min_stock, pol_safety, pol_lead, current_avail = cat_row

        rows = conn.execute(
            """
            SELECT request_date, units_requested
            FROM daily_requests
            WHERE category_id = %s AND request_date BETWEEN %s AND %s
            ORDER BY request_date ASC
            """,
            (cat_id, history_fetch_start, as_of),
        ).fetchall()

    eff_lead = lead_time_days if lead_time_days is not None else int(pol_lead)
    eff_safety = safety_stock if safety_stock is not None else int(pol_safety)

    sim_rows = [(d, int(u)) for d, u in rows if d >= start_window]
    if not sim_rows:
        raise HTTPException(status_code=404, detail="No historical demand rows found for simulation window")

    # Opening stock at start of replay: average 4-day demand + safety buffer (non-zero realistic starting point)
    avg_daily = sum(u for _, u in sim_rows) / max(1, len(sim_rows))
    opening_stock = max(int(current_avail), round(avg_daily * 4) + eff_safety)

    # Generate non-leaking rolling 7-day forecast sums at weekly origins in one batched pass
    weekly_indices = [idx for idx in range(0, len(sim_rows), 7)]
    weekly_origins = [sim_rows[idx][0] for idx in weekly_indices]
    history_clean = [(d, int(u)) for d, u in rows]
    weekly_sums = forecast_7d_multi_origins(
        all_history_rows=history_clean,
        origins=weekly_origins,
        blood_group=blood_group,
        blood_component=blood_component,
        model_name=model,
    )
    ai_7d_series: list[float] = [weekly_sums[idx // 7] for idx in range(len(sim_rows))]

    daily_demand = [(d.isoformat(), u) for d, u in sim_rows]
    sim_out = simulate_policy_comparison(
        daily_demand=daily_demand,
        ai_forecast_7d_series=ai_7d_series,
        opening_stock=opening_stock,
        blood_component=blood_component,
        lead_time_days=eff_lead,
        safety_stock=eff_safety,
        minimum_stock=int(min_stock),
    )

    return PolicySimulationResponse(
        as_of=as_of,
        blood_group=blood_group,
        blood_component=blood_component,
        model_version=model_version_label,
        days_simulated=int(sim_out["days_simulated"]),  # type: ignore[arg-type]
        shelf_life_days=int(sim_out["shelf_life_days"]),  # type: ignore[arg-type]
        opening_stock=opening_stock,
        lead_time_days=eff_lead,
        safety_stock=eff_safety,
        minimum_stock=int(min_stock),
        baseline=PolicyMetrics(**sim_out["baseline"]),  # type: ignore[arg-type]
        ai_assisted=PolicyMetrics(**sim_out["ai_assisted"]),  # type: ignore[arg-type]
        timeline=[SimulationTimelinePoint(**pt) for pt in sim_out["timeline"]],  # type: ignore[arg-type]
    )
