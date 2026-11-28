import { Truck } from "lucide-react";
import type { RecommendationsResponse } from "../../types/bloodBank";
import { EmptyState } from "../ui/EmptyState";

const DEMO_RECS = [
  { blood_group: "O+", component: "Red Blood Cells", predicted_demand: 60, usable_supply: 35, recommended: 25 },
  { blood_group: "B+", component: "Platelets",       predicted_demand: 28, usable_supply: 10, recommended: 18 },
  { blood_group: "O-", component: "Whole Blood",     predicted_demand: 20, usable_supply:  8, recommended: 12 },
];

interface ReplenishmentPanelProps {
  recommendations?: RecommendationsResponse;
  isLoading?: boolean;
  onGeneratePlan?: () => void;
  isPlanPending?: boolean;
  showAll?: boolean;
}

export function ReplenishmentPanel({
  recommendations,
  isLoading,
  onGeneratePlan,
  isPlanPending,
  showAll = false,
}: ReplenishmentPanelProps) {
  const liveRecs = recommendations?.recommendations ?? [];
  const sliced = showAll ? liveRecs : liveRecs.slice(0, 5);
  const rows = sliced.length > 0
    ? sliced.map((r) => ({
        blood_group:      r.blood_group,
        component:        r.blood_component,
        predicted_demand: r.forecast_demand_7d,
        usable_supply:    r.current_eligible_stock,
        recommended:      r.recommended_units,
      }))
    : DEMO_RECS;

  return (
    <div className="db-panel" style={{ viewTransitionName: "panel-replenishment" }}>
      <div className="db-panel-header">
        <div className="db-panel-title-row">
          <Truck size={15} style={{ color: "var(--accent)", flexShrink: 0 }} aria-hidden="true" />
          <span className="db-panel-title">Replenishment Recommendation</span>
        </div>
        <div className="db-panel-subtitle">Recommend additional units for the next 7 days</div>
      </div>

      <div className="db-panel-body" style={{ padding: 0, display: "flex", flexDirection: "column" }}>
        {isLoading ? (
          <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="db-skeleton" style={{ height: 26, borderRadius: 4 }} />
            ))}
          </div>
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
                  <th style={{ textAlign: "right" }}>Predicted</th>
                  <th style={{ textAlign: "right" }}>Usable</th>
                  <th style={{ textAlign: "right" }}>Order</th>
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
                      <td style={{ textAlign: "right" }}>
                        {r.recommended > 0
                          ? <span className="db-badge db-badge-order">{r.recommended} units</span>
                          : <span className="db-badge db-badge-suf">Adequate</span>
                        }
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div style={{ padding: "12px 15px 15px", display: "flex", justifyContent: "flex-start" }}>
          <button
            className="db-btn-primary"
            onClick={onGeneratePlan}
            disabled={isPlanPending}
          >
            <Truck size={15} aria-hidden="true" />
            {isPlanPending ? "Generating..." : "Generate Full Replenishment Plan"}
          </button>
        </div>
      </div>
    </div>
  );
}
