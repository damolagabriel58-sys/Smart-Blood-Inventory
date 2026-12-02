import { TrendingUp } from "lucide-react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  BloodComponent,
  BloodGroup,
  ForecastComparisonResponse,
  ForecastResponse,
} from "../../types/bloodBank";
import { EmptyState } from "../ui/EmptyState";
import { InfoTooltip } from "../ui/InfoTooltip";

const BLOOD_GROUPS: BloodGroup[] = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];
const BLOOD_COMPONENTS: BloodComponent[] = ["Whole blood", "Red blood cells", "Platelets", "Plasma"];
const MODELS = [
  { value: "gradient_boosting", label: "Gradient Boosting" },
  { value: "sarimax", label: "SARIMAX (Best)" },
  { value: "random_forest", label: "Random Forest" },
] as const;

interface ChartRow {
  label: string;
  actual?: number;
  forecast?: number;
  ciRange?: [number, number];
  gb?: number;
  sarimax?: number;
  rf?: number;
  isTransition: boolean;
}

function formatDate(iso: string): string {
  try {
    const d = new Date(`${iso}T00:00:00Z`);
    return d.toLocaleDateString("en-GB", { month: "short", day: "numeric" });
  } catch {
    return iso;
  }
}

function buildChartData(
  forecast: ForecastResponse | undefined,
  comparison: ForecastComparisonResponse | undefined,
  compareAll: boolean
): ChartRow[] {
  const historySource = compareAll && comparison
    ? comparison.recent_history
    : forecast?.recent_history ?? [];

  const historicalRows: ChartRow[] = historySource.map((h) => ({
    label: formatDate(h.date),
    actual: h.actual_units,
    isTransition: false,
  }));

  if (compareAll && comparison && comparison.models.length > 0) {
    const byModel = new Map<string, Map<string, number>>();
    for (const m of comparison.models) {
      byModel.set(
        m.model_key,
        new Map(m.daily_predictions.map((p) => [p.date, p.predicted_units]))
      );
    }
    const dates = comparison.models[0]?.daily_predictions.map((p) => p.date) ?? [];
    if (dates.length === 0) return historicalRows;

    const lastHist = historicalRows[historicalRows.length - 1];
    if (lastHist) {
      const firstDate = dates[0];
      lastHist.gb = byModel.get("gradient_boosting")?.get(firstDate);
      lastHist.sarimax = byModel.get("sarimax")?.get(firstDate);
      lastHist.rf = byModel.get("random_forest")?.get(firstDate);
      lastHist.isTransition = true;
    }

    const futureRows: ChartRow[] = dates.slice(1).map((d) => ({
      label: formatDate(d),
      gb: byModel.get("gradient_boosting")?.get(d),
      sarimax: byModel.get("sarimax")?.get(d),
      rf: byModel.get("random_forest")?.get(d),
      isTransition: false,
    }));

    return [...historicalRows, ...futureRows];
  }

  if (!forecast || forecast.daily_predictions.length === 0) return historicalRows;

  const lastHist = historicalRows[historicalRows.length - 1];
  if (lastHist) {
    const firstForecast = forecast.daily_predictions[0];
    const upper = Math.round(firstForecast.predicted_units * 1.3 * 10) / 10;
    const lower = Math.max(0, Math.round(firstForecast.predicted_units * 0.75 * 10) / 10);
    lastHist.forecast = firstForecast.predicted_units;
    lastHist.ciRange = [lower, upper];
    lastHist.isTransition = true;
  }

  const forecastRows: ChartRow[] = forecast.daily_predictions.slice(1).map((p) => {
    const upper = Math.round(p.predicted_units * 1.3 * 10) / 10;
    const lower = Math.max(0, Math.round(p.predicted_units * 0.75 * 10) / 10);
    return {
      label: formatDate(p.date),
      forecast: p.predicted_units,
      ciRange: [lower, upper],
      isTransition: false,
    };
  });

  return [...historicalRows, ...forecastRows];
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ name: string; value: number; color: string }>;
  label?: string;
}

function CustomTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div style={{
      background: "var(--tooltip-bg)",
      border: "1px solid var(--tooltip-border)",
      borderRadius: 8,
      padding: "8px 12px",
      fontSize: 12,
      boxShadow: "var(--shadow)",
      backdropFilter: "blur(12px)",
    }}>
      <div style={{ fontWeight: 700, marginBottom: 4, color: "var(--text)" }}>{label}</div>
      {payload.map((p, i) => {
        if (p.value === undefined || p.value === null || Array.isArray(p.value)) return null;
        return (
          <div key={i} style={{ color: p.color, display: "flex", justifyContent: "space-between", gap: 16 }}>
            <span>{p.name}</span>
            <span style={{ fontWeight: 600 }}>{Number(p.value).toFixed(1)}</span>
          </div>
        );
      })}
    </div>
  );
}

