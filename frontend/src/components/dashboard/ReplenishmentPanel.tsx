import { AlertTriangle, Download, Truck } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { RecommendationsResponse } from "../../types/bloodBank";
import { EmptyState } from "../ui/EmptyState";
import { InfoTooltip } from "../ui/InfoTooltip";
import { ProgressButton } from "../ui/ProgressButton";

const MODELS = [
  { value: "gradient_boosting", label: "Gradient Boosting" },
  { value: "sarimax", label: "SARIMAX (Best)" },
  { value: "random_forest", label: "Random Forest" },
] as const;

interface ReplenishmentPanelProps {
  recommendations?: RecommendationsResponse;
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
  onGeneratePlan?: () => void;
  isPlanPending?: boolean;
  showAll?: boolean;
  selectedModel?: string;
  onModelChange?: (m: string) => void;
  onExportCsv?: () => void;
  onExportJson?: () => void;
}

export function ReplenishmentPanel({
  recommendations,
  isLoading,
  isError,
  onRetry,
  onGeneratePlan,
  isPlanPending,
  showAll = false,
  selectedModel = "gradient_boosting",
  onModelChange,
  onExportCsv,
  onExportJson,
}: ReplenishmentPanelProps) {
  const rows = recommendations
    ? (showAll ? recommendations.recommendations : recommendations.recommendations.slice(0, 5)).map((r) => {
        const avgDaily = r.forecast_demand_7d / 7;
        const daysCover = avgDaily > 0 ? Math.round((r.current_eligible_stock / avgDaily) * 10) / 10 : 7;
        return {
          blood_group:      r.blood_group,
          component:        r.blood_component,
          predicted_demand: r.forecast_demand_7d,
          usable_supply:    r.current_eligible_stock,
          expiring_7d:      r.expected_losses,
          safety_stock:     r.safety_stock,
          days_cover:       daysCover,
          recommended:      r.recommended_units,
        };
      })
    : [];

  const allRecs = recommendations?.recommendations ?? [];
  const totalOrderUnits = allRecs.reduce((sum, r) => sum + r.recommended_units, 0);
  const categoriesNeedingOrder = allRecs.filter((r) => r.recommended_units > 0).length;
  const totalPredictedDemand = Math.round(allRecs.reduce((sum, r) => sum + r.forecast_demand_7d, 0));

  const coverageChartData = showAll
    ? [...allRecs]
        .sort((a, b) => b.recommended_units - a.recommended_units)
        .slice(0, 10)
        .map((r) => ({
          name: `${r.blood_group} ${r.blood_component.replace("Red blood cells", "RBC").replace("Whole blood", "WB").replace("Platelets", "PLT").replace("Plasma", "PLS")}`,
          Usable: r.current_eligible_stock,
          Demand7d: Math.round(r.forecast_demand_7d),
          Order: r.recommended_units,
        }))
    : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {showAll && !isLoading && !isError && coverageChartData.length > 0 && (
        <div className="db-panel">
          <div className="db-panel-header">
            <div className="db-panel-title-row">
              <Truck size={15} style={{ color: "var(--accent)", flexShrink: 0 }} aria-hidden="true" />
              <span className="db-panel-title">Top 10 Stock Coverage vs. Recommended Order</span>
              <InfoTooltip
                label="Coverage chart explanation"
                text="Alternative visual view of the replenishment plan: compares current usable units, predicted 7-day demand, and recommended order quantities for the highest-priority categories."
              />
            </div>
            <div className="db-panel-subtitle">
              Visual priority chart by recommended order volume ({recommendations?.model_version})
            </div>
          </div>
          <div className="db-panel-body" style={{ padding: "12px 10px 4px" }}>
            <ResponsiveContainer width="100%" height={230}>
              <BarChart data={coverageChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10.5, fill: "var(--chart-tick)" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10.5, fill: "var(--chart-tick)" }} axisLine={false} tickLine={false} width={32} />
                <Tooltip
                  contentStyle={{
                    background: "var(--tooltip-bg)",
                    border: "1px solid var(--tooltip-border)",
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 11.5 }} />
                <Bar dataKey="Usable" name="Current Usable Stock" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Demand7d" name="7-Day Forecast Demand" fill="#F59E0B" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Order" name="Recommended Order" fill="#EF4444" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <div className="db-panel" style={{ viewTransitionName: "panel-replenishment" }}>
        <div className="db-panel-header">
          <div className="db-panel-title-row">
            <Truck size={15} style={{ color: "var(--accent)", flexShrink: 0 }} aria-hidden="true" />
            <span className="db-panel-title">Replenishment Recommendation</span>
            <InfoTooltip
              label="Replenishment formula"
              text="Order = max(0, Predicted 7-day Demand + Expiring Units (7d) + Safety Stock - Usable Stock). Protects against stockouts and expiry losses."
            />
          </div>
          <div className="db-panel-subtitle">
            Recommend additional units for the next 7 days
            {recommendations?.model_version ? ` (${recommendations.model_version})` : ""}
          </div>

          {showAll && (
            <div className="db-panel-controls" style={{ marginTop: 10 }}>
              {onModelChange && (
                <>
                  <span className="db-select-label">Model</span>
                  <select
                    className="db-select"
                    value={selectedModel}
                    onChange={(e) => onModelChange(e.target.value)}
                    aria-label="Replenishment forecast model"
                    title="Switch which trained V3 model calculates 7-day demand for replenishment"
                  >
                    {MODELS.map((m) => (
                      <option key={m.value} value={m.value}>{m.label}</option>
                    ))}
                  </select>
                </>
              )}
              <span style={{ fontSize: 12, color: "var(--text-muted)", marginLeft: "auto" }}>
                <strong>{categoriesNeedingOrder}</strong>/{allRecs.length} categories need stock ·{" "}
                <strong>{totalOrderUnits.toLocaleString()}</strong> total units to order ·{" "}
                <strong>{totalPredictedDemand.toLocaleString()}</strong> 7d demand
              </span>
            </div>
          )}
        </div>

        <div className="db-panel-body" style={{ padding: 0, display: "flex", flexDirection: "column" }}>
          {isLoading ? (
            <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
              {Array.from({ length: showAll ? 8 : 3 }).map((_, i) => (
                <div key={i} className="db-skeleton" style={{ height: 26, borderRadius: 4 }} />
              ))}
            </div>
          ) : isError ? (
            <EmptyState
              icon={<AlertTriangle size={22} />}
              title="Unable to load replenishment plan"
              description="Could not reach the forecasting service for recommendations."
              variant="error"
              action={onRetry ? { label: "Retry", onClick: onRetry } : undefined}
            />
          ) : rows.length === 0 ? (
            <EmptyState
              icon={<Truck size={22} />}
              title="No replenishment needed"
              description="All categories have adequate stock for the next 7 days."
            />
          ) : (
            <div style={{ overflow: "auto", flex: 1 }}>
              <table className="db-table">
                <thead>
                  <tr>
                    <th>Blood Group</th>
                    <th>Component</th>
                    <th style={{ textAlign: "right" }} title="Predicted total units demanded over the next 7 days">Predicted</th>
                    <th style={{ textAlign: "right" }} title="Current non-expired available units in stock">Usable</th>
                    {showAll && <th style={{ textAlign: "right" }} title="Available units expiring within the next 7 days">Expiring 7d</th>}
                    {showAll && <th style={{ textAlign: "right" }} title="Policy safety stock buffer">Safety</th>}
                    {showAll && <th style={{ textAlign: "right" }} title="Estimated days before usable stock runs out at predicted daily demand">Cover</th>}
                    <th style={{ textAlign: "right" }} title="Recommended units to order: max(0, Predicted + Expiring + Safety - Usable)">Order</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => {
                    const predicted = typeof r.predicted_demand === "number" ? Math.round(r.predicted_demand) : Number(r.predicted_demand);
                    const coveragePct = Math.min(100, Math.round((r.usable_supply / Math.max(1, predicted)) * 100));
                    return (
                      <tr key={i}>
                        <td><strong>{r.blood_group}</strong></td>
                        <td style={{ fontSize: 11, color: "var(--text-muted)" }}>
                          {r.component}
                          <div className="db-mini-bar" aria-hidden="true">
                            <div className="db-mini-bar-fill" style={{ width: `${coveragePct}%`, background: coveragePct < 50 ? "var(--kpi-rose-accent)" : "var(--kpi-amber-accent)" }} />
                          </div>
                        </td>
                        <td style={{ textAlign: "right" }}>{predicted}</td>
                        <td style={{ textAlign: "right" }}>{r.usable_supply}</td>
                        {showAll && <td style={{ textAlign: "right" }}>{r.expiring_7d}</td>}
                        {showAll && <td style={{ textAlign: "right" }}>{r.safety_stock}</td>}
                        {showAll && (
                          <td style={{ textAlign: "right", color: r.days_cover < 2 ? "#FCA5A5" : "var(--text-muted)" }}>
                            {r.days_cover.toFixed(1)}d
                          </td>
                        )}
                        <td style={{ textAlign: "right" }}>
                          {r.recommended > 0
                            ? <span className="db-badge db-badge-order" title={`Order ${r.recommended} units`}>{r.recommended} units</span>
                            : <span className="db-badge db-badge-suf" title="Current stock covers 7-day demand and safety buffer">Adequate</span>
                          }
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div style={{ padding: "12px 15px 15px", display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "flex-start" }}>
            <ProgressButton
              className="db-btn-primary"
              loading={isPlanPending}
              loadingLabel="Generating"
              onClick={onGeneratePlan}
              title="Run a fresh 32-category forecast, persist it to Supabase, and view the full plan"
            >
              <Truck size={15} aria-hidden="true" />
              {showAll ? "Regenerate & Save Plan" : "Generate Full Replenishment Plan"}
            </ProgressButton>
            {showAll && onExportCsv && (
              <button
                className="db-btn-ghost"
                onClick={onExportCsv}
                disabled={!recommendations?.recommendations.length}
                title="Download all 32 category replenishment orders as CSV"
              >
                <Download size={14} aria-hidden="true" />
                Export CSV
              </button>
            )}
            {showAll && onExportJson && (
              <button
                className="db-btn-ghost"
                onClick={onExportJson}
                disabled={!recommendations?.recommendations.length}
                title="Download full replenishment JSON payload with model metadata"
              >
                <Download size={14} aria-hidden="true" />
                Export JSON
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
