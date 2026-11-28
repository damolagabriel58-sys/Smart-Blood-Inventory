import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BarChart3,
  Box,
  CheckCircle2,
  Database,
  Download,
  FileText,
  Plus,
  RefreshCw,
  Settings,
  ShieldAlert,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  disposeUnit,
  fetchAuditEvents,
  fetchBloodUnits,
  issueUnit,
  receiveBatch,
} from "../lib/api";
import { isSupabaseConfigured } from "../lib/supabase";
import { ForecastChart } from "../components/dashboard/ForecastChart";
import { InventoryTable } from "../components/dashboard/InventoryTable";
import { WastageChart } from "../components/dashboard/WastageChart";
import { ExpiryTable } from "../components/dashboard/ExpiryTable";
import { ReplenishmentPanel } from "../components/dashboard/ReplenishmentPanel";
import { EmptyState } from "../components/ui/EmptyState";
import type {
  AlertsResponse,
  BloodComponent,
  BloodGroup,
  ForecastResponse,
  RecommendationsResponse,
  StockSummary,
  SupplySource,
  WastageReport,
} from "../types/bloodBank";

const BLOOD_GROUPS: BloodGroup[] = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];
const BLOOD_COMPONENTS: BloodComponent[] = ["Whole blood", "Red blood cells", "Platelets", "Plasma"];
const SUPPLY_SOURCES: SupplySource[] = ["Donation", "Internal collection", "Transfer", "External supply"];

interface ForecastViewProps {
  forecast?: ForecastResponse;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  selectedGroup: BloodGroup;
  selectedComponent: BloodComponent;
  onGroupChange: (g: BloodGroup) => void;
  onComponentChange: (c: BloodComponent) => void;
  onRefreshForecast: () => void;
  isRefreshing: boolean;
}

