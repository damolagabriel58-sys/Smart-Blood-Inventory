from __future__ import annotations

from datetime import date, datetime
from pydantic import BaseModel, Field


class DailyPrediction(BaseModel):
    date: date
    horizon: int = Field(ge=1, le=7)
    predicted_units: float = Field(ge=0)


class ForecastResponse(BaseModel):
    origin: date
    blood_group: str
    blood_component: str
    model_version: str
    generated_at: datetime
    stale: bool
    data_source: str
    daily_predictions: list[DailyPrediction]
    total_next_7_days: float = Field(ge=0)


class ForecastRunRequest(BaseModel):
    origin: date


class ForecastRunResponse(BaseModel):
    run_id: str
    origin: date
    model_version: str
    categories_processed: int


class LowStockAlert(BaseModel):
    category_id: int
    blood_group: str
    blood_component: str
    available_units: int
    minimum_threshold: int


class ProjectedShortageAlert(BaseModel):
    date: date
    blood_group: str
    blood_component: str
    expected_deficit: float
    assumption: str


class ExpiryAlert(BaseModel):
    unit_id: str
    blood_group: str
    blood_component: str
    expiry_at: date
    days_remaining: int
    severity: str


class AlertsResponse(BaseModel):
    as_of: date
    low_stock: list[LowStockAlert]
    projected_shortages: list[ProjectedShortageAlert]
    expiry_alerts: list[ExpiryAlert]


class ReplenishmentRecommendation(BaseModel):
    category_id: int
    blood_group: str
    blood_component: str
    forecast_demand_7d: float
    current_eligible_stock: int
    expected_incoming_supply: int
    expected_losses: int
    safety_stock: int
    recommended_units: int
    lead_time_days: int


class RecommendationsResponse(BaseModel):
    as_of: date
    model_version: str
    recommendations: list[ReplenishmentRecommendation]
