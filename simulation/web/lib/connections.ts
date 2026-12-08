// The connection map shared with the simulation. lib/connections.json is a copy of
// sim/connections.json: refresh it with `cp ../sim/connections.json lib/connections.json`.
import data from "./connections.json";

export type StepId = number | string;
export type Conn = { id: string; step: StepId; from: string; to: string; kind: string; standard: string; trigger: string; summary: string };
export type Step = { step: StepId; title: string; brief?: string };
export type RunId = "normal" | "exceptionA" | "exceptionB";

export const CONN_TITLE: string = data.title;
export const CONNECTIONS = data.connections as Conn[];
export const CONN_STEPS = data.steps as Step[];
export const RUNS = data.runs as Record<RunId, string[]>;

export const RUN_LABEL: Record<RunId, string> = {
  normal: "Normal run",
  exceptionA: "Exception A",
  exceptionB: "Exception B",
};

const BY_ID = new Map(CONNECTIONS.map((c) => [c.id, c]));

/** The connections of one run, grouped by the brief's step, in run order. */
export function groupedRun(run: RunId): { step: Step; conns: Conn[] }[] {
  const groups: { step: Step; conns: Conn[] }[] = [];
  for (const id of RUNS[run] ?? []) {
    const c = BY_ID.get(id);
    if (!c) continue;
    let g = groups.find((x) => String(x.step.step) === String(c.step));
    if (!g) {
      const step = CONN_STEPS.find((s) => String(s.step) === String(c.step)) ?? { step: c.step, title: `Step ${c.step}` };
      g = { step, conns: [] };
      groups.push(g);
    }
    g.conns.push(c);
  }
  return groups;
}
