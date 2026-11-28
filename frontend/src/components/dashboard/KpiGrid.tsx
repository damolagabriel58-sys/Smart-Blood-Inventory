import { Activity, Boxes, CheckCircle2, Droplets, Info, Trash2 } from "lucide-react";
import { KpiCard } from "./KpiCard";

interface KpiData {
  totalReceived: number;
  totalIssued: number;
  totalWasted: number;
  currentInventory: number;
  fulfillmentRate: number;
  wastageRate: number;
  loading?: boolean;
}

export function KpiGrid({ data }: { data: KpiData }) {
  const cards = [
    { label: "Total Units Received", value: data.totalReceived.toLocaleString(), trendPct: 3.4, icon: <Droplets size={28} strokeWidth={1.75} />, variant: "rose" as const, animDelay: "180ms" },
    { label: "Total Units Issued", value: data.totalIssued.toLocaleString(), trendPct: 2.8, icon: <Activity size={28} strokeWidth={1.75} />, variant: "blue" as const, animDelay: "240ms" },
    { label: "Total Units Wasted", value: data.totalWasted.toLocaleString(), trendPct: -11.2, icon: <Trash2 size={28} strokeWidth={1.75} />, variant: "amber" as const, animDelay: "300ms" },
    { label: "Current Inventory", value: data.currentInventory.toLocaleString(), trendPct: -5.3, icon: <Boxes size={28} strokeWidth={1.75} />, variant: "purple" as const, animDelay: "360ms" },
    { label: "Demand Fulfilment Rate", value: `${data.fulfillmentRate.toFixed(2)}%`, progressPct: data.fulfillmentRate, icon: <CheckCircle2 size={28} strokeWidth={1.75} />, variant: "green" as const, animDelay: "420ms" },
    { label: "Wastage-to-Receipts Rate", value: `${data.wastageRate.toFixed(2)}%`, progressPct: data.wastageRate * 4, icon: <Info size={28} strokeWidth={1.75} />, variant: "sky" as const, animDelay: "480ms" },
  ];

  return (
    <section className="db-kpi-grid" aria-label="Key performance indicators">
      {cards.map((c) => (
        <KpiCard
          key={c.label}
          label={c.label}
          value={c.value}
          trendPct={c.trendPct}
          trendLabel={c.trendPct !== undefined ? "vs. previous period" : undefined}
          progressPct={"progressPct" in c ? c.progressPct : undefined}
          icon={c.icon}
          variant={c.variant}
          animDelay={c.animDelay}
          loading={data.loading}
        />
      ))}
    </section>
  );
}
