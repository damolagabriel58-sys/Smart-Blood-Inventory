import type {
  AlertsResponse,
  AuditEvent,
  BloodComponent,
  BloodGroup,
  BloodUnit,
  ForecastResponse,
  RecommendationsResponse,
  StockSummary,
  WastageReport,
} from "../types/bloodBank";

export const DEMO_SUMMARIES: StockSummary[] = [
  {
    category_id: 1,
    blood_group: "O+",
    blood_component: "Red blood cells",
    available_units: 25,
    near_expiry_7d: 5,
    expired_in_stock: 0,
    minimum_threshold: 18,
    safety_stock: 10,
    near_expiry_days: 7,
    lead_time_days: 1,
    is_low_stock: false,
  },
  {
    category_id: 2,
    blood_group: "O+",
    blood_component: "Platelets",
    available_units: 9,
    near_expiry_7d: 9,
    expired_in_stock: 0,
    minimum_threshold: 12,
    safety_stock: 6,
    near_expiry_days: 7,
    lead_time_days: 1,
    is_low_stock: true,
  },
  {
    category_id: 3,
    blood_group: "A+",
    blood_component: "Whole blood",
    available_units: 16,
    near_expiry_7d: 2,
    expired_in_stock: 0,
    minimum_threshold: 10,
    safety_stock: 8,
    near_expiry_days: 7,
    lead_time_days: 1,
    is_low_stock: false,
  },
  {
    category_id: 4,
    blood_group: "B+",
    blood_component: "Red blood cells",
    available_units: 11,
    near_expiry_7d: 3,
    expired_in_stock: 0,
    minimum_threshold: 12,
    safety_stock: 8,
    near_expiry_days: 7,
    lead_time_days: 1,
    is_low_stock: true,
  },
  {
    category_id: 5,
    blood_group: "O-",
    blood_component: "Red blood cells",
    available_units: 7,
    near_expiry_7d: 1,
    expired_in_stock: 0,
    minimum_threshold: 10,
    safety_stock: 6,
    near_expiry_days: 7,
    lead_time_days: 1,
    is_low_stock: true,
  },
];

export const DEMO_UNITS: BloodUnit[] = [
  {
    unit_id: "UNIT-048041",
    replenishment_ref: "SUP-NG-014592",
    category_id: 1,
    collection_at: "2026-10-25",
    expiry_at: "2026-11-02",
    storage_location: "Fridge-A1",
    receipt_at: "2026-10-25",
    status: "available",
  },
  {
    unit_id: "UNIT-048042",
    replenishment_ref: "SUP-NG-014592",
    category_id: 1,
    collection_at: "2026-10-26",
    expiry_at: "2026-11-04",
    storage_location: "Fridge-A1",
    receipt_at: "2026-10-26",
    status: "available",
  },
  {
    unit_id: "UNIT-048043",
    replenishment_ref: "SUP-NG-014595",
    category_id: 1,
    collection_at: "2026-10-28",
    expiry_at: "2026-11-06",
    storage_location: "Fridge-A2",
    receipt_at: "2026-10-28",
    status: "available",
  },
  {
    unit_id: "UNIT-048044",
    replenishment_ref: "SUP-NG-014596",
    category_id: 1,
    collection_at: "2026-10-29",
    expiry_at: "2026-12-09",
    storage_location: "Fridge-B1",
    receipt_at: "2026-10-29",
    status: "available",
  },
  {
    unit_id: "UNIT-048045",
    replenishment_ref: "SUP-NG-014597",
    category_id: 1,
    collection_at: "2026-10-30",
    expiry_at: "2026-12-10",
    storage_location: "Fridge-B1",
    receipt_at: "2026-10-30",
    status: "available",
  },
];

