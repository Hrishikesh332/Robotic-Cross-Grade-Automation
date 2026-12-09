"use client";

import { Card, Chip, ConnLink } from "@/components/app/atoms";
import { BOM, MATERIAL_BY_ID } from "@/lib/site";
import { SourceTag } from "@/components/site/parts";
import type { MesSnap } from "@/lib/sim";
import { ENTRY, PHASE_BY_ID, useMes, valueText, wall } from "@/components/mes/shared";

/** Where each kit stands, from the phases that record it. */
const KIT_PHASES: Record<string, string[]> = {
  "1 of 3": ["P2.1.1"],
  "2 of 3": ["P2.2.1", "P2.2.2", "P2.2.3", "P2.2.4", "P2.2.5"],
  "3 of 3": ["P2.3.1"],
};
/** Which phase adds each lot to the batch. */
const ADDED_IN: Record<string, string> = {
  "L2311-07": "P3.2.1", "L2609-21": "P3.2.1", "L2607-14": "P3.2.1", // kit 1: mannitol, lactic acid, phenol
  "L2402-11": "P3.3.1", "L2410-05": "P3.4.1", // kit 2: octreotide, one KC-40 each
  "L2610-08": "P3.5.1", // sodium hydrogen carbonate, to pH
};
/** The legs of kit 2 and of the sample, as phases of the record. */
const LEGS = ["P2.2.1", "P2.2.2", "P2.2.3", "P2.2.4", "P2.2.5", "P5.4.1", "P5.4.2", "P5.4.3", "P5.4.4"];

/** Materials in the batch record: the recipe calls the kit off, each leg is a phase, each lot is traced into the vessel. */
export function Materials() {
  const mes = useMes();
  return (
    <div className="space-y-4">
      <CallOff mes={mes} />
      <Card title="Kits of order 24-117" pad={false}>
        <ul className="divide-y divide-line">
          {BOM.kits.map((k) => {
            const ids = KIT_PHASES[k.kit] ?? [];
            const last = [...ids].reverse().find((id) => mes?.phases[id] && mes.phases[id].s !== "waiting");
            const e = last ? mes?.phases[last] : undefined;
            const st = e ? ENTRY[e.s] : ENTRY.waiting;
            return (
              <li key={k.kit} className="grid gap-x-4 gap-y-1 px-4 py-3 text-[13px] sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto]">
                <span className="min-w-0">
                  <span className="text-xs text-muted">Kit {k.kit}, needed at {k.neededBy}</span>
                  <span className="block font-medium">{k.name}</span>
                  <span className="block text-xs text-muted">{k.carrier}</span>
                </span>
                <span className="min-w-0 text-xs text-muted">
                  {k.lines.slice(0, 4).map((l, i) => (
                    <span key={`${l.material}-${l.lot ?? i}`} className="block truncate">
                      {MATERIAL_BY_ID.get(l.material)?.name ?? l.material}
                      <span className="ml-2 tnum">
                        {l.qty.toLocaleString("en-GB")} {l.uom}
                      </span>
                    </span>
                  ))}
                  {k.lines.length > 4 && <span className="block">and {k.lines.length - 4} more</span>}
                </span>
                <span className="flex items-start gap-1.5 sm:justify-end">
                  <Chip tone={st.tone}>{e?.seeded ? "Staged before the run" : last ? `${PHASE_BY_ID.get(last)?.ph.title} · ${st.label.toLowerCase()}` : "Not called off"}</Chip>
                </span>
              </li>
            );
          })}
        </ul>
      </Card>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Legs mes={mes} />
        <Genealogy mes={mes} />
      </div>
    </div>
  );
}

