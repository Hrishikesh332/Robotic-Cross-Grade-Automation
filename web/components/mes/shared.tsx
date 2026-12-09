"use client";

import { useSim } from "@/components/sim/SimProvider";
import type { Tone } from "@/components/app/atoms";
import { MASTER_RECIPE, RECIPE_PHASES, type RecipeParam } from "@/lib/site";
import type { EbrEntry, MesSnap } from "@/lib/sim";

/** The MES snapshot of the run, or null while the simulation is offline or idle. */
export function useMes(): MesSnap | null {
  const { sim } = useSim();
  return sim?.mes ?? null;
}

/** Who each user id is, as the batch record names them. */
export const PEOPLE: Record<string, string> = {
  "line-op-022": "Line operator",
  "prod-sup-031": "Production supervisor",
  "wh-op-017": "Warehouse operator",
  "qc-coord-004": "QC coordinator",
  "qc-rev-011": "QC reviewer",
  "qa-off-007": "QA officer",
  "qp-001": "Qualified Person",
  "MAL-2": "Airlock MAL-2 (recorded by the PLC)",
};

/** The demo's wall clock: the run starts at 13:05 on the morning shift (sim/layers/__init__.py T0). */
const T0 = 13 * 3600 + 5 * 60;
export function wall(t?: number) {
  if (typeof t !== "number") return "–";
  const s = Math.floor(T0 + t);
  const hh = Math.floor(s / 3600) % 24;
  const mm = Math.floor(s / 60) % 60;
  const ss = s % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

export const ENTRY: Record<EbrEntry["s"], { tone: Tone; label: string }> = {
  waiting: { tone: "neutral", label: "Waiting" },
  running: { tone: "accent", label: "Running" },
  done: { tone: "ok", label: "Done" },
  exception: { tone: "alert", label: "Exception" },
  open: { tone: "warn", label: "Open for QA" },
  held: { tone: "alert", label: "Held" },
};

export const STATE: Record<MesSnap["state"], { tone: Tone; label: string }> = {
  idle: { tone: "neutral", label: "Idle" },
  running: { tone: "accent", label: "Running" },
  held: { tone: "alert", label: "Held" },
  complete: { tone: "ok", label: "Complete" },
};

export const SEVERITY: Record<string, { tone: Tone; label: string }> = {
  deviation: { tone: "alert", label: "Deviation" },
  exception: { tone: "alert", label: "Exception" },
  note: { tone: "neutral", label: "Note" },
};

export const RULE: Record<string, { tone: Tone; label: string }> = {
  pass: { tone: "ok", label: "Pass" },
  attention: { tone: "alert", label: "Needs review" },
  running: { tone: "accent", label: "Running" },
  open: { tone: "warn", label: "Open item" },
};

const num = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 3 });

/** A recorded value as the record shows it: numbers with their unit, ranges as "min–max". */
export function valueText(v: unknown, p?: RecipeParam) {
  const u = p?.uom ? ` ${p.uom}` : "";
  if (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "number")) return `${num(v[0])}–${num(v[1])}${u}`;
  if (typeof v === "number") return `${num(v)}${u}`;
  if (v == null) return "–";
  return String(v);
}

export const PHASE_BY_ID = new Map(RECIPE_PHASES.map((r) => [r.ph.id, r]));
export const CLOCKS = MASTER_RECIPE.clocks;

/** Seconds a clock may run, from its limit in the master recipe. */
export function clockLimitS(c: { max: number; uom: string }) {
  return c.max * (c.uom === "h" ? 3600 : c.uom === "min" ? 60 : 1);
}

/** The phase of the master recipe MES is working on now, or the first one waiting. */
export function currentPhase(mes: MesSnap) {
  const run = RECIPE_PHASES.find((r) => mes.phases[r.ph.id]?.s === "running");
  if (run) return run;
  return RECIPE_PHASES.find((r) => ["waiting", "held"].includes(mes.phases[r.ph.id]?.s ?? "waiting"));
}

/** Done, out of total, for a list of phase ids. Open results count as recorded. */
export function phaseProgress(mes: MesSnap | null, ids: string[]) {
  const done = ids.filter((id) => ["done", "open", "exception"].includes(mes?.phases[id]?.s ?? "")).length;
  return { done, total: ids.length };
}