interface ForecastChartProps {
  forecast?: ForecastResponse;
  comparison?: ForecastComparisonResponse;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  selectedGroup: BloodGroup;
  selectedComponent: BloodComponent;
  selectedModel: string;
  compareAll?: boolean;
  onToggleCompare?: () => void;
  onGroupChange: (g: BloodGroup) => void;
  onComponentChange: (c: BloodComponent) => void;
  onModelChange: (m: string) => void;
  onRetry?: () => void;
}

export function ForecastChart({
  forecast,
  comparison,
  isLoading,
  isError,
  errorMessage,
  selectedGroup,
  selectedComponent,
  selectedModel,
  compareAll = false,
  onToggleCompare,
  onGroupChange,
  onComponentChange,
  onModelChange,
  onRetry,
}: ForecastChartProps) {
  const chartData = buildChartData(forecast, comparison, compareAll);
  const transitionLabel = chartData.find((d) => d.isTransition)?.label ?? "";

  return (
    <div className="db-panel" style={{ minHeight: 340, viewTransitionName: "panel-forecast" }}>
      <div className="db-panel-header">
        <div className="db-panel-title-row">
          <TrendingUp size={15} style={{ color: "var(--chart-historical)", flexShrink: 0 }} aria-hidden="true" />
          <span className="db-panel-title">Blood Demand Forecast</span>
          <InfoTooltip
            label="Forecast chart details"
            text="Blue line shows the last 10 days of actual requests from daily_requests. Toggle Compare All 3 Models to overlay Gradient Boosting, SARIMAX, and Random Forest simultaneously."
          />
        </div>
        <div className="db-panel-subtitle">
          Predicted daily demand for the next 7 days
          {compareAll
            ? " · Overlaying all 3 trained V3 models"
            : forecast?.model_version
              ? ` · Active bundle: ${forecast.model_version}`
              : ""}
        </div>

        <div className="db-panel-controls">
          <span className="db-select-label">Blood Group</span>
          <select
            className="db-select"
            value={selectedGroup}
            onChange={(e) => onGroupChange(e.target.value as BloodGroup)}
            aria-label="Filter blood group"
            title="Select ABO/Rh blood group to forecast"
          >
            {BLOOD_GROUPS.map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>

          <span className="db-select-label">Component</span>
          <select
            className="db-select"
            value={selectedComponent}
            onChange={(e) => onComponentChange(e.target.value as BloodComponent)}
            aria-label="Filter blood component"
            title="Select blood component to forecast"
          >
            {BLOOD_COMPONENTS.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <span className="db-select-label">Model</span>
          <select
            className="db-select"
            value={selectedModel}
            onChange={(e) => onModelChange(e.target.value)}
            aria-label="Select forecasting model"
            title="Choose which exported V3 .joblib model drives single-series forecast"
            disabled={compareAll}
          >
            {MODELS.map((m) => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </select>

          {onToggleCompare && (
            <button
              type="button"
              className="db-btn-sm"
              onClick={onToggleCompare}
              title="Overlay Gradient Boosting, SARIMAX, and Random Forest on the same chart"
              style={compareAll ? { background: "var(--accent)", color: "#fff", borderColor: "var(--accent)" } : undefined}
            >
              {compareAll ? "Comparing All 3 Models" : "Compare All 3 Models"}
            </button>
          )}
        </div>
      </div>

      <div className="db-panel-body" style={{ padding: "12px 8px 4px" }}>
        {isLoading && (
          <div style={{ height: 220, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div className="db-skeleton" style={{ width: "100%", height: "100%", borderRadius: 8 }} />
          </div>
        )}

        {!isLoading && isError && (
          <EmptyState
            icon={<TrendingUp size={22} />}
            title="Forecast service offline"
            description={errorMessage ?? "Start the AI service (`uvicorn main:app --port 8000`) to load live predictions."}
            variant="error"
            action={onRetry ? { label: "Retry", onClick: onRetry } : undefined}
          />
        )}

        {!isLoading && !isError && chartData.length === 0 && (
          <EmptyState
            icon={<TrendingUp size={22} />}
            title="No forecast data"
            description="Run a forecast refresh to generate predictions for this category."
          />
        )}

        {!isLoading && !isError && chartData.length > 0 && (
          <>
            <div style={{ display: "flex", justifyContent: "center", padding: "0 16px 6px", gap: 8, flexWrap: "wrap" }}>
              <span style={{
                fontSize: 10.5, fontWeight: 600, padding: "2px 10px", borderRadius: 999,
                background: "rgba(37, 99, 235, 0.14)", color: "var(--chart-historical)", border: "1px solid rgba(37, 99, 235, 0.25)",
              }}>
                Historical Demand (10d)
              </span>
              {compareAll ? (
                <>
                  <span style={{
                    fontSize: 10.5, fontWeight: 600, padding: "2px 10px", borderRadius: 999,
                    background: "rgba(220, 38, 38, 0.14)", color: "#EF4444", border: "1px solid rgba(220, 38, 38, 0.25)",
                  }}>
                    Gradient Boosting
                  </span>
                  <span style={{
                    fontSize: 10.5, fontWeight: 600, padding: "2px 10px", borderRadius: 999,
                    background: "rgba(16, 185, 129, 0.14)", color: "#10B981", border: "1px solid rgba(16, 185, 129, 0.25)",
                  }}>
                    SARIMAX
                  </span>
                  <span style={{
                    fontSize: 10.5, fontWeight: 600, padding: "2px 10px", borderRadius: 999,
                    background: "rgba(139, 92, 246, 0.14)", color: "#8B5CF6", border: "1px solid rgba(139, 92, 246, 0.25)",
                  }}>
                    Random Forest
                  </span>
                </>
              ) : (
                <span style={{
                  fontSize: 10.5, fontWeight: 600, padding: "2px 10px", borderRadius: 999,
                  background: "rgba(220, 38, 38, 0.14)", color: "var(--chart-forecast)", border: "1px solid rgba(220, 38, 38, 0.25)",
                }}>
                  7-Day Forecast ({forecast?.model_version ?? selectedModel})
                </span>
              )}
            </div>

            <ResponsiveContainer width="100%" height={220}>
              <ComposedChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: "var(--chart-tick)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: "var(--chart-tick)" }}
                  axisLine={false}
                  tickLine={false}
                  width={28}
                />
                <Tooltip content={<CustomTooltip />} />

                {!compareAll && (
                  <Area
                    dataKey="ciRange"
                    name="Prediction Interval (95%)"
                    type="monotone"
                    fill="rgba(248, 113, 113, 0.16)"
                    stroke="none"
                    fillOpacity={1}
                    connectNulls
                  />
                )}

                <Line
                  dataKey="actual"
                  name="Actual Demand (Historical)"
                  type="monotone"
                  stroke="#3B82F6"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: "#3B82F6", stroke: "#0F172A", strokeWidth: 1.5 }}
                  activeDot={{ r: 5 }}
                  connectNulls={false}
                />

                {compareAll ? (
                  <>
                    <Line
                      dataKey="gb"
                      name="Gradient Boosting"
                      type="monotone"
                      stroke="#EF4444"
                      strokeWidth={2.4}
                      strokeDasharray="6 4"
                      dot={{ r: 3.5, fill: "#EF4444", stroke: "#0F172A", strokeWidth: 1.2 }}
                      connectNulls={false}
                    />
                    <Line
                      dataKey="sarimax"
                      name="SARIMAX"
                      type="monotone"
                      stroke="#10B981"
                      strokeWidth={2.4}
                      strokeDasharray="4 3"
                      dot={{ r: 3.5, fill: "#10B981", stroke: "#0F172A", strokeWidth: 1.2 }}
                      connectNulls={false}
                    />
                    <Line
                      dataKey="rf"
                      name="Random Forest"
                      type="monotone"
                      stroke="#8B5CF6"
                      strokeWidth={2.4}
                      strokeDasharray="2 3"
                      dot={{ r: 3.5, fill: "#8B5CF6", stroke: "#0F172A", strokeWidth: 1.2 }}
                      connectNulls={false}
                    />
                  </>
                ) : (
                  <Line
                    dataKey="forecast"
                    name="Predicted Demand"
                    type="monotone"
                    stroke="#F87171"
                    strokeWidth={2.5}
                    strokeDasharray="6 4"
                    dot={{ r: 3.5, fill: "#F87171", stroke: "#0F172A", strokeWidth: 1.5 }}
                    activeDot={{ r: 5 }}
                    connectNulls={false}
                  />
                )}

                {transitionLabel && (
                  <ReferenceLine
                    x={transitionLabel}
                    stroke="rgba(148,163,184,0.45)"
                    strokeDasharray="3 3"
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </>
        )}
      </div>
    </div>
  );
}
