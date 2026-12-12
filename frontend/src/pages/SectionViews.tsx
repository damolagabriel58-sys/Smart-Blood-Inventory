import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BarChart3,
  Bot,
  Box,
  CheckCircle2,
  Database,
  Download,
  FileText,
  GitCompareArrows,
  Play,
  Plus,
  RefreshCw,
  Settings,
  ShieldAlert,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  disposeUnit,
  fetchAuditEvents,
  fetchAutomationStatus,
  fetchBloodUnits,
  fetchPolicySimulation,
  issueUnit,
  receiveBatch,
  triggerAutomationRun,
  updateAutomationConfig,
} from "../lib/api";
import { isSupabaseConfigured } from "../lib/supabase";
import { ForecastChart } from "../components/dashboard/ForecastChart";
import { InventoryTable } from "../components/dashboard/InventoryTable";
import { WastageChart } from "../components/dashboard/WastageChart";
import { ExpiryTable } from "../components/dashboard/ExpiryTable";
import { ReplenishmentPanel } from "../components/dashboard/ReplenishmentPanel";
import { EmptyState } from "../components/ui/EmptyState";
import { InfoTooltip } from "../components/ui/InfoTooltip";
import { ProgressButton } from "../components/ui/ProgressButton";
import type {
  AlertsResponse,
  AutomationConfigUpdate,
  BloodComponent,
  BloodGroup,
  DisposalReason,
  ForecastComparisonResponse,
  ForecastResponse,
  RecommendationsResponse,
  StockSummary,
  SupplySource,
  WastageReport,
} from "../types/bloodBank";

const BLOOD_GROUPS: BloodGroup[] = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];
const BLOOD_COMPONENTS: BloodComponent[] = ["Whole blood", "Red blood cells", "Platelets", "Plasma"];
const SUPPLY_SOURCES: SupplySource[] = ["Donation", "Internal collection", "Transfer", "External supply"];
const DISPOSAL_REASONS: DisposalReason[] = [
  "Expired",
  "Damage",
  "Storage issue",
  "Temperature excursion",
  "Other documented reason",
];

interface ForecastViewProps {
  forecast?: ForecastResponse;
  comparison?: ForecastComparisonResponse;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  selectedGroup: BloodGroup;
  selectedComponent: BloodComponent;
  selectedModel: string;
  compareAll: boolean;
  onToggleCompare: () => void;
  onGroupChange: (g: BloodGroup) => void;
  onComponentChange: (c: BloodComponent) => void;
  onModelChange: (m: string) => void;
  onRefreshForecast: () => void;
  onRetryForecast: () => void;
  isRefreshing: boolean;
}

