"""
Retrains all 3 forecasting models (Gradient Boosting, Random Forest, SARIMAX)
on the merged V3 + Real Hospital (560 bags) dataset, updates chronological
validation metrics in reports/v3/, and exports production .joblib bundles
strictly compatible with ml/src/predict.py.
"""

from __future__ import annotations

import ast
import warnings
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
import statsmodels
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.metrics import mean_absolute_error, r2_score, root_mean_squared_error
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder
from statsmodels.tsa.statespace.sarimax import SARIMAX

warnings.filterwarnings("ignore")

REPO_ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = REPO_ROOT / "data" / "raw"
MODELS_DIR = REPO_ROOT / "models"
REPORTS_V3_DIR = REPO_ROOT / "reports" / "v3"

PLAN_COLS = [
    "Scheduled_Surgeries",
    "Scheduled_Transfusion_Visits",
    "Expected_Maternity_Cases",
]
CAT_COLS = ["Blood_Group", "Blood_Component"]
NUM_COLS = [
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
    *PLAN_COLS,
]
FEATURE_COLS = CAT_COLS + NUM_COLS

TRAIN_END = pd.Timestamp("2025-12-31")
VAL_START = pd.Timestamp("2026-01-01")
VAL_END = pd.Timestamp("2026-04-30")
CUTOFF_STR = "2026-10-31"


def build_feature_frame() -> tuple[pd.DataFrame, pd.DataFrame]:
    demand = pd.read_csv(
        RAW_DIR / "01_Historical_Blood_Demand_and_Utilisation.csv",
        parse_dates=["Date"],
    )
    plans = pd.read_csv(
        RAW_DIR / "06_Optional_Hospital_Activity_Plans.csv",
        parse_dates=["Date"],
    )
    df = demand.merge(plans[["Date", *PLAN_COLS]], on="Date", how="left")
    for c in PLAN_COLS:
        df[c] = df[c].fillna(df[c].mean())

    df = df.sort_values(["Blood_Group", "Blood_Component", "Date"]).reset_index(drop=True)
    df["Day_of_Week"] = df["Date"].dt.day_of_week
    df["Month"] = df["Date"].dt.month
    df["Day_of_Month"] = df["Date"].dt.day
    df["Is_Weekend"] = (df["Day_of_Week"] >= 5).astype(int)

    grp = df.groupby(["Blood_Group", "Blood_Component"])["Units_Requested"]
    df["Demand_Lag_1"] = grp.shift(1)
    df["Demand_Lag_7"] = grp.shift(7)
    df["Demand_Lag_14"] = grp.shift(14)
    df["Demand_Lag_30"] = grp.shift(30)
    df["Rolling_Mean_7"] = grp.transform(lambda s: s.shift(1).rolling(7).mean())
    df["Rolling_Mean_30"] = grp.transform(lambda s: s.shift(1).rolling(30).mean())
    df["Rolling_Std_7"] = grp.transform(lambda s: s.shift(1).rolling(7).std(ddof=1))

    return df, plans


def compute_metrics(method: str, y_true: np.ndarray, y_pred: np.ndarray) -> dict[str, object]:
    y_pred = np.maximum(0.0, y_pred)
    mae = float(mean_absolute_error(y_true, y_pred))
    rmse = float(root_mean_squared_error(y_true, y_pred))
    denom = float(np.sum(np.abs(y_true)))
    wape_pct = float((np.sum(np.abs(y_true - y_pred)) / denom) * 100.0) if denom > 0 else 0.0
    bias = float(np.mean(y_pred - y_true))
    r2 = float(r2_score(y_true, y_pred))
    return {
        "Method": method,
        "N": int(len(y_true)),
        "MAE": mae,
        "RMSE": rmse,
        "WAPE_pct": wape_pct,
        "Bias": bias,
        "R2": r2,
    }


