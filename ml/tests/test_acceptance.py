from __future__ import annotations

import math
import sys
from datetime import date, timedelta
from pathlib import Path

from fastapi.testclient import TestClient

ML_DIR = Path(__file__).resolve().parents[1]
API_DIR = ML_DIR / "api"
for p in (str(ML_DIR), str(API_DIR)):
    if p not in sys.path:
        sys.path.append(p)

from main import app  # noqa: E402
from src.inventory_rules import (  # noqa: E402
    project_shortage,
    recommend_replenishment,
    simulate_policy_comparison,
)
from src.predict import MODEL_FILES, forecast_7d, get_model_provenance  # noqa: E402


def test_shortage_worked_example_from_brief() -> None:
    """Brief Sec. 18 (p. 20): start 10, Day 1 loss 1 / demand 6, Day 2 demand 5, Day 3 receipt 8 / demand 4."""
    proj = project_shortage(
        opening_stock=10,
        daily_forecasts=[
            ("2026-11-01", 6.0),
            ("2026-11-02", 5.0),
            ("2026-11-03", 4.0),
        ],
        planned_receipts=[0.0, 0.0, 8.0],
        expected_losses=[1.0, 0.0, 0.0],
    )
    assert [(p.end_stock, p.unmet_demand) for p in proj] == [(3.0, 0.0), (0.0, 2.0), (4.0, 0.0)]


def test_replenishment_worked_example_from_brief() -> None:
    """Brief Sec. 21 (p. 23): demand=60, stock=25, incoming=15, losses=5, safety=10 -> 35."""
    qty = recommend_replenishment(
        forecast_demand_7d=60.0,
        current_eligible_stock=25,
        expected_incoming_supply=15,
        expected_losses=5,
        safety_stock=10,
    )
    assert qty == 35
    assert recommend_replenishment(10.0, 50, 0, 0, 8) == 0


def test_all_three_v3_models_predict_nonnegative_7_days() -> None:
    """Brief Acceptance Test #2: 7 horizons per category, nonnegative, valid provenance."""
    origin = date(2026, 10, 31)
    sample_history = [(origin - timedelta(days=i), 5 + (i % 3)) for i in range(30, 0, -1)]
    for model_key in MODEL_FILES:
        preds = forecast_7d(
            sample_history,
            origin,
            blood_group="O+",
            blood_component="Red blood cells",
            model_name=model_key,
        )
        assert len(preds) == 7
        assert [p["horizon"] for p in preds] == [1, 2, 3, 4, 5, 6, 7]
        for p in preds:
            val = float(p["predicted_units"])
            assert math.isfinite(val) and val >= 0.0
        prov = get_model_provenance(model_key)
        assert prov["model_key"] == model_key
        assert prov["mae"] is not None


def test_policy_simulation_replays_cleanly() -> None:
    """Brief Sec. 22 / Acceptance Test #6: counterfactual simulation produces consistent invariants."""
    demand = [(f"2026-10-{d:02d}", 5 + (d % 4)) for d in range(1, 31)]
    ai_7d = [42.0] * len(demand)
    out = simulate_policy_comparison(
        daily_demand=demand,
        ai_forecast_7d_series=ai_7d,
        opening_stock=20,
        blood_component="Red blood cells",
        lead_time_days=1,
        safety_stock=8,
        minimum_stock=10,
    )
    assert out["days_simulated"] == 30
    assert out["shelf_life_days"] == 42
    for key in ("baseline", "ai_assisted"):
        m = out[key]
        assert 0.0 <= m["fulfillment_pct"] <= 100.0
        assert m["total_issued"] + m["unmet_units"] == m["total_requested"]
        assert m["mean_closing_stock"] >= 0.0
    assert len(out["timeline"]) == 30


def test_api_contract_read_endpoints() -> None:
    """Verifies FastAPI endpoints return 200 OK with expected schemas and reject invalid input."""
    with TestClient(app) as client:
        r_health = client.get("/health")
        assert r_health.status_code == 200
        assert r_health.json()["status"] == "ok"

        r_fc = client.get(
            "/forecasts",
            params={"origin": "2026-10-31", "blood_group": "O+", "blood_component": "Red blood cells"},
        )
        assert r_fc.status_code == 200
        fc = r_fc.json()
        assert len(fc["daily_predictions"]) == 7
        assert len(fc["recent_history"]) == 10

        r_cmp = client.get(
            "/forecasts/compare",
            params={"origin": "2026-10-31", "blood_group": "O+", "blood_component": "Red blood cells"},
        )
        assert r_cmp.status_code == 200
        assert len(r_cmp.json()["models"]) == 3

        r_bad = client.get(
            "/forecasts",
            params={"origin": "2026-10-31", "blood_group": "O+", "blood_component": "Red blood cells", "model": "bad"},
        )
        assert r_bad.status_code == 400

        r_sim = client.get(
            "/simulation/policy-comparison",
            params={"as_of": "2026-10-31", "blood_group": "O+", "blood_component": "Red blood cells", "days": 30},
        )
        assert r_sim.status_code == 200
        assert r_sim.json()["days_simulated"] == 30
