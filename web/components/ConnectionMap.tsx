"use client";

import { useMemo, useState } from "react";
import { groupedRun, RUN_LABEL, RUNS, type RunId } from "@/lib/connections";

const STD_TONE: Record<string, string> = {
  "ISA-95 (B2MML)": "bg-qa",
  "VDA 5050": "bg-mfg",
  "OPC UA": "bg-wh",
  "OPC UA LADS": "bg-wh",
  "SiLA 2": "bg-qc",
  AnIML: "bg-qc",
  "EPCIS 2.0": "bg-accent-soft text-accent",
  "Transport order (JSON)": "bg-qc",
  "Custody app": "bg-accent-soft text-accent",
  "SAP standard connection": "bg-qa",
  Internal: "border border-line text-muted",
};

export function StdPill({ s }: { s: string }) {
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${STD_TONE[s] ?? "border border-line text-muted"}`}>{s}</span>;
}

/**
 * The end-to-end workflow as the list of every connection between layers, grouped by the brief's eight steps.
 * Static on the Workflow page; on the live page `fired` ticks each row as its message arrives.
 */
export function ConnectionMap({ fired, run: forcedRun, compact = false }: { fired?: Set<string>; run?: RunId; compact?: boolean }) {
  const [picked, setPicked] = useState<RunId>("normal");
  const run = forcedRun ?? picked;
  const groups = useMemo(() => groupedRun(run), [run]);
  const total = RUNS[run]?.length ?? 0;
  const done = fired ? (RUNS[run] ?? []).filter((id) => fired.has(id)).length : 0;
  const live = !!fired;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="radiogroup" aria-label="Run" className="inline-flex flex-wrap rounded-full border border-line p-1 text-sm">
          {(Object.keys(RUNS) as RunId[]).map((r) => {
            const n = RUNS[r].length;
            const f = fired ? RUNS[r].filter((id) => fired.has(id)).length : 0;
            return (
              <button
                key={r}
                role="radio"
                aria-checked={run === r}
                onClick={() => setPicked(r)}
                className={`rounded-full px-3.5 py-1.5 transition-colors ${run === r ? "bg-ink text-bg" : "text-muted hover:text-ink"}`}
              >
                {RUN_LABEL[r]} <span className="font-mono text-xs opacity-70">{live ? `${f}/${n}` : n}</span>
              </button>
            );
          })}
        </div>
        {live && (
          <span className="text-sm" aria-live="polite">
            <b className="tabular-nums">{done}</b> of {total} connections fired
          </span>
        )}
      </div>
      {live && (
        <div className="mb-5 h-1.5 overflow-hidden rounded-full bg-surface">
          <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
        </div>
      )}

      <ol className="space-y-6">
        {groups.map((g) => {
          const ids = g.conns.map((c) => c.id);
          const gDone = fired ? ids.filter((id) => fired.has(id)).length : 0;
          const isNum = typeof g.step.step === "number" || /^\d+$/.test(String(g.step.step));
          return (
            <li key={String(g.step.step)}>
              <div className="mb-2 flex items-start gap-3">
                <span
                  className={`grid size-8 shrink-0 place-items-center rounded-full font-mono text-xs font-semibold ${
                    live && gDone === ids.length ? "bg-accent text-bg" : isNum ? "bg-ink text-bg" : "border-2 border-ink"
                  }`}
                >
                  {String(g.step.step)}
                </span>
                <div className="min-w-0">
                  <p className="font-semibold leading-snug">{g.step.title}</p>
                  {g.step.brief && <p className="text-sm text-muted">From the brief, “{g.step.brief.replace(/^\d+\.\s*/, "")}”</p>}
                </div>
                {live && <span className="ml-auto shrink-0 font-mono text-xs text-muted">{gDone}/{ids.length}</span>}
              </div>
              <ul className="divide-y divide-line rounded-xl border border-line">
                {g.conns.map((c) => {
                  const on = fired?.has(c.id);
                  return (
                    <li
                      key={c.id}
                      className={`grid gap-x-3 gap-y-1 px-3 py-2.5 text-sm transition-colors ${
                        compact ? "grid-cols-[1.25rem_2.75rem_minmax(0,1fr)]" : "grid-cols-[1.25rem_2.75rem_minmax(0,1fr)] md:grid-cols-[1.25rem_2.75rem_12rem_minmax(0,1fr)_minmax(0,14rem)]"
                      } ${on ? "bg-accent-soft/60" : ""}`}
                    >
                      <span aria-label={live ? (on ? "fired" : "not yet") : undefined} className="pt-0.5">
                        {live ? (
                          on ? (
                            <svg aria-hidden viewBox="0 0 16 16" className="size-4 text-accent">
                              <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          ) : (
                            <span className="mt-0.5 block size-3.5 rounded-full border border-line" />
                          )
                        ) : (
                          <span className="mt-1.5 block size-1.5 rounded-full bg-muted" />
                        )}
                      </span>
                      <span className="pt-px font-mono text-[11px] text-muted">{c.id}</span>
                      <span className={`font-medium ${compact ? "" : "md:pt-px"}`}>
                        {c.from} → {c.to}
                        {compact && <span className="ml-2 align-middle"><StdPill s={c.standard} /></span>}
                      </span>
                      <span className={`${compact ? "col-start-3" : "col-start-3 md:col-start-auto"} min-w-0`}>
                        <span className="block">{c.summary}</span>
                        <span className="block text-xs text-muted">Trigger · {c.trigger}</span>
                      </span>
                      {!compact && (
                        <span className="col-start-3 md:col-start-auto md:text-right">
                          <StdPill s={c.standard} />
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
