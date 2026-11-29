export type BloodGroup = "O+" | "O-" | "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-";
export type BloodComponent = "Whole blood" | "Red blood cells" | "Platelets" | "Plasma";
export type UnitStatus = "available" | "issued" | "expired" | "discarded";
export type SupplySource = "Donation" | "Internal collection" | "Transfer" | "External supply";
export type DisposalReason =
  | "Expired"
  | "Damage"
  | "Storage issue"
  | "Temperature excursion"
  | "Other documented reason";

export interface StockSummary {
  category_id: number;
  blood_group: BloodGroup;
  blood_component: BloodComponent;
  available_units: number;
  near_expiry_7d: number;
  expired_in_stock: number;
  minimum_threshold: number;
  safety_stock: number;
  near_expiry_days: number;
  lead_time_days: number;
  is_low_stock: boolean;
}

export interface BloodUnit {
  unit_id: string;
  replenishment_ref: string;
  category_id: number;
  collection_at: string;
  expiry_at: string;
  storage_location: string;
  receipt_at: string;
  status: UnitStatus;
}

export interface ReceiveBatchPayload {
  p_replenishment_ref: string;
  p_blood_group: BloodGroup;
  p_blood_component: BloodComponent;
  p_supply_source: SupplySource;
  p_received_at: string;
  p_storage_location: string;
  p_units: Array<{
    unit_id: string;
    collection_date: string;
    expiry_date: string;
  }>;
}

export interface DailyPrediction {
  date: string;
  horizon: number;
  predicted_units: number;
}

export interface HistoricalDemandPoint {
  date: string;
  actual_units: number;
}

export interface ForecastResponse {
  origin: string;
  blood_group: BloodGroup;
  blood_component: BloodComponent;
  model_version: string;
  generated_at: string;
  stale: boolean;
  data_source: string;
  recent_history?: HistoricalDemandPoint[];
  daily_predictions: DailyPrediction[];
  total_next_7_days: number;
}

export interface KpiSummaryResponse {
  as_of: string;
  fulfillment_rate: number;
  total_requested: number;
  total_issued: number;
  received_trend_pct: number | null;
  issued_trend_pct: number | null;
  wasted_trend_pct: number | null;
}

export interface ModelSeries {
  model_key: string;
  label: string;
  model_version: string;
  artifact_file: string;
  dataset: string;
  cutoff: string;
  mae: number | null;
  rmse: number | null;
  wape_pct: number | null;
  r2: number | null;
  daily_predictions: DailyPrediction[];
  total_next_7_days: number;
}

export interface ForecastComparisonResponse {
  origin: string;
  blood_group: BloodGroup;
  blood_component: BloodComponent;
  recent_history: HistoricalDemandPoint[];
  models: ModelSeries[];
}

export interface AutomationRunSummary {
  ran_at: string;
  trigger: string;
  as_of: string;
  model_version: string;
  forecast_run_id: string | null;
  categories_forecasted: number;
  expired_units_disposed: number;
  low_stock_count: number;
  urgent_expiry_count: number;
  recommended_units_total: number;
  status: string;
  message: string;
}

export interface AutomationStatusResponse {
  enabled: boolean;
  interval_minutes: number;
  auto_dispose_expired: boolean;
  default_model: string;
  as_of: string;
  next_run_at: string | null;
  last_run: AutomationRunSummary | null;
  history: AutomationRunSummary[];
}

export interface AutomationConfigUpdate {
  enabled?: boolean;
  interval_minutes?: number;
  auto_dispose_expired?: boolean;
  default_model?: string;
}

export interface PolicyMetrics {
  fulfillment_pct: number;
  total_requested: number;
  total_issued: number;
  unmet_units: number;
  stockout_days: number;
  wasted_units: number;
  wastage_rate_pct: number;
  mean_closing_stock: number;
  total_ordered_units: number;
}

export interface SimulationTimelinePoint {
  date: string;
  demand: number;
  baseline_stock: number;
  ai_stock: number;
  baseline_unmet: number;
  ai_unmet: number;
  baseline_wasted: number;
  ai_wasted: number;
}

export interface PolicySimulationResponse {
  as_of: string;
  blood_group: BloodGroup;
  blood_component: BloodComponent;
  model_version: string;
  days_simulated: number;
  shelf_life_days: number;
  opening_stock: number;
  lead_time_days: number;
  safety_stock: number;
  minimum_stock: number;
  baseline: PolicyMetrics;
  ai_assisted: PolicyMetrics;
  timeline: SimulationTimelinePoint[];
}

export interface AlertsResponse {
  as_of: string;
  low_stock: Array<{
    category_id: number;
    blood_group: BloodGroup;
    blood_component: BloodComponent;
    available_units: number;
    minimum_threshold: number;
  }>;
  projected_shortages: Array<{
    date: string;
    blood_group: BloodGroup;
    blood_component: BloodComponent;
    expected_deficit: number;
    assumption: string;
  }>;
  expiry_alerts: Array<{
    unit_id: string;
    blood_group: BloodGroup;
    blood_component: BloodComponent;
    expiry_at: string;
    days_remaining: number;
    severity: "expired" | "critical" | "warning";
  }>;
}

export interface WastageReport {
  total_waste: number;
  total_received: number;
  waste_rate_pct: number;
  by_reason: Array<{ reason: string; count: number }>;
  by_component: Array<{ blood_component: string; count: number }>;
  monthly_trend: Array<{ month: string; count: number }>;
}

export interface ReplenishmentRecommendation {
  category_id: number;
  blood_group: BloodGroup;
  blood_component: BloodComponent;
  forecast_demand_7d: number;
  current_eligible_stock: number;
  expected_incoming_supply: number;
  expected_losses: number;
  safety_stock: number;
  recommended_units: number;
  lead_time_days: number;
}

export interface RecommendationsResponse {
  as_of: string;
  model_version: string;
  recommendations: ReplenishmentRecommendation[];
}

export interface AuditEvent {
  id: number;
  actor: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: Record<string, unknown>;
  created_at: string;
}
