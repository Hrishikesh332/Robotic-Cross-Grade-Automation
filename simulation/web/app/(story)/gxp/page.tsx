import type { Metadata } from "next";
import { navNo } from "@/lib/nav";
import { AcceptHandheld, FlowBoard, ReleaseHandheld } from "@/components/Devices";
import { PageHeader, Section } from "@/components/ui";
import { ACCESS, ALCOA, CYBER, PEOPLE_DECIDE, PROTECT, SAFETY, VALIDATION } from "@/lib/content";

export const metadata: Metadata = { title: "GxP" };

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="space-y-3">
      {items.map((t) => (
        <li key={t} className="flex gap-3 leading-relaxed">
          <span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-muted" />
          {t}
        </li>
      ))}
    </ul>
  );
}

export default function GxpPage() {
  return (
    <>
      <PageHeader eyebrow={`${navNo("/gxp")} · GxP`} title="Quality, data integrity, safety and access are designed in, not added.">
        Validate the record and the interfaces; qualify the robots for their zones. Quality decisions stay with trained
        people.
      </PageHeader>

      <section aria-label="How patients and product are protected" className="pb-14">
        <div className="grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-5">
          {PROTECT.map((p) => (
            <div key={p.title} className="bg-bg p-5">
              <h3 className="font-semibold">{p.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{p.body}</p>
            </div>
          ))}
        </div>
      </section>

      <Section title="Decisions that stay with trained people" intro="Software may suggest, for example diverting a cart or drafting a deviation. A named person decides.">
        <ol className="grid gap-x-10 gap-y-3 sm:grid-cols-2">
          {PEOPLE_DECIDE.map((d, i) => (
            <li key={d} className="flex gap-4 border-t border-line pt-3">
              <span className="font-mono text-xs text-muted">0{i + 1}</span>
              {d}
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Electronic records and audit trails, against ALCOA+">
        <dl className="grid gap-x-10 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          {ALCOA.map((a) => (
            <div key={a.k}>
              <dt className="font-semibold">{a.k}</dt>
              <dd className="mt-1 text-sm leading-relaxed text-muted">{a.v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-8 max-w-[70ch] text-sm text-muted">
          FAIR as well: data is findable through GS1 IDs and accessible through one read API with role-based access. It is
          interoperable through EPCIS, ISA-95 and AnIML, and reusable because the vocabulary is documented and shared with
          the next site.
        </p>
      </Section>

      <Section title="What gets qualified or validated" intro="Risk-based, following GAMP 5 (second edition) and computer software assurance. Testing effort goes where a failure could harm the patient or the record.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-ink text-xs text-muted">
                <th className="py-2 pr-4 font-medium">Part</th>
                <th className="py-2 pr-4 font-medium">GxP impact</th>
                <th className="py-2 font-medium">How</th>
              </tr>
            </thead>
            <tbody>
              {VALIDATION.map((v) => (
                <tr key={v.part} className="border-b border-line align-top">
                  <td className="py-3 pr-4 font-medium">{v.part}</td>
                  <td className="py-3 pr-4">{v.impact}</td>
                  <td className="py-3 text-muted">{v.how}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Safety, and cybersecurity following IEC 62443">
        <div className="grid gap-10 md:grid-cols-2">
          <div>
            <h3 className="mb-4 font-semibold">Safety</h3>
            <Bullets items={SAFETY} />
          </div>
          <div>
            <h3 className="mb-4 font-semibold">Cybersecurity</h3>
            <Bullets items={CYBER} />
          </div>
        </div>
      </Section>

      <Section title="Who sees what, and how" intro="Single sign-on with role-based access. Outside their own area, people get read-only access.">
        <ul className="divide-y divide-line border-y border-line">
          {ACCESS.map((a) => (
            <li key={a.who} className="grid gap-x-6 gap-y-1 py-3.5 md:grid-cols-[14rem_minmax(0,1fr)_14rem]">
              <span className="font-medium">{a.who}</span>
              <span>{a.sees}</span>
              <span className="text-sm text-muted">{a.via}</span>
            </li>
          ))}
        </ul>

        <div className="mt-14 grid grid-cols-1 items-start gap-10 lg:grid-cols-[320px_320px_minmax(0,1fr)]">
          <figure>
            <ReleaseHandheld />
            <figcaption className="mt-3 text-center text-sm text-muted">Warehouse operator releases the cart (1a)</figcaption>
          </figure>
          <figure>
            <AcceptHandheld />
            <figcaption className="mt-3 text-center text-sm text-muted">Line operator accepts at Line 2 (1c)</figcaption>
          </figure>
          <figure>
            <FlowBoard />
            <figcaption className="mt-3 text-center text-sm text-muted">Flow controller&apos;s board</figcaption>
          </figure>
        </div>
      </Section>
    </>
  );
}