/** Call-off from the recipe: the time kit 2 is needed at the line, minus its planned lead time. */
function CallOff({ mes }: { mes: MesSnap | null }) {
  const c = mes?.phases["P2.2.1"];
  const arr = mes?.phases["P2.2.4"];
  const marks = [
    { id: "P2.2.1", label: "Call-off", cp: "" },
    { id: "P2.2.2", label: "Released", cp: "1a" },
    { id: "P2.2.3", label: "Airlock", cp: "1b" },
    { id: "P2.2.4", label: "At the line", cp: "1c" },
  ];
  return (
    <Card title="Recipe-driven call-off" aside={<ConnLink id="C03" />}>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="text-[13px]">
          <p className="text-muted">
            Needed at P3.3.1 (14:00) minus the planned robot lead time (55 min). <SourceTag id="TAPPIA24" />
          </p>
        </div>
        <div>
          <ol className="grid grid-cols-5 gap-2 text-center text-xs">
            {marks.map((m) => {
              const e = mes?.phases[m.id];
              const st = e ? ENTRY[e.s] : ENTRY.waiting;
              return (
                <li key={m.id} className="min-w-0">
                  <span className={`mx-auto grid size-8 place-items-center rounded-full font-mono text-[11px] font-semibold ${st.tone === "ok" ? "bg-ok text-white" : st.tone === "alert" ? "bg-alert text-white" : st.tone === "accent" ? "bg-accent-soft text-accent" : "border border-line text-muted"}`}>
                    {m.cp || "MES"}
                  </span>
                  <span className="mt-1 block truncate font-medium text-ink">{m.label}</span>
                  <span className="tnum block font-mono text-muted">{e?.t != null ? wall(e.t).slice(0, 5) : "\u00a0"}</span>
                </li>
              );
            })}
            <li className="min-w-0">
              <span className="mx-auto grid size-8 place-items-center rounded-full border border-dashed border-faint font-mono text-[11px] text-muted">P3</span>
              <span className="mt-1 block truncate font-medium text-ink">Needed</span>
              <span className="tnum block font-mono text-muted">14:00</span>
            </li>
          </ol>
          <p className="mt-3 rounded-lg bg-surface px-3 py-2 text-[13px]">
            {arr?.v?.Arrival ? (
              <>
                Arrived <b className="font-semibold">{String(arr.v.Arrival)}</b>.
              </>
            ) : c?.v ? (
              <>Called off {String(c.v["Call-off"]).toLowerCase()}.</>
            ) : (
              <span className="text-muted">The call-off happens when ERP releases the order.</span>
            )}
          </p>
        </div>
      </div>
    </Card>
  );
}

function Legs({ mes }: { mes: MesSnap | null }) {
  return (
    <Card title="Every leg is a phase of the record" pad={false}>
      <ol className="divide-y divide-line">
        {LEGS.map((id) => {
          const r = PHASE_BY_ID.get(id);
          if (!r) return null;
          const e = mes?.phases[id];
          const st = e ? ENTRY[e.s] : ENTRY.waiting;
          const first = e?.v ? Object.entries(e.v)[0] : undefined;
          return (
            <li key={id} className="grid grid-cols-[2.25rem_minmax(0,1fr)_auto] gap-x-3 px-4 py-2 text-[13px]">
              <span className="grid size-7 place-items-center rounded-full bg-surface-2 font-mono text-[11px] text-muted">{r.ph.cp ?? ""}</span>
              <span className="min-w-0">
                <span className="font-medium">{r.ph.title}</span>
                <span className="block truncate text-xs text-muted">
                  {first ? `${first[0]} ${valueText(first[1], r.ph.params.find((p) => p.name === first[0]))}` : r.ph.who}
                  {e?.by && <span className="ml-2 font-mono">{e.by}</span>}
                </span>
              </span>
              <span className="flex items-center gap-1.5">
                {(r.ph.conns ?? []).slice(-1).map((c) => (
                  <ConnLink key={c} id={c} />
                ))}
                {e && e.s !== "waiting" && <Chip tone={st.tone}>{st.label}</Chip>}
              </span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function Genealogy({ mes }: { mes: MesSnap | null }) {
  const lots = BOM.kits.flatMap((k) => k.lines.filter((l) => l.lot).map((l) => ({ ...l, kit: k.kit })));
  return (
    <Card title="Lots into the bulk" pad={false}>
      <ul className="divide-y divide-line">
        {lots.map((l) => {
          const pid = l.lot ? ADDED_IN[l.lot] : undefined;
          const e = pid ? mes?.phases[pid] : undefined;
          const st = e ? ENTRY[e.s] : ENTRY.waiting;
          return (
            <li key={`${l.material}-${l.lot}`} className="grid gap-x-3 px-4 py-2.5 text-[13px] sm:grid-cols-[minmax(0,1fr)_auto]">
              <span className="min-w-0">
                <span className="font-medium">{MATERIAL_BY_ID.get(l.material)?.name ?? l.material}</span>
                <span className="block text-xs text-muted">
                  <span className="font-mono">{l.lot}</span>
                  <span className="ml-2">
                    {l.qty} {l.uom} in kit {l.kit}
                  </span>
                </span>
                <span className="block text-xs text-muted">
                  {pid ? `${pid} ${PHASE_BY_ID.get(pid)?.ph.title}` : ""}
                  {e?.by && (
                    <>
                      {", by "}
                      <span className="font-mono">{e.by}</span>
                      {e.vb && (
                        <>
                          {", verified by "}
                          <span className="font-mono">{e.vb}</span>
                        </>
                      )}
                    </>
                  )}
                </span>
              </span>
              <span className="sm:text-right">
                <Chip tone={st.tone}>{e?.s === "done" ? "Added" : st.label}</Chip>
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
