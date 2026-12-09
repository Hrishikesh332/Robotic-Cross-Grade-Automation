import { Architecture } from "@/components/Architecture";
import { CodeBlock } from "@/components/CodeBlock";
import { Lifecycle } from "@/components/Lifecycle";
import { Pill, Section } from "@/components/ui";
import { ERP_LINKS, ERP_MES_LINE, EVENT_JSON, HIERARCHY, IDENTITY, OLD_AND_NEW, ORDER_JSON, SOURCES, SYSTEMS } from "@/lib/content";

export function SystemReference() {
  return (
    <>
      <p className="max-w-[75ch] pb-2 text-sm leading-relaxed text-muted">
        The diagram follows ISA-95 levels. Anything that crosses areas goes over the shared event backbone. Links inside
        one area keep the standard they already use. The red numbers mark connections where no standard exists yet, and
        they match the recommendations.
      </p>

      <div className="pb-16">
        <Architecture />
      </div>

      <Section title="ERP reaches each area only through that area's level-3 system" intro={ERP_MES_LINE}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-ink text-xs text-muted">
                <th className="py-2 pr-4 font-medium">Level 3 system</th>
                <th className="py-2 pr-4 font-medium">Down from ERP (level 4)</th>
                <th className="py-2 font-medium">Up to ERP</th>
              </tr>
            </thead>
            <tbody>
              {ERP_LINKS.map((l) => (
                <tr key={l.l3} className="border-b border-line align-top">
                  <td className="py-3 pr-4">
                    <span className="font-medium">{l.l3}</span>
                    <span className="block text-xs text-muted">{l.area}</span>
                  </td>
                  <td className="py-3 pr-4">↓ {l.down}</td>
                  <td className="py-3">↑ {l.up}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 max-w-[70ch] text-sm text-muted">
          All three follow ISA-95 (B2MML) and the SAP standard connections, which are already validated and stay as they
          are. Status changes that more than one system needs, such as a QA hold, are also published on the backbone.
        </p>
      </Section>

      <Section title="What each system is responsible for">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-ink text-xs text-muted">
                <th className="py-2 pr-4 font-medium">System</th>
                <th className="py-2 pr-4 font-medium">Responsible for</th>
                <th className="py-2 pr-4 font-medium">Owned by</th>
                <th className="py-2 font-medium">Change needed</th>
              </tr>
            </thead>
            <tbody>
              {SYSTEMS.map((r) => (
                <tr key={r.name} className={`border-b border-line align-top ${r.wh ? "bg-wh/40" : ""}`}>
                  <td className="py-3 pr-4">
                    <span className="font-medium">{r.name}</span> {r.isNew && <Pill tone="accent">new</Pill>}
                    {r.eg && <span className="block text-xs text-muted">{r.eg}</span>}
                  </td>
                  <td className="py-3 pr-4">{r.does}</td>
                  <td className="py-3 pr-4 text-muted">{r.owner}</td>
                  <td className="py-3 text-muted">{r.change}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted">Shaded rows involve the warehouse.</p>
      </Section>

      <Section title="Direct, or through the backbone?">
        <div className="grid gap-10 md:grid-cols-2">
          <div className="space-y-4 leading-relaxed">
            <p>
              <span className="font-semibold">Direct, inside one area,</span> where a standard already works. That covers ERP to each
              area&apos;s level-3 system over ISA-95; MES to line equipment over OPC UA, PackML and MTP; the lab
              orchestrator to instruments over SiLA 2 and LADS; fleet management to robots over VDA 5050 and to doors,
              lifts and airlocks over OPC UA; EWM to the Kardex through its WCS.
            </p>
            <p>
              <span className="font-semibold">Through the backbone,</span> for anything that crosses areas or that more
              than two systems need, such as transport orders and their status, custody events, lot status changes, sample login
              and results, and exceptions for the flow board and QMS.
            </p>
            <p className="text-sm text-muted">
              Ten systems linked pair by pair need up to 45 interfaces. Through the backbone they need ten adapters, and
              an eleventh system is one more adapter.
            </p>
          </div>
          <div>
            <h3 className="font-semibold">Old and new systems together</h3>
            <ul className="mt-3 space-y-3 text-sm leading-relaxed">
              {OLD_AND_NEW.map((t) => (
                <li key={t} className="flex gap-3">
                  <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-muted" />
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Section>

      <Section title="Where each part works in the seven-level workflow hierarchy">
        <ol className="divide-y divide-line border-y border-line">
          {HIERARCHY.map((h) => (
            <li key={h.level} className={`grid gap-1 py-4 sm:grid-cols-[4rem_11rem_minmax(0,1fr)] sm:gap-6 ${h.hit ? "bg-accent-soft/60" : ""}`}>
              <span className={`font-mono text-sm ${h.hit ? "text-accent" : "text-muted"}`}>{h.level}</span>
              <span className="font-medium">{h.name}</span>
              <span className="text-muted">{h.body}</span>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="One data model, where every item has one ID and every fact has one trusted source">
        <h3 className="font-semibold">Identity · the same ID everywhere</h3>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-ink text-xs text-muted">
                <th className="py-2 pr-4 font-medium">Object</th>
                <th className="py-2 pr-4 font-medium">ID</th>
                <th className="py-2 font-medium">Carried on</th>
              </tr>
            </thead>
            <tbody>
              {IDENTITY.map((r) => (
                <tr key={r.obj} className="border-b border-line align-top">
                  <td className="py-2.5 pr-4 font-medium">{r.obj}</td>
                  <td className="py-2.5 pr-4">{r.id}</td>
                  <td className="py-2.5 text-muted">{r.on}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h3 className="mt-12 font-semibold">Custody · a fixed chain of states</h3>
        <p className="mt-2 max-w-[62ch] text-sm text-muted">
          Every move, of any type, is one transport order. The two states in green need a person&apos;s scan and
          e-signature. A missing state shows up as a gap in the batch timeline.
        </p>
        <div className="mt-5">
          <Lifecycle />
        </div>

        <h3 className="mt-12 font-semibold">Trusted source, storage and access for each piece of information</h3>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-ink text-xs text-muted">
                <th className="py-2 pr-4 font-medium">Information</th>
                <th className="py-2 pr-4 font-medium">Trusted source</th>
                <th className="py-2 pr-4 font-medium">Stored where, in what format</th>
                <th className="py-2 font-medium">Who reads it, how</th>
              </tr>
            </thead>
            <tbody>
              {SOURCES.map((r) => (
                <tr key={r.info} className="border-b border-line align-top">
                  <td className="py-2.5 pr-4 font-medium">{r.info}</td>
                  <td className="py-2.5 pr-4">{r.src}</td>
                  <td className="py-2.5 pr-4 text-muted">{r.store}</td>
                  <td className="py-2.5 text-muted">{r.read}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section
        title="One transport order in, standard custody events out"
        intro="The order is written at task level, so it doesn't care who carries it. The event follows GS1 EPCIS 2.0 and says what, when, where and why. Site fields carry the checkpoint, the seal and a pointer to the signature, which stays in WMS."
      >
        <div className="grid gap-6 lg:grid-cols-2">
          <CodeBlock title="Transport order raised by WMS" code={ORDER_JSON} />
          <CodeBlock title="Custody event at checkpoint 1a" code={EVENT_JSON} />
        </div>
      </Section>
    </>
  );
}
