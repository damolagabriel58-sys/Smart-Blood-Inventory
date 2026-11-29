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


COMPONENT_SHELF_LIFE_DAYS: dict[str, int] = {
    "Platelets": 5,
    "Whole blood": 35,
    "Red blood cells": 42,
    "Plasma": 365,
}


def _replay_single_policy(
    daily_demand: list[tuple[str, int]],
    forecast_7d_series: list[float],
    opening_stock: int,
    shelf_life_days: int,
    lead_time_days: int,
    safety_stock: int,
    minimum_stock: int,
    mode: str,
) -> tuple[dict[str, float | int], list[dict[str, float | int | str]]]:
    """
    Day-by-day FEFO replay over `daily_demand` comparing:
      - 'baseline': fixed reorder point (`minimum_stock`) ordering up to trailing-7d target + safety
      - 'ai': forecast-driven 7-day replenishment (`recommend_replenishment`)
    Tracks stock in age buckets `[remaining_days]` so units expire accurately after `shelf_life_days`.
    """
    # Initialize opening inventory distributed evenly across remaining shelf life
    age_buckets: list[int] = [
        max(1, shelf_life_days - (i % max(1, min(shelf_life_days, 7))))
        for i in range(max(0, opening_stock))
    ]
    age_buckets.sort()

    in_transit: dict[int, int] = {}
    total_requested = 0
    total_issued = 0
    total_unmet = 0
    total_wasted = 0
    total_received = opening_stock
    total_ordered = 0
    stockout_days = 0
    closing_sum = 0
    daily_rows: list[dict[str, float | int | str]] = []

    for day_idx, (d_str, demand) in enumerate(daily_demand):
        # 1. Receive scheduled deliveries arriving today
        arrivals = in_transit.pop(day_idx, 0)
        if arrivals > 0:
            age_buckets.extend([shelf_life_days] * arrivals)
            total_received += arrivals

        # 2. Age-out expired units (remaining_days <= 0)
        still_valid: list[int] = []
        expired_today = 0
        for rem in age_buckets:
            if rem <= 0:
                expired_today += 1
            else:
                still_valid.append(rem)
        total_wasted += expired_today
        still_valid.sort()  # FEFO: smallest remaining life issued first

        # 3. Fulfill demand via FEFO
        issued_today = min(len(still_valid), max(0, demand))
        unmet_today = max(0, demand - issued_today)
        remaining_stock = still_valid[issued_today:]

        total_requested += max(0, demand)
        total_issued += issued_today
        total_unmet += unmet_today
        if unmet_today > 0:
            stockout_days += 1

        closing_today = len(remaining_stock)
        closing_sum += closing_today

        # 4. Decide replenishment order at end of day (arrives at day_idx + lead_time_days)
        pending_qty = sum(in_transit.values())
        expiring_7d = sum(1 for rem in remaining_stock if rem <= 7)

        if mode == "baseline":
            # Fixed reorder rule using recent trailing average
            recent_start = max(0, day_idx - 6)
            trailing_vals = [daily_demand[k][1] for k in range(recent_start, day_idx + 1)]
            trailing_7d = (sum(trailing_vals) / max(1, len(trailing_vals))) * 7.0
            order_qty = (
                recommend_replenishment(
                    forecast_demand_7d=trailing_7d,
                    current_eligible_stock=closing_today,
                    expected_incoming_supply=pending_qty,
                    expected_losses=expiring_7d,
                    safety_stock=safety_stock,
                )
                if closing_today + pending_qty <= minimum_stock + safety_stock
                else 0
            )
        else:
            # AI-assisted policy using model's 7-day forecast
            f_7d = forecast_7d_series[day_idx] if day_idx < len(forecast_7d_series) else float(demand) * 7.0
            order_qty = recommend_replenishment(
                forecast_demand_7d=f_7d,
                current_eligible_stock=closing_today,
                expected_incoming_supply=pending_qty,
                expected_losses=expiring_7d,
                safety_stock=safety_stock,
            )

        if order_qty > 0:
            arrival_day = day_idx + max(1, lead_time_days)
            in_transit[arrival_day] = in_transit.get(arrival_day, 0) + order_qty
            total_ordered += order_qty

        # Advance remaining shelf life by 1 day for tomorrow
        age_buckets = [rem - 1 for rem in remaining_stock]

        daily_rows.append(
            {
                "date": d_str,
                "demand": demand,
                "closing_stock": closing_today,
                "issued": issued_today,
                "unmet": unmet_today,
                "wasted": expired_today,
                "ordered": order_qty,
            }
        )

    n_days = max(1, len(daily_demand))
    fulfilment_pct = round((total_issued / total_requested) * 100, 2) if total_requested > 0 else 100.0
    wastage_pct = round((total_wasted / total_received) * 100, 2) if total_received > 0 else 0.0

    summary: dict[str, float | int] = {
        "fulfillment_pct": fulfilment_pct,
        "total_requested": total_requested,
        "total_issued": total_issued,
        "unmet_units": total_unmet,
        "stockout_days": stockout_days,
        "wasted_units": total_wasted,
        "wastage_rate_pct": wastage_pct,
        "mean_closing_stock": round(closing_sum / n_days, 2),
        "total_ordered_units": total_ordered,
    }
    return summary, daily_rows


def simulate_policy_comparison(
    daily_demand: list[tuple[str, int]],
    ai_forecast_7d_series: list[float],
    opening_stock: int,
    blood_component: str,
    lead_time_days: int = 1,
    safety_stock: int = 8,
    minimum_stock: int = 10,
) -> dict[str, object]:
    """
    Section 22 counterfactual simulation: replays identical demand history under
    Baseline (fixed reorder + trailing mean) and AI-assisted forecast policy.
    """
    shelf_life = COMPONENT_SHELF_LIFE_DAYS.get(blood_component, 35)

    baseline_summary, baseline_daily = _replay_single_policy(
        daily_demand=daily_demand,
        forecast_7d_series=ai_forecast_7d_series,
        opening_stock=opening_stock,
        shelf_life_days=shelf_life,
        lead_time_days=lead_time_days,
        safety_stock=safety_stock,
        minimum_stock=minimum_stock,
        mode="baseline",
    )
    ai_summary, ai_daily = _replay_single_policy(
        daily_demand=daily_demand,
        forecast_7d_series=ai_forecast_7d_series,
        opening_stock=opening_stock,
        shelf_life_days=shelf_life,
        lead_time_days=lead_time_days,
        safety_stock=safety_stock,
        minimum_stock=minimum_stock,
        mode="ai",
    )

    timeline = [
        {
            "date": b["date"],
            "demand": b["demand"],
            "baseline_stock": b["closing_stock"],
            "ai_stock": a["closing_stock"],
            "baseline_unmet": b["unmet"],
            "ai_unmet": a["unmet"],
            "baseline_wasted": b["wasted"],
            "ai_wasted": a["wasted"],
        }
        for b, a in zip(baseline_daily, ai_daily)
    ]

    return {
        "days_simulated": len(daily_demand),
        "shelf_life_days": shelf_life,
        "baseline": baseline_summary,
        "ai_assisted": ai_summary,
        "timeline": timeline,
    }
