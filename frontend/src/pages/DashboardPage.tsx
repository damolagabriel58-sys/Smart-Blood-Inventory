import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Calendar, Truck } from "lucide-react";
import { Sidebar } from "../components/layout/Sidebar";
import { TopBar } from "../components/layout/TopBar";
import { KpiGrid } from "../components/dashboard/KpiGrid";
import { ForecastChart } from "../components/dashboard/ForecastChart";
import { InventoryTable } from "../components/dashboard/InventoryTable";
import { WastageChart } from "../components/dashboard/WastageChart";
import { ExpiryTable } from "../components/dashboard/ExpiryTable";
import { ReplenishmentPanel } from "../components/dashboard/ReplenishmentPanel";
import {
  DataManagementView,
  ExpiryView,
  ForecastView,
  InventoryView,
  ReplenishmentView,
  ReportsView,
  SettingsView,
  ShortageView,
  UsersAccessView,
  WastageView,
} from "./SectionViews";
import {
  fetchAlerts,
  fetchForecast,
  fetchRecommendations,
  fetchStockSummary,
  fetchWastageReport,
  triggerForecastRun,
} from "../lib/api";
import { DEMO_WASTAGE } from "../lib/mockData";
import type { BloodComponent, BloodGroup } from "../types/bloodBank";
import "../styles/dashboard.css";

type NavSection =
  | "dashboard" | "forecast" | "inventory" | "shortage"
  | "wastage" | "expiry" | "replenishment" | "reports"
  | "data" | "users" | "settings";

const SECTION_META: Record<NavSection, { title: string; subtitle: string }> = {
  dashboard: { title: "Dashboard", subtitle: "Overview of blood demand, inventory, wastage and recommendations" },
  forecast: { title: "Demand Forecasting", subtitle: "7-day AI demand predictions and confidence intervals" },
  inventory: { title: "Inventory Management", subtitle: "FEFO blood unit ledger, batch receipts, issues and disposals" },
  shortage: { title: "Shortage Assessment", subtitle: "Low-stock threshold breaches and projected 7-day deficits" },
  wastage: { title: "Wastage Analysis", subtitle: "Disposal breakdown by blood component and root cause" },
  expiry: { title: "Expiry Monitoring", subtitle: "Blood units approaching expiry or requiring immediate action" },
  replenishment: { title: "Replenishment", subtitle: "Recommended order quantities for the next 7 days" },
  reports: { title: "Reports", subtitle: "Reconciliation metrics and exportable operational summaries" },
  data: { title: "Data Management", subtitle: "Audit log, ledger synchronization and backend status" },
  users: { title: "Users & Access", subtitle: "Operational roles and service permissions" },
  settings: { title: "Settings", subtitle: "API endpoints, safety stock rules and system parameters" },
};

const DEFAULT_ORIGIN = "2026-10-31";

