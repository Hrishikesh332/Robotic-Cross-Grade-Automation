"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Card, Chip, ConnLink, Empty } from "@/components/app/atoms";
import { Table } from "@/components/systems/parts";
import { useTechnical } from "@/components/app/details";
import { fmtT } from "@/lib/sim";
import { GATE_LABEL, RESULT_TONE, STATUS_TONE, TASK_TONE, label, type RuleCheck } from "@/lib/warehouse";

const KIND_LABEL: Record<string, string> = {
  STAGE: "Staged",
  UNIT_MOVE: "Moved",
  UNLOAD: "Unloaded",
  LOAD: "Loaded",
  STATUS: "Status",
  CONSUME: "Consumed",
  RECEIVE: "Received",
  REVERSAL: "Reversal",
};

/** Task lifecycle, the movement ledger and every rule gate, live from the warehouse service. */
export function WarehouseLedger() {
  const { sim } = useSim();
  const w = sim?.warehouse;
  if (!w) return <Empty>The ledger, tasks and rule gates fill in as soon as the simulation runs a kit.</Empty>;
  // Before the first task of the run there is nothing to list: one line instead of three empty tables.
  if (!w.tasks.length && !w.movements.length && !w.checks.length)
    return <Empty>No warehouse tasks or movements yet. They appear here once the order is released and the kit is picked.</Empty>;
  return (
    <div className="grid gap-4">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
        <Chip tone={w.ledger.verified ? "ok" : "alert"}>{w.ledger.verified ? "Chain verified" : `Chain broken at ${w.ledger.brokenAt}`}</Chip>
        <span className="text-muted">{w.ledger.movements} movements</span>
        <TechOnly>
          <span className="font-mono text-xs text-muted">head {w.ledger.head}</span>
        </TechOnly>
      </p>
      <Tasks />
      <Movements />
      <Gates />
    </div>
  );
}

function Tasks() {
  const { sim } = useSim();
  const tasks = sim?.warehouse?.tasks ?? [];
  return (
    <Card title="Tasks" pad={false}>
      <Table
        bare
        head={["Task", "Process", "Lot", "Qty", "From → to", "Carrier", "History", "Gates", "Status"]}
        technical={[6]}
        empty="None yet."
        rows={tasks.map((t) => [
          <span key="i" className="font-mono">{t.id}</span>,
          label(t.process),
          <span key="l" className="font-mono text-xs">{t.lot}</span>,
          `${t.qty} ${t.uom}`,
          <span key="r" className="font-mono text-xs">{t.src} → {t.dst}</span>,
          <span key="c" className="font-mono text-xs">{t.carrier ?? "person"}</span>,
          <span key="h" className="block min-w-48 text-xs text-muted">
            {t.history.map((h, i) => (
              <span key={i} className="mr-1 inline-block" title={h.reason ?? undefined}>
                {i > 0 && "→ "}
                {label(h.status)} <span className="tnum text-faint">{fmtT(h.t)}</span>
              </span>
            ))}
            {t.history.find((h) => h.reason)?.reason && (
              <span className="mt-0.5 block text-alert">{t.history.findLast((h) => h.reason)?.reason}</span>
            )}
          </span>,
          <GateSummary key="g" checks={t.checks} />,
          <Chip key="s" tone={TASK_TONE[t.status]}>{label(t.status)}</Chip>,
        ])}
      />
    </Card>
  );
}

function GateSummary({ checks }: { checks: string[] }) {
  const n = (r: string) => checks.filter((c) => c.endsWith(`:${r}`)).length;
  const fail = n("fail");
  const warn = n("warn");
  if (fail) return <span className="text-xs font-medium text-alert">{fail} failed</span>;
  if (warn) return <span className="text-xs font-medium text-warn">{warn} warning{warn > 1 ? "s" : ""}</span>;
  return <span className="text-xs text-muted">{checks.length ? `${checks.length} passed` : "–"}</span>;
}

function Side({ loc, unit, status }: { loc: string | null; unit: string | null; status: string | null }) {
  if (!loc) return <span className="text-faint">off the books</span>;
  return (
    <span className="flex flex-wrap items-center gap-1">
      <span className="font-mono text-xs">{loc}</span>
      {unit && <span className="font-mono text-[11px] text-muted">in {unit}</span>}
      {status && <Chip tone={STATUS_TONE[status] ?? "neutral"}>{label(status)}</Chip>}
    </span>
  );
}

