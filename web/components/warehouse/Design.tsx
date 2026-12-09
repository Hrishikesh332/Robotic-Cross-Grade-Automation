"use client";

import type { ReactNode } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Card, Chip } from "@/components/app/atoms";
import { Tile } from "@/components/site/parts";
import { LOCATIONS } from "@/lib/warehouse";

/** Who asks the warehouse, the modules inside it, and who it tells: the warehouse modules, live. */
export function WarehouseDesign() {
  const { sim } = useSim();
  const w = sim?.warehouse;
  const m = w?.measures;
  const bins = LOCATIONS.filter((l) => l.type === "bin").length;

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Pick accuracy" value={m?.pickAccuracy != null ? `${m.pickAccuracy} %` : "–"} tone={m?.pickAccuracy === 100 ? "ok" : "neutral"}
          hint={m ? `${m.picksConfirmed} picks, every gate passed` : "Picks with every gate passed"} />
        <Tile label="Dock to line" value={m?.dockToLineS != null ? `${m.dockToLineS} s` : "–"} hint="1a release to 1c accept (sim time)" />
        <Tile label="Open tasks" value={m?.openTasks ?? "–"} tone={m?.blockedTasks ? "alert" : "neutral"}
          hint={m?.blockedTasks ? `${m.blockedTasks} blocked by a gate or hold` : "None blocked"} />
        <Tile
          label="Ledger"
          value={w ? (w.ledger.verified ? "Verified" : "Broken") : "–"}
          tone={w ? (w.ledger.verified ? "ok" : "alert") : "neutral"}
          hint={w ? `${w.ledger.movements} movements, head ${w.ledger.head}` : "Hash chain checked live"}
        />
      </div>

      <Card title="How the warehouse is built" aside={<span className="text-xs text-muted">sim/wh</span>}>
        <div className="grid items-stretch gap-3 xl:grid-cols-[minmax(0,0.8fr)_auto_minmax(0,0.9fr)_auto_minmax(0,2.2fr)_auto_minmax(0,0.9fr)]">
          <Column title="Who asks">
            <Node title="MES" sub="material request" />
            <Node title="ERP" sub="lot status, QA hold" />
            <Node title="Operator" sub="signs 1a and Q1" />
          </Column>
          <Arrow />
          <Column title="WMS layer">
            <Node title="EWM" sub="sends C04, C12, C16, C25, W1, built from the records" tone="wh" />
          </Column>
          <Arrow />
          <div className="rounded-xl border-2 border-wh-dot/50 bg-wh/40 p-3">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Warehouse service</p>
              <span className="font-mono text-[11px] text-muted">service.py, one entry point</span>
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <Module file="rules.py" title="Rule gates" body="Status, FEFO, shelf life, storage, segregation, carrier, seal. Run before every change."
                live={m ? <Counts c={m.checks} /> : null} />
              <Module file="ledger.py" title="Stock ledger" body="Quants, handling units, seals. Double entry, append-only, hash-chained."
                live={w ? <Chip tone={w.ledger.verified ? "ok" : "alert"} dot>{w.ledger.movements} movements</Chip> : null} />
              <Module file="tasks.py" title="Warehouse tasks" body="Created → released → in progress → confirmed, or blocked with the reason."
                live={w ? <Chip tone="neutral">{w.tasks.length} tasks</Chip> : null} />
              <Module file="transport.py" title="Transport order" body="One neutral contract any system raises and any fleet or person carries."
                live={w ? <Chip tone="neutral">{w.transport.length} orders</Chip> : null} />
              <Module file="master.py" title="Master data" body="Site → area → section → bin, with zone, condition, SGLN, GRAI and SSCC." className="sm:col-span-2"
                live={<Chip tone="neutral">{LOCATIONS.length} locations, {bins} bins</Chip>} />
            </div>
          </div>
          <Arrow />
          <Column title="Who is told">
            <Node title="Fleet manager" sub="VDA 5050" />
            <Node title="Kardex WCS" sub="OPC UA" />
            <Node title="Backbone" sub="EPCIS custody events" />
            <Node title="ERP" sub="313, 315, 344" />
          </Column>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-line px-3 py-2 text-xs text-muted">
          <span aria-hidden>↓</span>
          <span>Every change is written as it happens to</span>
          <span className="font-mono text-ink">sim/data/site.db</span>
          {["wh_movements", "wh_task_events", "wh_rule_checks", "wh_units", "wh_seals", "wh_transport_events", "wh_opening", "wh_closing", "md_locations"].map((t) => (
            <span key={t} className="rounded border border-line bg-bg px-1.5 font-mono text-[11px]">{t}</span>
          ))}
        </div>
      </Card>

      <Card title="Gaps this closes" aside={<span className="text-xs text-muted">from our research and the data model</span>}>
        <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {GAPS.map((g) => (
            <li key={g.gap} className="border-t border-line pt-3">
              <p className="text-[13px] font-medium">{g.gap}</p>
              <p className="mt-0.5 text-[13px] text-muted">{g.fix}</p>
              <p className="mt-1 text-[11px] text-faint">{g.src}</p>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

const GAPS = [
  { gap: "No neutral transport order between WMS and robot fleets", fix: "One versioned contract with requesting system, unit, from, to, priority, needed-by and hold time.", src: "SAP EWM robotics; VDA 5050; Nunes et al. 2017" },
  { gap: "Status must be checked at pick, at dispatch and at use", fix: "Rule gates run at task creation, before pick, at 1a and on a hold. Every result is stored, passes too.", src: "GMP warehouse practice" },
  { gap: "Carts were not handling units; GRAI was not a valid GS1 format", fix: "Carts, totes and KC-40 containers are units that nest, with GRAI or SSCC, and seals record who applied and broke them.", src: "Data model gaps 8 and 14" },
  { gap: "Locations not held as a hierarchy linked to zones", fix: `${LOCATIONS.length} locations from site to bin, each with zone, storage condition, ERP storage location and SGLN.`, src: "Data model §11" },
  { gap: "Acids, a base and a QC reagent shared one open shelf; QC's column and reference standard sat in the warehouse", fix: "Each location names the hazard storage classes it takes and keeps acids apart from bases; a corrosives cabinet with two compartments, and a QC lab store that the HPLC test draws from.", src: "TRGS 510; Data model §12 #20" },
  { gap: "A 1c rejection left stock in transfer with no return", fix: "Stock is blocked where it stands and a return task to quarantine is raised.", src: "Data model gap 7" },
  { gap: "Electronic records must be complete and tamper-evident", fix: "Append-only, hash-chained ledger; a reversal points to what it undoes; the database refuses edits.", src: "EU GMP Annex 11; ALCOA+; Tomlinson et al. 2006" },
];

function Column({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{title}</p>
      <div className="flex flex-1 flex-col justify-center gap-2">{children}</div>
    </div>
  );
}

function Node({ title, sub, tone }: { title: string; sub: string; tone?: "wh" }) {
  return (
    <div className={`rounded-lg border px-3 py-2 ${tone === "wh" ? "border-wh-dot/50 bg-wh/40" : "border-line bg-bg"}`}>
      <p className="text-[13px] font-medium">{title}</p>
      <p className="text-xs text-muted">{sub}</p>
    </div>
  );
}

function Module({ file, title, body, live, className = "" }: { file: string; title: string; body: string; live?: ReactNode; className?: string }) {
  return (
    <div className={`rounded-lg border border-line bg-bg p-3 ${className}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] font-semibold">{title}</p>
        <span className="font-mono text-[11px] text-muted">{file}</span>
      </div>
      <p className="mt-1 text-xs text-muted">{body}</p>
      {live && <div className="mt-2">{live}</div>}
    </div>
  );
}

function Counts({ c }: { c: { pass: number; warn: number; fail: number } }) {
  return (
    <span className="flex flex-wrap gap-1">
      <Chip tone="ok">{c.pass} pass</Chip>
      {c.warn > 0 && <Chip tone="warn">{c.warn} warn</Chip>}
      {c.fail > 0 && <Chip tone="alert">{c.fail} fail</Chip>}
    </span>
  );
}

function Arrow() {
  return (
    <div aria-hidden className="flex items-center justify-center text-faint">
      <span className="hidden xl:inline">→</span>
      <span className="xl:hidden">↓</span>
    </div>
  );
}
