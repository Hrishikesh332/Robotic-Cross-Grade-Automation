"use client";

import { useMemo, useState } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Card, Chip } from "@/components/app/atoms";
import { useTechnical } from "@/components/app/details";
import { CONDITION_BY_ID, LOTS, MATERIAL_BY_ID, ZONE_BY_ID, fmtQty, tempRange } from "@/lib/site";
import type { StockRow } from "@/lib/sim";
import { LOCATIONS, LOCATION_BY_ID, STATUS_TONE, TYPE_LABEL, childrenOf, label, type Location } from "@/lib/warehouse";

/** The location hierarchy from site to bin, each with its zone, storage condition and live stock. */
export function WarehouseLocations() {
  const { sim, connected } = useSim();
  const [tech] = useTechnical();
  const stock: StockRow[] = useMemo(
    () =>
      sim?.stock ??
      LOTS.map((l) => ({ location: l.location, lot: l.lot, material: l.material, qty: l.qty, uom: MATERIAL_BY_ID.get(l.material)?.uom, status: l.status })),
    [sim?.stock],
  );
  const byLoc = useMemo(() => {
    const m = new Map<string, StockRow[]>();
    for (const r of stock) m.set(r.location, [...(m.get(r.location) ?? []), r]);
    return m;
  }, [stock]);
  const [open, setOpen] = useState<Set<string>>(() => new Set(["DE01", "WH", "WH-KDX", "WH-COR", "MAL-2", "MFG", "QC", "QC-ST"]));
  const toggle = (id: string) => setOpen((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  const count = (l: Location): number => (byLoc.get(l.id)?.length ?? 0) + childrenOf(l.id).reduce((n, c) => n + count(c), 0);

  function Row({ l }: { l: Location }) {
    const kids = childrenOf(l.id);
    const rows = byLoc.get(l.id) ?? [];
    const isOpen = open.has(l.id);
    const cond = l.condition ? CONDITION_BY_ID.get(l.condition) : undefined;
    const n = count(l);
    // what the location may hold, shown where it is set rather than on every location that inherits it
    const parent = l.parent ? LOCATION_BY_ID.get(l.parent) : undefined;
    const classes = l.classes && l.classes.join() !== parent?.classes?.join() ? l.classes : null;
    const holds = l.holds && l.holds.join() !== parent?.holds?.join() ? l.holds : null;
    return (
      <li>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 border-t border-line py-2" style={{ paddingLeft: l.depth * 18 }}>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {kids.length ? (
                <button
                  onClick={() => toggle(l.id)}
                  aria-expanded={isOpen}
                  aria-label={`${isOpen ? "Collapse" : "Expand"} ${l.id}`}
                  className="grid size-5 place-items-center rounded text-muted hover:bg-surface-2 hover:text-ink"
                >
                  {isOpen ? "▾" : "▸"}
                </button>
              ) : (
                <span className="size-5" />
              )}
              <span className="font-mono text-xs font-semibold">{l.id}</span>
              <span className="text-[13px]">{l.name}</span>
              <span className="text-[11px] text-faint">{TYPE_LABEL[l.type]}</span>
              {l.segregation && <Chip tone="warn">{l.segregation} only</Chip>}
              {l.chem && l.chem !== parent?.chem && <Chip tone="neutral">{l.chem === "acid" ? "acids only" : "bases only"}</Chip>}
            </div>
            <div className="ml-7 mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted">
              {l.zone && <span>{ZONE_BY_ID.get(l.zone)?.name ?? l.zone}</span>}
              {cond && (
                <span>
                  {cond.id} · {tempRange(cond.temp.min, cond.temp.max)}{cond.rh ? `, ≤ ${cond.rh.max} % RH` : ""}
                  {cond.light !== "Normal" ? `, ${cond.light.toLowerCase()}` : ""}
                </span>
              )}
              {l.sloc && l.sloc !== parent?.sloc && <span>ERP storage location {l.sloc}</span>}
              {classes && <span>Storage class {classes.join(", ")} (TRGS 510)</span>}
              {holds && <span>For {holds.join(", ").toLowerCase()}</span>}
              {tech && <span className="font-mono">{l.sgln}</span>}
            </div>
            {rows.length > 0 && (
              <ul className="ml-7 mt-1.5 grid gap-1">
                {rows.map((r) => (
                  <li key={`${r.lot}-${r.hu ?? ""}-${r.status}`} className="flex flex-wrap items-center gap-2 text-[13px]">
                    <span className="font-mono text-xs">{r.lot}</span>
                    <span className="truncate text-muted">{MATERIAL_BY_ID.get(r.material)?.name ?? r.material}</span>
                    <span className="tnum">
                      {fmtQty(r.qty)} {r.uom}
                    </span>
                    {r.hu && <span className="font-mono text-[11px] text-muted">in {r.hu}</span>}
                    <Chip tone={STATUS_TONE[r.status] ?? "neutral"}>{label(r.status)}</Chip>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <span className="tnum pt-0.5 text-xs text-muted">{n ? `${n} lot line${n > 1 ? "s" : ""}` : ""}</span>
        </div>
        {isOpen && kids.length > 0 && (
          <ul>
            {kids.map((c) => (
              <Row key={c.id} l={c} />
            ))}
          </ul>
        )}
      </li>
    );
  }

  const roots = LOCATIONS.filter((l) => !l.parent);
  return (
    <Card
      title="Locations"
      aside={connected && sim?.stock ? undefined : <span className="text-xs text-muted">Master data</span>}
    >
      <ul className="-mb-2">
        {roots.map((l) => (
          <Row key={l.id} l={l} />
        ))}
      </ul>
    </Card>
  );
}
