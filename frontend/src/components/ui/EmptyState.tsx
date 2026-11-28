import type { ReactNode } from "react";

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
}

export function EmptyState({ icon, title, description }: EmptyStateProps) {
  return (
    <div className="db-empty">
      <div className="db-empty-icon">{icon}</div>
      <p className="db-empty-title">{title}</p>
      <p className="db-empty-desc">{description}</p>
    </div>
  );
}
