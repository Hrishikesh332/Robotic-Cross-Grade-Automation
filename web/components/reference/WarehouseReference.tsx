import Link from "next/link";
import { WarehouseLayers } from "@/components/WarehouseLayers";
import { CheckpointBadge, Section } from "@/components/ui";
import { EQUIPMENT, WH_FLOW, WH_KPIS, WH_RULES } from "@/lib/content";

export function WarehouseReference() {
  return (
    <>
      <p className="max-w-[75ch] pb-2 text-sm leading-relaxed text-muted">
        In the warehouse a robot only ever carries released, scan-checked stock. Moves inside the warehouse stay ordinary
        SAP EWM warehouse tasks against a production material request. Signatures are needed only where custody leaves
        the warehouse (1a) or comes back to it (returns).
      </p>

      <section aria-label="Equipment" className="pb-14">
        <ul className="grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-5">
          {EQUIPMENT.map((e) => (
            <li key={e.name} className="bg-bg p-5">
              <p className="text-xs font-medium text-muted">{e.name}</p>
              <p className="mt-1 font-semibold leading-snug">{e.model}</p>
              <p className="mt-2 text-xs text-muted">{e.link}</p>
            </li>
          ))}
        </ul>
      </section>

      <Section
        title="The layer stack, and every connection in it"
        intro="ERP (SAP S/4HANA) talks to the warehouse only through WMS (SAP EWM), and to manufacturing and QC only through MES and LIMS with QM, in both directions. Below WMS, the WCS drives the Kardex; fleet management drives the YuMi MoMa, the Omron LD-90 and the Sterimove over VDA 5050, three vendors in one fleet; the airlock PLC answers over OPC UA. Select a connection to see its message, standard and owner."
      >
        <WarehouseLayers />
      </Section>

      <Section title="From goods receipt to the line, and back" intro="The green checkpoints are the two signed handovers. Everything else is an ordinary warehouse task, or recorded automatically.">
        <ol className="grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-5">
          {WH_FLOW.map((s) => (
            <li key={s.n} className={`flex flex-col p-5 ${s.signed ? "bg-accent-soft" : "bg-bg"}`}>
              <div className="flex items-center gap-3">
                {s.signed || s.n === "1b" ? (
                  <CheckpointBadge id={s.n} signed={s.signed} automated={s.n === "1b"} size="sm" />
                ) : (
                  <span className="font-mono text-xs text-muted">{s.n}</span>
                )}
                <h3 className="font-semibold leading-tight">{s.title}</h3>
              </div>
              <p className="mt-1 text-xs text-muted">{s.who}</p>
              <p className="mt-3 text-sm leading-relaxed">{s.body}</p>
              <p className="mt-auto pt-3 text-xs text-muted">{s.robot}</p>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-sm text-muted">
          <Link href="/" className="underline decoration-line underline-offset-4 hover:decoration-ink">
            See steps W5 to 1b run in the physics simulation →
          </Link>
        </p>
      </Section>

      <Section title="Rules the robots rely on">
        <ol className="grid gap-x-10 gap-y-4 md:grid-cols-2">
          {WH_RULES.map((r, i) => (
            <li key={r} className="flex gap-4 border-t border-line pt-4">
              <span className="font-mono text-xs text-muted">0{i + 1}</span>
              <span className="leading-relaxed">{r}</span>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="How the warehouse is measured" intro="Targets are proposals to agree with the site before go-live.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-ink text-xs text-muted">
                <th className="py-2 pr-4 font-medium">Measure</th>
                <th className="py-2 pr-4 font-medium">Definition</th>
                <th className="py-2 font-medium">Target</th>
              </tr>
            </thead>
            <tbody>
              {WH_KPIS.map((k) => (
                <tr key={k.name} className="border-b border-line align-top">
                  <td className="py-3 pr-4 font-medium">{k.name}</td>
                  <td className="py-3 pr-4 text-muted">{k.def}</td>
                  <td className="py-3 font-mono text-xs">{k.target}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}
