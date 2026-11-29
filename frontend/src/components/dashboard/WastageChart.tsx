import { AlertTriangle, BarChart3 } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { WastageReport } from "../../types/bloodBank";
import { EmptyState } from "../ui/EmptyState";
import { InfoTooltip } from "../ui/InfoTooltip";

interface WastageChartProps {
  report?: WastageReport;
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
}

function CustomTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ value: number }>; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div style={{
      background: "var(--tooltip-bg)",
      border: "1px solid var(--tooltip-border)",
      borderRadius: 8,
      padding: "7px 11px",
      fontSize: 12,
      boxShadow: "var(--shadow)",
      backdropFilter: "blur(12px)",
    }}>
      <div style={{ color: "var(--text-muted)", marginBottom: 2 }}>{label?.replace(/\n/g, " ")}</div>
      <div style={{ fontWeight: 700, color: "var(--chart-forecast)" }}>{payload[0].value.toLocaleString()} units</div>
    </div>
  );
}

export function WastageChart({ report, isLoading, isError, onRetry }: WastageChartProps) {
  const chartData = report
    ? report.by_component.map((c) => ({
        label: c.blood_component.replace("Red blood cells", "Red\nBlood\nCells").replace("Whole blood", "Whole\nBlood"),
        count: c.count,
      }))
    : [];

  const total = chartData.reduce((s, d) => s + d.count, 0);
  const topItem = chartData[0];
  const topPct = total > 0 && topItem ? ((topItem.count / total) * 100).toFixed(0) : "0";

  return (
    <div className="db-panel" style={{ viewTransitionName: "panel-wastage" }}>
      <div className="db-panel-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
        <div>
          <div className="db-panel-title-row">
            <BarChart3 size={15} style={{ color: "#F87171", flexShrink: 0 }} aria-hidden="true" />
            <span className="db-panel-title">Wastage Analysis</span>
            <InfoTooltip
              label="Wastage analysis details"
              text="Disposed units grouped by blood component (expired, damaged, or storage issues). Hover bars for exact unit counts."
            />
          </div>
          <div className="db-panel-subtitle">Wastage by Blood Component</div>
        </div>
        {topItem && (
          <span className="db-badge db-badge-low" style={{ fontSize: 10.5 }}>
            {topItem.label.replace(/\n/g, " ")} {topPct}%
          </span>
        )}
      </div>

      <div className="db-panel-body" style={{ padding: "12px 8px 4px" }}>
        {isLoading ? (
          <div className="db-skeleton" style={{ width: "100%", height: 180, borderRadius: 8 }} />
        ) : isError ? (
          <EmptyState
            icon={<AlertTriangle size={22} />}
            title="Unable to load wastage data"
            description="Could not fetch wastage breakdown from the database."
            variant="error"
            action={onRetry ? { label: "Retry", onClick: onRetry } : undefined}
          />
        ) : chartData.length === 0 ? (
          <EmptyState
            icon={<BarChart3 size={22} />}
            title="No wastage data"
            description="Wastage records will appear here once units are disposed."
          />
        ) : (
          <ResponsiveContainer width="100%" height={190}>
            <BarChart data={chartData} margin={{ top: 14, right: 8, left: -18, bottom: 0 }} barSize={34}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10, fill: "var(--chart-tick)" }}
                axisLine={false}
                tickLine={false}
                interval={0}
              />
              <YAxis
                tick={{ fontSize: 10, fill: "var(--chart-tick)" }}
                axisLine={false}
                tickLine={false}
                width={34}
              />
              <Tooltip content={<CustomTooltip />} cursor={{ fill: "rgba(34,197,94,0.06)" }} />
              <Bar dataKey="count" name="Units Wasted" radius={[5, 5, 0, 0]} label={{
                position: "top",
                fontSize: 10,
                fill: "var(--text)",
                fontWeight: 700,
                formatter: (v: number) => v.toLocaleString(),
              }}>
                {chartData.map((_, idx) => (
                  <Cell
                    key={idx}
                    fill={idx === 0 ? "#EF4444" : "#F87171"}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
