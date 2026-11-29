import { AlertTriangle, Layers } from "lucide-react";
import type { BloodGroup, StockSummary } from "../../types/bloodBank";
import { EmptyState } from "../ui/EmptyState";
import { InfoTooltip } from "../ui/InfoTooltip";

const GROUP_ORDER: BloodGroup[] = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];

interface GroupedStockRow {
  blood_group: BloodGroup;
  available_units: number;
  minimum_threshold: number;
  low_components: number;
}

function statusBadge(row: GroupedStockRow) {
  if (row.available_units <= 0)                          return <span className="db-badge db-badge-low">Out of Stock</span>;
  if (row.available_units < row.minimum_threshold || row.low_components > 0)
                                                         return <span className="db-badge db-badge-low">Low Stock</span>;
  if (row.available_units < row.minimum_threshold * 1.3) return <span className="db-badge db-badge-near">Near Low</span>;
  return                                                        <span className="db-badge db-badge-suf">Sufficient</span>;
}

interface InventoryTableProps {
  summaries?: StockSummary[];
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
}

export function InventoryTable({ summaries, isLoading, isError, onRetry }: InventoryTableProps) {
  const byGroup = new Map<BloodGroup, GroupedStockRow>();
  for (const s of summaries ?? []) {
    const existing = byGroup.get(s.blood_group);
    if (existing) {
      existing.available_units += s.available_units;
      existing.minimum_threshold += s.minimum_threshold;
      if (s.is_low_stock) existing.low_components += 1;
    } else {
      byGroup.set(s.blood_group, {
        blood_group: s.blood_group,
        available_units: s.available_units,
        minimum_threshold: s.minimum_threshold,
        low_components: s.is_low_stock ? 1 : 0,
      });
    }
  }

  const rows: GroupedStockRow[] = GROUP_ORDER
    .map((g) => byGroup.get(g))
    .filter((r): r is GroupedStockRow => Boolean(r));

  return (
    <div className="db-panel" style={{ viewTransitionName: "panel-inventory" }}>
      <div className="db-panel-header">
        <div className="db-panel-title-row">
          <Layers size={15} style={{ color: "#7C3AED", flexShrink: 0 }} aria-hidden="true" />
          <span className="db-panel-title">Current Inventory by Blood Group</span>
          <InfoTooltip
            label="Inventory status calculation"
            text="Aggregates non-expired available units across all 4 components for each blood group compared against combined minimum thresholds. Low Stock = below minimum or a component is low."
          />
        </div>
        <div className="db-panel-subtitle">(All Components)</div>
      </div>

      <div className="db-panel-body" style={{ padding: 0, overflow: "auto" }}>
        {isLoading ? (
          <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="db-skeleton" style={{ height: 28, borderRadius: 4 }} />
            ))}
          </div>
        ) : isError ? (
          <EmptyState
            icon={<AlertTriangle size={22} />}
            title="Unable to load inventory"
            description="Could not fetch current stock summary from the database."
            variant="error"
            action={onRetry ? { label: "Retry", onClick: onRetry } : undefined}
          />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Layers size={22} />}
            title="No inventory categories found"
            description="Blood group inventory levels will appear here once stock is recorded."
          />
        ) : (
          <table className="db-table">
            <thead>
              <tr>
                <th>Blood Group</th>
                <th style={{ textAlign: "right" }}>Available</th>
                <th style={{ textAlign: "right" }}>Min Stock</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const pct = Math.min(100, Math.round((r.available_units / Math.max(1, r.minimum_threshold * 1.4)) * 100));
                const isLow = r.available_units <= 0 || r.available_units < r.minimum_threshold || r.low_components > 0;
                const barColor = isLow
                  ? "var(--kpi-rose-accent)"
                  : r.available_units < r.minimum_threshold * 1.3
                    ? "var(--kpi-amber-accent)"
                    : "var(--kpi-green-accent)";
                return (
                  <tr key={r.blood_group}>
                    <td>
                      <strong>{r.blood_group}</strong>
                      <div className="db-mini-bar" aria-hidden="true">
                        <div className="db-mini-bar-fill" style={{ width: `${pct}%`, background: barColor }} />
                      </div>
                    </td>
                    <td style={{ textAlign: "right", fontWeight: 600 }}>{r.available_units}</td>
                    <td style={{ textAlign: "right", color: "var(--text-muted)" }}>{r.minimum_threshold}</td>
                    <td>{statusBadge(r)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
