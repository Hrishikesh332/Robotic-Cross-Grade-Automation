import type { Metadata } from "next";
import { navNo } from "@/lib/nav";
import { PageHeader, Pill, Section } from "@/components/ui";
import { CHANGE, COMMUNICATION, DECISIONS, INVOLVEMENT, ROLES, TRUST } from "@/lib/content";

export const metadata: Metadata = { title: "People" };

export default function PeoplePage() {
  return (
    <>
      <PageHeader eyebrow={`${navNo("/people")} People, deliverable 6`} title="One owner for the whole flow, and a change plan people can trust.">
        The site head of operations owns the flow from warehouse to QC result, as end-to-end process owner, and chairs a
        monthly flow board with the warehouse, manufacturing and QC leads, QA, engineering and IT/OT.
      </PageHeader>

      <section aria-label="Ownership" className="grid gap-8 pb-14 md:grid-cols-2">
        <p className="leading-relaxed">
          The board owns the handover contracts, the priority rules and the data model. Each area lead owns their area and
          their side of each contract. A design authority in IT/OT looks after the adapters and the event vocabulary.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-sm">
            <thead>
              <tr className="border-b border-ink text-xs text-muted">
                <th className="py-2 pr-4 font-medium">Who</th>
                <th className="py-2 pr-4 font-medium">Today</th>
                <th className="py-2 font-medium">With this concept</th>
              </tr>
            </thead>
            <tbody>
              {CHANGE.map((c) => (
                <tr key={c.who} className="border-b border-line align-top">
                  <td className="py-2.5 pr-4 font-medium">{c.who}</td>
                  <td className="py-2.5 pr-4 text-muted">{c.today}</td>
                  <td className="py-2.5">{c.next}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Section title="Which team owns each decision">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-ink text-xs text-muted">
                <th className="py-2 pr-4 font-medium">Decision</th>
                <th className="py-2 pr-4 font-medium">Decided by</th>
                <th className="py-2 pr-4 font-medium">Enforced by</th>
                <th className="py-2 font-medium">Escalates to</th>
              </tr>
            </thead>
            <tbody>
              {DECISIONS.map((d) => (
                <tr key={d.d} className="border-b border-line align-top">
                  <td className="py-3 pr-4 font-medium">{d.d}</td>
                  <td className="py-3 pr-4">{d.by}</td>
                  <td className="py-3 pr-4 text-muted">{d.enforced}</td>
                  <td className="py-3 text-muted">{d.esc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Involvement, communication and trust">
        <div className="grid gap-10 md:grid-cols-3">
          <div>
            <h3 className="font-semibold">Involvement</h3>
            <ul className="mt-3 list-disc space-y-2 pl-4 text-sm leading-relaxed marker:text-faint">
              {INVOLVEMENT.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="font-semibold">Communication</h3>
            <ol className="mt-3 space-y-2 text-sm leading-relaxed">
              {COMMUNICATION.map((c) => (
                <li key={c.when} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2">
                  <span className="font-mono text-xs text-muted">{c.when}</span>
                  <span>{c.what}</span>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <h3 className="font-semibold">Acceptance and trust</h3>
            <ul className="mt-3 list-disc space-y-2 pl-4 text-sm leading-relaxed marker:text-faint">
              {TRUST.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        </div>
      </Section>

      <Section title="Training that is short, specific to each role, and proven by doing">
        <ul className="divide-y divide-line border-y border-line">
          {ROLES.map((r) => (
            <li key={r.role} className={`grid gap-x-6 gap-y-1 py-4 md:grid-cols-[13rem_minmax(0,1fr)_minmax(0,1fr)_11rem] ${r.wh ? "bg-wh/40" : ""}`}>
              <span className="flex items-center gap-2 font-medium">
                {r.role} {r.isNew && <Pill tone="accent">new</Pill>}
              </span>
              <span>{r.does}</span>
              <span className="text-sm text-muted">{r.training}</span>
              <span className="text-sm">{r.proof}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted">Shaded rows are warehouse roles.</p>
      </Section>
    </>
  );
}
