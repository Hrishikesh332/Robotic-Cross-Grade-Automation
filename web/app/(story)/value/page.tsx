import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Section } from "@/components/ui";
import { CRITERIA, QA_ROUND, RESEARCH, SURVEY, VALUE, WISHES } from "@/lib/content";
import { NAV, navNo } from "@/lib/nav";

export const metadata: Metadata = { title: "Value" };

const label = (href: string) => NAV.find((n) => n.href === href)?.label ?? href;

export default function ValuePage() {
  return (
    <>
      <PageHeader eyebrow={`${navNo("/value")} Value`} title="What the site gets, and how this answers the judging questions.">
        Faster supply and testing, no wrong lots at the line, new vendors in weeks, and one timeline for QA.
      </PageHeader>

      <section aria-label="Value" className="pb-14">
        <dl className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {VALUE.map((v) => (
            <div key={v.value} className="border-t border-ink pt-4">
              <dt className="text-4xl font-semibold tracking-tight">{v.value}</dt>
              <dd className="mt-2 text-muted">{v.label}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Section title="Against the success criteria">
        <ul className="divide-y divide-line border-y border-line">
          {CRITERIA.map((c) => (
            <li key={c.c} className="grid gap-x-6 gap-y-1 py-4 md:grid-cols-[12rem_minmax(0,1fr)_9rem]">
              <span className="font-medium">{c.c}</span>
              <span>{c.a}</span>
              <Link href={c.see} className="text-sm text-muted underline decoration-line underline-offset-4 hover:text-ink md:text-right">
                {label(c.see)} →
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Quick answers for the questions round">
        <dl className="grid gap-x-10 gap-y-6 md:grid-cols-2">
          {QA_ROUND.map((q) => (
            <div key={q.q} className="border-t border-line pt-4">
              <dt className="font-semibold">{q.q}</dt>
              <dd className="mt-1.5 leading-relaxed text-muted">{q.a}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section
        title="Fleet managers' top asks are about the building, so they live in fleet management and the building adapters"
        intro="Scores from the survey slide in the background material (maximum 10). The right-hand column shows where the concept covers each one."
      >
        <ul className="space-y-2">
          {SURVEY.map((s) => (
            <li key={s.f} className="grid items-center gap-x-4 gap-y-1 text-sm md:grid-cols-[13rem_minmax(0,1fr)_minmax(0,1.2fr)]">
              <span className="font-medium">{s.f}</span>
              <span className="flex items-center gap-3">
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface">
                  <span className="block h-full rounded-full bg-ink" style={{ width: `${s.s * 10}%` }} />
                </span>
                <span className="w-5 text-right font-mono text-xs tabular-nums">{s.s}</span>
              </span>
              <span className="text-muted">{s.how}</span>
            </li>
          ))}
        </ul>
        <div className="mt-10 grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {WISHES.map((w) => (
            <div key={w.title} className="bg-bg p-5">
              <h3 className="font-semibold">{w.title}</h3>
              <p className="mt-1 text-sm text-muted">{w.body}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section title="What the research says, and what we took from it">
        <ul className="divide-y divide-line border-y border-line">
          {RESEARCH.map((r) => (
            <li key={r.title} className="grid gap-x-6 gap-y-1 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1.1fr)]">
              <span>
                <span className="block font-medium">{r.title}</span>
                <span className="block text-xs text-muted">
                  {r.src}
                  <span className="ml-2 text-faint">{r.kind}</span>
                </span>
              </span>
              <span className="text-sm">{r.finding}</span>
              <span className="text-sm text-muted">→ {r.took}</span>
            </li>
          ))}
        </ul>
        <p className="mt-6 max-w-[70ch] text-xs text-muted">
          Built from the hackathon challenge brief and its background material (the interfleet layer model, the
          fleet-manager survey, the seven-level lab workflow hierarchy, the SiLA and LAPP standards landscape, and QC
          method execution), together with the sources above. Example IDs, times, durations and targets are proposals to
          discuss, not measured site data.
        </p>
      </Section>
    </>
  );
}
