import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  variant?: "empty" | "error";
  action?: {
    label: string;
    onClick: () => void;
  };
}

export function EmptyState({
  icon,
  title,
  description,
  variant = "empty",
  action,
}: EmptyStateProps) {
  return (
    <div className={`db-empty ${variant === "error" ? "db-empty-error" : ""}`}>
      <div className="db-empty-icon">{icon}</div>
      <p className="db-empty-title">{title}</p>
      <p className="db-empty-desc">{description}</p>
      {action && (
        <button
          type="button"
          className="db-btn-ghost"
          onClick={action.onClick}
          style={{ marginTop: 10 }}
        >
          <RefreshCw size={13} aria-hidden="true" />
          {action.label}
        </button>
      )}
    </div>
  );
}
