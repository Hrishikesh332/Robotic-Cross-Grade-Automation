import type { Metadata } from "next";
import { navNo } from "@/lib/nav";
import Link from "next/link";
import { FailureExplorer } from "@/components/FailureExplorer";
import { PageHeader, Section } from "@/components/ui";
import { EXCEPTION_A, EXCEPTION_B } from "@/lib/content";

export const metadata: Metadata = { title: "Exceptions" };

function Walkthrough({ x }: { x: typeof EXCEPTION_A }) {
  return (
    <article className="rounded-xl border border-line p-6 sm:p-8">
      <p className="font-mono text-xs uppercase tracking-[0.12em] text-alert">{x.tag}</p>
      <h2 className="mt-2 text-balance text-2xl font-semibold tracking-tight">{x.title}</h2>
      <p className="mt-2 text-muted">{x.lead}</p>
      <ol className="mt-6 space-y-4 border-l-2 border-line pl-5">
        {x.rows.map((r, i) => (
          <li key={i} className="relative">
            <span aria-hidden className="absolute -left-[27px] top-1.5 size-2.5 rounded-full border-2 border-alert bg-bg" />
            <span className="font-mono text-sm font-semibold">{r.t}</span>
            <p className="mt-1 leading-relaxed">{r.body}</p>
            <p className="mt-0.5 text-xs text-muted">{r.who}</p>
          </li>
        ))}
      </ol>
      <dl className="mt-8 grid gap-4 text-sm">
        {[
          ["People decide", x.people],
          ["Record", x.record],
          ["Otherwise", x.otherwise],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-surface p-4">
            <dt className="text-xs font-medium uppercase tracking-[0.12em] text-muted">{k}</dt>
            <dd className="mt-1 leading-relaxed">{v}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

export default function ExceptionsPage() {
  return (
    <>
      <PageHeader eyebrow={`${navNo("/exceptions")} · Exceptions · Deliverable 3`} title="Two exceptions, walked through end to end.">
        One is a quality event and one is a robot failure. Both show the same pattern: the system acts at once, a named
        person decides, and the record stays complete without paper.
      </PageHeader>

      <div className="grid gap-6 pb-14 lg:grid-cols-2">
        <Walkthrough x={EXCEPTION_A} />
        <Walkthrough x={EXCEPTION_B} />
      </div>
      <p className="-mt-8 pb-14 text-sm text-muted">
        In the{" "}
        <Link href="/" className="underline decoration-line underline-offset-4 hover:decoration-ink">
          live simulation
        </Link>
        , inject A to see the hold divert the MoMa to Q1, and inject B to drill an airlock spray-cycle fault: doors stay
        locked, the items stay in the airlock, and the flow controller resets the cycle.
      </p>

      <Section title="Every other failure has a first owner too">
        <FailureExplorer />
      </Section>
    </>
  );
}
