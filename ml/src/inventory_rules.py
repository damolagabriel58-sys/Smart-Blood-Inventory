"""
Deterministic inventory intelligence rules:
- Time-phased shortage assessment
- Constrained replenishment recommendation
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class DailyProjection:
    date: str
    forecast_demand: float
    planned_receipt: float
    expected_loss: float
    end_stock: float
    unmet_demand: float


def project_shortage(
    opening_stock: float,
    daily_forecasts: list[tuple[str, float]],
    planned_receipts: list[float] | None = None,
    expected_losses: list[float] | None = None,
) -> list[DailyProjection]:
    """
    Section 18 time-phased projection:
        usable = max(0, opening + incoming - losses)
        issued = min(usable, demand)
        unmet = max(0, demand - usable)
        closing = usable - issued
    """
    n = len(daily_forecasts)
    receipts = planned_receipts if planned_receipts is not None else [0.0] * n
    losses = expected_losses if expected_losses is not None else [0.0] * n

    projections: list[DailyProjection] = []
    stock = float(opening_stock)

    for i, (target_date, demand) in enumerate(daily_forecasts):
        usable = max(0.0, stock + receipts[i] - losses[i])
        issued = min(usable, demand)
        unmet = max(0.0, demand - usable)
        closing = usable - issued
        projections.append(
            DailyProjection(
                date=target_date,
                forecast_demand=round(demand, 2),
                planned_receipt=round(receipts[i], 2),
                expected_loss=round(losses[i], 2),
                end_stock=round(closing, 2),
                unmet_demand=round(unmet, 2),
            )
        )
        stock = closing

    return projections


def recommend_replenishment(
    forecast_demand_7d: float,
    current_eligible_stock: int,
    expected_incoming_supply: int,
    expected_losses: int,
    safety_stock: int,
) -> int:
    """
    Section 21 simplified planning equation:
    max(0, forecast_demand + safety_stock + expected_losses - current_eligible_stock - expected_incoming_supply)
    """
    raw = (
        forecast_demand_7d
        + safety_stock
        + expected_losses
        - current_eligible_stock
        - expected_incoming_supply
    )
    return max(0, round(raw))
