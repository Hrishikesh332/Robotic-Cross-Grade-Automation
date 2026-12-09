"use client";

import { useState } from "react";
import { Chip, ConnLink, Progress } from "@/components/app/atoms";
import { Chevron, FoldBody, useFold } from "@/components/app/Fold";
import { KindChip } from "@/components/site/parts";
import { MASTER_RECIPE, limitText, type RecipePhase, type UnitProcedure } from "@/lib/site";
import type { EbrEntry, MesSnap } from "@/lib/sim";
import { ENTRY, PEOPLE, phaseProgress, useMes, valueText, wall } from "@/components/mes/shared";

const MR = MASTER_RECIPE;

const TYPE_LABEL: Record<RecipePhase["type"], string> = {
  manual: "Manual",
  auto: "Automatic",
  handover: "Handover",
  ipc: "In-process control",
  signature: "Signature",
};
const SIGN_LABEL: Record<RecipePhase["sign"], string> = {
  perform: "Performed by",
  "perform-verify": "Performed and verified",
  custody: "Custody signature",
  none: "Recorded by the system",
  approve: "Approval",
};

type Filter = "all" | "exceptions" | "handovers";

/** Does this phase need a reviewer's eyes? Out of limit, an exception, an open result or a note. */
function needsReview(mes: MesSnap | null, id: string) {
  const e = mes?.phases[id];
  if (!e) return false;
  if (["exception", "open", "held"].includes(e.s)) return true;
  if (Object.values(e.ok ?? {}).some((ok) => ok === false)) return true;
  return mes.exceptions.some((x) => x.phase === id);
}

