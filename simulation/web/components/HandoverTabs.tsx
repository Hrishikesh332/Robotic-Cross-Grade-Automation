"use client";

import { useEffect, useState } from "react";
import { AREAS, HANDOVERS } from "@/lib/content";
import { AreaDot, TINT } from "@/components/ui";

export function HandoverTabs() {
  const [id, setId] = useState<string>("1");

  // Deep links like /handovers#h2 open the right tab.
  useEffect(() => {
    const read = () => {
      const m = window.location.hash.match(/^#h(1|2|3|R)$/);
      if (m) setId(m[1]);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  const select = (next: string) => {
    setId(next);
    history.replaceState(null, "", `#h${next}`);
  };

  const h = HANDOVERS.find((x) => x.id === id)!;

  return (
    <div className="grid gap-8 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <div role="tablist" aria-label="Handovers" aria-orientation="vertical" className="flex gap-2 overflow-x-auto lg:flex-col">
        {HANDOVERS.map((x) => {
          const isSel = x.id === id;
          return (
            <button
              key={x.id}
              role="tab"
              id={`tab-${x.id}`}
              aria-selected={isSel}
              aria-controls="handover-panel"
              onClick={() => select(x.id)}
              onKeyDown={(e) => {
                const i = HANDOVERS.findIndex((y) => y.id === id);
                if (e.key === "ArrowDown" || e.key === "ArrowRight") {
                  e.preventDefault();
                  e.stopPropagation();
                  select(HANDOVERS[(i + 1) % HANDOVERS.length].id);
                }
                if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
                  e.preventDefault();
                  e.stopPropagation();
                  select(HANDOVERS[(i - 1 + HANDOVERS.length) % HANDOVERS.length].id);
                }
              }}
              className={`flex min-w-[14rem] shrink-0 items-center gap-4 rounded-xl border p-4 text-left transition-colors lg:min-w-0 ${
                isSel ? "border-ink bg-surface" : "border-line hover:border-ink/30"
              }`}
            >
              <span className="text-3xl font-semibold tabular-nums leading-none tracking-tight">{x.id}</span>
              <span>
                <span className="block font-medium">{x.title}</span>
                <span className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                  <AreaDot area={x.from} /> {AREAS[x.from].name} → <AreaDot area={x.to} /> {AREAS[x.to].name}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <div id="handover-panel" role="tabpanel" aria-labelledby={`tab-${h.id}`} key={h.id} className="motion-safe:animate-[fade_.25s_ease-out]">
        <div className="flex overflow-hidden rounded-t-2xl">
          <div className={`h-1.5 flex-1 ${TINT[h.from]}`} />
          <div className={`h-1.5 flex-1 ${TINT[h.to]}`} />
        </div>
        <div className="rounded-b-2xl border border-t-0 border-line p-6 sm:p-8">
          <p className="text-sm text-muted">{h.route}</p>
          <h3 className="mt-1 text-2xl font-semibold tracking-tight">
            Handover {h.id} · {h.title}
          </h3>
          <dl className="mt-6 divide-y divide-line">
            {h.rows.map(([k, v]) => (
              <div key={k} className="grid gap-1 py-3.5 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-6">
                <dt className="text-sm text-muted">{k}</dt>
                <dd className={k === "Released by" || k === "Accepted by" ? "font-medium" : ""}>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}
