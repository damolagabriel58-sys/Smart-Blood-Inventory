import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

interface ProgressButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  loading?: boolean;
  loadingLabel?: string;
  children: ReactNode;
}

/**
 * Button with a fast asymptotic 0% -> 95% progress bar while `loading` is true,
 * snapping cleanly to 100% on completion before resetting.
 */
export function ProgressButton({
  loading = false,
  loadingLabel,
  children,
  disabled,
  className = "db-btn-sm",
  type = "button",
  ...rest
}: ProgressButtonProps) {
  const [pct, setPct] = useState<number>(0);
  const [phase, setPhase] = useState<"idle" | "running" | "done">("idle");
  const wasLoading = useRef<boolean>(false);

  useEffect(() => {
    if (loading) {
      wasLoading.current = true;
      setPhase("running");
      setPct((prev) => (prev > 8 && prev < 95 ? prev : 10));

      const timer = window.setInterval(() => {
        setPct((prev) => {
          if (prev >= 95) return 95;
          // Fast initial surge up to ~75%, then smooth asymptotic creep toward 95%
          const step = prev < 60 ? 14 : prev < 82 ? 6 : (95 - prev) * 0.22;
          return Math.min(95, Math.round((prev + Math.max(0.5, step)) * 10) / 10);
        });
      }, 65);

      return () => window.clearInterval(timer);
    }

    if (wasLoading.current) {
      wasLoading.current = false;
      setPct(100);
      setPhase("done");
      const doneTimer = window.setTimeout(() => {
        setPhase("idle");
        setPct(0);
      }, 360);
      return () => window.clearTimeout(doneTimer);
    }
  }, [loading]);

  const showBar = phase !== "idle";
  const displayPct = Math.round(pct);

  return (
    <button
      type={type}
      className={`db-progress-btn ${className}${showBar ? " is-loading" : ""}`}
      disabled={disabled || loading}
      aria-busy={loading}
      {...rest}
    >
      {showBar && (
        <span
          className="db-progress-btn-fill"
          style={{ width: `${pct}%` }}
          aria-hidden="true"
        />
      )}
      <span className="db-progress-btn-content">
        {loading && loadingLabel ? loadingLabel : children}
        {showBar && (
          <span className="db-progress-btn-pct">{displayPct}%</span>
        )}
      </span>
    </button>
  );
}
