import { useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Calendar, Truck } from "lucide-react";
import { Sidebar } from "../components/layout/Sidebar";
import {
  DATE_RANGE_OPTIONS,
  TopBar,
  type DashboardNotification,
  type DateRangeKey,
} from "../components/layout/TopBar";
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
  SimulationView,
  UsersAccessView,
  WastageView,
} from "./SectionViews";
import {
  fetchAlerts,
  fetchAutomationStatus,
  fetchForecast,
  fetchForecastComparison,
  fetchKpis,
  fetchRecommendations,
  fetchStockSummary,
  fetchWastageReport,
  triggerForecastRun,
} from "../lib/api";
import { isSoundEnabled, playClickSound, setSoundEnabled } from "../lib/sound";
import type { BloodComponent, BloodGroup } from "../types/bloodBank";
import "../styles/dashboard.css";

type NavSection =
  | "dashboard" | "forecast" | "inventory" | "shortage"
  | "wastage" | "expiry" | "replenishment" | "simulation" | "reports"
  | "data" | "users" | "settings";

const SECTION_META: Record<NavSection, { title: string; subtitle: string }> = {
  dashboard: { title: "Dashboard", subtitle: "Overview of blood demand, inventory, wastage and recommendations" },
  forecast: { title: "Demand Forecasting", subtitle: "7-day AI demand predictions, model comparison and accuracy metrics" },
  inventory: { title: "Inventory Management", subtitle: "FEFO blood unit ledger, batch receipts, issues and disposals" },
  shortage: { title: "Shortage Assessment", subtitle: "Low-stock threshold breaches and projected 7-day deficits" },
  wastage: { title: "Wastage Analysis", subtitle: "Disposal breakdown by blood component and root cause" },
  expiry: { title: "Expiry Monitoring", subtitle: "Blood units approaching expiry or requiring immediate action" },
  replenishment: { title: "Replenishment", subtitle: "Recommended order quantities and stock coverage for the next 7 days" },
  simulation: { title: "Policy Simulation", subtitle: "Counterfactual FEFO replay comparing Baseline vs. AI-assisted policy" },
  reports: { title: "Reports", subtitle: "Reconciliation metrics and exportable operational summaries" },
  data: { title: "Data Management", subtitle: "Audit log, ledger synchronization and backend status" },
  users: { title: "Users & Access", subtitle: "Operational roles and service permissions" },
  settings: { title: "Settings", subtitle: "Automation scheduler, API endpoints, safety stock rules and system parameters" },
};

const DEFAULT_ORIGIN = "2026-10-31";

const VALID_SECTIONS = new Set<NavSection>([
  "dashboard", "forecast", "inventory", "shortage",
  "wastage", "expiry", "replenishment", "simulation", "reports",
  "data", "users", "settings",
]);

