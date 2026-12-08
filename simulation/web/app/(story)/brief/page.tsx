import type { Metadata } from "next";
import Link from "next/link";
import { RouteMap } from "@/components/RouteMap";
import { RULES, TALK, USE_CASE } from "@/lib/content";

const STATS = [
  { v: "3", l: "areas, each keeps its system of record" },
  { v: "1", l: "shared event backbone, one adapter per system" },
  { v: "4", l: "handovers, signed by both sides" },
  { v: "12", l: "weeks to a live pilot" },
];

export const metadata: Metadata = { title: "Brief" };

export default function BriefPage() {
  return (
    <>
      <header className="pb-12 pt-10">
        <p className="mb-4 text-xs font-medium text-muted">
          01 · Brief · 2026 ISPE Emerging Leader Hackathon · From LAPP to end-to-end pharma operations
        </p>
        <h1 className="max-w-[20ch] text-balance text-3xl font-semibold leading-[1.1] tracking-tight sm:text-4xl">
          Plug and produce for the whole site, from warehouse shelf to QC result.
        </h1>
        <p className="mt-6 max-w-[60ch] text-lg leading-relaxed text-muted">
          We take Laboratory Automation Plug &amp; Play beyond the lab. The warehouse, manufacturing and the QC lab keep
          their own systems. Each system connects once to a shared event backbone and they share one data model, so
          there is no new monolith and no web of point-to-point links. Any robot, or a person, can carry the same
          transport order. Every handover between teams is signed by both sides.
        </p>
        <p className="mt-4 max-w-[60ch] text-sm text-muted">
          We are the warehouse team, so the warehouse is worked out in depth and connected end to end to manufacturing
          and the QC lab. IDs, times and targets are examples to discuss.
        </p>
        <dl className="mt-12 grid max-w-4xl grid-cols-2 gap-6 sm:grid-cols-4">
          {STATS.map((s) => (
            <div key={s.l}>
              <dt className="sr-only">{s.l}</dt>
              <dd className="tnum text-3xl font-semibold tracking-tight">{s.v}</dd>
              <dd className="mt-1 text-sm text-muted">{s.l}</dd>
            </div>
          ))}
        </dl>
      </header>

      <section aria-label="Site route" className="pb-16">
        <RouteMap />
      </section>

      <section className="border-t border-line py-14">
        <div className="mb-10 max-w-[62ch]">
          <h2 className="text-xl font-semibold tracking-tight">Five rules carry the whole design</h2>
          <p className="mt-3 leading-relaxed text-muted">
            The brief asks how to connect three areas without building one large platform and without custom
            point-to-point links. These rules are our answer, and every page follows from them.
          </p>
        </div>
        <ol className="grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-5">
          {RULES.map((p, i) => (
            <li key={p.title}>
              <span className="font-mono text-xs text-muted">0{i + 1}</span>
              <h3 className="mt-2 font-semibold">{p.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{p.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-t border-line py-14">
        <Link
          href="/"
          className="group grid gap-6 rounded-xl bg-accent p-6 text-white sm:p-8 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] md:items-end"
        >
          <div>
            <p className="text-xs font-medium opacity-80">One use case, in depth · {USE_CASE.source}</p>
            <h2 className="mt-3 text-balance text-2xl font-semibold tracking-tight">{USE_CASE.title}</h2>
            <p className="mt-3 max-w-[56ch] opacity-80">
              SAP EWM orders from a Kardex vertical lift module, an ABB YuMi mobile manipulator picks onto a cart, the
              automated airlock MAL-2 decontaminates, and a Stäubli Sterimove carries it to Line 2. Two robot vendors,
              one fleet, every message between layers on screen.
            </p>
          </div>
          <span className="justify-self-start rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-accent transition-transform group-hover:translate-x-0.5 md:justify-self-end">
            Open the cockpit →
          </span>
        </Link>
      </section>

      <section className="border-t border-line py-14">
        <div className="mb-8 max-w-[62ch]">
          <h2 className="text-xl font-semibold tracking-tight">The brief&apos;s seven deliverables, as a 10-minute talk</h2>
          <p className="mt-3 text-muted">Each part opens its page. The arrow keys move through the pitch in this order.</p>
        </div>
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {TALK.map((t) => (
            <li key={t.title}>
              <Link href={t.href} className="group flex h-full flex-col rounded-xl border border-line p-5 transition-colors hover:border-accent">
                <span className="flex items-baseline justify-between gap-3 font-mono text-xs text-muted">
                  <span>{t.tag}</span>
                  <span>{t.time}</span>
                </span>
                <span className="mt-3 font-semibold group-hover:text-accent">{t.title}</span>
                <span className="mt-2 text-sm leading-relaxed text-muted">{t.body}</span>
              </Link>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
