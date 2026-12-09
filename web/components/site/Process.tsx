"use client";

import { useState } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { useTechnical } from "@/components/app/details";
import { Card, Chip, ConnLink } from "@/components/app/atoms";
import { FoldCard } from "@/components/app/Fold";
import { Table } from "@/components/systems/parts";
import { KindChip, ParamList } from "@/components/site/parts";
import { GRADES, PROCESS, RECIPE, SOURCES, ZONES, ZONE_BY_ID, fmtQty, type Step } from "@/lib/site";

function useStepState() {
  const { runFired } = useSim();
  return (s: Step): "done" | "running" | "idle" | "offline" => {
    if (s.recipe) return "idle"; // runs inside the airlock between C21 and C22
    if (!s.conns?.length) return "offline";
    const n = s.conns.filter((c) => runFired.has(c)).length;
    return n === s.conns.length ? "done" : n > 0 ? "running" : "idle";
  };
}

const STATE_CHIP = {
  done: <Chip tone="ok" dot>Done in this run</Chip>,
  running: <Chip tone="accent" dot>Running</Chip>,
  idle: null,
  offline: <Chip>Not in the simulation</Chip>,
};

function StepCard({ s, state }: { s: Step; state: keyof typeof STATE_CHIP }) {
  const [open, setOpen] = useState(false);
  const [technical] = useTechnical();
  const zone = s.zone ? ZONE_BY_ID.get(s.zone) : undefined;
  return (
    <li className={`rounded-lg border bg-bg ${state === "running" ? "border-accent" : "border-line"}`}>
      <button onClick={() => setOpen((v) => !v)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left text-[13px]">
        <span className="w-7 font-mono text-xs text-muted">{s.id}</span>
        <span className="min-w-0 flex-1 font-medium">{s.title}</span>
        {s.checkpoint && <Chip tone="warn">Signed at {s.checkpoint}</Chip>}
        {STATE_CHIP[state]}
        <span className="tnum text-xs text-muted">{s.params.length} parameters</span>
        <span aria-hidden className={`text-faint transition-transform ${open ? "rotate-90" : ""}`}>
          ›
        </span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-line px-3 py-3">
          <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
            <dt className="text-muted">Where</dt>
            <dd>{zone ? `${zone.name} (${zone.grade})` : "System step"}</dd>
            <dt className="text-muted">Who</dt>
            <dd>{s.who}</dd>
            <dt className="text-muted">System</dt>
            <dd>{s.system}</dd>
            {s.conns && technical && (
              <>
                <dt className="text-muted">Connections</dt>
                <dd className="flex flex-wrap gap-1">
                  {s.conns.map((c) => (
                    <ConnLink key={c} id={c} />
                  ))}
                </dd>
              </>
            )}
            {s.recipe && (
              <>
                <dt className="text-muted">Recipe</dt>
                <dd>
                  {s.recipe}, see the Airlock recipe tab
                </dd>
              </>
            )}
          </dl>
          <ParamList params={s.params} />
          <div className="grid gap-2 text-[13px] sm:grid-cols-2">
            <p className="rounded-lg bg-surface px-3 py-2">
              <span className="block text-xs text-muted">Record</span>
              {s.record}
            </p>
            <p className="rounded-lg bg-alert-soft/60 px-3 py-2">
              <span className="block text-xs text-muted">If it fails</span>
              {s.onFail}
            </p>
          </div>
        </div>
      )}
    </li>
  );
}

export function ProcessSteps() {
  const state = useStepState();
  const total = PROCESS.reduce((a, p) => a + p.steps.length, 0);
  const params = PROCESS.reduce((a, p) => a + p.steps.reduce((b, s) => b + s.params.length, 0), 0);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        {PROCESS.length} phases, {total} steps, {params} parameters. Open a phase, then a step for its limits, record and failure path. The phase
        the run is in opens by itself.
      </p>
      {PROCESS.map((ph) => {
        const states = ph.steps.map(state);
        const running = states.includes("running");
        const done = states.filter((x) => x === "done").length;
        return (
          <FoldCard
            key={ph.phase}
            open={running}
            tone={running ? "accent" : undefined}
            title={`${ph.phase} · ${ph.title}`}
            aside={
              <>
                {running ? <Chip tone="accent">Running</Chip> : done === ph.steps.length ? <Chip tone="ok">Done in this run</Chip> : null}
                <span className="tnum">{ph.steps.length} steps</span>
                <span className="hidden sm:inline">{ph.when}</span>
              </>
            }
          >
            <ol className="space-y-2">
              {ph.steps.map((s, i) => (
                <StepCard key={s.id} s={s} state={states[i]} />
              ))}
            </ol>
          </FoldCard>
        );
      })}
    </div>
  );
}

