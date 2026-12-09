import type { Metadata } from "next";
import { navNo } from "@/lib/nav";
import Link from "next/link";
import { ConnectionMap } from "@/components/ConnectionMap";
import { EndToEnd } from "@/components/diagrams/EndToEnd";
import { Swimlane } from "@/components/Swimlane";
import { RobotsReference } from "@/components/reference/RobotsReference";
import { AreaDot, PageHeader, Section } from "@/components/ui";
import { RUNS } from "@/lib/connections";
import { OWNERS, STEPS, TRIGGERS, VARIANTS } from "@/lib/content";

export const metadata: Metadata = { title: "Flow" };

export default function WorkflowPage() {
  return (
    <>
      <PageHeader eyebrow={`${navNo("/flow")} Flow, deliverable 2`} title="The brief's eight steps, from production order to released result.">
        One example batch, 24-117 on Line 2. Each step says what happens, what starts it, and what gets signed. The
        warehouse steps run in depth through the focus use case; the green checkpoints are where custody changes teams.
      </PageHeader>

      <Section
        open
        title="The complete workflow"
        intro="Order 24-117 from the ERP order to the carts going back. Across, the brief's eight steps and the return. Top, what moves and who signs for it. Below, what each system does. Select a step to see its messages."
      >
        <EndToEnd />
      </Section>

      <section aria-label="What starts the process" className="pb-14">
        <h2 className="text-sm font-medium uppercase tracking-[0.12em] text-muted">What starts the process</h2>
        <p className="mt-2 max-w-[62ch] text-muted">
          The first trigger is the ERP process order. After that, each step is started by the one before it, so nobody
          re-keys a request.
        </p>
        <ol className="mt-5 flex flex-wrap items-center gap-2">
          {TRIGGERS.map((t, i) => (
            <li key={t} className="flex items-center gap-2">
              <span className={`rounded-full px-3 py-1.5 text-sm ${i === 0 ? "bg-ink text-bg" : "border border-line"}`}>{t}</span>
              {i < TRIGGERS.length - 1 && <span aria-hidden className="text-muted">→</span>}
            </li>
          ))}
        </ol>
      </section>

      <Section open title="The eight steps">
        <ol className="divide-y divide-line border-y border-line">
          {STEPS.map((s) => (
            <li key={s.n} className="grid gap-x-6 gap-y-2 py-5 md:grid-cols-[2.5rem_13rem_minmax(0,1fr)_15rem]">
              <span className="font-mono text-2xl font-semibold leading-none tracking-tight">{s.n}</span>
              <span className="font-semibold">{s.step}</span>
              <span>
                <span className="block leading-relaxed">{s.what}</span>
                <span className="mt-1 block text-sm text-muted">Started by {s.by}</span>
              </span>
              <span className={`self-start rounded-xl px-3 py-2 text-sm ${s.cp ? "bg-accent-soft text-accent" : "bg-surface text-muted"}`}>{s.signed}</span>
            </li>
          ))}
        </ol>
      </Section>

      <Section
        title="Every connection, step by step"
        intro={`The end-to-end workflow as the list of every message between layers, with who sends it, what it says, its standard and what triggers it. The same ${RUNS.normal.length} connections run in the physics simulation, where each one ticks as it fires.`}
      >
        <ConnectionMap />
        <p className="mt-6 text-sm text-muted">
          <Link href="/" className="underline decoration-line underline-offset-4 hover:decoration-ink">
            Watch them fire in the live simulation →
          </Link>
        </p>
      </Section>

      <Section title="Swimlane of who does what, and where custody changes" intro="Read left to right. Select a checkpoint to see who signs and what is checked.">
        <Swimlane />
      </Section>

      <Section title="Variants the brief asks about">
        <div className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
          {VARIANTS.map((v) => (
            <div key={v.title} className="border-t border-line pt-4">
              <h3 className="font-semibold">{v.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{v.body}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Who owns each lane, and what they sign">
        <div className="grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {OWNERS.map((o) => (
            <div key={o.title} className="bg-bg p-6">
              <div className="flex items-center gap-2">
                <AreaDot area={o.area} />
                <h3 className="font-semibold">{o.title}</h3>
                {o.us && <span className="ml-auto rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">our team</span>}
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted">{o.does}</p>
              <dl className="mt-5 space-y-3 text-sm">
                <div>
                  <dt className="text-xs text-muted">Signs</dt>
                  <dd className="mt-0.5 font-medium">{o.signs}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">First call on failure</dt>
                  <dd className="mt-0.5">{o.first}</dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
      </Section>
      <Section title="One logical fleet, with zones and priority" intro="Where each carrier may go, who goes first, how doors and lifts join the route, and what happens when a robot, route or system is unavailable.">
        <RobotsReference />
      </Section>
    </>
  );
}
