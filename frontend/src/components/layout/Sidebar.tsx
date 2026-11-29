import {
  BarChart3,
  Box,
  Calendar,
  ChevronDown,
  Database,
  FileText,
  GitCompareArrows,
  LayoutDashboard,
  Settings,
  ShieldAlert,
  TrendingUp,
  Truck,
  Users,
} from "lucide-react";

type NavSection = "dashboard" | "forecast" | "inventory" | "shortage" | "wastage"
  | "expiry" | "replenishment" | "simulation" | "reports" | "data" | "users" | "settings";

interface SidebarProps {
  active: NavSection;
  onNavigate: (s: NavSection) => void;
  isOpen?: boolean;
}

const PRIMARY_NAV: Array<{ id: NavSection; label: string; tip: string; icon: React.ReactNode }> = [
  { id: "dashboard",     label: "Dashboard",            tip: "Live operational KPIs, demand forecast, expiry, and replenishment summary", icon: <LayoutDashboard size={16} /> },
  { id: "forecast",      label: "Demand Forecasting",   tip: "7-day forecasts & 3-model comparison (Gradient Boosting, SARIMAX, Random Forest)", icon: <TrendingUp size={16} /> },
  { id: "inventory",     label: "Inventory Management", tip: "Inspect FEFO stock queue, receive batches, issue or dispose blood units", icon: <Box size={16} /> },
  { id: "shortage",      label: "Shortage Assessment",  tip: "Low-stock threshold breaches and projected 7-day demand deficits", icon: <ShieldAlert size={16} /> },
  { id: "wastage",       label: "Wastage Analysis",     tip: "Wastage breakdown by component and disposal reason", icon: <BarChart3 size={16} /> },
  { id: "expiry",        label: "Expiry Monitoring",    tip: "Units expiring within the warning window or already expired", icon: <Calendar size={16} /> },
  { id: "replenishment", label: "Replenishment",        tip: "32-category order plan with coverage charts and CSV/JSON export", icon: <Truck size={16} /> },
  { id: "simulation",    label: "Policy Simulation",    tip: "Compare Baseline vs. AI-assisted policy replay on fulfilment and wastage", icon: <GitCompareArrows size={16} /> },
  { id: "reports",       label: "Reports",              tip: "Reconciliation metrics and operational JSON report export", icon: <FileText size={16} /> },
];

const SECONDARY_NAV: Array<{ id: NavSection; label: string; tip: string; icon: React.ReactNode; chevron?: boolean }> = [
  { id: "data",     label: "Data Management", tip: "Supabase ledger connection status and operational audit log", icon: <Database size={16} />, chevron: true },
  { id: "users",    label: "Users & Access",  tip: "Operator profiles and service permissions", icon: <Users size={16} /> },
  { id: "settings", label: "Settings",        tip: "Automation scheduler, expiry rules, and API endpoint configuration", icon: <Settings size={16} /> },
];

export function Sidebar({ active, onNavigate, isOpen }: SidebarProps) {
  return (
    <aside className={`db-sidebar${isOpen ? " open" : ""}`}>
      {/* Brand */}
      <div className="db-sidebar-brand">
        <div className="db-sidebar-brand-icon">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M12 2C8 7 5 10.5 5 14a7 7 0 0 0 14 0c0-3.5-3-7-7-12z" fill="rgba(255,255,255,0.92)" />
            <path d="M12 8C10 11 8.5 12.8 8.5 14.5a3.5 3.5 0 0 0 7 0C15.5 12.8 14 11 12 8z" fill="#EF4444" />
          </svg>
        </div>
        <div className="db-brand-text">
          <div className="db-brand-name">Smart Blood Bank</div>
          <div className="db-brand-sub">AI Inventory Management</div>
        </div>
      </div>

      {/* Scrollable nav */}
      <nav className="db-sidebar-nav" aria-label="Main navigation">
        {PRIMARY_NAV.map((item) => (
          <button
            key={item.id}
            className={`db-nav-item${active === item.id ? " active" : ""}`}
            onClick={() => onNavigate(item.id)}
            aria-current={active === item.id ? "page" : undefined}
            title={item.tip}
          >
            {item.icon}
            {item.label}
          </button>
        ))}

        <div className="db-nav-divider" />

        {SECONDARY_NAV.map((item) => (
          <button
            key={item.id}
            className={`db-nav-item${active === item.id ? " active" : ""}`}
            onClick={() => onNavigate(item.id)}
            aria-current={active === item.id ? "page" : undefined}
            title={item.tip}
          >
            {item.icon}
            {item.label}
            {item.chevron && (
              <ChevronDown size={13} className="db-nav-item-chevron" />
            )}
          </button>
        ))}
      </nav>

      {/* Medical illustration (looped blood-red drip + pulse animation) */}
      <div className="db-sidebar-illustration">
        <svg viewBox="0 0 220 160" width="220" height="160" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <ellipse cx="50"  cy="145" rx="100" ry="75" fill="rgba(30,64,175,0.55)" />
          <ellipse cx="185" cy="155" rx="80"  ry="65" fill="rgba(59,130,246,0.40)" />
          <ellipse cx="110" cy="135" rx="55"  ry="40" fill="rgba(23,37,84,0.35)" />

          <g className="db-drip-bag">
            <rect x="72" y="28" width="68" height="90" rx="14" fill="rgba(255,255,255,0.10)" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" />
            <rect x="88" y="22" width="36" height="13" rx="5" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.25)" strokeWidth="1" />
            <circle cx="106" cy="21" r="4" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="1.5" />
            <rect x="80" y="38" width="52" height="70" rx="9" fill="rgba(255,255,255,0.05)" />
            <g className="db-drip-cross">
              <rect x="93" y="62" width="26" height="8"  rx="3" fill="#EF4444" opacity="0.94" />
              <rect x="103" y="52" width="8"  height="28" rx="3" fill="#EF4444" opacity="0.94" />
            </g>
          </g>

          <line x1="106" y1="118" x2="106" y2="140" stroke="rgba(255,255,255,0.3)" strokeWidth="3" strokeLinecap="round" />
          <circle className="db-drip-drop" cx="106" cy="122" r="3.4" fill="#EF4444" />
          <circle cx="106" cy="143" r="3" fill="rgba(255,255,255,0.2)" />
          <path className="db-drip-ecg" d="M5 148 L28 148 L36 139 L46 157 L58 128 L68 148 L85 148 L95 148 L115 148 L140 148 L220 148"
                stroke="rgba(248,113,113,0.65)" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="20"  cy="130" r="2"   fill="rgba(255,255,255,0.14)" />
          <circle cx="195" cy="125" r="2.5" fill="rgba(255,255,255,0.12)" />
        </svg>
      </div>
    </aside>
  );
}