export function getDemoForecast(
  origin: string,
  bloodGroup: BloodGroup,
  bloodComponent: BloodComponent
): ForecastResponse {
  const base = bloodGroup === "O+" ? 7 : bloodGroup === "A+" ? 5 : 3;
  const offsets = [0, 1, -1, 0, 1, -1, 0];
  const daily_predictions = offsets.map((delta, idx) => {
    const dt = new Date(`${origin}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + idx + 1);
    return {
      date: dt.toISOString().slice(0, 10),
      horizon: idx + 1,
      predicted_units: Math.max(1, base + delta),
    };
  });

  return {
    origin,
    blood_group: bloodGroup,
    blood_component: bloodComponent,
    model_version: "seasonal-naive-v1 (demo)",
    generated_at: new Date().toISOString(),
    stale: false,
    data_source: "synthetic_demo",
    daily_predictions,
    total_next_7_days: daily_predictions.reduce((sum, p) => sum + p.predicted_units, 0),
  };
}

export function getDemoAlerts(asOf: string): AlertsResponse {
  return {
    as_of: asOf,
    low_stock: [
      {
        category_id: 2,
        blood_group: "O+",
        blood_component: "Platelets",
        available_units: 9,
        minimum_threshold: 12,
      },
      {
        category_id: 5,
        blood_group: "O-",
        blood_component: "Red blood cells",
        available_units: 7,
        minimum_threshold: 10,
      },
    ],
    projected_shortages: [
      {
        date: "2026-11-04",
        blood_group: "O+",
        blood_component: "Red blood cells",
        expected_deficit: 3,
        assumption: "Zero scheduled receipts; seasonal-naive-v1 demand forecast",
      },
      {
        date: "2026-11-05",
        blood_group: "O+",
        blood_component: "Platelets",
        expected_deficit: 4,
        assumption: "Zero scheduled receipts; seasonal-naive-v1 demand forecast",
      },
    ],
    expiry_alerts: [
      {
        unit_id: "UNIT-048041",
        blood_group: "O+",
        blood_component: "Red blood cells",
        expiry_at: "2026-11-02",
        days_remaining: 2,
        severity: "critical",
      },
      {
        unit_id: "UNIT-048042",
        blood_group: "O+",
        blood_component: "Red blood cells",
        expiry_at: "2026-11-04",
        days_remaining: 4,
        severity: "warning",
      },
      {
        unit_id: "UNIT-048043",
        blood_group: "O+",
        blood_component: "Red blood cells",
        expiry_at: "2026-11-06",
        days_remaining: 6,
        severity: "warning",
      },
    ],
  };
}

export const DEMO_WASTAGE: WastageReport = {
  total_waste: 1565,
  total_received: 48047,
  waste_rate_pct: 3.26,
  by_reason: [
    { reason: "Expired", count: 1274 },
    { reason: "Damage", count: 87 },
    { reason: "Storage issue", count: 82 },
    { reason: "Temperature excursion", count: 76 },
    { reason: "Other documented reason", count: 46 },
  ],
  by_component: [
    { blood_component: "Platelets", count: 1307 },
    { blood_component: "Red blood cells", count: 129 },
    { blood_component: "Whole blood", count: 74 },
    { blood_component: "Plasma", count: 55 },
  ],
  monthly_trend: [
    { month: "2026-05", count: 58 },
    { month: "2026-06", count: 51 },
    { month: "2026-07", count: 62 },
    { month: "2026-08", count: 47 },
    { month: "2026-09", count: 49 },
    { month: "2026-10", count: 44 },
  ],
};

export function getDemoRecommendations(asOf: string): RecommendationsResponse {
  return {
    as_of: asOf,
    model_version: "seasonal-naive-v1 (demo)",
    recommendations: [
      {
        category_id: 1,
        blood_group: "O+",
        blood_component: "Red blood cells",
        forecast_demand_7d: 49,
        current_eligible_stock: 25,
        expected_incoming_supply: 0,
        expected_losses: 5,
        safety_stock: 10,
        recommended_units: 39,
        lead_time_days: 1,
      },
      {
        category_id: 2,
        blood_group: "O+",
        blood_component: "Platelets",
        forecast_demand_7d: 28,
        current_eligible_stock: 9,
        expected_incoming_supply: 0,
        expected_losses: 3,
        safety_stock: 6,
        recommended_units: 28,
        lead_time_days: 1,
      },
      {
        category_id: 5,
        blood_group: "O-",
        blood_component: "Red blood cells",
        forecast_demand_7d: 14,
        current_eligible_stock: 7,
        expected_incoming_supply: 0,
        expected_losses: 1,
        safety_stock: 6,
        recommended_units: 14,
        lead_time_days: 1,
      },
    ],
  };
}

export const DEMO_AUDIT_EVENTS: AuditEvent[] = [
  {
    id: 103,
    actor: "dashboard_operator",
    action: "RECEIVE_BATCH",
    entity_type: "receipt_batches",
    entity_id: "SUP-NG-014597",
    details: { category: "O+ / Red blood cells", quantity: 12 },
    created_at: "2026-10-30T14:20:00Z",
  },
  {
    id: 102,
    actor: "dashboard_operator",
    action: "ISSUE_UNIT",
    entity_type: "blood_units",
    entity_id: "UNIT-048019",
    details: { issued_at: "2026-10-30" },
    created_at: "2026-10-30T11:05:00Z",
  },
  {
    id: 101,
    actor: "dashboard_operator",
    action: "DISPOSE_UNIT",
    entity_type: "blood_units",
    entity_id: "UNIT-047998",
    details: { reason: "Expired" },
    created_at: "2026-10-29T17:45:00Z",
  },
];
