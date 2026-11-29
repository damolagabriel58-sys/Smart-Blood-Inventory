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
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from src.shard_sarimax import SHARDS_DIR, category_slug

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


@lru_cache(maxsize=2)
def _load_bundle(model_name: str) -> dict:
    if model_name not in MODEL_FILES:
        raise ValueError(f"Unsupported model '{model_name}'. Choose from: {list(MODEL_FILES)}")
    filename, _ = MODEL_FILES[model_name]
    path = MODELS_DIR / filename
    if not path.exists():
        raise FileNotFoundError(f"Trained model not found at {path}")
    return joblib.load(path)


@lru_cache(maxsize=2)
def _load_sarimax_shard(blood_group: str, blood_component: str) -> dict:
    shard_path = SHARDS_DIR / f"{category_slug(blood_group, blood_component)}.joblib"
    if shard_path.exists():
        return joblib.load(shard_path)
    full_bundle = _load_bundle("sarimax")
    return {
        "fit": full_bundle["models"].get((blood_group, blood_component)),
        "scaling": full_bundle["scaling"],
        "dataset": full_bundle.get("dataset", "V3"),
        "cutoff": full_bundle.get("cutoff", "2026-10-31"),
    }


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


def _build_lag_features(
    arr: np.ndarray,
    target_date: date,
    blood_group: str,
    blood_component: str,
    plan: dict[str, float],
) -> dict[str, object]:
    return {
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


def _seed_recent_array(recent_daily_requests: list[tuple[date, int]], origin: date) -> list[float]:
    by_date = {d: max(0.0, float(val)) for d, val in recent_daily_requests}
    history_dates = [origin - timedelta(days=offset) for offset in range(29, -1, -1)]
    return [by_date.get(d, 0.0) for d in history_dates]


def _forecast_sklearn_recursive(
    pipeline,
    recent_daily_requests: list[tuple[date, int]],
    origin: date,
    blood_group: str,
    blood_component: str,
) -> list[dict[str, object]]:
    recent = _seed_recent_array(recent_daily_requests, origin)

    predictions: list[dict[str, object]] = []
    for h in range(1, 8):
        target_date = origin + timedelta(days=h)
        arr = np.asarray(recent[-30:], dtype=float)
        plan = _known_plan_for(target_date, origin)
        row = _build_lag_features(arr, target_date, blood_group, blood_component, plan)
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
    origin: date,
    blood_group: str,
    blood_component: str,
) -> list[dict[str, object]]:
    shard = _load_sarimax_shard(blood_group, blood_component)
    fit = shard.get("fit")
    scaling = shard["scaling"]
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
    if model_name == "sarimax":
        return _forecast_sarimax(origin, blood_group, blood_component)

    bundle = _load_bundle(model_name)
    pipeline = bundle["model"] if isinstance(bundle, dict) and "model" in bundle else bundle
    return _forecast_sklearn_recursive(pipeline, recent_daily_requests, origin, blood_group, blood_component)


def forecast_7d_batch(
    items: list[tuple[int, str, str, list[tuple[date, int]]]],
    origin: date,
    model_name: str = "gradient_boosting",
) -> dict[int, list[dict[str, object]]]:
    """
    Vectorized 7-day forecast across many categories sharing `origin`.
    Reduces 32 x 7 = 224 sklearn predict() calls down to just 7 batch calls.
    """
    if not items:
        return {}
    if model_name == "sarimax":
        return {
            cat_id: _forecast_sarimax(origin, bg, comp)
            for cat_id, bg, comp, _ in items
        }

    bundle = _load_bundle(model_name)
    pipeline = bundle["model"] if isinstance(bundle, dict) and "model" in bundle else bundle

    histories = [_seed_recent_array(hist, origin) for _, _, _, hist in items]
    results: dict[int, list[dict[str, object]]] = {cat_id: [] for cat_id, _, _, _ in items}

    for h in range(1, 8):
        target_date = origin + timedelta(days=h)
        plan = _known_plan_for(target_date, origin)
        rows = [
            _build_lag_features(np.asarray(histories[idx][-30:], dtype=float), target_date, bg, comp, plan)
            for idx, (_, bg, comp, _) in enumerate(items)
        ]
        X_batch = pd.DataFrame(rows)[FEATURE_COLS]
        preds = np.maximum(0.0, np.asarray(pipeline.predict(X_batch), dtype=float))
        for idx, (cat_id, _, _, _) in enumerate(items):
            val = float(preds[idx])
            histories[idx].append(val)
            results[cat_id].append(
                {
                    "date": target_date.isoformat(),
                    "horizon": h,
                    "predicted_units": round(val, 2),
                }
            )

    return results


def forecast_7d_multi_origins(
    all_history_rows: list[tuple[date, int]],
    origins: list[date],
    blood_group: str,
    blood_component: str,
    model_name: str = "gradient_boosting",
) -> list[float]:
    """
    Returns 7-day forecast sums for multiple origins of one category in batched mode.
    """
    if not origins:
        return []
    if model_name == "sarimax":
        return [
            round(sum(float(p["predicted_units"]) for p in _forecast_sarimax(orig, blood_group, blood_component)), 2)
            for orig in origins
        ]

    bundle = _load_bundle(model_name)
    pipeline = bundle["model"] if isinstance(bundle, dict) and "model" in bundle else bundle

    by_date = {d: max(0.0, float(val)) for d, val in all_history_rows}
    histories = [
        [by_date.get(orig - timedelta(days=off), 0.0) for off in range(29, -1, -1)]
        for orig in origins
    ]
    sums = [0.0] * len(origins)

    for h in range(1, 8):
        rows = [
            _build_lag_features(
                np.asarray(histories[idx][-30:], dtype=float),
                orig + timedelta(days=h),
                blood_group,
                blood_component,
                _known_plan_for(orig + timedelta(days=h), orig),
            )
            for idx, orig in enumerate(origins)
        ]
        X_batch = pd.DataFrame(rows)[FEATURE_COLS]
        preds = np.maximum(0.0, np.asarray(pipeline.predict(X_batch), dtype=float))
        for idx in range(len(origins)):
            val = float(preds[idx])
            histories[idx].append(val)
            sums[idx] += val

    return [round(s, 2) for s in sums]


@lru_cache(maxsize=3)
def get_model_provenance(model_name: str) -> dict[str, object]:
    """Returns bundle provenance (.joblib metadata) and saved V3 validation metrics without loading SARIMAX RAM."""
    filename, model_version = MODEL_FILES[model_name]
    label, csv_name, csv_method = MODEL_DISPLAY[model_name]

    dataset = "V3"
    cutoff = "2026-10-31"
    if model_name == "sarimax":
        meta_path = SHARDS_DIR / "meta.json"
        if meta_path.exists():
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            dataset = str(meta.get("dataset", dataset))
            cutoff = str(meta.get("cutoff", cutoff))
    else:
        bundle = _load_bundle(model_name)
        if isinstance(bundle, dict):
            dataset = str(bundle.get("dataset", dataset))
            cutoff = str(bundle.get("cutoff", cutoff))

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
