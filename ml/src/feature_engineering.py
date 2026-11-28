"""
Shared feature engineering for training and inference.
Never use future realized quantities within the 7-day forecast window as predictors.
"""

from __future__ import annotations

import pandas as pd


LAG_DAYS = (1, 7, 14, 30)
ROLLING_WINDOWS = (7, 30)


def build_demand_features(history: pd.DataFrame) -> pd.DataFrame:
    """
    Expects columns: ['request_date', 'blood_group', 'blood_component', 'units_requested']
    sorted chronologically per category.
    """
    df = history.copy()
    df["request_date"] = pd.to_datetime(df["request_date"])
    df = df.sort_values(["blood_group", "blood_component", "request_date"]).reset_index(drop=True)

    df["weekday"] = df["request_date"].dt.weekday
    df["month"] = df["request_date"].dt.month

    grouped = df.groupby(["blood_group", "blood_component"])["units_requested"]
    for lag in LAG_DAYS:
        df[f"lag_{lag}"] = grouped.shift(lag)

    for window in ROLLING_WINDOWS:
        df[f"roll_mean_{window}"] = grouped.transform(lambda s: s.shift(1).rolling(window).mean())
        df[f"roll_std_{window}"] = grouped.transform(lambda s: s.shift(1).rolling(window).std())

    return df