export function ZoneTable() {
  return (
    <Card title="Rooms and their conditions" aside={<span>Pressure is against the named neighbour</span>} pad={false}>
      <div className="p-3">
        <Table
          head={["Zone", "Grade", "Temperature", "RH", "Pressure", "Air changes", "Recovery", "Monitoring", "Basis"]}
          rows={ZONES.map((z) => [
            <span key="z" className="block min-w-40">
              <span className="font-mono text-[11px] text-muted">{z.id}</span>
              <span className="block">{z.name}</span>
            </span>,
            <span key="g" className="block min-w-24">{z.grade}</span>,
            `${z.temp.min}–${z.temp.max} °C`,
            z.rh ? `${z.rh.min}–${z.rh.max} %` : "—",
            z.dp ? `≥ ${z.dp.min} Pa vs ${z.dp.vs} (set ${z.dp.target})` : "—",
            z.ach ? `${z.ach} /h` : z.airflow ? `${z.airflow.min}–${z.airflow.max} ${z.airflow.uom}` : "—",
            z.recoveryMin ? `≤ ${z.recoveryMin} min` : "—",
            <span key="m" className="block min-w-56 text-muted">{z.monitoring}</span>,
            <KindChip key="k" kind={z.kind} basis={z.basis} />,
          ])}
        />
      </div>
    </Card>
  );
}

type GradeKey = "A" | "B" | "C" | "D";
const G: GradeKey[] = ["A", "B", "C", "D"];

export function GradeLimits() {
  const p = GRADES.particles as Record<GradeKey, { atRest: number[]; inOperation: number[] | null }> & { note: string };
  const m = GRADES.micro as Record<GradeKey, Record<string, number | string | null>> & { note: string };
  const cell = (v: number | string | null | undefined) => (v == null ? "—" : typeof v === "number" ? fmtQty(v) : v);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Particles per m³ (EU GMP Annex 1, Table 5)">
        <Table
          head={["Grade", "At rest ≥ 0.5 µm", "At rest ≥ 5 µm", "In operation ≥ 0.5 µm", "In operation ≥ 5 µm"]}
          rows={G.map((g) => [g, cell(p[g].atRest[0]), cell(p[g].atRest[1]), p[g].inOperation ? cell(p[g].inOperation[0]) : "Site sets", p[g].inOperation ? cell(p[g].inOperation[1]) : "Site sets"])}
        />
        <p className="mt-2 text-xs text-muted">{p.note}</p>
      </Card>
      <Card title="Microbial action limits, CFU (Annex 1, Table 6)">
        <Table head={["Grade", "Air /m³", "Settle 90 mm /4 h", "Contact 55 mm", "Glove print"]} rows={G.map((g) => [g, cell(m[g].air), cell(m[g].settle), cell(m[g].contact), cell(m[g].glove)])} />
        <p className="mt-2 text-xs text-muted">{m.note}</p>
      </Card>
      <Card title="Pressure, recovery and requalification" className="lg:col-span-2">
        <ul className="space-y-1.5 text-[13px]">
          {[GRADES.pressure, GRADES.recovery, GRADES.requalification].map((r) => (
            <li key={r.text} className="flex flex-wrap items-center gap-2">
              <KindChip kind={r.kind as "reg" | "guide"} basis="ANNEX1" />
              <span>{r.text}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

const MEASURED: Record<string, string[]> = {
  PRECHECK: ["dpOuter"],
  SPRAY: ["sprayBar"],
  CONTACT: ["contactMin"],
  PURGE: ["purgeMin", "particles05", "particles5", "dpInner"],
};
const MEASURED_LABEL: Record<string, string> = {
  dpOuter: "Pressure vs warehouse, Pa",
  sprayBar: "Spray pressure, bar",
  contactMin: "Contact time, min",
  purgeMin: "Purge time, min",
  particles05: "Particles ≥ 0.5 µm per m³",
  particles5: "Particles ≥ 5 µm per m³",
  dpInner: "Pressure Grade D vs MAL-2, Pa",
};

export function AirlockRecipe() {
  return (
    <div className="space-y-4">
      <Card title={`Recipe ${RECIPE.id} v${RECIPE.version} for airlock ${RECIPE.equipment}`}>
        <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
          <dt className="text-muted">Sporicide</dt>
          <dd>{RECIPE.agent}</dd>
          <dt className="text-muted">Wipe</dt>
          <dd>{RECIPE.wipe}</dd>
          <dt className="text-muted">Room</dt>
          <dd>
            {RECIPE.measured.tempC} °C, {RECIPE.measured.rh} % RH in the last cycle
          </dd>
        </dl>
        <p className="mt-2 text-xs text-muted">{RECIPE.simNote}</p>
      </Card>
      {RECIPE.steps.map((s, i) => (
        <Card key={s.step} title={`${i + 1}. ${s.name}`} aside={<span className="font-mono">{s.step}</span>}>
          <ParamList params={s.params} />
          {MEASURED[s.step] && (
            <div className="mt-3 flex flex-wrap gap-2">
              {MEASURED[s.step].map((k) => (
                <span key={k} className="rounded-lg bg-ok-soft px-2.5 py-1 text-xs text-ok">
                  {MEASURED_LABEL[k]} <span className="tnum font-semibold">{fmtQty(RECIPE.measured[k])}</span>
                </span>
              ))}
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}

export function Sources() {
  return (
    <Card title="Sources" aside={<span>{SOURCES.length} references</span>} pad={false}>
      <ul className="divide-y divide-line">
        {SOURCES.map((s) => (
          <li key={s.id} className="grid gap-x-4 px-4 py-2 text-[13px] sm:grid-cols-[6rem_minmax(0,1fr)]">
            <span className="font-mono text-xs text-muted">{s.id}</span>
            <span>
              {s.title}
              <span className="block text-xs text-muted">{s.ref}</span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
