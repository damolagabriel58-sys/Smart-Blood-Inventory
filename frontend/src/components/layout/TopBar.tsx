import { Bell, ChevronDown, Menu, Moon, Sun } from "lucide-react";

interface TopBarProps {
  title?: string;
  subtitle?: string;
  alertCount?: number;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onMenuClick?: () => void;
}

export function TopBar({
  title = "Dashboard",
  subtitle = "Overview of blood demand, inventory, wastage and recommendations",
  alertCount = 2,
  theme,
  onToggleTheme,
  onMenuClick,
}: TopBarProps) {
  return (
    <header className="db-topbar">
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button className="db-hamburger" onClick={onMenuClick} aria-label="Toggle navigation">
          <Menu size={18} />
        </button>
        <div className="db-topbar-left">
          <h1 className="db-topbar-title">{title}</h1>
          <p className="db-topbar-subtitle">{subtitle}</p>
        </div>
      </div>

      <div className="db-topbar-right">
        <div className="db-topbar-date" role="button" tabIndex={0} aria-label="Date range filter">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
          </svg>
          Jan 1, 2024 – Oct 31, 2026
          <ChevronDown size={12} style={{ color: "var(--text-muted)" }} />
        </div>

        <button
          className="db-topbar-icon-btn"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
          title={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
        >
          {theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
        </button>

        <button className="db-topbar-icon-btn" aria-label={`${alertCount} notifications`}>
          <Bell size={16} />
          {alertCount > 0 && <span className="db-notif-dot" aria-hidden="true" />}
        </button>

        <button className="db-topbar-user" aria-label="User menu">
          <div className="db-avatar" aria-hidden="true">BB</div>
          <span>Blood Bank Admin</span>
          <ChevronDown size={12} style={{ color: "var(--text-muted)" }} />
        </button>
      </div>
    </header>
  );
}
