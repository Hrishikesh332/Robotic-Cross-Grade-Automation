"use client";

import { useSim } from "@/components/sim/SimProvider";
import { Card, Chip, Empty } from "@/components/app/atoms";
import { Table } from "@/components/systems/parts";
import { useTechnical } from "@/components/app/details";
import { fmtT } from "@/lib/sim";
import { fmtQty } from "@/lib/site";
import { STATUS_TONE, label } from "@/lib/warehouse";

const TYPE_LABEL = { cart: "Cart", tote: "Tote", container: "Kit container" } as const;
const SEAL_TONE = { intact: "ok", broken: "neutral", reported_broken: "alert", none: "neutral" } as const;

/** Handling units (GRAI for returnable carts and totes, SSCC for one-way KC-40), what they hold and their seals. */
export function WarehouseUnits() {
  const { sim } = useSim();
  const [tech] = useTechnical();
  const w = sim?.warehouse;
  if (!w) return <Empty>Handling units show once the simulation runs.</Empty>;
  return (
    <div className="grid gap-4">
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {w.units.map((u) => (
          <li key={u.id} className="rounded-xl border border-line bg-bg p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-muted">{TYPE_LABEL[u.type]}</p>
                <p className="mt-0.5 font-mono text-sm font-semibold">{u.id}</p>
              </div>
              {u.sealState !== "none" && <Chip tone={SEAL_TONE[u.sealState]}>Seal {label(u.sealState).toLowerCase()}</Chip>}
            </div>
            {tech && <p className="mt-2 break-all font-mono text-[11px] text-muted">{u.epc}</p>}
            <dl className="mt-3 grid grid-cols-[6.5rem_minmax(0,1fr)] gap-y-1 text-[13px]">
              <dt className="text-muted">Where</dt>
              <dd className="font-mono text-xs">
                {u.where ?? "–"}
                {u.parent && <span className="text-muted"> in {u.parent}</span>}
              </dd>
              {u.grossKg != null && u.grossKg > 0 && (
                <>
                  <dt className="text-muted">Gross</dt>
                  <dd className="tnum">{u.grossKg} kg</dd>
                </>
              )}
              {u.clean && (
                <>
                  <dt className="text-muted">Clean status</dt>
                  <dd>{u.clean}</dd>
                </>
              )}
            </dl>
            <div className="mt-3 border-t border-line pt-2">
              {u.contents.length ? (
                <ul className="grid gap-1">
                  {u.contents.map((c) => (
                    <li key={`${c.lot}-${c.in}-${c.status}`} className="flex items-center justify-between gap-2 text-[13px]">
                      <span className="min-w-0 truncate">
                        <span className="font-mono text-xs">{c.lot}</span>{" "}
                        <span className="text-muted">
                          {fmtQty(c.qty)} {c.uom}
                          {c.in !== u.id && ` in ${c.in}`}
                        </span>
                      </span>
                      <Chip tone={STATUS_TONE[c.status] ?? "neutral"}>{label(c.status)}</Chip>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted">Empty</p>
              )}
            </div>
          </li>
        ))}
      </ul>
      {w.seals.length > 0 && (
      <Card title="Seals" pad={false}>
        <Table
          bare
          head={["Seal", "Closes", "Applied", "By", "State", "Broken", "By", "Reason"]}
          rows={w.seals.map((s) => [
            <span key="n" className="font-mono">{s.seal_no}</span>,
            <span key="u" className="font-mono text-xs">{s.units.join(", ")}</span>,
            <span key="a" className="tnum">{fmtT(s.applied_t)}</span>,
            <span key="b" className="font-mono text-xs">{s.applied_by}</span>,
            <Chip key="s" tone={SEAL_TONE[s.state as keyof typeof SEAL_TONE] ?? "neutral"}>{label(s.state)}</Chip>,
            <span key="bt" className="tnum">{s.broken_t != null ? fmtT(s.broken_t) : "–"}</span>,
            <span key="bb" className="font-mono text-xs">{s.broken_by ?? "–"}</span>,
            <span key="r" className="text-xs text-muted">{s.reason ?? ""}</span>,
          ])}
        />
      </Card>
      )}
    </div>
  );
}

