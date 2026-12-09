"use client";

import { useState } from "react";
import { EXCEPTIONS, LIFECYCLE } from "@/lib/content";

type ExKey = keyof typeof EXCEPTIONS;

export function Lifecycle() {
  const [i, setI] = useState(3);
  const s = LIFECYCLE[i];
  const exits = s.exits as readonly ExKey[];

  return (
    <div>
      <div className="overflow-x-auto pb-2 [scrollbar-width:thin]">
        <ol className="flex min-w-max items-center gap-1.5">
          {LIFECYCLE.map((st, k) => {
            const isSel = k === i;
            const done = k < i;
            return (
              <li key={st.name} className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setI(k)}
                  aria-pressed={isSel}
                  className={`rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
                    isSel
                      ? st.signed
                        ? "border-accent bg-accent text-bg"
                        : "border-ink bg-ink text-bg"
                      : st.signed
                        ? "border-accent/40 bg-accent-soft text-accent hover:border-accent"
                        : done
                          ? "border-line bg-surface text-ink hover:border-ink/40"
                          : "border-line text-muted hover:border-ink/40 hover:text-ink"
                  }`}
                >
                  {st.name}
                </button>
                {k < LIFECYCLE.length - 1 && <span aria-hidden className="h-px w-4 bg-line" />}
              </li>
            );
          })}
        </ol>
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div key={s.name} className="rounded-xl bg-surface p-6 motion-safe:animate-[fade_.25s_ease-out]">
          <div className="flex items-center justify-between gap-4">
            <p className="font-mono text-xs text-muted">
              State {i + 1} of {LIFECYCLE.length}
            </p>
            {s.signed && <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">Scan + e-signature</span>}
          </div>
          <h3 className="mt-3 text-2xl font-semibold tracking-tight">{s.name}</h3>
          <p className="mt-1 text-sm text-muted">{s.who}</p>
          <p className="mt-4 leading-relaxed">{s.what}</p>
          <div className="mt-6 flex gap-2">
            <button type="button" onClick={() => setI((k) => Math.max(0, k - 1))} disabled={i === 0} className="rounded-full border border-line px-3 py-1.5 text-sm disabled:opacity-40">
              ← Back
            </button>
            <button type="button" onClick={() => setI((k) => Math.min(LIFECYCLE.length - 1, k + 1))} disabled={i === LIFECYCLE.length - 1} className="rounded-full border border-line px-3 py-1.5 text-sm disabled:opacity-40">
              Next state →
            </button>
          </div>
        </div>

        <div>
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted">
            {exits.length ? "Where it can leave the happy path" : "No exits, so the record is complete"}
          </p>
          <ul className="mt-3 space-y-3">
            {exits.map((k) => {
              const e = EXCEPTIONS[k];
              return (
                <li key={k} className="rounded-xl border border-alert/25 p-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium text-alert">{e.name}</span>
                    <span className="text-xs text-muted">{e.owner}</span>
                  </div>
                  <p className="mt-1 text-sm">{e.when}</p>
                  <p className="mt-1 text-sm text-muted">→ {e.then}</p>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