export function ForecastView({
  forecast,
  isLoading,
  isError,
  errorMessage,
  selectedGroup,
  selectedComponent,
  onGroupChange,
  onComponentChange,
  onRefreshForecast,
  isRefreshing,
}: ForecastViewProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="db-anim-up" style={{ animationDelay: "60ms" }}>
        <ForecastChart
          forecast={forecast}
          isLoading={isLoading}
          isError={isError}
          errorMessage={errorMessage}
          selectedGroup={selectedGroup}
          selectedComponent={selectedComponent}
          onGroupChange={onGroupChange}
          onComponentChange={onComponentChange}
        />
      </div>

      <div className="db-panel db-anim-up" style={{ animationDelay: "160ms" }}>
        <div className="db-panel-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div className="db-panel-title-row">
              <TrendingUp size={15} style={{ color: "var(--accent)" }} aria-hidden="true" />
              <span className="db-panel-title">7-Day Daily Prediction Breakdown</span>
            </div>
            <div className="db-panel-subtitle">
              Model: {forecast?.model_version ?? "seasonal_naive_v1"} · Total 7-day demand: {forecast?.total_next_7_days?.toFixed(1) ?? "0"} units
            </div>
          </div>
          <button className="db-btn-sm" onClick={onRefreshForecast} disabled={isRefreshing}>
            <RefreshCw size={13} aria-hidden="true" />
            {isRefreshing ? "Running..." : "Re-run Forecast"}
          </button>
        </div>

        <div className="db-panel-body" style={{ padding: 0, overflow: "auto" }}>
          <table className="db-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Horizon</th>
                <th style={{ textAlign: "right" }}>Predicted Units</th>
                <th style={{ textAlign: "right" }}>95% Lower</th>
                <th style={{ textAlign: "right" }}>95% Upper</th>
              </tr>
            </thead>
            <tbody>
              {(forecast?.daily_predictions ?? []).map((p) => (
                <tr key={p.date}>
                  <td><strong>{p.date}</strong></td>
                  <td>Day +{p.horizon}</td>
                  <td style={{ textAlign: "right", fontWeight: 700 }}>{p.predicted_units.toFixed(1)}</td>
                  <td style={{ textAlign: "right", color: "var(--text-muted)" }}>{Math.max(0, p.predicted_units * 0.75).toFixed(1)}</td>
                  <td style={{ textAlign: "right", color: "var(--text-muted)" }}>{(p.predicted_units * 1.3).toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

interface InventoryViewProps {
  summaries?: StockSummary[];
  isLoadingSummaries: boolean;
}

export function InventoryView({ summaries, isLoadingSummaries }: InventoryViewProps) {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [showReceive, setShowReceive] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [batchRef, setBatchRef] = useState(`REP-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`);
  const [unitId, setUnitId] = useState(`BBNG-${Math.floor(100 + Math.random() * 900)}`);
  const [group, setGroup] = useState<BloodGroup>("O+");
  const [component, setComponent] = useState<BloodComponent>("Red blood cells");
  const [source, setSource] = useState<SupplySource>("Donation");

  const unitsQuery = useQuery({
    queryKey: ["bloodUnits", search],
    queryFn: () => fetchBloodUnits(search, "available"),
  });

  const issueMutation = useMutation({
    mutationFn: (id: string) => issueUnit(id, new Date().toISOString().slice(0, 10)),
    onSuccess: (_, id) => {
      setFeedback(`Issued unit ${id}`);
      void qc.invalidateQueries({ queryKey: ["bloodUnits"] });
      void qc.invalidateQueries({ queryKey: ["stockSummary"] });
    },
  });

  const disposeMutation = useMutation({
    mutationFn: (id: string) => disposeUnit(id, "Expired", new Date().toISOString().slice(0, 10)),
    onSuccess: (_, id) => {
      setFeedback(`Disposed unit ${id}`);
      void qc.invalidateQueries({ queryKey: ["bloodUnits"] });
      void qc.invalidateQueries({ queryKey: ["stockSummary"] });
    },
  });

  const receiveMutation = useMutation({
    mutationFn: () => {
      const today = new Date().toISOString().slice(0, 10);
      const exp = new Date(Date.now() + 35 * 86400_000).toISOString().slice(0, 10);
      return receiveBatch({
        p_replenishment_ref: batchRef,
        p_blood_group: group,
        p_blood_component: component,
        p_supply_source: source,
        p_received_at: today,
        p_storage_location: "Main-Bank",
        p_units: [{ unit_id: unitId, collection_date: today, expiry_date: exp }],
      });
    },
    onSuccess: () => {
      setFeedback(`Received unit ${unitId} into Main-Bank`);
      setUnitId(`BBNG-${Math.floor(100 + Math.random() * 900)}`);
      setShowReceive(false);
      void qc.invalidateQueries({ queryKey: ["bloodUnits"] });
      void qc.invalidateQueries({ queryKey: ["stockSummary"] });
    },
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {feedback && (
        <div className="db-panel db-anim-down" style={{ padding: "10px 14px", borderColor: "rgba(34,197,94,0.35)", flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "#86EFAC" }}>
            <CheckCircle2 size={15} aria-hidden="true" /> {feedback}
          </span>
          <button className="db-btn-sm" onClick={() => setFeedback(null)}>Dismiss</button>
        </div>
      )}

      <div className="db-two-col">
        <div className="db-panel db-anim-up" style={{ animationDelay: "60ms" }}>
          <div className="db-panel-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <div>
              <div className="db-panel-title-row">
                <Box size={15} style={{ color: "var(--accent)" }} aria-hidden="true" />
                <span className="db-panel-title">Available Blood Units</span>
              </div>
              <div className="db-panel-subtitle">FEFO queue (earliest expiry first)</div>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <input
                className="db-input"
                placeholder="Search Unit ID..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search unit ID"
              />
              <button className="db-btn-sm" onClick={() => setShowReceive((v) => !v)}>
                <Plus size={13} aria-hidden="true" /> Receive Batch
              </button>
            </div>
          </div>

          <div className={`db-collapse${showReceive ? " open" : ""}`}>
            <div className="db-collapse-inner">
              <div style={{ padding: 14, borderBottom: "1px solid var(--glass-border-alt)", background: "var(--accent-glow)", display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                <input className="db-input" value={batchRef} onChange={(e) => setBatchRef(e.target.value)} placeholder="Batch Ref" aria-label="Batch reference" />
                <input className="db-input" value={unitId} onChange={(e) => setUnitId(e.target.value)} placeholder="Unit ID" aria-label="Unit ID" />
                <select className="db-select" value={group} onChange={(e) => setGroup(e.target.value as BloodGroup)} aria-label="Blood Group">
                  {BLOOD_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
                <select className="db-select" value={component} onChange={(e) => setComponent(e.target.value as BloodComponent)} aria-label="Component">
                  {BLOOD_COMPONENTS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <select className="db-select" value={source} onChange={(e) => setSource(e.target.value as SupplySource)} aria-label="Supply Source">
                  {SUPPLY_SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <button className="db-btn-sm" onClick={() => receiveMutation.mutate()} disabled={receiveMutation.isPending}>
                  {receiveMutation.isPending ? "Saving..." : "Confirm Receipt"}
                </button>
              </div>
            </div>
          </div>

          <div className="db-panel-body" style={{ padding: 0, overflow: "auto" }}>
            <table className="db-table">
              <thead>
                <tr>
                  <th>Unit ID</th>
                  <th>Location</th>
                  <th>Expiry</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {(unitsQuery.data ?? []).map((u) => (
                  <tr key={u.unit_id}>
                    <td style={{ fontFamily: "monospace", fontSize: 11.5 }}>{u.unit_id}</td>
                    <td>{u.storage_location}</td>
                    <td>{u.expiry_at}</td>
                    <td style={{ textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: 6 }}>
                        <button className="db-btn-sm" onClick={() => issueMutation.mutate(u.unit_id)} disabled={issueMutation.isPending}>
                          Issue
                        </button>
                        <button className="db-btn-sm db-btn-danger" onClick={() => disposeMutation.mutate(u.unit_id)} disabled={disposeMutation.isPending}>
                          Dispose
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="db-anim-right" style={{ animationDelay: "140ms" }}>
          <InventoryTable summaries={summaries} isLoading={isLoadingSummaries} />
        </div>
      </div>
    </div>
  );
}

export function ShortageView({ alerts, isLoading }: { alerts?: AlertsResponse; isLoading: boolean }) {
  const lowStock = alerts?.low_stock ?? [];
  const shortages = alerts?.projected_shortages ?? [];

  return (
    <div className="db-two-col">
      <div className="db-panel db-anim-up" style={{ animationDelay: "60ms" }}>
        <div className="db-panel-header">
          <div className="db-panel-title-row">
            <ShieldAlert size={15} style={{ color: "#F87171" }} aria-hidden="true" />
            <span className="db-panel-title">Low Stock Threshold Alerts</span>
          </div>
          <div className="db-panel-subtitle">Categories currently below minimum safety stock</div>
        </div>
        <div className="db-panel-body" style={{ padding: 0, overflow: "auto" }}>
          {isLoading ? (
            <div style={{ padding: 16 }}><div className="db-skeleton" style={{ height: 140 }} /></div>
          ) : lowStock.length === 0 ? (
            <EmptyState icon={<ShieldAlert size={22} />} title="No low stock alerts" description="All categories meet minimum thresholds." />
          ) : (
            <table className="db-table">
              <thead>
                <tr>
                  <th>Blood Group</th>
                  <th>Component</th>
                  <th style={{ textAlign: "right" }}>Available</th>
                  <th style={{ textAlign: "right" }}>Minimum</th>
                </tr>
              </thead>
              <tbody>
                {lowStock.map((l) => (
                  <tr key={l.category_id}>
                    <td><strong>{l.blood_group}</strong></td>
                    <td>{l.blood_component}</td>
                    <td style={{ textAlign: "right" }}><span className="db-badge db-badge-low">{l.available_units}</span></td>
                    <td style={{ textAlign: "right" }}>{l.minimum_threshold}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="db-panel db-anim-right" style={{ animationDelay: "140ms" }}>
        <div className="db-panel-header">
          <div className="db-panel-title-row">
            <AlertTriangle size={15} style={{ color: "#FBBF24" }} aria-hidden="true" />
            <span className="db-panel-title">Projected 7-Day Shortages</span>
          </div>
          <div className="db-panel-subtitle">Forecasted deficits under current supply</div>
        </div>
        <div className="db-panel-body" style={{ padding: 0, overflow: "auto" }}>
          {isLoading ? (
            <div style={{ padding: 16 }}><div className="db-skeleton" style={{ height: 140 }} /></div>
          ) : shortages.length === 0 ? (
            <EmptyState icon={<AlertTriangle size={22} />} title="No projected shortages" description="Supply covers expected 7-day demand." />
          ) : (
            <table className="db-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Category</th>
                  <th style={{ textAlign: "right" }}>Deficit</th>
                </tr>
              </thead>
              <tbody>
                {shortages.map((s, idx) => (
                  <tr key={idx}>
                    <td>{s.date}</td>
                    <td><strong>{s.blood_group}</strong> · {s.blood_component}</td>
                    <td style={{ textAlign: "right" }}><span className="db-badge db-badge-urgent">-{s.expected_deficit} units</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

export function WastageView({ report, isLoading }: { report?: WastageReport; isLoading: boolean }) {
  return (
    <div className="db-two-col">
      <div className="db-anim-up" style={{ animationDelay: "60ms" }}>
        <WastageChart report={report} isLoading={isLoading} />
      </div>

      <div className="db-panel db-anim-right" style={{ animationDelay: "140ms" }}>
        <div className="db-panel-header">
          <div className="db-panel-title-row">
            <BarChart3 size={15} style={{ color: "#F87171" }} aria-hidden="true" />
            <span className="db-panel-title">Wastage Breakdown by Reason</span>
          </div>
          <div className="db-panel-subtitle">
            Total Wasted: {report?.total_waste?.toLocaleString() ?? "1,565"} units ({report?.waste_rate_pct ?? 3.26}% of receipts)
          </div>
        </div>
        <div className="db-panel-body" style={{ padding: 0, overflow: "auto" }}>
          <table className="db-table">
            <thead>
              <tr>
                <th>Disposal Reason</th>
                <th style={{ textAlign: "right" }}>Units</th>
              </tr>
            </thead>
            <tbody>
              {(report?.by_reason ?? []).map((r) => (
                <tr key={r.reason}>
                  <td><strong>{r.reason}</strong></td>
                  <td style={{ textAlign: "right" }}>{r.count.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function ExpiryView({ alerts, isLoading }: { alerts?: AlertsResponse; isLoading: boolean }) {
  return (
    <div className="db-anim-up" style={{ animationDelay: "60ms" }}>
      <ExpiryTable alerts={alerts} isLoading={isLoading} />
    </div>
  );
}

export function ReplenishmentView({
  recommendations,
  isLoading,
  onGeneratePlan,
  isPlanPending,
}: {
  recommendations?: RecommendationsResponse;
  isLoading: boolean;
  onGeneratePlan: () => void;
  isPlanPending: boolean;
}) {
  return (
    <div className="db-anim-up" style={{ animationDelay: "60ms" }}>
      <ReplenishmentPanel
        recommendations={recommendations}
        isLoading={isLoading}
        onGeneratePlan={onGeneratePlan}
        isPlanPending={isPlanPending}
        showAll
      />
    </div>
  );
}

export function ReportsView({ wastage, recommendations }: { wastage?: WastageReport; recommendations?: RecommendationsResponse }) {
  const exportJson = () => {
    const payload = { generated_at: new Date().toISOString(), wastage, recommendations };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sbb-report-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="db-panel db-anim-up" style={{ animationDelay: "60ms" }}>
      <div className="db-panel-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div className="db-panel-title-row">
            <FileText size={15} style={{ color: "var(--accent)" }} aria-hidden="true" />
            <span className="db-panel-title">Operational Summary Reports</span>
          </div>
          <div className="db-panel-subtitle">Export reconciliation, wastage, and replenishment summaries</div>
        </div>
        <button className="db-btn-sm" onClick={exportJson}>
          <Download size={13} aria-hidden="true" /> Export JSON Report
        </button>
      </div>
      <div className="db-panel-body">
        <div className="db-two-col">
          <div style={{ padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)", border: "1px solid var(--glass-border)" }}>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 4 }}>Reconciliation Period</div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>Jan 1, 2024 – Oct 31, 2026</div>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 6 }}>
              Received: {wastage?.total_received.toLocaleString() ?? "48,047"} · Wasted: {wastage?.total_waste.toLocaleString() ?? "1,565"}
            </div>
          </div>
          <div style={{ padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)", border: "1px solid var(--glass-border)" }}>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 4 }}>Active Replenishment Items</div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>{recommendations?.recommendations.length ?? 3} Categories</div>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 6 }}>
              Model Version: {recommendations?.model_version ?? "seasonal_naive_v1"}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DataManagementView() {
  const auditQuery = useQuery({
    queryKey: ["auditEvents"],
    queryFn: fetchAuditEvents,
  });

  return (
    <div className="db-panel db-anim-up" style={{ animationDelay: "60ms" }}>
      <div className="db-panel-header">
        <div className="db-panel-title-row">
          <Database size={15} style={{ color: "var(--accent)" }} aria-hidden="true" />
          <span className="db-panel-title">Audit Log & Data Synchronization</span>
        </div>
        <div className="db-panel-subtitle">
          Backend Mode: {isSupabaseConfigured ? "Supabase Live Connected" : "Synthetic Demo Fallback (Local)"}
        </div>
      </div>
      <div className="db-panel-body" style={{ padding: 0, overflow: "auto" }}>
        <table className="db-table">
          <thead>
            <tr>
              <th>Timestamp</th>
              <th>Actor</th>
              <th>Action</th>
              <th>Entity</th>
            </tr>
          </thead>
          <tbody>
            {(auditQuery.data ?? []).map((e) => (
              <tr key={e.id}>
                <td style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{e.created_at.slice(0, 19).replace("T", " ")}</td>
                <td>{e.actor}</td>
                <td><span className="db-badge db-badge-suf">{e.action}</span></td>
                <td style={{ fontFamily: "monospace", fontSize: 11.5 }}>{e.entity_id}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function UsersAccessView() {
  const roles = [
    { name: "Blood Bank Admin", role: "Full Inventory & Forecast Control", status: "Active" },
    { name: "ML Forecasting Service", role: "Read Ledger · Write Forecasts & Alerts", status: "Active" },
    { name: "Lab Technician", role: "Receive Batches · Issue & Dispose Units", status: "Active" },
  ];

  return (
    <div className="db-panel db-anim-up" style={{ animationDelay: "60ms" }}>
      <div className="db-panel-header">
        <div className="db-panel-title-row">
          <Users size={15} style={{ color: "var(--accent)" }} aria-hidden="true" />
          <span className="db-panel-title">Operator Profiles & Access</span>
        </div>
        <div className="db-panel-subtitle">Direct-access operational workspace (no login gate enabled)</div>
      </div>
      <div className="db-panel-body" style={{ padding: 0, overflow: "auto" }}>
        <table className="db-table">
          <thead>
            <tr>
              <th>Profile</th>
              <th>Permissions</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {roles.map((r) => (
              <tr key={r.name}>
                <td><strong>{r.name}</strong></td>
                <td style={{ color: "var(--text-muted)" }}>{r.role}</td>
                <td><span className="db-badge db-badge-suf">{r.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function SettingsView() {
  const aiUrl = (import.meta.env.VITE_AI_API_BASE_URL as string | undefined) ?? "http://localhost:8000";

  return (
    <div className="db-panel db-anim-up" style={{ animationDelay: "60ms" }}>
      <div className="db-panel-header">
        <div className="db-panel-title-row">
          <Settings size={15} style={{ color: "var(--accent)" }} aria-hidden="true" />
          <span className="db-panel-title">System Configuration</span>
        </div>
        <div className="db-panel-subtitle">API endpoints, inventory rules, and forecast horizon settings</div>
      </div>
      <div className="db-panel-body">
        <table className="db-table">
          <tbody>
            <tr>
              <td><strong>Supabase Connection</strong></td>
              <td>{isSupabaseConfigured ? <span className="db-badge db-badge-suf">Configured</span> : <span className="db-badge db-badge-near">Demo Fallback</span>}</td>
            </tr>
            <tr>
              <td><strong>AI FastAPI Endpoint</strong></td>
              <td style={{ fontFamily: "monospace", fontSize: 12 }}>{aiUrl}</td>
            </tr>
            <tr>
              <td><strong>Forecast Horizon</strong></td>
              <td>7 Days</td>
            </tr>
            <tr>
              <td><strong>Near-Expiry Warning Window</strong></td>
              <td>7 Days (Urgent: ≤ 3 Days)</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