def make_preprocessor() -> ColumnTransformer:
    return ColumnTransformer(
        transformers=[
            ("categories", OneHotEncoder(handle_unknown="ignore"), CAT_COLS),
            ("numeric", "passthrough", NUM_COLS),
        ]
    )


def train_tree_models(df: pd.DataFrame) -> dict[str, dict[str, object]]:
    clean = df.dropna(subset=FEATURE_COLS + ["Units_Requested"]).copy()
    train_df = clean[clean["Date"] <= TRAIN_END]
    val_df = clean[(clean["Date"] >= VAL_START) & (clean["Date"] <= VAL_END)]

    versions = {
        "sklearn": sklearn.__version__,
        "pandas": pd.__version__,
        "numpy": np.__version__,
    }

    specs = [
        (
            "Gradient_Boosting",
            "Gradient_Boosting.joblib",
            "gradient_boosting_validation_metrics.csv",
            lambda: GradientBoostingRegressor(
                learning_rate=0.05,
                min_samples_leaf=10,
                n_estimators=150,
                random_state=42,
            ),
        ),
        (
            "Random_Forest",
            "Random_Forest.joblib",
            "random_forest_validation_metrics.csv",
            lambda: RandomForestRegressor(
                max_depth=6,
                min_samples_leaf=10,
                n_estimators=80,
                n_jobs=2,
                random_state=42,
            ),
        ),
    ]

    results: dict[str, dict[str, object]] = {}
    for method, fname, csv_name, est_factory in specs:
        # 1. Chronological validation split
        val_pipe = Pipeline([("preprocess", make_preprocessor()), ("model", est_factory())])
        val_pipe.fit(train_df[FEATURE_COLS], train_df["Units_Requested"])
        val_preds = np.maximum(0.0, val_pipe.predict(val_df[FEATURE_COLS]))
        metrics = compute_metrics(method, val_df["Units_Requested"].to_numpy(), val_preds)
        pd.DataFrame([metrics]).to_csv(REPORTS_V3_DIR / csv_name, index=False)
        results[method] = metrics

        # 2. Final production refit on full merged history through 2026-10-31
        full_pipe = Pipeline([("preprocess", make_preprocessor()), ("model", est_factory())])
        full_pipe.fit(clean[FEATURE_COLS], clean["Units_Requested"])
        bundle = {
            "dataset": "V3+RealHospital",
            "cutoff": CUTOFF_STR,
            "horizon": 7,
            "versions": versions,
            "history": {
                "start": str(clean["Date"].min().date()),
                "end": CUTOFF_STR,
                "rows": int(len(clean)),
            },
            "method": method,
            "model": full_pipe,
        }
        joblib.dump(bundle, MODELS_DIR / fname)
        print(f"Saved {fname}: MAE={metrics['MAE']:.3f}, RMSE={metrics['RMSE']:.3f}, WAPE={metrics['WAPE_pct']:.2f}%, R2={metrics['R2']:.3f}")

    return results


