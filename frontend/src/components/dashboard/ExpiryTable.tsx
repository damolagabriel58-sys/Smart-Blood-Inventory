import { AlertTriangle, Calendar } from "lucide-react";
import type { AlertsResponse } from "../../types/bloodBank";
import { EmptyState } from "../ui/EmptyState";
import { InfoTooltip } from "../ui/InfoTooltip";

interface ExpiryTableProps {
  alerts?: AlertsResponse;
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
}

function severityBadge(sev: string, daysLeft: number) {
  if (sev === "expired" || daysLeft < 0)  return <span className="db-badge db-badge-expired">Expired</span>;
  if (sev === "urgent"  || daysLeft <= 3)  return <span className="db-badge db-badge-urgent">Urgent</span>;
  if (sev === "warning" || daysLeft <= 7)  return <span className="db-badge db-badge-near">Near Expiry</span>;
  return                                          <span className="db-badge db-badge-normal">Normal</span>;
}

export function ExpiryTable({ alerts, isLoading, isError, onRetry }: ExpiryTableProps) {
  const rows = alerts
    ? alerts.expiry_alerts.map((a) => ({
        unit_id:    a.unit_id,
        blood_group: a.blood_group,
        component:  a.blood_component,
        days_left:  a.days_remaining,
        severity:   a.severity,
      }))
    : [];

  return (
    <div className="db-panel" style={{ viewTransitionName: "panel-expiry" }}>
      <div className="db-panel-header">
        <div className="db-panel-title-row">
          <Calendar size={15} style={{ color: "#D97706", flexShrink: 0 }} aria-hidden="true" />
          <span className="db-panel-title">Expiry Monitoring</span>
          <InfoTooltip
            label="Expiry severity levels"
            text="Available units nearing expiration: Urgent = 3 days or less; Near Expiry = 4 to 7 days; Expired = past expiry date and needs disposal."
          />
        </div>
        <div className="db-panel-subtitle">Blood units approaching expiry</div>
      </div>

      <div className="db-panel-body" style={{ padding: 0, overflow: "auto" }}>
        {isLoading ? (
          <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="db-skeleton" style={{ height: 26, borderRadius: 4 }} />
            ))}
          </div>
        ) : isError ? (
          <EmptyState
            icon={<AlertTriangle size={22} />}
            title="Unable to load expiry alerts"
            description="Could not reach the forecasting service for expiry checks."
            variant="error"
            action={onRetry ? { label: "Retry", onClick: onRetry } : undefined}
          />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Calendar size={22} />}
            title="No near-expiry units"
            description="All available units have sufficient shelf life."
          />
        ) : (
          <table className="db-table">
            <thead>
              <tr>
                <th>Unit ID</th>
                <th>Blood Group</th>
                <th>Component</th>
                <th style={{ textAlign: "right" }}>Days Left</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.unit_id}>
                  <td style={{ fontFamily: "monospace", fontSize: 11 }}>{r.unit_id}</td>
                  <td><strong>{r.blood_group}</strong></td>
                  <td>{r.component}</td>
                  <td style={{ textAlign: "right", fontWeight: 600, color: r.days_left <= 0 ? "#FCA5A5" : r.days_left <= 7 ? "#FDE68A" : "var(--text)" }}>
                    {r.days_left < 0 ? `${r.days_left}` : r.days_left}
                  </td>
                  <td>{severityBadge(r.severity, r.days_left)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
