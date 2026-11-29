import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Bot,
  Calendar,
  CheckCheck,
  ChevronDown,
  Menu,
  Moon,
  RefreshCw,
  Settings,
  Sun,
  Truck,
  Volume2,
  VolumeX,
} from "lucide-react";
import { ProgressButton } from "../ui/ProgressButton";

export type DateRangeKey = "full" | "90d" | "30d" | "ytd";

export interface DateRangeOption {
  key: DateRangeKey;
  label: string;
  startDate: string;
  endDate: string;
}

export const DATE_RANGE_OPTIONS: DateRangeOption[] = [
  { key: "full", label: "Jan 1, 2024 – Oct 31, 2026", startDate: "2024-01-01", endDate: "2026-10-31" },
  { key: "ytd", label: "2026 YTD (Jan – Oct 2026)", startDate: "2026-01-01", endDate: "2026-10-31" },
  { key: "90d", label: "Last 90 Days (Aug – Oct)", startDate: "2026-08-03", endDate: "2026-10-31" },
  { key: "30d", label: "Last 30 Days (Oct 2026)", startDate: "2026-10-02", endDate: "2026-10-31" },
];

export interface DashboardNotification {
  id: string;
  title: string;
  detail: string;
  severity: "critical" | "warning" | "info";
  section: "shortage" | "expiry" | "replenishment" | "settings";
  timestamp?: string;
}

interface TopBarProps {
  title?: string;
  subtitle?: string;
  notifications: DashboardNotification[];
  theme: "light" | "dark";
  showBack?: boolean;
  onBack?: () => void;
  onToggleTheme: () => void;
  onMenuClick?: () => void;
  dateRangeKey: DateRangeKey;
  onDateRangeChange: (key: DateRangeKey) => void;
  onSyncAll: () => void;
  isSyncing: boolean;
  lastSyncedAt: Date | null;
  autoRefreshMs: number;
  onAutoRefreshChange: (ms: number) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onNavigateSection: (s: "shortage" | "expiry" | "replenishment" | "settings") => void;
}