def train_sarimax(df: pd.DataFrame) -> dict[str, object]:
    orders_df = pd.read_csv(REPORTS_V3_DIR / "arima_sarima_selected_orders.csv")
    sarimax_orders = orders_df[orders_df["Method"] == "SARIMAX"]
    order_map: dict[tuple[str, str], tuple[tuple[int, int, int], tuple[int, int, int, int]]] = {}
    for _, r in sarimax_orders.iterrows():
        key = (str(r["Blood_Group"]), str(r["Blood_Component"]))
        order_map[key] = (ast.literal_eval(str(r["Order"])), ast.literal_eval(str(r["Seasonal_Order"])))

    # Validation split metrics (Train <= 2025-12-31, Val Jan-Apr 2026)
    val_true_all: list[np.ndarray] = []
    val_pred_all: list[np.ndarray] = []

    train_exog_all = df[df["Date"] <= TRAIN_END][PLAN_COLS]
    val_mean = train_exog_all.mean()
    val_std = train_exog_all.std().replace(0, 1.0)

    for (bg, comp), g in df.groupby(["Blood_Group", "Blood_Component"]):
        g = g.sort_values("Date").set_index("Date")
        tr = g[g.index <= TRAIN_END]
        va = g[(g.index >= VAL_START) & (g.index <= VAL_END)]
        ord_p, sord_p = order_map.get((bg, comp), ((1, 0, 0), (1, 0, 0, 7)))
        exog_tr = (tr[PLAN_COLS] - val_mean) / val_std
        exog_va = (va[PLAN_COLS] - val_mean) / val_std
        try:
            fit = SARIMAX(
                tr["Units_Requested"].astype(float),
                exog=exog_tr.astype(float),
                order=ord_p,
                seasonal_order=sord_p,
                enforce_stationarity=False,
                enforce_invertibility=False,
            ).fit(disp=False, maxiter=60)
            fc = fit.get_forecast(steps=len(va), exog=exog_va.astype(float))
            preds = np.maximum(0.0, np.asarray(fc.predicted_mean, dtype=float))
        except Exception:
            preds = np.full(len(va), float(tr["Units_Requested"].mean()))
        val_true_all.append(va["Units_Requested"].to_numpy(dtype=float))
        val_pred_all.append(preds)

    sarimax_metrics = compute_metrics(
        "SARIMAX",
        np.concatenate(val_true_all),
        np.concatenate(val_pred_all),
    )
    pd.DataFrame([sarimax_metrics]).to_csv(REPORTS_V3_DIR / "arima_sarima_validation_metrics.csv", index=False)

    # Full production refit through 2026-10-31
    full_mean = df[PLAN_COLS].mean()
    full_std = df[PLAN_COLS].std().replace(0, 1.0)
    fitted_models: dict[tuple[str, str], object] = {}

    for (bg, comp), g in df.groupby(["Blood_Group", "Blood_Component"]):
        g = g.sort_values("Date").set_index("Date")
        ord_p, sord_p = order_map.get((bg, comp), ((1, 0, 0), (1, 0, 0, 7)))
        exog_full = (g[PLAN_COLS] - full_mean) / full_std
        fit = SARIMAX(
            g["Units_Requested"].astype(float),
            exog=exog_full.astype(float),
            order=ord_p,
            seasonal_order=sord_p,
            enforce_stationarity=False,
            enforce_invertibility=False,
        ).fit(disp=False, maxiter=60)
        fitted_models[(bg, comp)] = fit

    sarimax_bundle = {
        "dataset": "V3+RealHospital",
        "cutoff": CUTOFF_STR,
        "horizon": 7,
        "versions": {
            "statsmodels": statsmodels.__version__,
            "pandas": pd.__version__,
            "numpy": np.__version__,
        },
        "history": {
            "start": str(df["Date"].min().date()),
            "end": CUTOFF_STR,
            "rows": int(len(df)),
        },
        "method": "SARIMAX",
        "models": fitted_models,
        "scaling": {
            "mean": {c: float(full_mean[c]) for c in PLAN_COLS},
            "std": {c: float(full_std[c]) for c in PLAN_COLS},
        },
    }
    joblib.dump(sarimax_bundle, MODELS_DIR / "SARIMAX.joblib")
    print(
        f"Saved SARIMAX.joblib ({len(fitted_models)} models): "
        f"MAE={sarimax_metrics['MAE']:.3f}, RMSE={sarimax_metrics['RMSE']:.3f}, "
        f"WAPE={sarimax_metrics['WAPE_pct']:.2f}%, R2={sarimax_metrics['R2']:.3f}"
    )
    return sarimax_metrics


def main() -> None:
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    df, _ = build_feature_frame()
    train_tree_models(df)
    train_sarimax(df)
    print("ALL 3 MODELS RETRAINED ON V3+REAL HOSPITAL DATASET.")


if __name__ == "__main__":
    main()
