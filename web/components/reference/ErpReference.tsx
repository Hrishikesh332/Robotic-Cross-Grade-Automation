import Link from "next/link";
import { Section } from "@/components/ui";
import { ConnLink } from "@/components/app/atoms";
import {
  ERP_BEFORE_RUN,
  ERP_EXCEPTION_A,
  ERP_EXCEPTION_A_NOTE,
  ERP_EXCEPTION_B,
  ERP_FLOW,
  ERP_INTERFACES,
  ERP_MASTER,
  ERP_MASTER_REPLICATION,
  ERP_ORG,
  ERP_ROLES,
  ERP_SCOPE,
  ERP_STOCK,
  ERP_TWO_STEP,
} from "@/lib/erp";

function Conn({ id }: { id: string }) {
  if (!id || !/^[A-Z]\w*\d/.test(id)) return <span className="text-muted">{id || "–"}</span>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {id.split(/[ ,]+/).filter(Boolean).map((x) => (
        <ConnLink key={x} id={x} always />
      ))}
    </span>
  );
}

export function ErpReference() {
  return (
    <>
      <p className="max-w-[75ch] pb-2 text-sm leading-relaxed text-muted">
        Examples, with SAP S/4HANA (and embedded or decentral EWM and QM) as the reference. The concept stays
        vendor-neutral, because every SAP object here has an ISA-95 equivalent, and the B2MML message is named next to each
        interface. All numbers are examples.
      </p>

      <section aria-label="Scope" className="grid gap-px overflow-hidden rounded-xl border border-line bg-line md:grid-cols-2">
        <div className="bg-bg p-6">
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-accent">What ERP does here</p>
          <p className="mt-2 leading-relaxed">{ERP_SCOPE.does}</p>
        </div>
        <div className="bg-bg p-6">
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted">What it does not do</p>
          <p className="mt-2 leading-relaxed">{ERP_SCOPE.doesNot}</p>
        </div>
      </section>
      <div className="pb-14" />

      <Section title="Organisation and master data">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <dl className="divide-y divide-line border-y border-line text-sm">
            {ERP_ORG.map((o, i) => (
              <div key={i} className="grid gap-1 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
                <dt className="text-muted">{o.obj}</dt>
                <dd>
                  <span className="font-medium">{o.value}</span>
                  {o.meaning && <span className="block text-xs text-muted">{o.meaning}</span>}
                </dd>
              </div>
            ))}
          </dl>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead>
                <tr className="border-b border-ink text-xs text-muted">
                  <th className="py-2 pr-4 font-medium">Master data</th>
                  <th className="py-2 pr-4 font-medium">Example</th>
                  <th className="py-2 font-medium">Key settings</th>
                </tr>
              </thead>
              <tbody>
                {ERP_MASTER.map((m) => (
                  <tr key={m.obj} className="border-b border-line align-top">
                    <td className="py-2.5 pr-4 font-medium">{m.obj}</td>
                    <td className="py-2.5 pr-4">{m.example}</td>
                    <td className="py-2.5 text-muted">{m.settings || "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-sm text-muted">{ERP_BEFORE_RUN}</p>
          </div>
        </div>
      </Section>

      <Section title="Document flow in the run" intro="Each document changes only when its connection fires; the ids match the connection map and the live simulation. The two green rows are the custody handovers.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-ink text-xs text-muted">
                <th className="py-2 pr-3 font-medium">#</th>
                <th className="py-2 pr-4 font-medium">When</th>
                <th className="py-2 pr-4 font-medium">ERP document</th>
                <th className="py-2 pr-4 font-medium">Status or posting</th>
                <th className="py-2 font-medium">Connection</th>
              </tr>
            </thead>
            <tbody>
              {ERP_FLOW.map((f) => (
                <tr key={f.n} className={`border-b border-line align-top ${f.custody ? "bg-accent-soft/60" : ""}`}>
                  <td className="py-2.5 pr-3 font-mono text-xs text-muted">{f.n}</td>
                  <td className={`py-2.5 pr-4 ${f.custody ? "font-medium text-accent" : ""}`}>{f.when}</td>
                  <td className="py-2.5 pr-4">{f.doc}</td>
                  <td className="py-2.5 pr-4 text-muted">{f.posting}</td>
                  <td className="py-2.5"><Conn id={f.conn} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 max-w-[72ch] text-sm leading-relaxed">{ERP_TWO_STEP}</p>
      </Section>

      <Section title="Stock in ERP, moment by moment">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-ink text-xs text-muted">
                <th className="py-2 pr-4 font-medium">Moment</th>
                <th className="py-2 pr-4 font-medium">M-20817 / L2410-05 (0.058 kg)</th>
                <th className="py-2 font-medium">M-20817 / L2402-11 (0.059 kg)</th>
              </tr>
            </thead>
            <tbody>
              {ERP_STOCK.map((r) => {
                const cell = r.tone === "transfer" ? "font-medium text-accent" : r.tone === "done" ? "text-muted" : "";
                return (
                  <tr key={r.moment} className={`border-b border-line ${r.tone === "transfer" ? "bg-accent-soft/60" : ""}`}>
                    <td className="py-2.5 pr-4 font-medium">{r.moment}</td>
                    <td className={`py-2.5 pr-4 ${cell}`}>{r.a}</td>
                    <td className={`py-2.5 ${cell}`}>{r.b}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Exceptions in ERP">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="rounded-xl border border-line p-6">
            <p className="font-mono text-xs uppercase tracking-[0.12em] text-alert">Exception A · lot on QA hold in transit</p>
            <ol className="mt-4 space-y-3 text-sm leading-relaxed">
              {ERP_EXCEPTION_A.map((t, i) => (
                <li key={i} className="grid grid-cols-[1.5rem_minmax(0,1fr)]">
                  <span className="font-mono text-xs text-muted">{i + 1}</span>
                  <span>{t}</span>
                </li>
              ))}
            </ol>
            <p className="mt-4 text-sm text-muted">{ERP_EXCEPTION_A_NOTE}</p>
          </div>
          <div className="rounded-xl border border-line p-6">
            <p className="font-mono text-xs uppercase tracking-[0.12em] text-alert">Exception B · airlock fault</p>
            <p className="mt-4 text-sm leading-relaxed">{ERP_EXCEPTION_B}</p>
          </div>
        </div>
      </Section>

      <Section title="Interfaces between ERP and the level-3 systems" intro="The SAP mechanism is one example; the ISA-95 (B2MML) object is the vendor-neutral equivalent.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead>
              <tr className="border-b border-ink text-xs text-muted">
                <th className="py-2 pr-3 font-medium">Connection</th>
                <th className="py-2 pr-4 font-medium">From → to</th>
                <th className="py-2 pr-4 font-medium">Content</th>
                <th className="py-2 pr-4 font-medium">SAP standard connection (example)</th>
                <th className="py-2 font-medium">ISA-95 / B2MML</th>
              </tr>
            </thead>
            <tbody>
              {ERP_INTERFACES.map((r) => (
                <tr key={r.conn} className="border-b border-line align-top">
                  <td className="py-2.5 pr-3"><Conn id={r.conn} /></td>
                  <td className="whitespace-nowrap py-2.5 pr-4 font-medium">{r.route}</td>
                  <td className="py-2.5 pr-4">{r.content}</td>
                  <td className="py-2.5 pr-4 text-muted">{r.sap}</td>
                  <td className="py-2.5">{r.isa}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-sm text-muted">{ERP_MASTER_REPLICATION}</p>
      </Section>

      <Section title="Who works in ERP in this use case">
        <ul className="divide-y divide-line border-y border-line">
          {ERP_ROLES.map((r) => (
            <li key={r.role} className="grid gap-x-6 gap-y-1 py-3.5 md:grid-cols-[14rem_minmax(0,1fr)_14rem]">
              <span className="font-medium">{r.role}</span>
              <span>{r.does}</span>
              <span className="font-mono text-xs text-muted md:pt-1">{r.when}</span>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-sm text-muted">
          <Link href="/" className="underline decoration-line underline-offset-4 hover:decoration-ink">
            Watch these documents change in the live simulation →
          </Link>
        </p>
      </Section>
    </>
  );
}
