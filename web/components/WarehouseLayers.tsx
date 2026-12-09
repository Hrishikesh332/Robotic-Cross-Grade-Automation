"use client";

import { useState } from "react";
import { WH_CONNECTIONS, WH_STACK, type Connection } from "@/lib/content";

type Filter = "all" | "erp" | "gap";

const FILTERS: { v: Filter; l: string }[] = [
  { v: "all", l: `All ${WH_CONNECTIONS.length}` },
  { v: "erp", l: `ERP ↔ level 3 ${WH_CONNECTIONS.filter((c) => c.erp).length}` },
  { v: "gap", l: `Missing standard ${WH_CONNECTIONS.filter((c) => c.gap).length}` },
];

/** Warehouse layer stack; selecting a connection lights its sender and receiver. */
export function WarehouseLayers() {
  const [sel, setSel] = useState<number>(1);
  const [filter, setFilter] = useState<Filter>("all");
  const c = WH_CONNECTIONS.find((x) => x.n === sel) ?? WH_CONNECTIONS[0];
  const rows = WH_CONNECTIONS.filter((x) => (filter === "erp" ? x.erp : filter === "gap" ? x.gap : true));

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
      <div className="min-w-0 lg:sticky lg:top-20 lg:self-start">
        <div className="space-y-2">
          {WH_STACK.map((g) => (
            <div key={g.level} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2">
              <div className="flex flex-col justify-center rounded-lg bg-surface px-2 py-1.5">
                <span className="font-mono text-[11px] font-semibold">{g.level}</span>
                <span className="text-[10px] leading-tight text-muted">{g.name}</span>
              </div>
              <div className={`grid gap-2 ${g.items.length >= 3 ? "grid-cols-2 sm:grid-cols-3" : g.items.length === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
                {g.items.map((it) => {
                  const isFrom = c.from === it.k;
                  const isTo = c.to === it.k;
                  return (
                    <div
                      key={it.k}
                      className={`rounded-lg border px-2.5 py-1.5 transition-colors duration-200 ${
                        isFrom ? "border-ink bg-ink text-bg" : isTo ? "border-accent bg-accent-soft" : it.isNew ? "border-accent/50" : "border-line"
                      }`}
                    >
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="text-sm font-semibold">{it.t}</span>
                        {(isFrom || isTo) && (
                          <span className={`font-mono text-[10px] uppercase ${isFrom ? "opacity-70" : "text-accent"}`}>{isFrom ? "from" : "to"}</span>
                        )}
                      </span>
                      <span className={`block text-[11px] leading-snug ${isFrom ? "opacity-70" : "text-muted"}`}>{it.s}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <Detail c={c} />
      </div>

      <div className="min-w-0">
        <div role="radiogroup" aria-label="Filter connections" className="mb-4 inline-flex flex-wrap rounded-full border border-line p-1 text-sm">
          {FILTERS.map((o) => (
            <button
              key={o.v}
              role="radio"
              aria-checked={filter === o.v}
              onClick={() => setFilter(o.v)}
              className={`rounded-full px-3.5 py-1.5 transition-colors ${filter === o.v ? "bg-ink text-bg" : "text-muted hover:text-ink"}`}
            >
              {o.l}
            </button>
          ))}
        </div>
        <ol className="divide-y divide-line border-y border-line">
          {rows.map((r) => {
            const isSel = r.n === sel;
            return (
              <li key={r.n}>
                <button
                  type="button"
                  onClick={() => setSel(r.n)}
                  aria-pressed={isSel}
                  className={`grid w-full grid-cols-[2rem_minmax(0,1fr)] gap-x-3 px-2 py-3 text-left transition-colors ${isSel ? "bg-surface" : "hover:bg-surface/60"}`}
                >
                  <span className="pt-0.5 font-mono text-xs text-muted">{String(r.n).padStart(2, "0")}</span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2 font-medium">
                      {r.from} → {r.to}
                      {r.erp && (
                        <span className="rounded-full bg-qa px-2 py-0.5 text-[11px] font-medium">
                          ISA-95 {r.erp === "down" ? "L4 → L3" : "L3 → L4"}
                        </span>
                      )}
                      {r.gap && <GapDot n={r.gap} />}
                    </span>
                    <span className="mt-0.5 block text-sm">{r.msg}</span>
                    <span className="mt-0.5 block text-xs text-muted">
                      {r.std}
                      <span className="ml-2">Owner {r.owner}</span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

function Detail({ c }: { c: Connection }) {
  return (
    <div key={c.n} className="mt-4 rounded-xl border border-line p-4 text-sm motion-safe:animate-[fade_.2s_ease-out]">
      <p className="flex flex-wrap items-center gap-2 font-semibold">
        {c.from} → {c.to}
        {c.gap && <GapDot n={c.gap} />}
      </p>
      <dl className="mt-2 grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5">
        <dt className="text-muted">Message</dt>
        <dd>{c.msg}</dd>
        <dt className="text-muted">Standard</dt>
        <dd>{c.std}</dd>
        <dt className="text-muted">Owner</dt>
        <dd>{c.owner}</dd>
      </dl>
      {c.gap && <p className="mt-2 text-xs text-alert">Gap {c.gap}, no standard exists yet. See recommendation {c.gap}.</p>}
    </div>
  );
}

function GapDot({ n }: { n: number }) {
  return (
    <span aria-label={`missing standard, gap ${n}`} className="grid size-5 place-items-center rounded-full bg-alert text-[11px] font-bold text-white">
      {n}
    </span>
  );
}
