"""
V3 Demand Forecasting inference interface.
Supports all 3 trained V3 model bundles exported by the ML team:
  - gradient_boosting -> models/Gradient_Boosting.joblib
  - random_forest     -> models/Random_Forest.joblib
  - sarimax           -> models/SARIMAX.joblib
"""

from __future__ import annotations

from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

REPO_ROOT = Path(__file__).resolve().parents[2]
MODELS_DIR = REPO_ROOT / "models"
PLANS_CSV_PATH = REPO_ROOT / "data" / "raw" / "06_Optional_Hospital_Activity_Plans.csv"

MODEL_FILES = {
    "gradient_boosting": ("Gradient_Boosting.joblib", "gradient-boosting-v3"),
    "random_forest": ("Random_Forest.joblib", "random-forest-v3"),
    "sarimax": ("SARIMAX.joblib", "sarimax-v3"),
}

MODEL_DISPLAY = {
    "gradient_boosting": ("Gradient Boosting", "gradient_boosting_validation_metrics.csv", "Gradient_Boosting"),
    "sarimax": ("SARIMAX", "arima_sarima_validation_metrics.csv", "SARIMAX"),
    "random_forest": ("Random Forest", "random_forest_validation_metrics.csv", "Random_Forest"),
}
REPORTS_V3_DIR = REPO_ROOT / "reports" / "v3"

FEATURE_COLS = [
    "Blood_Group",
    "Blood_Component",
    "Day_of_Week",
    "Month",
    "Day_of_Month",
    "Is_Weekend",
    "Demand_Lag_1",
    "Demand_Lag_7",
    "Demand_Lag_14",
    "Demand_Lag_30",
    "Rolling_Mean_7",
    "Rolling_Mean_30",
    "Rolling_Std_7",
    "Scheduled_Surgeries",
    "Scheduled_Transfusion_Visits",
    "Expected_Maternity_Cases",
]
PLAN_COLS = [
    "Scheduled_Surgeries",
    "Scheduled_Transfusion_Visits",
    "Expected_Maternity_Cases",
]


@lru_cache(maxsize=3)
def _load_bundle(model_name: str) -> dict:
    if model_name not in MODEL_FILES:
        raise ValueError(f"Unsupported model '{model_name}'. Choose from: {list(MODEL_FILES)}")
    filename, _ = MODEL_FILES[model_name]
    path = MODELS_DIR / filename
    if not path.exists():
        raise FileNotFoundError(f"Trained model not found at {path}")
    return joblib.load(path)


@lru_cache(maxsize=1)
def _load_plans() -> tuple[pd.DataFrame | None, dict[int, dict[str, float]], dict[str, float]]:
    if not PLANS_CSV_PATH.exists():
        default_plan = {c: 0.0 for c in PLAN_COLS}
        return None, {}, default_plan

    df = pd.read_csv(PLANS_CSV_PATH, parse_dates=["Date", "Plan_Known_From"])
    overall_mean = {c: float(df[c].mean()) for c in PLAN_COLS}
    df["weekday"] = df["Date"].dt.dayofweek
    weekday_means = {
        int(wd): {c: float(part[c].mean()) for c in PLAN_COLS}
        for wd, part in df.groupby("weekday")
    }
    df = df.set_index("Date")
    return df, weekday_means, overall_mean


def _known_plan_for(target_date: date, origin: date) -> dict[str, float]:
    plans_df, weekday_means, overall_mean = _load_plans()
    ts_target = pd.Timestamp(target_date)
    ts_origin = pd.Timestamp(origin)
    if plans_df is not None and ts_target in plans_df.index:
        row = plans_df.loc[ts_target]
        if row["Plan_Known_From"] <= ts_origin:
            return {c: float(row[c]) for c in PLAN_COLS}
    return weekday_means.get(target_date.weekday(), overall_mean)