export function ForecastView({
  forecast,
  comparison,
  isLoading,
  isError,
  errorMessage,
  selectedGroup,
  selectedComponent,
  selectedModel,
  compareAll,
  onToggleCompare,
  onGroupChange,
  onComponentChange,
  onModelChange,
  onRefreshForecast,
  onRetryForecast,
  isRefreshing,
}: ForecastViewProps) {
  const models = comparison?.models ?? [];
  const dates = models[0]?.daily_predictions.map((p) => p.date) ?? [];
  const byModel = new Map(
    models.map((m) => [m.model_key, new Map(m.daily_predictions.map((p) => [p.date, p.predicted_units]))])
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="db-anim-up" style={{ animationDelay: "60ms" }}>
        <ForecastChart
          forecast={forecast}
          comparison={comparison}
          isLoading={isLoading}
          isError={isError}
          errorMessage={errorMessage}
          selectedGroup={selectedGroup}
          selectedComponent={selectedComponent}
          selectedModel={selectedModel}
          compareAll={compareAll}
          onToggleCompare={onToggleCompare}
          onGroupChange={onGroupChange}
          onComponentChange={onComponentChange}
          onModelChange={onModelChange}
          onRetry={onRetryForecast}
        />
      </div>

      {/* Model Provenance & Validation Accuracy Scorecard */}
      <div className="db-panel db-anim-up" style={{ animationDelay: "120ms" }}>
        <div className="db-panel-header">
          <div className="db-panel-title-row">
            <CheckCircle2 size={15} style={{ color: "var(--accent)" }} aria-hidden="true" />
            <span className="db-panel-title">Model Provenance & V3 Validation Accuracy</span>
            <InfoTooltip
              label="Model provenance"
              text="Verifies that live forecasts come from the 3 exported V3 .joblib model artifacts and shows their held-out V3 validation metrics (MAE, RMSE, WAPE%, R2)."
            />
          </div>
          <div className="db-panel-subtitle">
            Live bundle metadata and validation metrics for {selectedGroup} · {selectedComponent}
          </div>
        </div>

        <div className="db-panel-body" style={{ padding: 0, overflow: "auto" }}>
          {models.length === 0 ? (
            <EmptyState
              icon={<TrendingUp size={22} />}
              title="Model comparison loading or unavailable"
              description="Ensure the AI FastAPI service is running to inspect all 3 model artifacts."
              action={{ label: "Retry", onClick: onRetryForecast }}
            />
          ) : (
            <table className="db-table">
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Dataset</th>
                  <th>Artifact Bundle</th>
                  <th>Cutoff</th>
                  <th style={{ textAlign: "right" }} title="Mean Absolute Error on validation split (lower is better)">MAE</th>
                  <th style={{ textAlign: "right" }} title="Root Mean Squared Error on validation split (lower is better)">RMSE</th>
                  <th style={{ textAlign: "right" }} title="Weighted Absolute Percentage Error (lower is better)">WAPE</th>
                  <th style={{ textAlign: "right" }} title="Coefficient of determination R-squared (higher is better)">R²</th>
                  <th style={{ textAlign: "right" }} title="Sum of predicted demand over days +1 to +7">7d Forecast</th>
                </tr>
              </thead>
              <tbody>
                {models.map((m) => (
                  <tr key={m.model_key}>
                    <td>
                      <strong>{m.label}</strong>
                      {m.model_key === selectedModel && (
                        <span className="db-badge db-badge-suf" style={{ marginLeft: 6 }}>Selected</span>
                      )}
                    </td>
                    <td><span className="db-badge db-badge-normal">{m.dataset}</span></td>
                    <td style={{ fontFamily: "monospace", fontSize: 11 }}>{m.artifact_file}</td>
                    <td>{m.cutoff}</td>
                    <td style={{ textAlign: "right" }}>{m.mae !== null ? m.mae.toFixed(3) : "—"}</td>
                    <td style={{ textAlign: "right" }}>{m.rmse !== null ? m.rmse.toFixed(3) : "—"}</td>
                    <td style={{ textAlign: "right" }}>{m.wape_pct !== null ? `${m.wape_pct.toFixed(2)}%` : "—"}</td>
                    <td style={{ textAlign: "right" }}>{m.r2 !== null ? m.r2.toFixed(3) : "—"}</td>
                    <td style={{ textAlign: "right", fontWeight: 700 }}>{m.total_next_7_days.toFixed(1)} units</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Day-by-Day 3-Model Comparison Table */}
      <div className="db-panel db-anim-up" style={{ animationDelay: "180ms" }}>
        <div className="db-panel-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div className="db-panel-title-row">
              <TrendingUp size={15} style={{ color: "var(--accent)" }} aria-hidden="true" />
              <span className="db-panel-title">7-Day Multi-Model Forecast Comparison</span>
              <InfoTooltip
                label="Side-by-side comparison"
                text="Compares daily unit predictions across all 3 trained models plus the 3-model ensemble mean for the selected blood group and component."
              />
            </div>
            <div className="db-panel-subtitle">
              Active Model: {forecast?.model_version ?? "Loading..."} · Total 7-day demand: {forecast?.total_next_7_days?.toFixed(1) ?? "0.0"} units
            </div>
          </div>
          <ProgressButton
            className="db-btn-sm"
            loading={isRefreshing}
            loadingLabel="Running"
            onClick={onRefreshForecast}
            title="Persist a fresh 32-category forecast run into Supabase"
          >
            <RefreshCw size={13} className={isRefreshing ? "db-spin" : ""} aria-hidden="true" />
            Re-run & Save Forecast
          </ProgressButton>
        </div>

        <div className="db-panel-body" style={{ padding: 0, overflow: "auto" }}>
          {isLoading ? (
            <div style={{ padding: 16 }}><div className="db-skeleton" style={{ height: 150 }} /></div>
          ) : isError ? (
            <EmptyState
              icon={<AlertTriangle size={22} />}
              title="Unable to load forecast table"
              description={errorMessage ?? "Could not reach the forecasting service."}
              variant="error"
              action={{ label: "Retry", onClick: onRetryForecast }}
            />
          ) : dates.length === 0 ? (
            <EmptyState
              icon={<TrendingUp size={22} />}
              title="No daily predictions available"
              description="Run a forecast refresh to generate 7-day predictions."
            />
          ) : (
            <table className="db-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th style={{ textAlign: "right" }}>Gradient Boosting</th>
                  <th style={{ textAlign: "right" }}>SARIMAX</th>
                  <th style={{ textAlign: "right" }}>Random Forest</th>
                  <th style={{ textAlign: "right" }} title="Average across the 3 trained models">Ensemble Mean</th>
                </tr>
              </thead>
              <tbody>
                {dates.map((d) => {
                  const gb = byModel.get("gradient_boosting")?.get(d) ?? 0;
                  const sx = byModel.get("sarimax")?.get(d) ?? 0;
                  const rf = byModel.get("random_forest")?.get(d) ?? 0;
                  const mean = (gb + sx + rf) / 3;
                  return (
                    <tr key={d}>
                      <td><strong>{d}</strong></td>
                      <td style={{ textAlign: "right" }}>{gb.toFixed(1)}</td>
                      <td style={{ textAlign: "right" }}>{sx.toFixed(1)}</td>
                      <td style={{ textAlign: "right" }}>{rf.toFixed(1)}</td>
                      <td style={{ textAlign: "right", fontWeight: 700 }}>{mean.toFixed(1)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

interface InventoryViewProps {
  summaries?: StockSummary[];
  isLoadingSummaries: boolean;
  isErrorSummaries?: boolean;
  onRetrySummaries?: () => void;
}

export function InventoryView({ summaries, isLoadingSummaries, isErrorSummaries, onRetrySummaries }: InventoryViewProps) {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [showReceive, setShowReceive] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [batchRef, setBatchRef] = useState(`REP-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`);
  const [unitId, setUnitId] = useState(`BBNG-${Math.floor(100 + Math.random() * 900)}`);
  const [batchQty, setBatchQty] = useState<number>(1);
  const [group, setGroup] = useState<BloodGroup>("O+");
  const [component, setComponent] = useState<BloodComponent>("Red blood cells");
  const [source, setSource] = useState<SupplySource>("Donation");
  const [pendingDisposeId, setPendingDisposeId] = useState<string | null>(null);
  const [disposalReason, setDisposalReason] = useState<DisposalReason>("Expired");

  const unitsQuery = useQuery({
    queryKey: ["bloodUnits", search],
    queryFn: () => fetchBloodUnits(search, "available"),
  });

  const issueMutation = useMutation({
    mutationFn: (id: string) => issueUnit(id, new Date().toISOString().slice(0, 10)),
    onSuccess: (_, id) => {
      setFeedback({ kind: "ok", text: `Issued unit ${id}` });
      void qc.invalidateQueries({ queryKey: ["bloodUnits"] });
      void qc.invalidateQueries({ queryKey: ["stockSummary"] });
    },
    onError: (err) => {
      setFeedback({ kind: "err", text: err instanceof Error ? err.message : "Failed to issue unit" });
    },
  });

  const disposeMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: DisposalReason }) =>
      disposeUnit(id, reason, new Date().toISOString().slice(0, 10)),
    onSuccess: (_, vars) => {
      setFeedback({ kind: "ok", text: `Disposed unit ${vars.id} (${vars.reason})` });
      setPendingDisposeId(null);
      void qc.invalidateQueries({ queryKey: ["bloodUnits"] });
      void qc.invalidateQueries({ queryKey: ["stockSummary"] });
      void qc.invalidateQueries({ queryKey: ["wastage"] });
    },
    onError: (err) => {
      setFeedback({ kind: "err", text: err instanceof Error ? err.message : "Failed to dispose unit" });
    },
  });

  const receiveMutation = useMutation({
    mutationFn: () => {
      const today = new Date().toISOString().slice(0, 10);
      const exp = new Date(Date.now() + 35 * 86400_000).toISOString().slice(0, 10);
      const count = Math.max(1, Math.min(20, batchQty));
      const unitsPayload = Array.from({ length: count }, (_, idx) => ({
        unit_id: count === 1 ? unitId : `${unitId}-${idx + 1}`,
        collection_date: today,
        expiry_date: exp,
      }));
      return receiveBatch({
        p_replenishment_ref: batchRef,
        p_blood_group: group,
        p_blood_component: component,
        p_supply_source: source,
        p_received_at: today,
        p_storage_location: "Main-Bank",
        p_units: unitsPayload,
      });
    },
    onSuccess: () => {
      const count = Math.max(1, Math.min(20, batchQty));
      setFeedback({ kind: "ok", text: `Received ${count} unit(s) into Main-Bank (${batchRef})` });
      setUnitId(`BBNG-${Math.floor(100 + Math.random() * 900)}`);
      setBatchQty(1);
      setShowReceive(false);
      void qc.invalidateQueries({ queryKey: ["bloodUnits"] });
      void qc.invalidateQueries({ queryKey: ["stockSummary"] });
    },
    onError: (err) => {
      setFeedback({ kind: "err", text: err instanceof Error ? err.message : "Failed to receive batch" });
    },
  });

  const units = unitsQuery.data ?? [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {feedback && (
        <div
          className="db-panel db-anim-down"
          style={{
            padding: "10px 14px",
            borderColor: feedback.kind === "ok" ? "rgba(34,197,94,0.35)" : "rgba(239,68,68,0.45)",
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: feedback.kind === "ok" ? "#86EFAC" : "#FCA5A5" }}>
            {feedback.kind === "ok" ? <CheckCircle2 size={15} aria-hidden="true" /> : <AlertTriangle size={15} aria-hidden="true" />}
            {feedback.text}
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
                <InfoTooltip
                  label="FEFO issuing rule"
                  text="Units are ordered First-Expired, First-Out (FEFO) so older safe units are issued first to minimize expiry wastage."
                />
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
                title="Filter available units by Unit ID"
              />
              <button
                className="db-btn-sm"
                onClick={() => setShowReceive((v) => !v)}
                title="Register a new blood unit receipt into inventory"
              >
                <Plus size={13} aria-hidden="true" /> Receive Batch
              </button>
            </div>
          </div>

          <div className={`db-collapse${showReceive ? " open" : ""}`}>
            <div className="db-collapse-inner">
              <div style={{ padding: 14, borderBottom: "1px solid var(--glass-border-alt)", background: "var(--accent-glow)", display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                <input className="db-input" value={batchRef} onChange={(e) => setBatchRef(e.target.value)} placeholder="Batch Ref" aria-label="Batch reference" />
                <input className="db-input" value={unitId} onChange={(e) => setUnitId(e.target.value)} placeholder="Unit ID prefix" aria-label="Unit ID" />
                <input
                  className="db-input"
                  type="number"
                  min={1}
                  max={20}
                  style={{ width: 68 }}
                  value={batchQty}
                  onChange={(e) => setBatchQty(Number(e.target.value) || 1)}
                  aria-label="Units quantity"
                  title="Number of units in this batch (1-20)"
                />
                <select className="db-select" value={group} onChange={(e) => setGroup(e.target.value as BloodGroup)} aria-label="Blood Group">
                  {BLOOD_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
                <select className="db-select" value={component} onChange={(e) => setComponent(e.target.value as BloodComponent)} aria-label="Component">
                  {BLOOD_COMPONENTS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <select className="db-select" value={source} onChange={(e) => setSource(e.target.value as SupplySource)} aria-label="Supply Source">
                  {SUPPLY_SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <ProgressButton
                  className="db-btn-sm"
                  loading={receiveMutation.isPending}
                  loadingLabel="Saving"
                  onClick={() => receiveMutation.mutate()}
                >
                  Confirm Receipt
                </ProgressButton>
              </div>
            </div>
          </div>

          <div className={`db-collapse${pendingDisposeId ? " open" : ""}`}>
            <div className="db-collapse-inner">
              <div style={{ padding: 14, borderBottom: "1px solid rgba(239,68,68,0.28)", background: "rgba(239,68,68,0.08)", display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
                <AlertTriangle size={15} style={{ color: "#EF4444", flexShrink: 0 }} aria-hidden="true" />
                <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                  Confirm disposal of <code style={{ fontFamily: "monospace" }}>{pendingDisposeId}</code>? This permanently removes the unit from available stock.
                </span>
                <select
                  className="db-select"
                  value={disposalReason}
                  onChange={(e) => setDisposalReason(e.target.value as DisposalReason)}
                  aria-label="Disposal reason"
                  title="Select official disposal reason"
                >
                  {DISPOSAL_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <ProgressButton
                  className="db-btn-sm db-btn-danger"
                  loading={disposeMutation.isPending}
                  loadingLabel="Disposing"
                  onClick={() => pendingDisposeId && disposeMutation.mutate({ id: pendingDisposeId, reason: disposalReason })}
                >
                  Confirm Disposal
                </ProgressButton>
                <button className="db-btn-sm" onClick={() => setPendingDisposeId(null)} disabled={disposeMutation.isPending}>
                  Cancel
                </button>
              </div>
            </div>
          </div>

          <div className="db-panel-body" style={{ padding: 0, overflow: "auto" }}>
            {unitsQuery.isLoading ? (
              <div style={{ padding: 16 }}><div className="db-skeleton" style={{ height: 180 }} /></div>
            ) : unitsQuery.isError ? (
              <EmptyState
                icon={<AlertTriangle size={22} />}
                title="Unable to load blood units"
                description="Could not fetch individual unit records from Supabase."
                variant="error"
                action={{ label: "Retry", onClick: () => void unitsQuery.refetch() }}
              />
            ) : units.length === 0 ? (
              <EmptyState
                icon={<Box size={22} />}
                title="No matching available units"
                description={search ? `No available units match "${search}".` : "No available units currently in stock."}
              />
            ) : (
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
                  {units.map((u) => (
                    <tr key={u.unit_id}>
                      <td style={{ fontFamily: "monospace", fontSize: 11.5 }}>{u.unit_id}</td>
                      <td>{u.storage_location}</td>
                      <td>{u.expiry_at}</td>
                      <td style={{ textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          <ProgressButton
                            className="db-btn-sm"
                            loading={issueMutation.isPending && issueMutation.variables === u.unit_id}
                            loadingLabel="Issuing"
                            onClick={() => issueMutation.mutate(u.unit_id)}
                            disabled={issueMutation.isPending}
                            title={`Issue unit ${u.unit_id} to fulfill demand`}
                          >
                            Issue
                          </ProgressButton>
                          <button
                            className="db-btn-sm db-btn-danger"
                            onClick={() => {
                              setShowReceive(false);
                              setPendingDisposeId(u.unit_id);
                            }}
                            disabled={disposeMutation.isPending}
                            title={`Review and dispose unit ${u.unit_id}`}
                          >
                            Dispose
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="db-anim-right" style={{ animationDelay: "140ms" }}>
          <InventoryTable
            summaries={summaries}
            isLoading={isLoadingSummaries}
            isError={isErrorSummaries}
            onRetry={onRetrySummaries}
          />
        </div>
      </div>
    </div>
  );
}

export function ShortageView({
  alerts,
  isLoading,
  isError,
  onRetry,
}: {
  alerts?: AlertsResponse;
  isLoading: boolean;
  isError?: boolean;
  onRetry?: () => void;
}) {
  const lowStock = alerts?.low_stock ?? [];
  const shortages = alerts?.projected_shortages ?? [];

  return (
    <div className="db-two-col">
      <div className="db-panel db-anim-up" style={{ animationDelay: "60ms", viewTransitionName: "panel-shortage" }}>
        <div className="db-panel-header">
          <div className="db-panel-title-row">
            <ShieldAlert size={15} style={{ color: "#F87171" }} aria-hidden="true" />
            <span className="db-panel-title">Low Stock Threshold Alerts</span>
            <InfoTooltip
              label="Low stock threshold"
              text="Categories whose non-expired available units have fallen below the policy minimum threshold."
            />
          </div>
          <div className="db-panel-subtitle">Categories currently below minimum safety stock</div>
        </div>
        <div className="db-panel-body" style={{ padding: 0, overflow: "auto" }}>
          {isLoading ? (
            <div style={{ padding: 16 }}><div className="db-skeleton" style={{ height: 140 }} /></div>
          ) : isError ? (
            <EmptyState
              icon={<AlertTriangle size={22} />}
              title="Unable to load low-stock alerts"
              description="Could not reach the forecasting service for threshold checks."
              variant="error"
              action={onRetry ? { label: "Retry", onClick: onRetry } : undefined}
            />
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
            <InfoTooltip
              label="Projected shortages"
              text="Expected daily deficits over the next 7 days assuming zero scheduled incoming receipts against the active AI demand forecast."
            />
          </div>
          <div className="db-panel-subtitle">Forecasted deficits under current supply</div>
        </div>
        <div className="db-panel-body" style={{ padding: 0, overflow: "auto" }}>
          {isLoading ? (
            <div style={{ padding: 16 }}><div className="db-skeleton" style={{ height: 140 }} /></div>
          ) : isError ? (
            <EmptyState
              icon={<AlertTriangle size={22} />}
              title="Unable to load projected shortages"
              description="Could not reach the forecasting service for shortage projections."
              variant="error"
              action={onRetry ? { label: "Retry", onClick: onRetry } : undefined}
            />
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

export function WastageView({
  report,
  isLoading,
  isError,
  onRetry,
}: {
  report?: WastageReport;
  isLoading: boolean;
  isError?: boolean;
  onRetry?: () => void;
}) {
  const reasons = report?.by_reason ?? [];

  return (
    <div className="db-two-col">
      <div className="db-anim-up" style={{ animationDelay: "60ms" }}>
        <WastageChart report={report} isLoading={isLoading} isError={isError} onRetry={onRetry} />
      </div>

      <div className="db-panel db-anim-right" style={{ animationDelay: "140ms" }}>
        <div className="db-panel-header">
          <div className="db-panel-title-row">
            <BarChart3 size={15} style={{ color: "#F87171" }} aria-hidden="true" />
            <span className="db-panel-title">Wastage Breakdown by Reason</span>
            <InfoTooltip
              label="Disposal reasons"
              text="Aggregated disposal events across the selected reporting window grouped by root cause."
            />
          </div>
          <div className="db-panel-subtitle">
            {report
              ? `Total Wasted: ${report.total_waste.toLocaleString()} units (${report.waste_rate_pct}% of receipts)`
              : "Loading wastage summary..."}
          </div>
        </div>
        <div className="db-panel-body" style={{ padding: 0, overflow: "auto" }}>
          {isLoading ? (
            <div style={{ padding: 16 }}><div className="db-skeleton" style={{ height: 140 }} /></div>
          ) : isError ? (
            <EmptyState
              icon={<AlertTriangle size={22} />}
              title="Unable to load disposal reasons"
              description="Could not fetch wastage breakdown from Supabase."
              variant="error"
              action={onRetry ? { label: "Retry", onClick: onRetry } : undefined}
            />
          ) : reasons.length === 0 ? (
            <EmptyState
              icon={<BarChart3 size={22} />}
              title="No disposal records"
              description="No wastage events were recorded during this reporting window."
            />
          ) : (
            <table className="db-table">
              <thead>
                <tr>
                  <th>Disposal Reason</th>
                  <th style={{ textAlign: "right" }}>Units</th>
                </tr>
              </thead>
              <tbody>
                {reasons.map((r) => (
                  <tr key={r.reason}>
                    <td><strong>{r.reason}</strong></td>
                    <td style={{ textAlign: "right" }}>{r.count.toLocaleString()}</td>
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

export function ExpiryView({
  alerts,
  isLoading,
  isError,
  onRetry,
}: {
  alerts?: AlertsResponse;
  isLoading: boolean;
  isError?: boolean;
  onRetry?: () => void;
}) {
  return (
    <div className="db-anim-up" style={{ animationDelay: "60ms" }}>
      <ExpiryTable alerts={alerts} isLoading={isLoading} isError={isError} onRetry={onRetry} />
    </div>
  );
}

export function ReplenishmentView({
  recommendations,
  isLoading,
  isError,
  onRetry,
  onGeneratePlan,
  isPlanPending,
  selectedModel,
  onModelChange,
}: {
  recommendations?: RecommendationsResponse;
  isLoading: boolean;
  isError?: boolean;
  onRetry?: () => void;
  onGeneratePlan: () => void;
  isPlanPending: boolean;
  selectedModel: string;
  onModelChange: (m: string) => void;
}) {
  const exportCsv = () => {
    if (!recommendations) return;
    const header = "blood_group,blood_component,forecast_demand_7d,current_eligible_stock,expected_losses_7d,safety_stock,recommended_units,lead_time_days\n";
    const body = recommendations.recommendations
      .map((r) => [
        r.blood_group,
        `"${r.blood_component}"`,
        r.forecast_demand_7d,
        r.current_eligible_stock,
        r.expected_losses,
        r.safety_stock,
        r.recommended_units,
        r.lead_time_days,
      ].join(","))
      .join("\n");
    const blob = new Blob([header + body], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `replenishment-plan-${recommendations.as_of}-${selectedModel}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportJson = () => {
    if (!recommendations) return;
    const blob = new Blob([JSON.stringify(recommendations, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `replenishment-plan-${recommendations.as_of}-${selectedModel}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="db-anim-up" style={{ animationDelay: "60ms" }}>
      <ReplenishmentPanel
        recommendations={recommendations}
        isLoading={isLoading}
        isError={isError}
        onRetry={onRetry}
        onGeneratePlan={onGeneratePlan}
        isPlanPending={isPlanPending}
        selectedModel={selectedModel}
        onModelChange={onModelChange}
        onExportCsv={exportCsv}
        onExportJson={exportJson}
        showAll
      />
    </div>
  );
}

export function SimulationView({
  selectedGroup,
  selectedComponent,
  selectedModel,
  onGroupChange,
  onComponentChange,
  onModelChange,
}: {
  selectedGroup: BloodGroup;
  selectedComponent: BloodComponent;
  selectedModel: string;
  onGroupChange: (g: BloodGroup) => void;
  onComponentChange: (c: BloodComponent) => void;
  onModelChange: (m: string) => void;
}) {
  const [days, setDays] = useState<number>(60);
  const [leadTimeDays, setLeadTimeDays] = useState<number>(1);
  const [safetyStock, setSafetyStock] = useState<number>(8);

  const simQuery = useQuery({
    queryKey: [
      "policySimulation",
      selectedGroup,
      selectedComponent,
      selectedModel,
      days,
      leadTimeDays,
      safetyStock,
    ],
    queryFn: () =>
      fetchPolicySimulation({
        asOf: "2026-10-31",
        bloodGroup: selectedGroup,
        bloodComponent: selectedComponent,
        model: selectedModel,
        days,
        leadTimeDays,
        safetyStock,
      }),
    staleTime: 120_000,
  });

  const sim = simQuery.data;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="db-panel db-anim-up" style={{ animationDelay: "60ms", viewTransitionName: "panel-simulation" }}>
        <div className="db-panel-header">
          <div className="db-panel-title-row">
            <GitCompareArrows size={15} style={{ color: "var(--accent)" }} aria-hidden="true" />
            <span className="db-panel-title">Counterfactual Inventory-Policy Simulation</span>
            <InfoTooltip
              label="Policy simulation methodology"
              text="Replays identical held-out historical demand under two competing rules: a Baseline fixed reorder policy vs. the AI-assisted forecast policy, tracking FEFO fulfilment, stockouts, expiry wastage, and holding burden."
            />
          </div>
          <div className="db-panel-subtitle">
            {sim
              ? `${sim.days_simulated}-day FEFO replay · Shelf life: ${sim.shelf_life_days}d · Opening stock: ${sim.opening_stock} units · Model: ${sim.model_version}`
              : "Replay demand under Baseline vs. AI-assisted replenishment"}
          </div>

          <div className="db-panel-controls" style={{ marginTop: 10 }}>
            <span className="db-select-label">Group</span>
            <select className="db-select" value={selectedGroup} onChange={(e) => onGroupChange(e.target.value as BloodGroup)} aria-label="Simulation blood group">
              {BLOOD_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>

            <span className="db-select-label">Component</span>
            <select className="db-select" value={selectedComponent} onChange={(e) => onComponentChange(e.target.value as BloodComponent)} aria-label="Simulation blood component">
              {BLOOD_COMPONENTS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>

            <span className="db-select-label">AI Model</span>
            <select className="db-select" value={selectedModel} onChange={(e) => onModelChange(e.target.value)} aria-label="Simulation AI model">
              <option value="gradient_boosting">Gradient Boosting (Best)</option>
              <option value="sarimax">SARIMAX</option>
              <option value="random_forest">Random Forest</option>
            </select>

            <span className="db-select-label">Window</span>
            <select className="db-select" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Simulation window">
              <option value={30}>30 Days</option>
              <option value={60}>60 Days</option>
              <option value={90}>90 Days</option>
            </select>

            <span className="db-select-label">Lead Time</span>
            <select className="db-select" value={leadTimeDays} onChange={(e) => setLeadTimeDays(Number(e.target.value))} aria-label="Lead time days">
              <option value={1}>1 Day</option>
              <option value={2}>2 Days</option>
              <option value={3}>3 Days</option>
            </select>

            <span className="db-select-label">Safety</span>
            <select className="db-select" value={safetyStock} onChange={(e) => setSafetyStock(Number(e.target.value))} aria-label="Safety stock">
              <option value={4}>4 units</option>
              <option value={8}>8 units</option>
              <option value={12}>12 units</option>
              <option value={16}>16 units</option>
            </select>
          </div>
        </div>

        <div className="db-panel-body">
          {simQuery.isLoading ? (
            <div className="db-skeleton" style={{ height: 260 }} />
          ) : simQuery.isError || !sim ? (
            <EmptyState
              icon={<AlertTriangle size={22} />}
              title="Simulation service unavailable"
              description="Ensure the FastAPI service is running to replay counterfactual inventory policies."
              variant="error"
              action={{ label: "Retry", onClick: () => void simQuery.refetch() }}
            />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <table className="db-table">
                <thead>
                  <tr>
                    <th>Simulation Metric</th>
                    <th style={{ textAlign: "right" }}>Baseline Policy (Fixed Reorder)</th>
                    <th style={{ textAlign: "right" }}>AI-Assisted Policy ({sim.model_version})</th>
                    <th style={{ textAlign: "right" }}>Delta (AI vs. Baseline)</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    {
                      label: "Fulfilment Rate",
                      base: `${sim.baseline.fulfillment_pct.toFixed(2)}%`,
                      ai: `${sim.ai_assisted.fulfillment_pct.toFixed(2)}%`,
                      delta: `${(sim.ai_assisted.fulfillment_pct - sim.baseline.fulfillment_pct) >= 0 ? "+" : ""}${(sim.ai_assisted.fulfillment_pct - sim.baseline.fulfillment_pct).toFixed(2)}%`,
                      good: sim.ai_assisted.fulfillment_pct >= sim.baseline.fulfillment_pct,
                    },
                    {
                      label: "Unmet Units (Shortfall)",
                      base: `${sim.baseline.unmet_units}`,
                      ai: `${sim.ai_assisted.unmet_units}`,
                      delta: `${sim.ai_assisted.unmet_units - sim.baseline.unmet_units}`,
                      good: sim.ai_assisted.unmet_units <= sim.baseline.unmet_units,
                    },
                    {
                      label: "Stockout Days",
                      base: `${sim.baseline.stockout_days} days`,
                      ai: `${sim.ai_assisted.stockout_days} days`,
                      delta: `${sim.ai_assisted.stockout_days - sim.baseline.stockout_days} days`,
                      good: sim.ai_assisted.stockout_days <= sim.baseline.stockout_days,
                    },
                    {
                      label: "Wastage Rate (Expired)",
                      base: `${sim.baseline.wastage_rate_pct.toFixed(2)}% (${sim.baseline.wasted_units})`,
                      ai: `${sim.ai_assisted.wastage_rate_pct.toFixed(2)}% (${sim.ai_assisted.wasted_units})`,
                      delta: `${(sim.ai_assisted.wastage_rate_pct - sim.baseline.wastage_rate_pct).toFixed(2)}%`,
                      good: sim.ai_assisted.wastage_rate_pct <= sim.baseline.wastage_rate_pct,
                    },
                    {
                      label: "Mean Closing Stock (Burden)",
                      base: `${sim.baseline.mean_closing_stock.toFixed(1)} units`,
                      ai: `${sim.ai_assisted.mean_closing_stock.toFixed(1)} units`,
                      delta: `${(sim.ai_assisted.mean_closing_stock - sim.baseline.mean_closing_stock).toFixed(1)}`,
                      good: sim.ai_assisted.mean_closing_stock <= sim.baseline.mean_closing_stock,
                    },
                    {
                      label: "Total Units Ordered",
                      base: `${sim.baseline.total_ordered_units}`,
                      ai: `${sim.ai_assisted.total_ordered_units}`,
                      delta: `${sim.ai_assisted.total_ordered_units - sim.baseline.total_ordered_units}`,
                      good: true,
                    },
                  ].map((row) => (
                    <tr key={row.label}>
                      <td><strong>{row.label}</strong></td>
                      <td style={{ textAlign: "right" }}>{row.base}</td>
                      <td style={{ textAlign: "right", fontWeight: 700 }}>{row.ai}</td>
                      <td style={{ textAlign: "right" }}>
                        <span className={`db-badge ${row.good ? "db-badge-suf" : "db-badge-near"}`}>
                          {row.delta}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <ResponsiveContainer width="100%" height={250}>
                <LineChart data={sim.timeline} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 10.5, fill: "var(--chart-tick)" }} tickFormatter={(d: string) => d.slice(5)} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10.5, fill: "var(--chart-tick)" }} axisLine={false} tickLine={false} width={32} />
                  <Tooltip
                    contentStyle={{
                      background: "var(--popover-bg)",
                      border: "1px solid var(--tooltip-border)",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11.5 }} />
                  <Line type="monotone" dataKey="baseline_stock" name="Baseline Closing Stock" stroke="#F59E0B" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="ai_stock" name="AI-Assisted Closing Stock" stroke="#10B981" strokeWidth={2.4} dot={false} />
                  <Line type="monotone" dataKey="demand" name="Daily Demand" stroke="#3B82F6" strokeWidth={1.6} strokeDasharray="4 3" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ReportsView({
  wastage,
  recommendations,
  rangeLabel,
}: {
  wastage?: WastageReport;
  recommendations?: RecommendationsResponse;
  rangeLabel: string;
}) {
  const exportJson = () => {
    const payload = { generated_at: new Date().toISOString(), reporting_window: rangeLabel, wastage, recommendations };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sbb-report-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="db-panel db-anim-up" style={{ animationDelay: "60ms", viewTransitionName: "panel-reports" }}>
      <div className="db-panel-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div className="db-panel-title-row">
            <FileText size={15} style={{ color: "var(--accent)" }} aria-hidden="true" />
            <span className="db-panel-title">Operational Summary Reports</span>
            <InfoTooltip
              label="Operational reports"
              text="Combines live Supabase reconciliation metrics and the active 32-category AI replenishment plan into an exportable JSON snapshot."
            />
          </div>
          <div className="db-panel-subtitle">Export reconciliation, wastage, and replenishment summaries</div>
        </div>
        <button
          className="db-btn-sm"
          onClick={exportJson}
          disabled={!wastage && !recommendations}
          title="Download live wastage and replenishment snapshot as JSON"
        >
          <Download size={13} aria-hidden="true" /> Export JSON Report
        </button>
      </div>
      <div className="db-panel-body">
        <div className="db-two-col">
          <div style={{ padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)", border: "1px solid var(--glass-border)" }}>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 4 }}>Reconciliation Period</div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>{rangeLabel}</div>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 6 }}>
              {wastage
                ? `Received: ${wastage.total_received.toLocaleString()} · Wasted: ${wastage.total_waste.toLocaleString()}`
                : "Loading reconciliation totals..."}
            </div>
          </div>
          <div style={{ padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)", border: "1px solid var(--glass-border)" }}>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 4 }}>Active Replenishment Items</div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>
              {recommendations ? `${recommendations.recommendations.length} Categories` : "Loading..."}
            </div>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 6 }}>
              Model Version: {recommendations?.model_version ?? "Loading..."}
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

  const events = auditQuery.data ?? [];

  return (
    <div className="db-panel db-anim-up" style={{ animationDelay: "60ms", viewTransitionName: "panel-data" }}>
      <div className="db-panel-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <div>
          <div className="db-panel-title-row">
            <Database size={15} style={{ color: "var(--accent)" }} aria-hidden="true" />
            <span className="db-panel-title">Audit Log & Data Synchronization</span>
            <InfoTooltip
              label="Operational audit log"
              text="Immutable record of unit receipts, issues, disposals, and automated forecast/alert sweeps stored in Supabase audit_events."
            />
          </div>
          <div className="db-panel-subtitle">
            Backend Mode: {isSupabaseConfigured ? "Supabase Live Connected" : "Local Fallback"}
          </div>
        </div>
        <ProgressButton
          className="db-btn-sm"
          loading={auditQuery.isFetching}
          loadingLabel="Refreshing"
          onClick={() => void auditQuery.refetch()}
          title="Reload latest operational and automation audit events"
        >
          <RefreshCw size={13} className={auditQuery.isFetching ? "db-spin" : ""} aria-hidden="true" />
          Refresh Log
        </ProgressButton>
      </div>
      <div className="db-panel-body" style={{ padding: 0, overflow: "auto" }}>
        {auditQuery.isLoading ? (
          <div style={{ padding: 16 }}><div className="db-skeleton" style={{ height: 180 }} /></div>
        ) : auditQuery.isError ? (
          <EmptyState
            icon={<AlertTriangle size={22} />}
            title="Unable to load audit log"
            description="Could not fetch audit events from Supabase."
            variant="error"
            action={{ label: "Retry", onClick: () => void auditQuery.refetch() }}
          />
        ) : events.length === 0 ? (
          <EmptyState
            icon={<Database size={22} />}
            title="No audit events yet"
            description="Unit operations and automation sweeps will appear here once executed."
          />
        ) : (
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
              {events.map((e) => (
                <tr key={e.id}>
                  <td style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{e.created_at.slice(0, 19).replace("T", " ")}</td>
                  <td>{e.actor}</td>
                  <td><span className="db-badge db-badge-suf">{e.action}</span></td>
                  <td style={{ fontFamily: "monospace", fontSize: 11.5 }}>{e.entity_id}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export function UsersAccessView() {
  const roles = [
    { name: "Blood Bank Admin", role: "Full Inventory, Forecast & Automation Control", status: "Active" },
    { name: "ML Forecasting Service", role: "Read Ledger · Run Scheduled Forecasts & Alerts", status: "Active" },
    { name: "Lab Technician", role: "Receive Batches · Issue & Dispose Units", status: "Active" },
  ];

  return (
    <div className="db-panel db-anim-up" style={{ animationDelay: "60ms", viewTransitionName: "panel-users" }}>
      <div className="db-panel-header">
        <div className="db-panel-title-row">
          <Users size={15} style={{ color: "var(--accent)" }} aria-hidden="true" />
          <span className="db-panel-title">Operator Profiles & Access</span>
          <InfoTooltip
            label="Access control overview"
            text="Displays service roles active in the workspace; row-level security (RLS) policies in Supabase control table-level access."
          />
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
  const qc = useQueryClient();
  const aiUrl = (import.meta.env.VITE_AI_API_BASE_URL as string | undefined) ?? "http://localhost:8000";
  const [autoMsg, setAutoMsg] = useState<string | null>(null);

  const autoQuery = useQuery({
    queryKey: ["automationStatus"],
    queryFn: fetchAutomationStatus,
  });

  const configMutation = useMutation({
    mutationFn: (payload: AutomationConfigUpdate) => updateAutomationConfig(payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["automationStatus"] });
      setAutoMsg("Automation settings saved.");
    },
    onError: (err) => {
      setAutoMsg(err instanceof Error ? err.message : "Failed to update automation config");
    },
  });

  const runMutation = useMutation({
    mutationFn: triggerAutomationRun,
    onSuccess: (res) => {
      setAutoMsg(res.message);
      void qc.invalidateQueries({ queryKey: ["automationStatus"] });
      void qc.invalidateQueries({ queryKey: ["forecast"] });
      void qc.invalidateQueries({ queryKey: ["alerts"] });
      void qc.invalidateQueries({ queryKey: ["recommendations"] });
      void qc.invalidateQueries({ queryKey: ["auditEvents"] });
    },
    onError: (err) => {
      setAutoMsg(err instanceof Error ? err.message : "Automation sweep failed");
    },
  });

  const auto = autoQuery.data;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Automation Engine Panel */}
      <div className="db-panel db-anim-up" style={{ animationDelay: "60ms", viewTransitionName: "panel-settings" }}>
        <div className="db-panel-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div className="db-panel-title-row">
              <Bot size={15} style={{ color: "var(--accent)" }} aria-hidden="true" />
              <span className="db-panel-title">Scheduled Automation Engine</span>
              <InfoTooltip
                label="Automation scheduler"
                text="Runs periodic background sweeps in FastAPI: executes 32-category forecasts, scans low-stock and expiry alerts, optionally auto-disposes expired units, and logs AUTOMATION_SWEEP in Supabase."
              />
            </div>
            <div className="db-panel-subtitle">
              {auto
                ? `Status: ${auto.enabled ? "Active" : "Paused"} · Interval: every ${auto.interval_minutes} min · Default model: ${auto.default_model}`
                : "Loading automation scheduler state..."}
            </div>
          </div>

          <ProgressButton
            className="db-btn-primary"
            loading={runMutation.isPending}
            loadingLabel="Running Sweep"
            onClick={() => runMutation.mutate()}
            disabled={autoQuery.isError}
            title="Execute a full forecast, alert scan, and audit sweep immediately"
          >
            <Play size={14} aria-hidden="true" />
            Run Automation Now
          </ProgressButton>
        </div>

        <div className="db-panel-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {autoMsg && (
            <div style={{ padding: "8px 12px", borderRadius: 8, background: "rgba(34,197,94,0.12)", border: "1px solid rgba(34,197,94,0.3)", fontSize: 12 }}>
              {autoMsg}
            </div>
          )}

          {autoQuery.isLoading ? (
            <div className="db-skeleton" style={{ height: 110 }} />
          ) : autoQuery.isError || !auto ? (
            <EmptyState
              icon={<AlertTriangle size={22} />}
              title="Automation scheduler offline"
              description="Start the Python FastAPI service to configure and run automated sweeps."
              variant="error"
              action={{ label: "Retry", onClick: () => void autoQuery.refetch() }}
            />
          ) : (
            <>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, cursor: "pointer" }} title="Enable or pause background scheduled sweeps">
                  <input
                    type="checkbox"
                    checked={auto.enabled}
                    onChange={(e) => configMutation.mutate({ enabled: e.target.checked })}
                  />
                  Background Scheduler Enabled
                </label>

                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, cursor: "pointer" }} title="Automatically mark available past-expiry units as expired during sweeps">
                  <input
                    type="checkbox"
                    checked={auto.auto_dispose_expired}
                    onChange={(e) => configMutation.mutate({ auto_dispose_expired: e.target.checked })}
                  />
                  Auto-Dispose Expired Units
                </label>

                <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <span className="db-select-label">Every</span>
                  <select
                    className="db-select"
                    value={auto.interval_minutes}
                    onChange={(e) => configMutation.mutate({ interval_minutes: Number(e.target.value) })}
                    aria-label="Automation interval"
                    title="How often the background scheduler triggers"
                  >
                    <option value={15}>15 min</option>
                    <option value={30}>30 min</option>
                    <option value={60}>60 min</option>
                    <option value={360}>6 hours</option>
                    <option value={1440}>24 hours</option>
                  </select>
                </div>

                <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <span className="db-select-label">Model</span>
                  <select
                    className="db-select"
                    value={auto.default_model}
                    onChange={(e) => configMutation.mutate({ default_model: e.target.value })}
                    aria-label="Automation model"
                    title="Model used by automated forecast sweeps"
                  >
                    <option value="gradient_boosting">Gradient Boosting (Best)</option>
                    <option value="sarimax">SARIMAX</option>
                    <option value="random_forest">Random Forest</option>
                  </select>
                </div>
              </div>

              {auto.history.length === 0 ? (
                <EmptyState
                  icon={<Bot size={20} />}
                  title="No automation sweeps yet"
                  description="Click 'Run Automation Now' to execute and record the first automated sweep."
                />
              ) : (
                <table className="db-table">
                  <thead>
                    <tr>
                      <th>Ran At</th>
                      <th>Trigger</th>
                      <th>Model</th>
                      <th style={{ textAlign: "right" }}>Categories</th>
                      <th style={{ textAlign: "right" }}>Low Stock</th>
                      <th style={{ textAlign: "right" }}>Recommended</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auto.history.map((h, i) => (
                      <tr key={i}>
                        <td style={{ fontSize: 11.5 }}>{h.ran_at.slice(0, 19).replace("T", " ")}</td>
                        <td>{h.trigger}</td>
                        <td>{h.model_version}</td>
                        <td style={{ textAlign: "right" }}>{h.categories_forecasted}</td>
                        <td style={{ textAlign: "right" }}>{h.low_stock_count}</td>
                        <td style={{ textAlign: "right" }}>{h.recommended_units_total}</td>
                        <td>
                          <span className={`db-badge ${h.status === "completed" ? "db-badge-suf" : "db-badge-low"}`}>
                            {h.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </div>
      </div>

      {/* System Configuration Panel */}
      <div className="db-panel db-anim-up" style={{ animationDelay: "140ms" }}>
        <div className="db-panel-header">
          <div className="db-panel-title-row">
            <Settings size={15} style={{ color: "var(--accent)" }} aria-hidden="true" />
            <span className="db-panel-title">System Configuration</span>
            <InfoTooltip
              label="Environment configuration"
              text="Shows active connection endpoints and operational policy windows used across the dashboard."
            />
          </div>
          <div className="db-panel-subtitle">API endpoints, inventory rules, and forecast horizon settings</div>
        </div>
        <div className="db-panel-body">
          <table className="db-table">
            <tbody>
              <tr>
                <td><strong>Supabase Connection</strong></td>
                <td>{isSupabaseConfigured ? <span className="db-badge db-badge-suf">Configured</span> : <span className="db-badge db-badge-near">Offline</span>}</td>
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
    </div>
  );
}
