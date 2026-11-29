from __future__ import annotations

from datetime import date, datetime
from pydantic import BaseModel, Field


class DailyPrediction(BaseModel):
    date: date
    horizon: int = Field(ge=1, le=7)
    predicted_units: float = Field(ge=0)


class HistoricalDemandPoint(BaseModel):
    date: date
    actual_units: int = Field(ge=0)


class ForecastResponse(BaseModel):
    origin: date
    blood_group: str
    blood_component: str
    model_version: str
    generated_at: datetime
    stale: bool
    data_source: str
    recent_history: list[HistoricalDemandPoint] = []
    daily_predictions: list[DailyPrediction]
    total_next_7_days: float = Field(ge=0)


class ForecastRunRequest(BaseModel):
    origin: date
    model: str = "gradient_boosting"


class KpiSummaryResponse(BaseModel):
    as_of: date
    fulfillment_rate: float
    total_requested: int
    total_issued: int
    received_trend_pct: float | None = None
    issued_trend_pct: float | None = None
    wasted_trend_pct: float | None = None


class ModelSeries(BaseModel):
    model_key: str
    label: str
    model_version: str
    artifact_file: str
    dataset: str
    cutoff: str
    mae: float | None = None
    rmse: float | None = None
    wape_pct: float | None = None
    r2: float | None = None
    daily_predictions: list[DailyPrediction]
    total_next_7_days: float = Field(ge=0)


class ForecastComparisonResponse(BaseModel):
    origin: date
    blood_group: str
    blood_component: str
    recent_history: list[HistoricalDemandPoint] = []
    models: list[ModelSeries]


class AutomationConfigUpdate(BaseModel):
    enabled: bool | None = None
    interval_minutes: int | None = Field(default=None, ge=1, le=1440)
    auto_dispose_expired: bool | None = None
    default_model: str | None = None
    as_of: date | None = None


class AutomationRunSummary(BaseModel):
    ran_at: datetime
    trigger: str
    as_of: date
    model_version: str
    forecast_run_id: str | None = None
    categories_forecasted: int
    expired_units_disposed: int
    low_stock_count: int
    urgent_expiry_count: int
    recommended_units_total: int
    status: str
    message: str


class AutomationStatusResponse(BaseModel):
    enabled: bool
    interval_minutes: int
    auto_dispose_expired: bool
    default_model: str
    as_of: date
    next_run_at: datetime | None = None
    last_run: AutomationRunSummary | None = None
    history: list[AutomationRunSummary] = []


class PolicyMetrics(BaseModel):
    fulfillment_pct: float
    total_requested: int
    total_issued: int
    unmet_units: int
    stockout_days: int
    wasted_units: int
    wastage_rate_pct: float
    mean_closing_stock: float
    total_ordered_units: int


class SimulationTimelinePoint(BaseModel):
    date: str
    demand: int
    baseline_stock: int
    ai_stock: int
    baseline_unmet: int
    ai_unmet: int
    baseline_wasted: int
    ai_wasted: int


class PolicySimulationResponse(BaseModel):
    as_of: date
    blood_group: str
    blood_component: str
    model_version: str
    days_simulated: int
    shelf_life_days: int
    opening_stock: int
    lead_time_days: int
    safety_stock: int
    minimum_stock: int
    baseline: PolicyMetrics
    ai_assisted: PolicyMetrics
    timeline: list[SimulationTimelinePoint]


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
