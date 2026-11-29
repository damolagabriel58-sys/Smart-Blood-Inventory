import { Info } from "lucide-react";

interface InfoTooltipProps {
  text: string;
  label?: string;
}

export function InfoTooltip({ text, label = "More information" }: InfoTooltipProps) {
  return (
    <span className="db-tooltip-wrap">
      <button
        type="button"
        className="db-tooltip-trigger"
        aria-label={label}
      >
        <Info size={13} aria-hidden="true" />
      </button>
      <span className="db-tooltip-bubble" role="tooltip">
        {text}
      </span>
    </span>
  );
}
