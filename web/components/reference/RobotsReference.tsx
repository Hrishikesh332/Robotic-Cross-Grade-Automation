import { Section } from "@/components/ui";
import { AIRLOCK_STEPS, PRIORITIES, UNAVAILABLE, WORKED_EXAMPLE, ZONE_MATRIX, ZONES } from "@/lib/content";

const cell = (v: string) => (v === "No" ? "text-muted" : v === "Yes" ? "font-medium" : "");

export function RobotsReference() {
  return (
    <>
      <p className="max-w-[75ch] pb-2 text-sm leading-relaxed text-muted">
        Fleet management keeps one queue and one priority policy for every transport order, whichever system raised it.
        Vendor fleets carry out the moves over VDA 5050, or through an adapter for older fleets. In the use case, an ABB
        YuMi mobile manipulator and a Stäubli Sterimove share that queue.
      </p>

      <Section title="Where each carrier may go" intro="Example matrix. Site QA sets the real one as part of the contamination control strategy (EU GMP Annex 1), and the zone map in fleet management enforces it.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-ink text-xs text-muted">
                <th className="py-2 pr-4 font-medium">Carrier</th>
                {ZONES.map((z) => (
                  <th key={z} className="py-2 pr-4 font-medium">{z}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ZONE_MATRIX.map((r) => (
                <tr key={r.carrier} className="border-b border-line align-top">
                  <td className="py-3 pr-4">
                    <span className="font-medium">{r.carrier}</span>
                    <span className="block text-xs text-muted">{r.eg}</span>
                  </td>
                  {r.cells.map((c, i) => (
                    <td key={i} className={`py-3 pr-4 ${cell(c)}`}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Who goes first" intro="Requesting systems set the class from their own data. Ties break on needed-by time, then on order age. A P1 never interrupts a robot in the middle of a handover. Every override needs a reason and is recorded.">
        <ul className="divide-y divide-line border-y border-line">
          {PRIORITIES.map((p) => (
            <li key={p.cls} className="grid gap-x-6 gap-y-1 py-4 md:grid-cols-[4rem_8rem_minmax(0,1fr)_9rem_minmax(0,14rem)]">
              <span className={`font-mono text-lg font-semibold ${p.cls === "P1" ? "text-alert" : ""}`}>{p.cls}</span>
              <span className="font-medium">{p.name}</span>
              <span>{p.work}</span>
              <span className="text-sm">Pickup · {p.target}</span>
              <span className="text-sm text-muted">{p.setBy}</span>
            </li>
          ))}
        </ul>

        <h3 className="mt-12 font-semibold">Worked example · urgent sample against routine delivery</h3>
        <ol className="mt-4 space-y-3 border-l-2 border-line pl-5">
          {WORKED_EXAMPLE.map((w, i) => (
            <li key={i} className="relative">
              <span aria-hidden className="absolute -left-[27px] top-2 size-2.5 rounded-full border-2 border-ink bg-bg" />
              {w.t && <span className="mr-3 font-mono text-sm font-semibold">{w.t}</span>}
              {w.body}
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Doors, lifts and airlocks are steps in the mission" intro="Airlock MAL-2 in the use case. The robot asks, the PLC decides.">
        <ol className="space-y-3">
          {AIRLOCK_STEPS.map((s, i) => (
            <li key={s} className="flex gap-4 rounded-xl bg-surface p-4">
              <span className="font-mono text-xs text-muted">{String(i + 1).padStart(2, "0")}</span>
              <span className="leading-relaxed">{s}</span>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="When a robot, route or system is unavailable" intro="Because the transport order doesn't care who carries it, a person can always take over without changing the contract.">
        <dl className="grid gap-x-10 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
          {UNAVAILABLE.map((u) => (
            <div key={u.what} className="border-t border-line pt-4">
              <dt className="font-semibold">{u.what}</dt>
              <dd className="mt-2 text-sm leading-relaxed text-muted">{u.then}</dd>
            </div>
          ))}
        </dl>
      </Section>
    </>
  );
}