/** The electronic batch record as an ISA-88 tree: unit procedure → operation → phase, filled in live. */
export function BatchRecord() {
  const mes = useMes();
  const [filter, setFilter] = useState<Filter>("all");
  const show = (p: RecipePhase) =>
    filter === "all" ? true : filter === "handovers" ? p.type === "handover" : needsReview(mes, p.id);
  const ups = MR.unitProcedures.map((up) => ({ up, phases: up.operations.flatMap((o) => o.phases).filter(show) })).filter((x) => x.phases.length);
  const flagged = MR.unitProcedures.flatMap((u) => u.operations.flatMap((o) => o.phases)).filter((p) => needsReview(mes, p.id)).length;
  // The unit procedure the batch is in now: the one running, else the first not finished. Only it starts open.
  const unitIds = (up: UnitProcedure) => up.operations.flatMap((o) => o.phases.map((p) => p.id));
  const running = MR.unitProcedures.findIndex((up) => unitIds(up).some((id) => mes?.phases[id]?.s === "running"));
  const current =
    running >= 0
      ? MR.unitProcedures[running].id
      : MR.unitProcedures.find((up) => {
          const { done, total } = phaseProgress(mes, unitIds(up));
          return done < total;
        })?.id;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted">
          Control recipe from {MR.id} v{MR.version}
        </p>
        <div role="radiogroup" aria-label="Show" className="flex rounded-lg border border-line p-0.5 text-[13px]">
          {(
            [
              ["all", "All phases"],
              ["exceptions", `Needs review${mes && flagged ? ` (${flagged})` : ""}`],
              ["handovers", "Handovers"],
            ] as [Filter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              role="radio"
              aria-checked={filter === id}
              onClick={() => setFilter(id)}
              className={`rounded-md px-2.5 py-1 ${filter === id ? "bg-surface-2 font-medium text-ink" : "text-muted hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {ups.length === 0 && (
        <p className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
          Nothing needs review{mes ? " so far" : ""}. Every recorded value is within its limit.
        </p>
      )}
      {ups.map(({ up, phases }) => (
        <UnitCard key={up.id} up={up} mes={mes} visible={new Set(phases.map((p) => p.id))} current={filter !== "all" || up.id === current} />
      ))}
    </div>
  );
}

function UnitCard({ up, mes, visible, current }: { up: UnitProcedure; mes: MesSnap | null; visible: Set<string>; current: boolean }) {
  const ids = up.operations.flatMap((o) => o.phases.map((p) => p.id));
  const { done, total } = phaseProgress(mes, ids);
  const bad = ids.some((id) => ["exception", "held"].includes(mes?.phases[id]?.s ?? ""));
  const running = ids.some((id) => mes?.phases[id]?.s === "running");
  const [open, setOpen] = useFold(current || bad);
  return (
    <section className={`overflow-hidden rounded-xl border bg-bg ${bad ? "border-alert/40" : running ? "border-accent/50" : "border-line"}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`flex w-full flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-left transition-colors hover:bg-surface/70 ${open ? "border-b border-line" : ""}`}
      >
        <Chevron open={open} className="text-faint" />
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">
            Unit procedure <span className="font-mono">{up.id}</span>
            <span className="ml-2">on {up.unit}</span>
          </p>
          <p className="text-[15px] font-semibold">{up.title}</p>
        </div>
        <Progress done={done} total={total} tone={bad ? "alert" : done === total ? "ok" : running ? "accent" : "neutral"} label="Phases" className="w-56" />
      </button>
      <FoldBody open={open}>
      {up.operations.map((op) => {
        const rows = op.phases.filter((p) => visible.has(p.id));
        if (!rows.length) return null;
        return (
          <div key={op.id}>
            <p className="border-b border-line bg-surface/60 px-4 py-1.5 text-xs font-medium text-muted">
              <span className="mr-2 font-mono">{op.id}</span>
              {op.title}
            </p>
            <ul className="divide-y divide-line">
              {rows.map((p) => (
                <PhaseRow key={p.id} p={p} e={mes?.phases[p.id]} mes={mes} />
              ))}
            </ul>
          </div>
        );
      })}
      </FoldBody>
    </section>
  );
}

function Person({ id, verb }: { id?: string; verb: string }) {
  if (!id) return null;
  return (
    <span className="whitespace-nowrap" title={PEOPLE[id]}>
      {verb} <span className="font-mono text-ink">{id}</span>
    </span>
  );
}

function PhaseRow({ p, e, mes }: { p: RecipePhase; e?: EbrEntry; mes: MesSnap | null }) {
  const [open, setOpen] = useState(false);
  const st = e ? ENTRY[e.s] : ENTRY.waiting;
  const notes = mes?.exceptions.filter((x) => x.phase === p.id) ?? [];
  const vals = e?.v ?? {};
  const params = new Map(p.params.map((x) => [x.name, x]));
  const keys = Object.keys(vals);
  return (
    <li className={e?.s === "running" ? "bg-accent-soft/40" : e?.s === "exception" || e?.s === "held" ? "bg-alert-soft/40" : ""}>
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="block w-full px-4 py-2.5 text-left text-[13px]">
        <span className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <span className="min-w-0">
            <span className="mr-1.5 font-mono text-[11px] text-muted">{p.id}</span>
            <span className="font-medium">{p.title}</span>
            <span className="ml-2 text-xs text-muted">{TYPE_LABEL[p.type]}</span>
            {p.cp && <span className="ml-1.5 rounded bg-surface-2 px-1 font-mono text-[11px] text-muted">{p.cp}</span>}
            {p.params.some((x) => x.cpp) && <span className="ml-1.5 rounded bg-warn-soft px-1 text-[11px] font-medium text-warn">CPP</span>}
          </span>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <Person id={e?.by} verb="by" />
            <Person id={e?.vb} verb="verified" />
            {e?.t != null && <span className="tnum font-mono">{wall(e.t)}</span>}
            {notes.length > 0 && <Chip tone={notes.some((n) => n.severity !== "note") ? "alert" : "neutral"}>{notes.length} note{notes.length > 1 ? "s" : ""}</Chip>}
            <Chip tone={st.tone}>{e?.seeded ? "Before the run" : st.label}</Chip>
          </span>
        </span>
        <span className="mt-1.5 block">
          {keys.length ? (
            <span className="flex flex-wrap gap-1.5">
              {keys.map((k) => {
                const ok = e?.ok?.[k];
                return (
                  <span
                    key={k}
                    className={`inline-flex max-w-full flex-wrap items-baseline gap-x-1 rounded-md border px-1.5 py-0.5 text-xs ${
                      ok === false ? "border-alert/40 bg-alert-soft text-alert" : ok ? "border-ok/30 bg-ok-soft/60" : "border-line bg-surface/60"
                    }`}
                  >
                    <span className="text-muted">{k}</span>
                    <span className="tnum break-words font-medium">{valueText(vals[k], params.get(k))}</span>
                    {ok === true && <span aria-label="within limit" className="text-ok">✓</span>}
                    {ok === false && <span aria-label="outside limit">✕</span>}
                  </span>
                );
              })}
            </span>
          ) : (
            <span className="text-xs text-muted">{e?.note ?? (p.seeded ? p.note : p.params.map((x) => x.name).join(", "))}</span>
          )}
          {keys.length > 0 && e?.note && <span className="mt-1 block text-xs text-muted">{e.note}</span>}
        </span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-line bg-surface/40 px-4 py-3 text-[13px]">
          <div className="grid gap-x-6 gap-y-1 text-xs text-muted sm:grid-cols-3">
            <span>
              {SIGN_LABEL[p.sign]} · {p.who}
            </span>
            <span>{p.step ? `Process step ${p.step}` : p.resources ? `Resources · ${p.resources.join(", ")}` : ""}</span>
            <span className="flex flex-wrap items-center gap-1.5 sm:justify-end">
              {(p.conns ?? []).map((c) => (
                <ConnLink key={c} id={c} always />
              ))}
            </span>
          </div>
          <table className="w-full text-left text-[13px]">
            <thead className="text-xs text-muted">
              <tr className="border-b border-line">
                <th className="py-1.5 pr-3 font-medium">Parameter</th>
                <th className="py-1.5 pr-3 font-medium">Limit</th>
                <th className="py-1.5 pr-3 font-medium">Recorded</th>
                <th className="py-1.5 font-medium">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {p.params.map((x) => {
                const ok = e?.ok?.[x.name];
                return (
                  <tr key={x.name} className="align-top">
                    <td className="py-1.5 pr-3">
                      {x.name}
                      {x.cpp && <span className="ml-1.5 rounded bg-accent-soft px-1 text-[10px] font-semibold text-accent">CPP</span>}
                      {x.note && <span className="block text-xs text-muted">{x.note}</span>}
                    </td>
                    <td className="tnum py-1.5 pr-3">{limitText(x)}</td>
                    <td className={`tnum py-1.5 pr-3 font-medium ${ok === false ? "text-alert" : ok ? "text-ok" : ""}`}>
                      {x.name in vals ? valueText(vals[x.name], x) : <span className="font-normal text-faint">–</span>}
                    </td>
                    <td className="py-1.5">
                      <KindChip kind={x.kind} basis={x.basis} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {notes.length > 0 && (
            <ul className="space-y-1.5">
              {notes.map((n) => (
                <li key={n.id} className="text-xs">
                  <span className="font-mono text-muted">{n.id}</span> <span className="font-medium text-ink">{n.title}.</span> <span className="text-muted">{n.text}</span>
                </li>
              ))}
            </ul>
          )}
          {(p.needs || p.repeat) && <p className="text-xs text-muted">{[p.needs && `Needs ${p.needs} at the line`, p.repeat && "Repeats through the fill"].filter(Boolean).join(". ")}</p>}
        </div>
      )}
    </li>
  );
}