export function DashboardPage() {
  const qc = useQueryClient();
  const [activeSection, setActiveSection] = useState<NavSection>("dashboard");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = localStorage.getItem("sbb-theme");
    return saved === "dark" ? "dark" : "light";
  });
  const [selectedGroup, setSelectedGroup] = useState<BloodGroup>("O+");
  const [selectedComponent, setSelectedComponent] = useState<BloodComponent>("Red blood cells");

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("sbb-theme", theme);
  }, [theme]);

  const summaryQuery = useQuery({
    queryKey: ["stockSummary", selectedGroup, selectedComponent],
    queryFn: () => fetchStockSummary(selectedGroup, selectedComponent),
    staleTime: 60_000,
  });

  const wastageQuery = useQuery({
    queryKey: ["wastage"],
    queryFn: () => fetchWastageReport("2024-01-01", DEFAULT_ORIGIN),
    staleTime: 120_000,
  });

  const forecastQuery = useQuery({
    queryKey: ["forecast", DEFAULT_ORIGIN, selectedGroup, selectedComponent],
    queryFn: () => fetchForecast(DEFAULT_ORIGIN, selectedGroup, selectedComponent),
    staleTime: 300_000, retry: 1,
  });

  const alertsQuery = useQuery({
    queryKey: ["alerts", DEFAULT_ORIGIN],
    queryFn: () => fetchAlerts(DEFAULT_ORIGIN),
    staleTime: 120_000, retry: 1,
  });

  const recommendationsQuery = useQuery({
    queryKey: ["recommendations", DEFAULT_ORIGIN],
    queryFn: () => fetchRecommendations(DEFAULT_ORIGIN),
    staleTime: 300_000, retry: 1,
  });

  const forecastRunMutation = useMutation({
    mutationFn: () => triggerForecastRun(DEFAULT_ORIGIN),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["forecast"] });
      void qc.invalidateQueries({ queryKey: ["alerts"] });
      void qc.invalidateQueries({ queryKey: ["recommendations"] });
    },
  });

  const wastage = wastageQuery.data ?? DEMO_WASTAGE;
  const totalAvailable = summaryQuery.data?.reduce((s, r) => s + r.available_units, 0) ?? 181;

  const kpiData = {
    totalReceived: wastage.total_received,
    totalIssued: Math.max(0, wastage.total_received - wastage.total_waste - totalAvailable),
    totalWasted: wastage.total_waste,
    currentInventory: totalAvailable,
    fulfillmentRate: 95.57,
    wastageRate: wastage.waste_rate_pct,
    loading: summaryQuery.isLoading && wastageQuery.isLoading,
  };

  const handleNav = (s: NavSection) => {
    setSidebarOpen(false);
    if (s === activeSection) return;
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => void;
    };
    if (typeof doc.startViewTransition === "function") {
      doc.startViewTransition(() => {
        flushSync(() => setActiveSection(s));
      });
    } else {
      setActiveSection(s);
    }
  };

  const meta = SECTION_META[activeSection];

  return (
    <div className="db-layout">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="db-sidebar-overlay"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <Sidebar active={activeSection} onNavigate={handleNav} isOpen={sidebarOpen} />

      <div className="db-main">
        <TopBar
          title={meta.title}
          subtitle={meta.subtitle}
          alertCount={alertsQuery.data?.projected_shortages.length ?? 2}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
          onMenuClick={() => setSidebarOpen((v) => !v)}
        />

        <main className="db-content">
          {activeSection === "dashboard" ? (
            <div key="dashboard" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {/* At-a-glance operational pulse strip */}
              <div className="db-pulse-strip db-anim-down" style={{ animationDelay: "40ms" }}>
                <button className="db-pulse-pill db-pulse-rose" onClick={() => handleNav("shortage")}>
                  <AlertTriangle size={14} aria-hidden="true" />
                  <span><strong>{alertsQuery.data?.low_stock.length ?? 3}</strong> Low-Stock Categories</span>
                </button>
                <button className="db-pulse-pill db-pulse-amber" onClick={() => handleNav("expiry")}>
                  <Calendar size={14} aria-hidden="true" />
                  <span><strong>{alertsQuery.data?.expiry_alerts.filter((e) => e.days_remaining <= 3).length ?? 2}</strong> Urgent Expiry Units</span>
                </button>
                <button className="db-pulse-pill db-pulse-green" onClick={() => handleNav("replenishment")}>
                  <Truck size={14} aria-hidden="true" />
                  <span>
                    <strong>
                      {recommendationsQuery.data?.recommendations.reduce((s, r) => s + r.recommended_units, 0) ?? 55}
                    </strong> Units Recommended (7d)
                  </span>
                </button>
              </div>

              {/* KPI Row */}
              <div className="db-anim-up" style={{ animationDelay: "80ms" }}>
                <KpiGrid data={kpiData} />
              </div>

              {/* Mid row */}
              <div className="db-mid-row">
                <div className="db-anim-up" style={{ animationDelay: "220ms" }}>
                  <ForecastChart
                    forecast={forecastQuery.data}
                    isLoading={forecastQuery.isLoading}
                    isError={forecastQuery.isError}
                    errorMessage={forecastQuery.error instanceof Error ? forecastQuery.error.message : undefined}
                    selectedGroup={selectedGroup}
                    selectedComponent={selectedComponent}
                    onGroupChange={setSelectedGroup}
                    onComponentChange={setSelectedComponent}
                  />
                </div>
                <div className="db-anim-right" style={{ animationDelay: "280ms" }}>
                  <InventoryTable
                    summaries={summaryQuery.data}
                    isLoading={summaryQuery.isLoading}
                  />
                </div>
              </div>

              {/* Bottom row */}
              <div className="db-bottom-row">
                <div className="db-anim-up" style={{ animationDelay: "360ms" }}>
                  <WastageChart report={wastageQuery.data} isLoading={wastageQuery.isLoading} />
                </div>
                <div className="db-anim-up" style={{ animationDelay: "420ms" }}>
                  <ExpiryTable alerts={alertsQuery.data} isLoading={alertsQuery.isLoading} />
                </div>
                <div className="db-anim-up" style={{ animationDelay: "480ms" }}>
                  <ReplenishmentPanel
                    recommendations={recommendationsQuery.data}
                    isLoading={recommendationsQuery.isLoading}
                    onGeneratePlan={() => forecastRunMutation.mutate()}
                    isPlanPending={forecastRunMutation.isPending}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div key={activeSection}>
              {activeSection === "forecast" && (
                <ForecastView
                  forecast={forecastQuery.data}
                  isLoading={forecastQuery.isLoading}
                  isError={forecastQuery.isError}
                  errorMessage={forecastQuery.error instanceof Error ? forecastQuery.error.message : undefined}
                  selectedGroup={selectedGroup}
                  selectedComponent={selectedComponent}
                  onGroupChange={setSelectedGroup}
                  onComponentChange={setSelectedComponent}
                  onRefreshForecast={() => forecastRunMutation.mutate()}
                  isRefreshing={forecastRunMutation.isPending}
                />
              )}
              {activeSection === "inventory" && (
                <InventoryView summaries={summaryQuery.data} isLoadingSummaries={summaryQuery.isLoading} />
              )}
              {activeSection === "shortage" && (
                <ShortageView alerts={alertsQuery.data} isLoading={alertsQuery.isLoading} />
              )}
              {activeSection === "wastage" && (
                <WastageView report={wastageQuery.data} isLoading={wastageQuery.isLoading} />
              )}
              {activeSection === "expiry" && (
                <ExpiryView alerts={alertsQuery.data} isLoading={alertsQuery.isLoading} />
              )}
              {activeSection === "replenishment" && (
                <ReplenishmentView
                  recommendations={recommendationsQuery.data}
                  isLoading={recommendationsQuery.isLoading}
                  onGeneratePlan={() => forecastRunMutation.mutate()}
                  isPlanPending={forecastRunMutation.isPending}
                />
              )}
              {activeSection === "reports" && (
                <ReportsView wastage={wastageQuery.data} recommendations={recommendationsQuery.data} />
              )}
              {activeSection === "data" && <DataManagementView />}
              {activeSection === "users" && <UsersAccessView />}
              {activeSection === "settings" && <SettingsView />}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
