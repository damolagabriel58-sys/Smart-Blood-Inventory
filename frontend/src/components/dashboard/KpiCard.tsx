import { useEffect, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { InfoTooltip } from "../ui/InfoTooltip";

export type KpiVariant = "rose" | "blue" | "amber" | "purple" | "green" | "sky";

export interface KpiCardProps {
  label: string;
  value: string;
  tooltip?: string;
  trendPct?: number;
  trendLabel?: string;
  progressPct?: number;
  icon: ReactNode;
  variant: KpiVariant;
  loading?: boolean;
  animDelay?: string;
}

const ICON_COLOR: Record<KpiVariant, string> = {
  rose: "var(--kpi-rose-icon)",
  blue: "var(--kpi-blue-icon)",
  amber: "var(--kpi-amber-icon)",
  purple: "var(--kpi-purple-icon)",
  green: "var(--kpi-green-icon)",
  sky: "var(--kpi-sky-icon)",
};

function BouncyTypewriter({ text, delayMs = 0 }: { text: string; delayMs?: number }) {
  const [visibleCount, setVisibleCount] = useState(0);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced) {
      setVisibleCount(text.length);
      return;
    }

    setVisibleCount(0);
    let intervalId: number | undefined;
    const startTimer = window.setTimeout(() => {
      intervalId = window.setInterval(() => {
        setVisibleCount((prev) => {
          if (prev >= text.length) {
            if (intervalId !== undefined) window.clearInterval(intervalId);
            return prev;
          }
          return prev + 1;
        });
      }, 34);
    }, delayMs);

    return () => {
      window.clearTimeout(startTimer);
      if (intervalId !== undefined) window.clearInterval(intervalId);
    };
  }, [text, delayMs]);

  const chars = text.slice(0, visibleCount).split("");
  const done = visibleCount >= text.length;

  return (
    <span className="db-typewriter" aria-label={text}>
      {chars.map((ch, idx) => (
        <span key={`${idx}-${ch}`} className="db-char-bounce" aria-hidden="true">
          {ch}
        </span>
      ))}
      {!done && <span className="db-typewriter-cursor" aria-hidden="true" />}
    </span>
  );
}

export function KpiCard({ label, value, tooltip, trendPct, trendLabel, progressPct, icon, variant, loading, animDelay }: KpiCardProps) {
  if (loading) {
    return (
      <div className={`db-kpi-card db-kpi-card-${variant} db-anim-up`} style={{ animationDelay: animDelay }}>
        <div className="db-kpi-icon-wrap"><div className="db-skeleton" style={{ width: 20, height: 20 }} /></div>
        <div className="db-kpi-body">
          <div className="db-skeleton" style={{ width: "60%", height: 11, marginBottom: 8 }} />
          <div className="db-skeleton" style={{ width: "80%", height: 24, marginBottom: 8 }} />
          <div className="db-skeleton" style={{ width: "50%", height: 11 }} />
        </div>
      </div>
    );
  }

  const isUp = trendPct !== undefined && trendPct >= 0;
  const parsedDelay = animDelay ? parseInt(animDelay, 10) || 0 : 0;

  return (
    <div
      className={`db-kpi-card db-kpi-card-${variant} db-anim-up`}
      style={{ animationDelay: animDelay }}
    >
      <div
        className="db-kpi-icon-wrap"
        style={{ color: ICON_COLOR[variant], background: `${ICON_COLOR[variant]}1A` }}
        aria-hidden="true"
      >
        {icon}
      </div>
      <div className="db-kpi-body">
        <div className="db-kpi-label" style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <span>{label}</span>
          {tooltip && <InfoTooltip text={tooltip} label={`${label} details`} />}
        </div>
        <div className="db-kpi-value">
          <BouncyTypewriter text={value} delayMs={parsedDelay + 120} />
        </div>
        {trendPct !== undefined && (
          <>
            <div className={`db-kpi-trend ${isUp ? "db-kpi-trend-up" : "db-kpi-trend-down"}`}>
              {isUp ? <ArrowUp size={11} /> : <ArrowDown size={11} />}
              {isUp ? "+" : ""}{trendPct.toFixed(1)}%
            </div>
            {trendLabel && <div className="db-kpi-vs">{trendLabel}</div>}
          </>
        )}
        {progressPct !== undefined && (
          <div className="db-kpi-progress" aria-hidden="true">
            <div
              className="db-kpi-progress-fill"
              style={{
                width: `${Math.min(100, Math.max(4, progressPct))}%`,
                background: ICON_COLOR[variant],
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