export function DashboardPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { section } = useParams<{ section?: string }>();
  const activeSection: NavSection =
    section && VALID_SECTIONS.has(section as NavSection)
      ? (section as NavSection)
      : "dashboard";
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = localStorage.getItem("sbb-theme");
    return saved === "dark" ? "dark" : "light";
  });
  const [selectedGroup, setSelectedGroup] = useState<BloodGroup>("O+");
  const [selectedComponent, setSelectedComponent] = useState<BloodComponent>("Red blood cells");
  const [selectedModel, setSelectedModel] = useState<string>("gradient_boosting");
  const [compareAll, setCompareAll] = useState<boolean>(false);
  const [dateRangeKey, setDateRangeKey] = useState<DateRangeKey>("full");
  const [autoRefreshMs, setAutoRefreshMs] = useState<number>(60_000);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(() => new Date());
  const [soundEnabled, setSoundState] = useState<boolean>(() => isSoundEnabled());

  useEffect(() => {
    const onInteractiveClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("button, select, [role='button'], .db-nav-item, .db-pulse-pill")) {
        playClickSound();
      }
    };
    document.addEventListener("click", onInteractiveClick, { capture: true });
    return () => document.removeEventListener("click", onInteractiveClick, { capture: true });
  }, []);

  const handleToggleSound = () => {
    setSoundState((prev) => {
      const next = !prev;
      setSoundEnabled(next);
      return next;
    });
  };

  const activeRange = DATE_RANGE_OPTIONS.find((r) => r.key === dateRangeKey) ?? DATE_RANGE_OPTIONS[0];

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("sbb-theme", theme);
  }, [theme]);

  const refetchOpt = autoRefreshMs > 0 ? autoRefreshMs : false;

  const summaryQuery = useQuery({
    queryKey: ["stockSummary"],
    queryFn: () => fetchStockSummary(),
    staleTime: 60_000,
    refetchInterval: refetchOpt,
  });

  const wastageQuery = useQuery({
    queryKey: ["wastage", activeRange.startDate, activeRange.endDate],
    queryFn: () => fetchWastageReport(activeRange.startDate, activeRange.endDate),
    staleTime: 120_000,
    refetchInterval: refetchOpt,
  });

  const forecastQuery = useQuery({
    queryKey: ["forecast", DEFAULT_ORIGIN, selectedGroup, selectedComponent, selectedModel],
    queryFn: () => fetchForecast(DEFAULT_ORIGIN, selectedGroup, selectedComponent, selectedModel),
    staleTime: 300_000,
    retry: 1,
    refetchInterval: refetchOpt,
  });

  const comparisonQuery = useQuery({
    queryKey: ["forecastComparison", DEFAULT_ORIGIN, selectedGroup, selectedComponent],
    queryFn: () => fetchForecastComparison(DEFAULT_ORIGIN, selectedGroup, selectedComponent),
    staleTime: 300_000,
    retry: 1,
    enabled: compareAll || activeSection === "forecast",
  });

  const alertsQuery = useQuery({
    queryKey: ["alerts", DEFAULT_ORIGIN],
    queryFn: () => fetchAlerts(DEFAULT_ORIGIN),
    staleTime: 120_000,
    retry: 1,
    refetchInterval: refetchOpt,
  });

  const recommendationsQuery = useQuery({
    queryKey: ["recommendations", DEFAULT_ORIGIN, selectedModel],
    queryFn: () => fetchRecommendations(DEFAULT_ORIGIN, undefined, undefined, selectedModel),
    staleTime: 300_000,
    retry: 1,
    refetchInterval: refetchOpt,
  });

  const kpisQuery = useQuery({
    queryKey: ["kpis", activeRange.endDate, activeRange.startDate],
    queryFn: () => fetchKpis(activeRange.endDate, activeRange.startDate),
    staleTime: 120_000,
    retry: 1,
    refetchInterval: refetchOpt,
  });

  const automationQuery = useQuery({
    queryKey: ["automationStatus"],
    queryFn: fetchAutomationStatus,
    staleTime: 60_000,
    retry: 1,
    refetchInterval: refetchOpt,
  });

  const handleSyncAll = async () => {
    setIsSyncing(true);
    try {
      await qc.invalidateQueries();
      await Promise.allSettled([
        summaryQuery.refetch(),
        wastageQuery.refetch(),
        forecastQuery.refetch(),
        alertsQuery.refetch(),
        recommendationsQuery.refetch(),
        kpisQuery.refetch(),
        automationQuery.refetch(),
      ]);
      setLastSyncedAt(new Date());
    } finally {
      setIsSyncing(false);
    }
  };

  const handleNav = (s: NavSection) => {
    setSidebarOpen(false);
    if (s === activeSection) return;
    const targetPath = s === "dashboard" ? "/" : `/${s}`;
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => void;
    };
    if (typeof doc.startViewTransition === "function") {
      doc.startViewTransition(() => {
        flushSync(() => navigate(targetPath));
      });
    } else {
      navigate(targetPath);
    }
  };

  const forecastRunMutation = useMutation({
    mutationFn: () => triggerForecastRun(DEFAULT_ORIGIN, selectedModel),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["forecast"] });
      void qc.invalidateQueries({ queryKey: ["forecastComparison"] });
      void qc.invalidateQueries({ queryKey: ["alerts"] });
      void qc.invalidateQueries({ queryKey: ["recommendations"] });
      setLastSyncedAt(new Date());
      if (activeSection === "dashboard") {
        handleNav("replenishment");
      }
    },
  });

  const wastage = wastageQuery.data;
  const totalAvailable = summaryQuery.data?.reduce((s, r) => s + r.available_units, 0) ?? 0;

  const kpiData = {
    totalReceived: wastage?.total_received ?? 0,
    totalIssued: wastage ? Math.max(0, wastage.total_received - wastage.total_waste - totalAvailable) : 0,
    totalWasted: wastage?.total_waste ?? 0,
    currentInventory: totalAvailable,
    fulfillmentRate: kpisQuery.data?.fulfillment_rate ?? 0,
    wastageRate: wastage?.waste_rate_pct ?? 0,
    receivedTrendPct: kpisQuery.data?.received_trend_pct,
    issuedTrendPct: kpisQuery.data?.issued_trend_pct,
    wastedTrendPct: kpisQuery.data?.wasted_trend_pct,
    loading: summaryQuery.isLoading || wastageQuery.isLoading || kpisQuery.isLoading,
  };

  const lowStockCount = alertsQuery.data?.low_stock.length ?? 0;
  const urgentExpiryCount = alertsQuery.data?.expiry_alerts.filter((e) => e.days_remaining <= 3).length ?? 0;
  const projectedShortagesCount = alertsQuery.data?.projected_shortages.length ?? 0;
  const totalRecUnits = recommendationsQuery.data?.recommendations.reduce((s, r) => s + r.recommended_units, 0) ?? 0;

  const notifications = useMemo<DashboardNotification[]>(() => {
    const list: DashboardNotification[] = [];
    if (projectedShortagesCount > 0) {
      list.push({
        id: `shortages-${projectedShortagesCount}`,
        title: `${projectedShortagesCount} Projected 7-Day Shortages`,
        detail: "Forecast demand exceeds available stock across one or more categories.",
        severity: "critical",
        section: "shortage",
      });
    }
    if (lowStockCount > 0) {
      list.push({
        id: `lowstock-${lowStockCount}`,
        title: `${lowStockCount} Low-Stock Categories`,
        detail: "Available units are below configured minimum stock policy thresholds.",
        severity: "critical",
        section: "shortage",
      });
    }
    if (urgentExpiryCount > 0) {
      list.push({
        id: `expiry-${urgentExpiryCount}`,
        title: `${urgentExpiryCount} Urgent Expiry Units (<= 3 days)`,
        detail: "Prioritize FEFO issuing or dispose expired units to prevent wastage.",
        severity: "warning",
        section: "expiry",
      });
    }
    if (totalRecUnits > 0) {
      list.push({
        id: `rec-${totalRecUnits}-${selectedModel}`,
        title: `${totalRecUnits} Replenishment Units Recommended`,
        detail: `7-day procurement plan computed using ${recommendationsQuery.data?.model_version ?? selectedModel}.`,
        severity: "info",
        section: "replenishment",
      });
    }
    if (automationQuery.data?.last_run) {
      list.push({
        id: `auto-${automationQuery.data.last_run.ran_at}`,
        title: "Latest Automation Sweep",
        detail: automationQuery.data.last_run.message,
        severity: automationQuery.data.last_run.status === "completed" ? "info" : "warning",
        section: "settings",
        timestamp: automationQuery.data.last_run.ran_at.slice(0, 19).replace("T", " "),
      });
    }
    return list;
  }, [
    projectedShortagesCount,
    lowStockCount,
    urgentExpiryCount,
    totalRecUnits,
    selectedModel,
    recommendationsQuery.data?.model_version,
    automationQuery.data?.last_run,
  ]);

  const handleBack = () => {
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => void;
    };
    const go = () => {
      if (window.history.length > 1) {
        navigate(-1);
      } else {
        navigate("/");
      }
    };
    if (typeof doc.startViewTransition === "function") {
      doc.startViewTransition(() => {
        flushSync(go);
      });
    } else {
      go();
    }
  };

  const meta = SECTION_META[activeSection];

  return (
    <div className="db-layout">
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
          notifications={notifications}
          theme={theme}
          showBack={activeSection !== "dashboard"}
          onBack={handleBack}
          onToggleTheme={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
          onMenuClick={() => setSidebarOpen((v) => !v)}
          dateRangeKey={dateRangeKey}
          onDateRangeChange={setDateRangeKey}
          onSyncAll={() => void handleSyncAll()}
          isSyncing={isSyncing}
          lastSyncedAt={lastSyncedAt}
          autoRefreshMs={autoRefreshMs}
          onAutoRefreshChange={setAutoRefreshMs}
          soundEnabled={soundEnabled}
          onToggleSound={handleToggleSound}
          onNavigateSection={(s) => handleNav(s)}
        />

        <main className="db-content">
          {activeSection === "dashboard" ? (
            <div key="dashboard" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div className="db-pulse-strip db-anim-down" style={{ animationDelay: "40ms" }}>
                <button
                  className="db-pulse-pill db-pulse-rose"
                  style={{ viewTransitionName: "panel-shortage" }}
                  onClick={() => handleNav("shortage")}
                  title="Jump to Shortage Assessment for categories below minimum stock"
                >
                  <AlertTriangle size={14} aria-hidden="true" />
                  <span><strong>{lowStockCount}</strong> Low-Stock Categories</span>
                </button>
                <button
                  className="db-pulse-pill db-pulse-amber"
                  onClick={() => handleNav("expiry")}
                  title="Jump to Expiry Monitoring for units expiring within 3 days"
                >
                  <Calendar size={14} aria-hidden="true" />
                  <span><strong>{urgentExpiryCount}</strong> Urgent Expiry Units</span>
                </button>
                <button
                  className="db-pulse-pill db-pulse-green"
                  onClick={() => handleNav("replenishment")}
                  title="Jump to full 32-category Replenishment Plan"
                >
                  <Truck size={14} aria-hidden="true" />
                  <span><strong>{totalRecUnits}</strong> Units Recommended (7d)</span>
                </button>
              </div>

              <div className="db-anim-up" style={{ animationDelay: "80ms" }}>
                <KpiGrid data={kpiData} />
              </div>

              <div className="db-mid-row">
                <div className="db-anim-up" style={{ animationDelay: "220ms" }}>
                  <ForecastChart
                    forecast={forecastQuery.data}
                    comparison={comparisonQuery.data}
                    isLoading={forecastQuery.isLoading || (compareAll && comparisonQuery.isLoading)}
                    isError={forecastQuery.isError}
                    errorMessage={forecastQuery.error instanceof Error ? forecastQuery.error.message : undefined}
                    selectedGroup={selectedGroup}
                    selectedComponent={selectedComponent}
                    selectedModel={selectedModel}
                    compareAll={compareAll}
                    onToggleCompare={() => setCompareAll((v) => !v)}
                    onGroupChange={setSelectedGroup}
                    onComponentChange={setSelectedComponent}
                    onModelChange={setSelectedModel}
                    onRetry={() => {
                      void forecastQuery.refetch();
                      if (compareAll) void comparisonQuery.refetch();
                    }}
                  />
                </div>
                <div className="db-anim-right" style={{ animationDelay: "280ms" }}>
                  <InventoryTable
                    summaries={summaryQuery.data}
                    isLoading={summaryQuery.isLoading}
                    isError={summaryQuery.isError}
                    onRetry={() => void summaryQuery.refetch()}
                  />
                </div>
              </div>

              <div className="db-bottom-row">
                <div className="db-anim-up" style={{ animationDelay: "360ms" }}>
                  <WastageChart
                    report={wastageQuery.data}
                    isLoading={wastageQuery.isLoading}
                    isError={wastageQuery.isError}
                    onRetry={() => void wastageQuery.refetch()}
                  />
                </div>
                <div className="db-anim-up" style={{ animationDelay: "420ms" }}>
                  <ExpiryTable
                    alerts={alertsQuery.data}
                    isLoading={alertsQuery.isLoading}
                    isError={alertsQuery.isError}
                    onRetry={() => void alertsQuery.refetch()}
                  />
                </div>
                <div className="db-anim-up" style={{ animationDelay: "480ms" }}>
                  <ReplenishmentPanel
                    recommendations={recommendationsQuery.data}
                    isLoading={recommendationsQuery.isLoading}
                    isError={recommendationsQuery.isError}
                    onRetry={() => void recommendationsQuery.refetch()}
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
                  comparison={comparisonQuery.data}
                  isLoading={forecastQuery.isLoading || (compareAll && comparisonQuery.isLoading)}
                  isError={forecastQuery.isError}
                  errorMessage={forecastQuery.error instanceof Error ? forecastQuery.error.message : undefined}
                  selectedGroup={selectedGroup}
                  selectedComponent={selectedComponent}
                  selectedModel={selectedModel}
                  compareAll={compareAll}
                  onToggleCompare={() => setCompareAll((v) => !v)}
                  onGroupChange={setSelectedGroup}
                  onComponentChange={setSelectedComponent}
                  onModelChange={setSelectedModel}
                  onRefreshForecast={() => forecastRunMutation.mutate()}
                  onRetryForecast={() => {
                    void forecastQuery.refetch();
                    void comparisonQuery.refetch();
                  }}
                  isRefreshing={forecastRunMutation.isPending}
                />
              )}
              {activeSection === "inventory" && (
                <InventoryView
                  summaries={summaryQuery.data}
                  isLoadingSummaries={summaryQuery.isLoading}
                  isErrorSummaries={summaryQuery.isError}
                  onRetrySummaries={() => void summaryQuery.refetch()}
                />
              )}
              {activeSection === "shortage" && (
                <ShortageView
                  alerts={alertsQuery.data}
                  isLoading={alertsQuery.isLoading}
                  isError={alertsQuery.isError}
                  onRetry={() => void alertsQuery.refetch()}
                />
              )}
              {activeSection === "wastage" && (
                <WastageView
                  report={wastageQuery.data}
                  isLoading={wastageQuery.isLoading}
                  isError={wastageQuery.isError}
                  onRetry={() => void wastageQuery.refetch()}
                />
              )}
              {activeSection === "expiry" && (
                <ExpiryView
                  alerts={alertsQuery.data}
                  isLoading={alertsQuery.isLoading}
                  isError={alertsQuery.isError}
                  onRetry={() => void alertsQuery.refetch()}
                />
              )}
              {activeSection === "replenishment" && (
                <ReplenishmentView
                  recommendations={recommendationsQuery.data}
                  isLoading={recommendationsQuery.isLoading}
                  isError={recommendationsQuery.isError}
                  onRetry={() => void recommendationsQuery.refetch()}
                  onGeneratePlan={() => forecastRunMutation.mutate()}
                  isPlanPending={forecastRunMutation.isPending}
                  selectedModel={selectedModel}
                  onModelChange={setSelectedModel}
                />
              )}
              {activeSection === "simulation" && (
                <SimulationView
                  selectedGroup={selectedGroup}
                  selectedComponent={selectedComponent}
                  selectedModel={selectedModel}
                  onGroupChange={setSelectedGroup}
                  onComponentChange={setSelectedComponent}
                  onModelChange={setSelectedModel}
                />
              )}
              {activeSection === "reports" && (
                <ReportsView
                  wastage={wastageQuery.data}
                  recommendations={recommendationsQuery.data}
                  rangeLabel={activeRange.label}
                />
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
