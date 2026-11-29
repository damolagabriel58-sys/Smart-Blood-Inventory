import { isSupabaseConfigured, supabase } from "./supabase";
import {
  DEMO_AUDIT_EVENTS,
  DEMO_SUMMARIES,
  DEMO_UNITS,
  DEMO_WASTAGE,
  getDemoAlerts,
  getDemoForecast,
  getDemoRecommendations,
} from "./mockData";
import type {
  AlertsResponse,
  AuditEvent,
  AutomationConfigUpdate,
  AutomationRunSummary,
  AutomationStatusResponse,
  BloodComponent,
  BloodGroup,
  BloodUnit,
  DisposalReason,
  ForecastComparisonResponse,
  ForecastResponse,
  KpiSummaryResponse,
  PolicySimulationResponse,
  ReceiveBatchPayload,
  RecommendationsResponse,
  StockSummary,
  WastageReport,
} from "../types/bloodBank";

const AI_API_BASE = (
  (import.meta.env.VITE_AI_API_BASE_URL as string | undefined) ?? "http://localhost:8000"
).replace(/\/+$/, "");

let demoUnitsStore: BloodUnit[] = [...DEMO_UNITS];
let demoAuditStore: AuditEvent[] = [...DEMO_AUDIT_EVENTS];

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`API error ${res.status}: ${body || res.statusText}`);
  }
  return (await res.json()) as T;
}

export async function fetchStockSummary(
  bloodGroup?: BloodGroup,
  bloodComponent?: BloodComponent
): Promise<StockSummary[]> {
  if (!isSupabaseConfigured || !supabase) {
    const match = DEMO_SUMMARIES.filter(
      (s) =>
        (!bloodGroup || s.blood_group === bloodGroup) &&
        (!bloodComponent || s.blood_component === bloodComponent)
    );
    if (match.length > 0) return match;
    return [
      {
        category_id: 99,
        blood_group: bloodGroup ?? "O+",
        blood_component: bloodComponent ?? "Red blood cells",
        available_units: 14,
        near_expiry_7d: 2,
        expired_in_stock: 0,
        minimum_threshold: 10,
        safety_stock: 6,
        near_expiry_days: 7,
        lead_time_days: 1,
        is_low_stock: false,
      },
    ];
  }

  let query = supabase.from("v_current_stock_summary").select("*");
  if (bloodGroup) query = query.eq("blood_group", bloodGroup);
  if (bloodComponent) query = query.eq("blood_component", bloodComponent);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as StockSummary[];
}

export async function fetchBloodUnits(search: string, status = "available"): Promise<BloodUnit[]> {
  if (!isSupabaseConfigured || !supabase) {
    const term = search.trim().toLowerCase();
    return demoUnitsStore.filter(
      (u) => u.status === status && (!term || u.unit_id.toLowerCase().includes(term))
    );
  }

  let query = supabase
    .from("blood_units")
    .select("*")
    .eq("status", status)
    .order("expiry_at", { ascending: true })
    .limit(50);

  if (search.trim()) {
    query = query.ilike("unit_id", `%${search.trim()}%`);
  }
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as BloodUnit[];
}

export async function receiveBatch(payload: ReceiveBatchPayload): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    const newUnits: BloodUnit[] = payload.p_units.map((u) => ({
      unit_id: u.unit_id,
      replenishment_ref: payload.p_replenishment_ref,
      category_id: 1,
      collection_at: u.collection_date,
      expiry_at: u.expiry_date,
      storage_location: payload.p_storage_location || "Main-Bank",
      receipt_at: payload.p_received_at,
      status: "available",
    }));
    demoUnitsStore = [...newUnits, ...demoUnitsStore];
    demoAuditStore = [
      {
        id: Date.now(),
        actor: "dashboard_operator",
        action: "RECEIVE_BATCH",
        entity_type: "receipt_batches",
        entity_id: payload.p_replenishment_ref,
        details: { quantity: payload.p_units.length, source: payload.p_supply_source },
        created_at: new Date().toISOString(),
      },
      ...demoAuditStore,
    ];
    return;
  }

  const { error } = await supabase.rpc("receive_batch", payload);
  if (error) throw new Error(error.message);
}

export async function issueUnit(unitId: string, issuedAt: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    demoUnitsStore = demoUnitsStore.map((u) =>
      u.unit_id === unitId ? { ...u, status: "issued" } : u
    );
    demoAuditStore = [
      {
        id: Date.now(),
        actor: "dashboard_operator",
        action: "ISSUE_UNIT",
        entity_type: "blood_units",
        entity_id: unitId,
        details: { issued_at: issuedAt },
        created_at: new Date().toISOString(),
      },
      ...demoAuditStore,
    ];
    return;
  }

  const { error } = await supabase.rpc("issue_unit", {
    p_unit_id: unitId,
    p_issued_at: issuedAt,
  });
  if (error) throw new Error(error.message);
}

export async function disposeUnit(
  unitId: string,
  reason: DisposalReason,
  disposedAt: string
): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    const nextStatus = reason === "Expired" ? "expired" : "discarded";
    demoUnitsStore = demoUnitsStore.map((u) =>
      u.unit_id === unitId ? { ...u, status: nextStatus } : u
    );
    demoAuditStore = [
      {
        id: Date.now(),
        actor: "dashboard_operator",
        action: "DISPOSE_UNIT",
        entity_type: "blood_units",
        entity_id: unitId,
        details: { reason, disposed_at: disposedAt },
        created_at: new Date().toISOString(),
      },
      ...demoAuditStore,
    ];
    return;
  }

  const { error } = await supabase.rpc("dispose_unit", {
    p_unit_id: unitId,
    p_reason: reason,
    p_disposed_at: disposedAt,
  });
  if (error) throw new Error(error.message);
}

