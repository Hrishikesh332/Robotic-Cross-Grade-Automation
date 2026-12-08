"use client";

import { useState } from "react";
import { FAILURES, type FailureKind } from "@/lib/content";

const KINDS: ("All" | FailureKind)[] = ["All", "Warehouse", "Transport", "Custody", "Site"];

export function FailureExplorer() {
  const [kind, setKind] = useState<(typeof KINDS)[number]>("All");
  const [open, setOpen] = useState<string | null>(FAILURES[0].what);
  const rows = kind === "All" ? FAILURES : FAILURES.filter((f) => f.kind === kind);

  return (
    <div>
      <div role="radiogroup" aria-label="Filter failures" className="mb-6 flex flex-wrap gap-2">
        {KINDS.map((k) => (
          <button
            key={k}
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={`rounded-full border px-3.5 py-1.5 text-sm transition-colors ${
              kind === k ? "border-ink bg-ink text-bg" : "border-line text-muted hover:text-ink"
            }`}
          >
            {k}
          </button>
        ))}
      </div>

      <ul className="divide-y divide-line border-y border-line">
        {rows.map((f) => {
          const isOpen = open === f.what;
          return (
            <li key={f.what}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : f.what)}
                className="flex w-full items-center gap-4 py-4 text-left"
              >
                <span className="size-1.5 shrink-0 rounded-full bg-alert" aria-hidden />
                <span className="flex-1 font-medium">{f.what}</span>
                <span className="hidden text-sm text-muted sm:inline">{f.owner}</span>
                <span aria-hidden className={`text-muted transition-transform ${isOpen ? "rotate-45" : ""}`}>+</span>
              </button>
              {isOpen && (
                <dl className="grid gap-4 pb-6 pl-6 text-sm sm:grid-cols-5 motion-safe:animate-[fade_.2s_ease-out]">
                  {[
                    ["Caught by", f.caught],
                    ["Robot does", f.robot],
                    ["First owner", f.owner],
                    ["Escalates to", f.escalate],
                    ["In the record", f.record],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-xs text-muted">{k}</dt>
                      <dd className="mt-1">{v}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
