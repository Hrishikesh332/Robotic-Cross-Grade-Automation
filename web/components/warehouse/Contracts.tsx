"use client";

import { useSim } from "@/components/sim/SimProvider";
import { Card, Chip, Empty, type Tone } from "@/components/app/atoms";
import { Table } from "@/components/systems/parts";
import { fmtT } from "@/lib/sim";
import { clock, label, type Contract } from "@/lib/warehouse";

const TONE: Record<string, Tone> = {
  PLANNED: "neutral",
  RELEASED: "accent",
  IN_TRANSIT: "transfer",
  DELIVERED: "ok",
  CLOSED: "ok",
  DIVERTED: "alert",
  CANCELLED: "neutral",
};

/** Predicted arrival: from the recorded runs of the leg (or the plan in the plant), and how it turned out. */
function Eta({ o }: { o: Contract }) {
  if (!o.eta) return <span className="text-xs text-faint">{o.etaBasis === "no history" ? "no history yet" : "–"}</span>;
  const bad = o.etaStatus === "late" || o.etaStatus === "overdue";
  return (
    <span className="block whitespace-nowrap text-xs">
      <span className="tnum">{clock(o.eta, true)}</span>
      {o.etaStatus && <span className={`ml-1 ${bad ? "text-alert" : "text-ok"}`}>{o.etaStatus}</span>}
      <span className="block text-faint">{o.etaBasis === "recorded" ? `from ${o.etaN} run${o.etaN === 1 ? "" : "s"}` : o.etaBasis}</span>
    </span>
  );
}

/** Transport orders as one neutral contract: who asked, what unit, from, to, time window, and every status. */
export function TransportContracts() {
  const { sim } = useSim();
  const orders = sim?.warehouse?.transport ?? [];
  if (!orders.length) return <Empty>Transport orders show once the simulation runs.</Empty>;
  return (
    <div className="grid gap-4">
      <Card title="Transport orders" pad={false} aside={<span className="font-mono text-xs text-muted">site-transport-order/1.0</span>}>
        <Table
          bare
          head={["Order", "Asked by", "Unit", "From → to", "Carrier", "Priority", "Time window", "ETA", "History", "Status"]}
          rows={orders.map((o) => [
            <span key="i" className="block">
              <span className="font-mono">{o.id}</span>
              {o.leg && <span className="block text-xs text-muted">{o.leg}</span>}
            </span>,
            <span key="r" className="block">
              {o.requestedBy}
              {o.request && <span className="block font-mono text-[11px] text-muted">{o.request}</span>}
            </span>,
            <span key="u" className="font-mono text-xs">{o.unit ?? "empty run"}</span>,
            <span key="ft" className="font-mono text-xs">{o.from} → {o.to}</span>,
            <span key="c" className="font-mono text-xs">{o.carrier ?? "–"}</span>,
            <Chip key="p" tone={o.priority === "P1" ? "warn" : "neutral"}>{o.priority}</Chip>,
            <span key="w" className="block whitespace-nowrap text-xs">
              {o.neededBy ? `by ${clock(o.neededBy)}` : ""}
              {o.maxTransitMin ? `${o.neededBy ? ", " : ""}hold ≤ ${o.maxTransitMin} min` : ""}
              {!o.neededBy && !o.maxTransitMin && <span className="text-faint">–</span>}
              {o.dispatchBy && <span className="block text-muted">release by {clock(o.dispatchBy)}</span>}
              {o.planP90Min != null && <span className="block text-faint">plan {o.planP50Min}–{o.planP90Min} min</span>}
            </span>,
            <Eta key="e" o={o} />,
            <span key="h" className="block min-w-44 text-xs text-muted">
              {o.history.map((h, i) => (
                <span key={i} className="mr-1 inline-block">
                  {i > 0 && "→ "}
                  {label(h.status)} <span className="tnum text-faint">{fmtT(h.t)}</span>
                </span>
              ))}
            </span>,
            <Chip key="s" tone={TONE[o.status] ?? "neutral"}>{label(o.status)}</Chip>,
          ])}
        />
      </Card>
    </div>
  );
}
