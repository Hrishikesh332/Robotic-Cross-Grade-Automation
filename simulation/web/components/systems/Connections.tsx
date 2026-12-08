"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Card, Chip, Std } from "@/components/app/atoms";
import { CONNECTIONS, CONN_STEPS, RUN_LABEL, RUNS, groupedRun, type RunId } from "@/lib/connections";
import { fmtT } from "@/lib/sim";

const BY_ID = new Map(CONNECTIONS.map((c) => [c.id, c]));
const RUN_OF = (id: string): RunId => (RUNS.exceptionA.includes(id) ? "exceptionA" : RUNS.exceptionB.includes(id) ? "exceptionB" : "normal");

/** "59/59 normal · 11/11 A · 6/6 B" for this browser session. */
export function SessionCounter({ className = "" }: { className?: string }) {
  const { sessionFired } = useSim();
  const part = (r: RunId, label: string) => {
    const n = RUNS[r].length;
    const f = RUNS[r].filter((id) => sessionFired.has(id)).length;
    return (
      <span className={f === n ? "text-ok" : ""}>
        <b className="tnum font-semibold">
          {f}/{n}
        </b>{" "}
        {label}
      </span>
    );
  };
  return (
    <span className={`inline-flex flex-wrap items-center gap-x-2 text-sm ${className}`} title="Connections fired since this tab opened">
      {part("normal", "normal")}
      <span className="text-faint">·</span>
      {part("exceptionA", "A")}
      <span className="text-faint">·</span>
      {part("exceptionB", "B")}
    </span>
  );
}

export function ConnectionsBoard() {
  const params = useSearchParams();
  const focus = params.get("c");
  const { runFired, sessionFired } = useSim();
  const [picked, setPicked] = useState<RunId>("normal");
  const run = focus && BY_ID.has(focus) ? RUN_OF(focus) : picked;
  const groups = groupedRun(run);

  useEffect(() => {
    if (!focus) return;
    document.getElementById(`conn-${focus}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focus]);

  const sel = focus ? BY_ID.get(focus) : undefined;
  const selMsg = sel ? runFired.get(sel.id) : undefined;
  const selStep = sel ? CONN_STEPS.find((s) => String(s.step) === String(sel.step)) : undefined;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Run" className="inline-flex rounded-lg border border-line p-0.5">
          {(Object.keys(RUNS) as RunId[]).map((r) => {
            const n = RUNS[r].length;
            const f = RUNS[r].filter((id) => runFired.has(id)).length;
            return (
              <button
                key={r}
                role="tab"
                aria-selected={run === r}
                onClick={() => setPicked(r)}
                disabled={!!sel}
                className={`rounded-md px-3 py-1 text-[13px] transition-colors disabled:cursor-default ${run === r ? "bg-ink text-white" : "text-muted hover:text-ink"}`}
              >
                {RUN_LABEL[r]}{" "}
                <span className="tnum font-mono text-[11px] opacity-70">
                  {f}/{n}
                </span>
              </button>
            );
          })}
        </div>
        <span className="text-xs text-muted">
          This session: <SessionCounter className="text-xs" />
        </span>
      </div>

      {sel && (
        <Card
          title={
            <span className="flex items-center gap-2">
              <span className="font-mono">{sel.id}</span> {sel.from} → {sel.to}
            </span>
          }
          aside={
            <Link href="/connections" className="text-accent hover:underline">
              Show all
            </Link>
          }
        >
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <dl className="space-y-2 text-[13px]">
              <div>
                <dt className="text-xs text-muted">Brief step</dt>
                <dd>{selStep ? `${selStep.step}. ${selStep.title}` : sel.step}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Message</dt>
                <dd>{sel.summary}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">When it fires</dt>
                <dd>{sel.trigger}</dd>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Std s={sel.standard} />
                {selMsg ? (
                  <Chip tone="ok" dot>
                    fired at {fmtT(selMsg.t)}
                  </Chip>
                ) : sessionFired.has(sel.id) ? (
                  <Chip tone="neutral">fired earlier this session</Chip>
                ) : (
                  <Chip tone="neutral">not fired in this run</Chip>
                )}
              </div>
            </dl>
            <div className="min-w-0">
              <p className="mb-1 text-xs text-muted">Payload in this run</p>
              {selMsg?.payload != null ? (
                <pre className="max-h-64 overflow-auto rounded-lg bg-surface p-3 font-mono text-[11.5px] leading-relaxed">{JSON.stringify(selMsg.payload, null, 2)}</pre>
              ) : (
                <p className="rounded-lg bg-surface p-3 text-[13px] text-muted">Shows here once it fires.</p>
              )}
            </div>
          </div>
        </Card>
      )}

      {groups.map(({ step, conns }) => {
        const done = conns.filter((c) => runFired.has(c.id)).length;
        return (
          <section key={String(step.step)} className="overflow-hidden rounded-xl border border-line">
            <header className="flex items-start justify-between gap-3 border-b border-line bg-surface px-4 py-2.5">
              <div className="min-w-0">
                <p className="text-[13px] font-semibold">
                  <span className="tnum mr-1.5 font-mono text-muted">{step.step}</span>
                  {step.title}
                </p>
                {step.brief && <p className="mt-0.5 text-xs text-muted">Brief: “{step.brief.replace(/^\d+\.\s*/, "")}”</p>}
              </div>
              <span className={`tnum shrink-0 font-mono text-xs ${done === conns.length ? "text-ok" : "text-muted"}`}>
                {done}/{conns.length}
              </span>
            </header>
            <ol className="divide-y divide-line">
              {conns.map((c) => {
                const m = runFired.get(c.id);
                const on = focus === c.id;
                return (
                  <li
                    key={c.id}
                    id={`conn-${c.id}`}
                    className={`grid grid-cols-[1rem_3rem_minmax(0,1fr)] gap-x-2 px-4 py-2 text-[13px] sm:grid-cols-[1rem_3rem_10rem_minmax(0,1fr)_auto] ${on ? "bg-accent-soft" : ""}`}
                  >
                    <span className={`mt-1.5 size-2 rounded-full ${m ? "bg-ok" : "bg-surface-2 ring-1 ring-line"}`} />
                    <Link href={`/connections?c=${c.id}`} className={`font-mono text-xs ${on ? "font-semibold text-accent" : "text-muted hover:text-accent"}`}>
                      {c.id}
                    </Link>
                    <span className={`font-medium ${m ? "" : "text-muted"}`}>
                      {c.from} → {c.to}
                    </span>
                    <span className="col-start-3 min-w-0 sm:col-start-auto">
                      <span className={m ? "" : "text-muted"}>{c.summary}</span>
                      <span className="block text-xs text-faint">When: {c.trigger}</span>
                    </span>
                    <span className="col-start-3 flex items-center gap-2 sm:col-start-auto sm:justify-end">
                      <Std s={c.standard} />
                      {m && <span className="tnum font-mono text-[11px] text-muted">{fmtT(m.t)}</span>}
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
