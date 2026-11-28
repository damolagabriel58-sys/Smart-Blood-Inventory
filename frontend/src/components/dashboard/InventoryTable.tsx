import { Layers } from "lucide-react";
import type { BloodGroup, StockSummary } from "../../types/bloodBank";

function statusBadge(s: StockSummary) {
  if (s.available_units <= 0)                                return <span className="db-badge db-badge-low">Out of Stock</span>;
  if (s.is_low_stock)                                        return <span className="db-badge db-badge-low">Low Stock</span>;
  if (s.available_units < s.minimum_threshold * 1.3)        return <span className="db-badge db-badge-near">Near Low</span>;
  return                                                            <span className="db-badge db-badge-suf">Sufficient</span>;
}

// Demo fallback rows when Supabase isn't connected yet
const DEMO_ROWS: Array<{ blood_group: BloodGroup; available: number; minimum: number }> = [
  { blood_group: "O+",  available: 42, minimum: 60 },
  { blood_group: "A+",  available: 35, minimum: 30 },
  { blood_group: "B+",  available: 18, minimum: 30 },
  { blood_group: "AB+", available: 12, minimum: 10 },
  { blood_group: "O-",  available:  8, minimum: 15 },
  { blood_group: "A-",  available: 14, minimum: 15 },
  { blood_group: "B-",  available: 10, minimum: 15 },
  { blood_group: "AB-", available:  9, minimum: 10 },
];

interface InventoryTableProps {
  summaries?: StockSummary[];
  isLoading?: boolean;
}

export function InventoryTable({ summaries, isLoading }: InventoryTableProps) {
  const useLive = summaries && summaries.length > 0;

  return (
    <div className="db-panel" style={{ viewTransitionName: "panel-inventory" }}>
      <div className="db-panel-header">
        <div className="db-panel-title-row">
          <Layers size={15} style={{ color: "#7C3AED", flexShrink: 0 }} aria-hidden="true" />
          <span className="db-panel-title">Current Inventory by Blood Group</span>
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
              {useLive
                ? summaries.map((s) => {
                    const pct = Math.min(100, Math.round((s.available_units / Math.max(1, s.minimum_threshold * 1.4)) * 100));
                    const barColor = s.available_units <= 0 || s.is_low_stock
                      ? "var(--kpi-rose-accent)"
                      : s.available_units < s.minimum_threshold * 1.3
                        ? "var(--kpi-amber-accent)"
                        : "var(--kpi-green-accent)";
                    return (
                      <tr key={s.category_id}>
                        <td>
                          <strong>{s.blood_group}</strong>
                          <div className="db-mini-bar" aria-hidden="true">
                            <div className="db-mini-bar-fill" style={{ width: `${pct}%`, background: barColor }} />
                          </div>
                        </td>
                        <td style={{ textAlign: "right", fontWeight: 600 }}>{s.available_units}</td>
                        <td style={{ textAlign: "right", color: "var(--text-muted)" }}>{s.minimum_threshold}</td>
                        <td>{statusBadge(s)}</td>
                      </tr>
                    );
                  })
                : DEMO_ROWS.map((r) => {
                    const isLow  = r.available < r.minimum;
                    const isNear = !isLow && r.available < r.minimum * 1.3;
                    const pct = Math.min(100, Math.round((r.available / Math.max(1, r.minimum * 1.4)) * 100));
                    const barColor = isLow ? "var(--kpi-rose-accent)" : isNear ? "var(--kpi-amber-accent)" : "var(--kpi-green-accent)";
                    return (
                      <tr key={r.blood_group}>
                        <td>
                          <strong>{r.blood_group}</strong>
                          <div className="db-mini-bar" aria-hidden="true">
                            <div className="db-mini-bar-fill" style={{ width: `${pct}%`, background: barColor }} />
                          </div>
                        </td>
                        <td style={{ textAlign: "right", fontWeight: 600 }}>{r.available}</td>
                        <td style={{ textAlign: "right", color: "var(--text-muted)" }}>{r.minimum}</td>
                        <td>
                          {isLow
                            ? <span className="db-badge db-badge-low">Low Stock</span>
                            : isNear
                              ? <span className="db-badge db-badge-near">Near Low</span>
                              : <span className="db-badge db-badge-suf">Sufficient</span>}
                        </td>
                      </tr>
                    );
                  })
              }
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