export function TopBar({
  title = "Dashboard",
  subtitle = "Overview of blood demand, inventory, wastage and recommendations",
  notifications,
  theme,
  showBack = false,
  onBack,
  onToggleTheme,
  onMenuClick,
  dateRangeKey,
  onDateRangeChange,
  onSyncAll,
  isSyncing,
  lastSyncedAt,
  autoRefreshMs,
  onAutoRefreshChange,
  soundEnabled,
  onToggleSound,
  onNavigateSection,
}: TopBarProps) {
  const [openMenu, setOpenMenu] = useState<"date" | "notif" | "user" | "sync" | null>(null);
  const [readIds, setReadIds] = useState<Record<string, boolean>>({});
  const rightRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (rightRef.current && !rightRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const unreadCount = notifications.filter((n) => !readIds[n.id]).length;
  const activeRange = DATE_RANGE_OPTIONS.find((r) => r.key === dateRangeKey) ?? DATE_RANGE_OPTIONS[0];
  const lastSyncStr = lastSyncedAt
    ? lastSyncedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : "Pending";

  const markAllRead = () => {
    const next: Record<string, boolean> = {};
    for (const n of notifications) next[n.id] = true;
    setReadIds(next);
  };

  const severityIcon = (sev: DashboardNotification["severity"]) => {
    if (sev === "critical") return <AlertTriangle size={14} style={{ color: "#EF4444", flexShrink: 0, marginTop: 2 }} />;
    if (sev === "warning") return <Calendar size={14} style={{ color: "#F59E0B", flexShrink: 0, marginTop: 2 }} />;
    return <Truck size={14} style={{ color: "var(--accent)", flexShrink: 0, marginTop: 2 }} />;
  };

  return (
    <header className="db-topbar">
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button
          className="db-hamburger"
          onClick={onMenuClick}
          aria-label="Toggle navigation"
          title="Open navigation menu"
        >
          <Menu size={18} />
        </button>
        {showBack && onBack && (
          <button
            className="db-topbar-icon-btn"
            onClick={onBack}
            aria-label="Go back"
            title="Return to previous view"
          >
            <ArrowLeft size={16} />
          </button>
        )}
        <div className="db-topbar-left">
          <h1 className="db-topbar-title">{title}</h1>
          <p className="db-topbar-subtitle">{subtitle}</p>
        </div>
      </div>

      <div className="db-topbar-right" ref={rightRef}>
        {/* Date range selector */}
        <div className="db-popover-anchor">
          <button
            type="button"
            className="db-topbar-date"
            onClick={() => setOpenMenu((m) => (m === "date" ? null : "date"))}
            aria-label="Select KPI and wastage date range"
            aria-expanded={openMenu === "date"}
            title="Filter KPIs and wastage analytics by reporting window"
          >
            <Calendar size={13} aria-hidden="true" />
            <span>{activeRange.label}</span>
            <ChevronDown size={12} style={{ color: "var(--text-muted)" }} />
          </button>

          {openMenu === "date" && (
            <div className="db-popover db-popover-sm" role="menu">
              <div className="db-popover-head">
                <span>Reporting Window</span>
              </div>
              <div className="db-popover-body">
                {DATE_RANGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    className={`db-notif-item${opt.key === dateRangeKey ? " unread" : ""}`}
                    onClick={() => {
                      onDateRangeChange(opt.key);
                      setOpenMenu(null);
                    }}
                  >
                    <div style={{ fontSize: 12, fontWeight: opt.key === dateRangeKey ? 700 : 500 }}>
                      {opt.label}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Full Dashboard Sync + Auto-Refresh */}
        <div className="db-popover-anchor" style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <ProgressButton
            className="db-sync-pill"
            loading={isSyncing}
            loadingLabel="Syncing"
            onClick={onSyncAll}
            title={`Refresh all dashboard data now (Last synced: ${lastSyncStr})`}
            aria-label="Sync full dashboard"
          >
            <RefreshCw size={13} className={isSyncing ? "db-spin" : ""} aria-hidden="true" />
            <span>Update All</span>
          </ProgressButton>

          <button
            type="button"
            className="db-topbar-icon-btn"
            onClick={() => setOpenMenu((m) => (m === "sync" ? null : "sync"))}
            aria-label="Configure automatic dashboard refresh"
            aria-expanded={openMenu === "sync"}
            title={`Auto-refresh schedule (currently: ${autoRefreshMs > 0 ? `${autoRefreshMs / 1000}s` : "Off"})`}
          >
            <Bot size={15} style={{ color: autoRefreshMs > 0 ? "var(--accent)" : undefined }} />
          </button>

          {openMenu === "sync" && (
            <div className="db-popover db-popover-sm" role="menu">
              <div className="db-popover-head">
                <span>Live Auto-Update</span>
                <span style={{ fontSize: 10.5, color: "var(--text-muted)", fontWeight: 500 }}>
                  {lastSyncStr}
                </span>
              </div>
              <div className="db-popover-body">
                {[
                  { label: "Manual only (Off)", ms: 0 },
                  { label: "Every 30 seconds", ms: 30_000 },
                  { label: "Every 1 minute", ms: 60_000 },
                  { label: "Every 5 minutes", ms: 300_000 },
                ].map((opt) => (
                  <button
                    key={opt.ms}
                    type="button"
                    className={`db-notif-item${autoRefreshMs === opt.ms ? " unread" : ""}`}
                    onClick={() => {
                      onAutoRefreshChange(opt.ms);
                      setOpenMenu(null);
                    }}
                  >
                    <span style={{ fontSize: 12, fontWeight: autoRefreshMs === opt.ms ? 700 : 500 }}>
                      {opt.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sound mute toggle */}
        <button
          type="button"
          className="db-topbar-icon-btn"
          onClick={onToggleSound}
          aria-label={soundEnabled ? "Mute click sound" : "Enable click sound"}
          title={soundEnabled ? "Click sound: Soft Chime (click to mute)" : "Click sound: Muted (click to enable)"}
        >
          {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
        </button>

        {/* Theme toggle */}
        <button
          type="button"
          className="db-topbar-icon-btn"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
          title={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
        >
          {theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
        </button>

        {/* Notifications Bell Drawer */}
        <div className="db-popover-anchor">
          <button
            type="button"
            className="db-topbar-icon-btn"
            onClick={() => setOpenMenu((m) => (m === "notif" ? null : "notif"))}
            aria-label={`${unreadCount} unread notifications`}
            aria-expanded={openMenu === "notif"}
            title="View active shortage, expiry, replenishment, and automation alerts"
          >
            <Bell size={16} />
            {unreadCount > 0 && <span className="db-notif-dot" aria-hidden="true" />}
          </button>

          {openMenu === "notif" && (
            <div className="db-popover" role="region" aria-label="Notifications">
              <div className="db-popover-head">
                <span>Notifications ({unreadCount} unread)</span>
                <div style={{ display: "flex", gap: 6 }}>
                  <ProgressButton
                    className="db-btn-sm"
                    loading={isSyncing}
                    loadingLabel="Syncing"
                    onClick={onSyncAll}
                    title="Refresh alerts and forecasts"
                  >
                    <RefreshCw size={11} className={isSyncing ? "db-spin" : ""} />
                    Sync
                  </ProgressButton>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      className="db-btn-sm"
                      onClick={markAllRead}
                      title="Mark all notifications as read"
                    >
                      <CheckCheck size={11} />
                      Read all
                    </button>
                  )}
                </div>
              </div>

              <div className="db-popover-body">
                {notifications.length === 0 ? (
                  <div style={{ padding: "18px 12px", textAlign: "center", fontSize: 12, color: "var(--text-muted)" }}>
                    No active operational alerts.
                  </div>
                ) : (
                  notifications.map((n) => {
                    const isUnread = !readIds[n.id];
                    return (
                      <button
                        key={n.id}
                        type="button"
                        className={`db-notif-item${isUnread ? " unread" : ""}`}
                        onClick={() => {
                          setReadIds((prev) => ({ ...prev, [n.id]: true }));
                          setOpenMenu(null);
                          onNavigateSection(n.section);
                        }}
                      >
                        {severityIcon(n.severity)}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 2 }}>{n.title}</div>
                          <div style={{ fontSize: 11.5, color: "var(--text-muted)", lineHeight: 1.4 }}>{n.detail}</div>
                          {n.timestamp && (
                            <div style={{ fontSize: 10, color: "var(--text-soft)", marginTop: 3 }}>{n.timestamp}</div>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* User profile popover */}
        <div className="db-popover-anchor">
          <button
            type="button"
            className="db-topbar-user"
            onClick={() => setOpenMenu((m) => (m === "user" ? null : "user"))}
            aria-label="User menu"
            aria-expanded={openMenu === "user"}
            title="Operator profile & workspace shortcuts"
          >
            <div className="db-avatar" aria-hidden="true">BB</div>
            <span>Blood Bank Admin</span>
            <ChevronDown size={12} style={{ color: "var(--text-muted)" }} />
          </button>

          {openMenu === "user" && (
            <div className="db-popover db-popover-sm" role="menu">
              <div className="db-popover-head">
                <span>Operator Session</span>
              </div>
              <div className="db-popover-body" style={{ padding: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 700 }}>Blood Bank Admin</div>
                <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 8 }}>
                  Full Inventory, Forecast & Automation Control
                </div>
                <button
                  type="button"
                  className="db-btn-sm"
                  style={{ width: "100%", justifyContent: "center" }}
                  onClick={() => {
                    setOpenMenu(null);
                    onNavigateSection("settings");
                  }}
                >
                  <Settings size={12} />
                  Automation & Settings
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
