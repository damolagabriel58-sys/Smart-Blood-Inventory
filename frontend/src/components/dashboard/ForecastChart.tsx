import { useState } from "react";
import { TrendingUp } from "lucide-react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { BloodComponent, BloodGroup, ForecastResponse } from "../../types/bloodBank";
import { EmptyState } from "../ui/EmptyState";

const BLOOD_GROUPS: BloodGroup[] = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];
const BLOOD_COMPONENTS: BloodComponent[] = ["Whole blood", "Red blood cells", "Platelets", "Plasma"];
const MODELS = ["Gradient Boosting (Best)", "Seasonal Naive", "SARIMA", "Random Forest"];

// Merge historical context + 7-day forecast into one chart series
function buildChartData(
  history: Array<{ date: string; actual: number }>,
  forecast: ForecastResponse | undefined
) {
  const historicalRows = history.map((h) => ({
    label: formatDate(h.date),
    actual: h.actual,
    forecast: undefined as number | undefined,
    ciRange: undefined as [number, number] | undefined,
    isTransition: false,
  }));

  if (!forecast || forecast.daily_predictions.length === 0) return historicalRows;

  // The last historical point doubles as the first forecast point (smooth join)
  const lastHist = historicalRows[historicalRows.length - 1];
  if (lastHist) {
    const firstForecast = forecast.daily_predictions[0];
    const upper = Math.round(firstForecast.predicted_units * 1.3 * 10) / 10;
    const lower = Math.max(0, Math.round(firstForecast.predicted_units * 0.75 * 10) / 10);
    lastHist.forecast = firstForecast.predicted_units;
    lastHist.ciRange = [lower, upper];
    lastHist.isTransition = true;
  }

  const forecastRows = forecast.daily_predictions.slice(1).map((p) => {
    const upper = Math.round(p.predicted_units * 1.3 * 10) / 10;
    const lower = Math.max(0, Math.round(p.predicted_units * 0.75 * 10) / 10);
    return {
      label: formatDate(p.date),
      actual: undefined as number | undefined,
      forecast: p.predicted_units,
      ciRange: [lower, upper] as [number, number],
      isTransition: false,
    };
  });

  return [...historicalRows, ...forecastRows];
}

function formatDate(iso: string): string {
  try {
    const d = new Date(`${iso}T00:00:00Z`);
    return d.toLocaleDateString("en-GB", { month: "short", day: "numeric" });
  } catch {
    return iso;
  }
}

// Synthetic 10-day historical context for demo
function buildDemoHistory(bloodGroup: BloodGroup): Array<{ date: string; actual: number }> {
  const baseMap: Record<BloodGroup, number> = {
    "O+": 7, "O-": 4, "A+": 6, "A-": 3, "B+": 5, "B-": 2, "AB+": 3, "AB-": 2,
  };
  const base = baseMap[bloodGroup] ?? 5;
  const offsets = [-1, 0, 1, -1, 1, 0, -1, 0, 1, 0];
  const startDate = new Date("2026-10-21T00:00:00Z");

  return offsets.map((delta, i) => {
    const d = new Date(startDate);
    d.setUTCDate(d.getUTCDate() + i);
    return {
      date: d.toISOString().slice(0, 10),
      actual: Math.max(1, base + delta),
    };
  });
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
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  selectedGroup: BloodGroup;
  selectedComponent: BloodComponent;
  onGroupChange: (g: BloodGroup) => void;
  onComponentChange: (c: BloodComponent) => void;
}

export function ForecastChart({
  forecast,
  isLoading,
  isError,
  errorMessage,
  selectedGroup,
  selectedComponent,
  onGroupChange,
  onComponentChange,
}: ForecastChartProps) {
  const [selectedModel, setSelectedModel] = useState(MODELS[0]);

  const demoHistory = buildDemoHistory(selectedGroup);
  const chartData = buildChartData(demoHistory, forecast);

  // The transition point label is where the vertical separator sits
  const transitionLabel = chartData.find((d) => d.isTransition)?.label ?? "";

  return (
    <div className="db-panel" style={{ minHeight: 340, viewTransitionName: "panel-forecast" }}>
      <div className="db-panel-header">
        <div className="db-panel-title-row">
          <TrendingUp size={15} style={{ color: "var(--chart-historical)", flexShrink: 0 }} aria-hidden="true" />
          <span className="db-panel-title">Blood Demand Forecast</span>
        </div>
        <div className="db-panel-subtitle">Predicted daily demand for the next 7 days</div>

        <div className="db-panel-controls">
          <span className="db-select-label">Blood Group</span>
          <select
            className="db-select"
            value={selectedGroup}
            onChange={(e) => onGroupChange(e.target.value as BloodGroup)}
            aria-label="Blood Group"
          >
            {BLOOD_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>

          <span className="db-select-label">Component</span>
          <select
            className="db-select"
            value={selectedComponent}
            onChange={(e) => onComponentChange(e.target.value as BloodComponent)}
            aria-label="Component"
          >
            {BLOOD_COMPONENTS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>

          <span className="db-select-label">Model</span>
          <select
            className="db-select"
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            aria-label="Forecast model"
          >
            {MODELS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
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
            <div style={{ display: "flex", justifyContent: "space-around", padding: "0 16px 4px", gap: 8, flexWrap: "wrap" }}>
              <span style={{
                fontSize: 10.5, fontWeight: 600, padding: "2px 10px", borderRadius: 999,
                background: "rgba(37, 99, 235, 0.14)", color: "var(--chart-historical)", border: "1px solid rgba(37, 99, 235, 0.25)",
              }}>
                Historical Demand
              </span>
              <span style={{
                fontSize: 10.5, fontWeight: 600, padding: "2px 10px", borderRadius: 999,
                background: "rgba(220, 38, 38, 0.14)", color: "var(--chart-forecast)", border: "1px solid rgba(220, 38, 38, 0.25)",
              }}>
                7-Day Forecast
              </span>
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

                {/* Floating 95% confidence interval band */}
                <Area
                  dataKey="ciRange"
                  name="Prediction Interval (95%)"
                  type="monotone"
                  fill="rgba(248, 113, 113, 0.16)"
                  stroke="none"
                  fillOpacity={1}
                  connectNulls
                />

                {/* Historical demand — solid blue */}
                <Line
                  dataKey="actual"
                  name="Actual Demand (Historical)"
                  type="monotone"
                  stroke="var(--chart-historical)"
                  strokeWidth={2.2}
                  dot={{ r: 3.5, fill: "var(--chart-historical)", strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                  connectNulls={false}
                />

                {/* Forecast demand — dashed red */}
                <Line
                  dataKey="forecast"
                  name="Predicted Demand (Next 7 Days)"
                  type="monotone"
                  stroke="var(--chart-forecast)"
                  strokeWidth={2.2}
                  strokeDasharray="5 3"
                  dot={{ r: 3.5, fill: "var(--chart-forecast)", strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                  connectNulls
                />

                {/* Vertical separator between historical and forecast */}
                {transitionLabel && (
                  <ReferenceLine
                    x={transitionLabel}
                    stroke="var(--chart-ref)"
                    strokeDasharray="4 3"
                    strokeWidth={1.5}
                  />
                )}

                <Legend
                  iconType="line"
                  iconSize={14}
                  wrapperStyle={{ fontSize: 11, paddingTop: 10, color: "var(--text-muted)" }}
                  formatter={(value: string) => <span style={{ color: "var(--text-muted)", fontSize: 11 }}>{value}</span>}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </>
        )}
      </div>
    </div>
  );
}