def _forecast_sklearn_recursive(
    pipeline,
    recent_daily_requests: list[tuple[date, int]],
    origin: date,
    blood_group: str,
    blood_component: str,
) -> list[dict[str, object]]:
    by_date = {d: max(0.0, float(val)) for d, val in recent_daily_requests}
    history_dates = [origin - timedelta(days=offset) for offset in range(29, -1, -1)]
    recent = [by_date.get(d, 0.0) for d in history_dates]

    predictions: list[dict[str, object]] = []
    for h in range(1, 8):
        target_date = origin + timedelta(days=h)
        arr = np.asarray(recent[-30:], dtype=float)
        plan = _known_plan_for(target_date, origin)

        row = {
            "Blood_Group": blood_group,
            "Blood_Component": blood_component,
            "Day_of_Week": target_date.weekday(),
            "Month": target_date.month,
            "Day_of_Month": target_date.day,
            "Is_Weekend": int(target_date.weekday() >= 5),
            "Demand_Lag_1": float(arr[-1]),
            "Demand_Lag_7": float(arr[-7]),
            "Demand_Lag_14": float(arr[-14]),
            "Demand_Lag_30": float(arr[-30]),
            "Rolling_Mean_7": float(arr[-7:].mean()),
            "Rolling_Mean_30": float(arr.mean()),
            "Rolling_Std_7": float(arr[-7:].std(ddof=1)),
            **plan,
        }
        X_future = pd.DataFrame([row])[FEATURE_COLS]
        pred = max(0.0, float(pipeline.predict(X_future)[0]))
        recent.append(pred)

        predictions.append(
            {
                "date": target_date.isoformat(),
                "horizon": h,
                "predicted_units": round(pred, 2),
            }
        )

    return predictions


def _forecast_sarimax(
    bundle: dict,
    origin: date,
    blood_group: str,
    blood_component: str,
) -> list[dict[str, object]]:
    fit = bundle["models"].get((blood_group, blood_component))
    scaling = bundle["scaling"]
    mean_s = pd.Series(scaling["mean"])
    std_s = pd.Series(scaling["std"])

    future_dates = [origin + timedelta(days=h) for h in range(1, 8)]
    exog_df = pd.DataFrame([_known_plan_for(d, origin) for d in future_dates])[PLAN_COLS]
    exog_scaled = (exog_df - mean_s) / std_s

    if fit is None:
        preds = np.zeros(7, dtype=float)
    else:
        fc = fit.get_forecast(steps=7, exog=exog_scaled)
        preds = np.maximum(0.0, np.asarray(fc.predicted_mean, dtype=float))

    return [
        {
            "date": d.isoformat(),
            "horizon": h,
            "predicted_units": round(float(preds[h - 1]), 2),
        }
        for h, d in enumerate(future_dates, start=1)
    ]


def forecast_7d(
    recent_daily_requests: list[tuple[date, int]],
    origin: date,
    blood_group: str = "O+",
    blood_component: str = "Red blood cells",
    model_name: str = "gradient_boosting",
) -> list[dict[str, object]]:
    """
    Predicts t+1..t+7 using the selected trained V3 model bundle.
    Clips negative values at 0.
    """
    bundle = _load_bundle(model_name)
    if model_name == "sarimax":
        return _forecast_sarimax(bundle, origin, blood_group, blood_component)

    pipeline = bundle["model"] if isinstance(bundle, dict) and "model" in bundle else bundle
    return _forecast_sklearn_recursive(pipeline, recent_daily_requests, origin, blood_group, blood_component)


@lru_cache(maxsize=3)
def get_model_provenance(model_name: str) -> dict[str, object]:
    """Returns bundle provenance (.joblib metadata) and saved V3 validation metrics."""
    filename, model_version = MODEL_FILES[model_name]
    label, csv_name, csv_method = MODEL_DISPLAY[model_name]
    bundle = _load_bundle(model_name)

    dataset = str(bundle.get("dataset", "V3")) if isinstance(bundle, dict) else "V3"
    cutoff = str(bundle.get("cutoff", "2026-10-31")) if isinstance(bundle, dict) else "2026-10-31"

    metrics: dict[str, float | None] = {"mae": None, "rmse": None, "wape_pct": None, "r2": None}
    csv_path = REPORTS_V3_DIR / csv_name
    if csv_path.exists():
        df = pd.read_csv(csv_path)
        row = df[df["Method"] == csv_method]
        if not row.empty:
            rec = row.iloc[0]
            metrics = {
                "mae": round(float(rec["MAE"]), 3),
                "rmse": round(float(rec["RMSE"]), 3),
                "wape_pct": round(float(rec["WAPE_pct"]), 2),
                "r2": round(float(rec["R2"]), 3),
            }

    return {
        "model_key": model_name,
        "label": label,
        "model_version": model_version,
        "artifact_file": f"models/{filename}",
        "dataset": dataset,
        "cutoff": cutoff,
        **metrics,
    }
