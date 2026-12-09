import type { Metadata } from "next";
import { navNo } from "@/lib/nav";
import { PageHeader, Section } from "@/components/ui";
import { EMERGING, EMERGING_NOTE, GANTT, PILOT_BUILD, PILOT_SCOPE, PILOT_WHY, ROADMAP, TARGETS } from "@/lib/content";

export const metadata: Metadata = { title: "Pilot & roadmap" };

export default function PilotPage() {
  return (
    <>
      <PageHeader eyebrow={`${navNo("/pilot")} Pilot and roadmap, deliverables 4 and 5`} title="Twelve weeks on one line, led by the warehouse, with robots the site already has.">
        Small enough to start now, complete enough to touch all three areas. Paper stays the record until the shadow weeks
        show the events are complete.
      </PageHeader>

      <section aria-label="Scope" className="pb-14">
        <div className="grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {PILOT_SCOPE.map((s, i) => (
            <div key={s.title} className={`p-6 ${i === 0 ? "bg-accent-soft" : "bg-bg"}`}>
              <span className={`text-xs font-medium ${i === 0 ? "text-accent" : "text-muted"}`}>{s.tag}</span>
              <h3 className="mt-2 font-semibold">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{s.body}</p>
            </div>
          ))}
        </div>
        <div className="mt-8 grid gap-8 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <p className="leading-relaxed">
            <span className="font-semibold">Build. </span>
            {PILOT_BUILD}
          </p>
          <div>
            <h3 className="font-semibold">Why this starting point</h3>
            <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm text-muted marker:text-faint">
              {PILOT_WHY.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <Section title="Plan" intro="Dashed means shadow mode, with paper as the record. Green means live, with the custody record as the record. The heads of manufacturing, QC and QA decide the go/no-go together with the warehouse lead.">
        <div className="overflow-x-auto">
          <div className="min-w-[680px]">
            <div className="grid grid-cols-[17rem_minmax(0,1fr)] gap-4 pb-2">
              <span />
              <div className="grid grid-cols-12 text-center font-mono text-[11px] text-muted">
                {Array.from({ length: 12 }, (_, i) => (
                  <span key={i}>W{i + 1}</span>
                ))}
              </div>
            </div>
            <ul className="space-y-1.5">
              {GANTT.map((g) => (
                <li key={g.task} className="grid grid-cols-[17rem_minmax(0,1fr)] items-center gap-4">
                  <span className="text-sm">{g.task}</span>
                  <div className="relative grid h-7 grid-cols-12 rounded-md bg-surface">
                    {Array.from({ length: 11 }, (_, i) => (
                      <span key={i} className="border-r border-line/70" />
                    ))}
                    {g.bars.map((b, i) => (
                      <span
                        key={i}
                        className={`absolute inset-y-1 rounded ${
                          b.kind === "live" ? "bg-accent" : b.kind === "shadow" ? "border-2 border-dashed border-ink/60" : "bg-ink"
                        }`}
                        style={{ left: `calc(${(b.start / 12) * 100}% + 2px)`, width: `calc(${(b.len / 12) * 100}% - 4px)` }}
                      />
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap gap-6 text-sm text-muted">
          <span className="inline-flex items-center gap-2"><span className="h-3 w-6 rounded bg-ink" /> Build and prepare</span>
          <span className="inline-flex items-center gap-2"><span className="h-3 w-6 rounded border-2 border-dashed border-ink/60" /> Shadow</span>
          <span className="inline-flex items-center gap-2"><span className="h-3 w-6 rounded bg-accent" /> Live</span>
        </div>
      </Section>

      <Section title="Targets to agree before go-live">
        <dl className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {TARGETS.map((t) => (
            <div key={t.label} className="border-t border-ink pt-4">
              <dt className="text-4xl font-semibold tracking-tight">{t.value}</dt>
              <dd className="mt-2 text-muted">{t.label}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section title="From one route to a reuse kit for every site" intro="Each phase ends with a proof point, so the next phase is a decision based on results rather than on hope.">
        <ol className="grid gap-px overflow-hidden rounded-xl border border-line bg-line md:grid-cols-2 lg:grid-cols-4">
          {ROADMAP.map((r, i) => (
            <li key={r.phase} className={`flex flex-col p-6 ${i === 0 ? "bg-accent-soft" : "bg-bg"}`}>
              <span className="font-mono text-xs text-muted">
                {r.phase}
                <span className="ml-2">{r.when}</span>
              </span>
              <h3 className="mt-2 font-semibold">{r.title}</h3>
              <ul className="mt-3 list-disc space-y-1.5 pl-4 text-sm leading-relaxed marker:text-faint">
                {r.items.map((it) => (
                  <li key={it}>{it}</li>
                ))}
              </ul>
              <p className="mt-auto pt-4 text-sm font-medium text-accent">Proof · {r.proof}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Out of the box, the same architecture with emerging technology">
        <div className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
          {EMERGING.map((e) => (
            <div key={e.title} className="border-t-2 border-accent pt-4">
              <h3 className="font-semibold">{e.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{e.body}</p>
            </div>
          ))}
        </div>
        <p className="mt-8 max-w-[70ch] text-sm text-muted">{EMERGING_NOTE}</p>
      </Section>
    </>
  );
}