export async function fetchWastageReport(
  startDate: string,
  endDate: string,
  component?: BloodComponent
): Promise<WastageReport> {
  if (!isSupabaseConfigured || !supabase) {
    return DEMO_WASTAGE;
  }

  const { data, error } = await supabase.rpc("get_wastage_report", {
    p_start_date: startDate,
    p_end_date: endDate,
    p_blood_component: component ?? null,
  });
  if (error) throw new Error(error.message);
  return data as WastageReport;
}

export async function fetchAuditEvents(): Promise<AuditEvent[]> {
  if (!isSupabaseConfigured || !supabase) {
    return demoAuditStore;
  }

  const { data, error } = await supabase
    .from("audit_events")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []) as AuditEvent[];
}

export async function fetchForecast(
  origin: string,
  bloodGroup: BloodGroup,
  bloodComponent: BloodComponent,
  model = "gradient_boosting"
): Promise<ForecastResponse> {
  try {
    const params = new URLSearchParams({
      origin,
      blood_group: bloodGroup,
      blood_component: bloodComponent,
      model,
    });
    return await fetchJson<ForecastResponse>(`${AI_API_BASE}/forecasts?${params.toString()}`);
  } catch (err) {
    if (!isSupabaseConfigured) {
      return getDemoForecast(origin, bloodGroup, bloodComponent);
    }
    throw err;
  }
}

export async function triggerForecastRun(
  origin: string,
  model = "gradient_boosting"
): Promise<void> {
  await fetchJson(`${AI_API_BASE}/forecast-runs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ origin, model }),
  });
}

export async function fetchKpis(
  asOf: string,
  startDate = "2024-01-01"
): Promise<KpiSummaryResponse> {
  const params = new URLSearchParams({ as_of: asOf, start_date: startDate });
  return await fetchJson<KpiSummaryResponse>(`${AI_API_BASE}/kpis?${params.toString()}`);
}

export async function fetchForecastComparison(
  origin: string,
  bloodGroup: BloodGroup,
  bloodComponent: BloodComponent
): Promise<ForecastComparisonResponse> {
  const params = new URLSearchParams({
    origin,
    blood_group: bloodGroup,
    blood_component: bloodComponent,
  });
  return await fetchJson<ForecastComparisonResponse>(`${AI_API_BASE}/forecasts/compare?${params.toString()}`);
}

export async function fetchAutomationStatus(): Promise<AutomationStatusResponse> {
  return await fetchJson<AutomationStatusResponse>(`${AI_API_BASE}/automation/status`);
}

export async function updateAutomationConfig(
  payload: AutomationConfigUpdate
): Promise<AutomationStatusResponse> {
  return await fetchJson<AutomationStatusResponse>(`${AI_API_BASE}/automation/config`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function triggerAutomationRun(): Promise<AutomationRunSummary> {
  return await fetchJson<AutomationRunSummary>(`${AI_API_BASE}/automation/run`, {
    method: "POST",
  });
}

export async function fetchAlerts(
  asOf: string,
  bloodGroup?: BloodGroup,
  bloodComponent?: BloodComponent
): Promise<AlertsResponse> {
  try {
    const params = new URLSearchParams({ as_of: asOf });
    if (bloodGroup) params.set("blood_group", bloodGroup);
    if (bloodComponent) params.set("blood_component", bloodComponent);
    return await fetchJson<AlertsResponse>(`${AI_API_BASE}/alerts?${params.toString()}`);
  } catch (err) {
    if (!isSupabaseConfigured) {
      return getDemoAlerts(asOf);
    }
    throw err;
  }
}

export async function fetchRecommendations(
  asOf: string,
  bloodGroup?: BloodGroup,
  bloodComponent?: BloodComponent,
  model = "gradient_boosting"
): Promise<RecommendationsResponse> {
  try {
    const params = new URLSearchParams({ as_of: asOf, model });
    if (bloodGroup) params.set("blood_group", bloodGroup);
    if (bloodComponent) params.set("blood_component", bloodComponent);
    return await fetchJson<RecommendationsResponse>(
      `${AI_API_BASE}/recommendations?${params.toString()}`
    );
  } catch (err) {
    if (!isSupabaseConfigured) {
      return getDemoRecommendations(asOf);
    }
    throw err;
  }
}

export async function fetchPolicySimulation(paramsObj: {
  asOf: string;
  bloodGroup: BloodGroup;
  bloodComponent: BloodComponent;
  model: string;
  days: number;
  leadTimeDays: number;
  safetyStock: number;
}): Promise<PolicySimulationResponse> {
  const params = new URLSearchParams({
    as_of: paramsObj.asOf,
    blood_group: paramsObj.bloodGroup,
    blood_component: paramsObj.bloodComponent,
    model: paramsObj.model,
    days: String(paramsObj.days),
    lead_time_days: String(paramsObj.leadTimeDays),
    safety_stock: String(paramsObj.safetyStock),
  });
  return await fetchJson<PolicySimulationResponse>(
    `${AI_API_BASE}/simulation/policy-comparison?${params.toString()}`
  );
}