function Movements() {
  const { sim } = useSim();
  const movements = sim?.warehouse?.movements;
  const mv = useMemo(() => movements ?? [], [movements]);
  const [lot, setLot] = useState<string>("");
  const lots = useMemo(() => [...new Set(mv.map((m) => m.lot))], [mv]);
  const rows = lot ? mv.filter((m) => m.lot === lot) : mv;
  return (
    <Card
      title="Movements"
      pad={false}
      aside={
        <select
          value={lot}
          onChange={(e) => setLot(e.target.value)}
          aria-label="Show one lot"
          className="rounded-md border border-line bg-bg px-2 py-1 text-xs"
        >
          <option value="">All lots</option>
          {lots.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      }
    >
      <Table
        bare
        head={["#", "Time", "Movement", "Lot", "Qty", "From", "To", "By", "Evidence", "Hash"]}
        technical={[8, 9]}
        empty="None yet."
        rows={[...rows].reverse().map((m) => [
          <span key="n" className="tnum text-muted">{m.seq}</span>,
          <span key="t" className="tnum">{fmtT(m.t)}</span>,
          <span key="k" className="block min-w-28">
            <span className="font-medium">{KIND_LABEL[m.kind] ?? m.kind}</span>
            {m.reason && <span className="block text-xs text-muted">{m.reason}</span>}
          </span>,
          <span key="l" className="font-mono text-xs">{m.lot}</span>,
          `${m.qty} ${m.uom}`,
          <Side key="f" loc={m.from_loc} unit={m.from_unit} status={m.from_status} />,
          <Side key="to" loc={m.to_loc} unit={m.to_unit} status={m.to_status} />,
          <span key="u" className="font-mono text-xs">{m.user ?? "–"}</span>,
          <span key="e" className="flex flex-wrap gap-1">
            <ConnLink id={m.conn ?? undefined} always />
            {m.task && <span className="font-mono text-[11px] text-muted">{m.task}</span>}
            {m.transport && m.transport !== m.task && <span className="font-mono text-[11px] text-muted">{m.transport}</span>}
          </span>,
          <span key="h" className="font-mono text-[11px] text-muted">{m.hash}</span>,
        ])}
      />
    </Card>
  );
}

function Gates() {
  const { sim } = useSim();
  const checks = sim?.warehouse?.checks ?? [];
  const [only, setOnly] = useState<"all" | "issues">("all");
  const rows: RuleCheck[] = only === "issues" ? checks.filter((c) => c.result !== "pass") : checks;
  const n = (r: string) => checks.filter((c) => c.result === r).length;
  return (
    <Card
      title="Rule gates"
      pad={false}
      aside={
        <div role="tablist" aria-label="Filter rule gates" className="flex gap-0.5">
          {(["all", "issues"] as const).map((k) => (
            <button
              key={k}
              role="tab"
              aria-selected={only === k}
              onClick={() => setOnly(k)}
              className={`rounded-md px-2.5 py-1 text-xs ${only === k ? "bg-surface-2 font-medium text-ink" : "text-muted hover:text-ink"}`}
            >
              {k === "all" ? `All ${checks.length}` : `Issues ${n("warn") + n("fail")}`}
            </button>
          ))}
        </div>
      }
    >
      <Table
        bare
        head={["Time", "Gate", "Rule", "Subject", "Result", "Finding", "Basis"]}
        technical={[2, 6]}
        empty={only === "issues" ? "Every gate passed." : "None yet."}
        rows={[...rows].reverse().map((c, i) => [
          <span key={`t${i}`} className="tnum">{fmtT(c.t)}</span>,
          GATE_LABEL[c.gate] ?? c.gate,
          <span key="r" className="font-mono text-xs">{c.rule}</span>,
          <span key="s" className="font-mono text-xs">{c.subject}</span>,
          <Chip key="res" tone={RESULT_TONE[c.result]}>{c.result}</Chip>,
          <span key="d" className="block min-w-56 text-[13px]">{c.detail}</span>,
          <span key="b" className="block max-w-56 text-xs text-muted">{c.basis}</span>,
        ])}
      />
    </Card>
  );
}

function TechOnly({ children }: { children: ReactNode }) {
  const [tech] = useTechnical();
  return tech ? <>{children}</> : null;
}
