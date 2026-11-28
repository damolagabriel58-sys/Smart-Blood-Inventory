"""
Forecasting inference interface.
Starts with the seasonal-naive baseline (Section 17) so the API works end-to-end
while ARIMA/SARIMA, Random Forest, and Gradient Boosting are evaluated.
"""

from __future__ import annotations

from datetime import date, timedelta


def seasonal_naive_7d(
    recent_daily_requests: list[tuple[date, int]],
    origin: date,
) -> list[dict[str, object]]:
    """
    Predicts t+1..t+7 by repeating the corresponding weekday demand from the prior 7 days.
    Clips negative values at 0.
    """
    by_date = {d: max(0.0, float(val)) for d, val in recent_daily_requests}
    predictions: list[dict[str, object]] = []

    for h in range(1, 8):
        target_date = origin + timedelta(days=h)
        prior_week_date = target_date - timedelta(days=7)
        val = by_date.get(prior_week_date, 0.0)
        predictions.append(
            {
                "date": target_date.isoformat(),
                "horizon": h,
                "predicted_units": round(max(0.0, val), 2),
            }
        )

    return predictions
