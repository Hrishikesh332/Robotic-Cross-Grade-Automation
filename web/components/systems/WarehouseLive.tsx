"use client";

import { useMemo } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Card, Chip, type Tone } from "@/components/app/atoms";
import { Tile } from "@/components/site/parts";
import { Table } from "@/components/systems/parts";
import { LOTS, MATERIAL_BY_ID, fmtQty } from "@/lib/site";
import type { StockRow } from "@/lib/sim";

const VIEWS = [
  { id: "warehouse", label: "Whole warehouse" },
  { id: "inventory", label: "Stock" },
  { id: "ld90", label: "LD-90" },
  { id: "kardex", label: "Kardex" },
  { id: "moma", label: "MoMa" },
];

/** What each location is, in the order you walk the warehouse from the Kardex west to the dock. */
const PLACES: { key: string; title: string }[] = [
  { key: "KDX", title: "Kardex VLM" },
  { key: "WH-PAL-03", title: "Pallet rack, excipient" },
  { key: "WH-PAL-04", title: "Pallet rack, excipient" },
  { key: "WH-P2", title: "Pallet rack, closures" },
  { key: "WH-Q", title: "Quarantine cage" },
  { key: "WH-P1", title: "Pallet bay, packaging (LD-90 pick face)" },
  { key: "LD90-1", title: "On the Omron LD-90" },
  { key: "WH-SAMP", title: "Sampling and dispensing booth" },
  { key: "WH-C2", title: "Shelving, cleanroom consumables" },
  { key: "WH-C1", title: "Shelving, single-use" },
  { key: "WH-R2", title: "Shelving, reagents" },
  { key: "WH-L1", title: "Shelving, lab consumables" },
  { key: "WH-FLAM", title: "Flammables cabinet" },
  { key: "WH-COLD", title: "Cold room 2–8 °C" },
  { key: "MRO", title: "Spare-part bins" },
];

const STATUS_TONE: Record<string, Tone> = { released: "ok", quarantine: "warn", blocked: "alert" };

const placeOf = (loc: string) => (loc.startsWith("KDX") ? "KDX" : loc.startsWith("MRO-") ? "MRO" : loc);

/** Live 3D views of the warehouse, and every lot at its location (from the simulation, or site data when it is off). */
export function WarehouseLive() {
  const { connected, sim, hasFrame, frameRef, send } = useSim();
  const cam = sim?.camera;
  const live = connected && !!sim?.stock;
  const stock: StockRow[] = useMemo(
    () =>
      sim?.stock ??
      LOTS.map((l) => ({ location: l.location, lot: l.lot, material: l.material, qty: l.qty, uom: MATERIAL_BY_ID.get(l.material)?.uom, status: l.status })),
    [sim?.stock],
  );

  const groups = useMemo(() => {
    const by = new Map<string, StockRow[]>();
    for (const r of stock) {
      const k = placeOf(r.location);
      by.set(k, [...(by.get(k) ?? []), r]);
    }
    return PLACES.filter((p) => by.has(p.key)).map((p) => ({ ...p, rows: by.get(p.key)! }));
  }, [stock]);

  const count = (s: string) => stock.filter((r) => r.status === s).length;
  const tote = stock.find((r) => r.hu);
  const ld = sim?.robots?.find((r) => r.id === "LD90-1");

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Lots in stock" value={stock.length} hint={`${new Set(stock.map((r) => r.location)).size} locations`} />
        <Tile label="Quarantine" value={count("quarantine")} tone={count("quarantine") ? "warn" : "neutral"} hint="Waiting for QC release" />
        <Tile label="Blocked" value={count("blocked")} tone={count("blocked") ? "alert" : "neutral"} hint="QA hold or rejected" />
        <Tile
          label="TOTE-0412"
          value={tote ? tote.location : "WH-P1"}
          tone={tote ? "accent" : "neutral"}
          hint={ld ? `LD-90 ${(ld.state ?? "").toLowerCase()}${ld.node ? ` at ${ld.node}` : ""}` : "50 KC-40 for kit 3 of 3"}
        />
      </div>

      <Card
        pad={false}
        title="The warehouse in 3D"
        aside={
          connected ? (
            <div role="tablist" aria-label="Warehouse camera" className="flex gap-0.5 overflow-x-auto">
              {VIEWS.map((v) => (
                <button
                  key={v.id}
                  role="tab"
                  aria-selected={cam === v.id}
                  onClick={() => send({ cmd: "camera", name: v.id })}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs transition-colors ${cam === v.id ? "bg-surface-2 font-medium text-ink" : "text-muted hover:text-ink"}`}
                >
                  {v.label}
                </button>
              ))}
            </div>
          ) : null
        }
      >
        <div className="relative aspect-video w-full bg-surface-2">
          {connected ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- live JPEG frames from the simulation */}
              <img
                ref={frameRef}
                alt={`Simulation camera: ${cam ?? ""}`}
                className={`absolute inset-0 size-full object-contain ${hasFrame ? "" : "invisible"}`}
              />
              {!VIEWS.some((v) => v.id === cam) && (
                <p className="absolute left-2.5 top-2.5 rounded-lg bg-white/90 px-2.5 py-1 text-xs text-muted shadow-sm">
                  Pick a warehouse view above. The camera is shared with the cockpit.
                </p>
              )}
            </>
          ) : (
            <p className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-muted">
              Start the simulation to walk the warehouse in 3D: every lot below sits at its location, labelled live.
            </p>
          )}
        </div>
      </Card>

      <Card
        title="Stock by location"
        aside={<span className="text-xs text-muted">{live ? "Live from the simulation" : "Site master data (simulation off)"}</span>}
      >
        <Table
          head={["Location", "Lot", "Material", "Quantity", "Status"]}
          rows={groups.flatMap((g) =>
            g.rows.map((r, i) => [
              i === 0 ? (
                <span key="loc" className="block min-w-40">
                  <span className="font-mono text-xs">{g.key}</span>
                  <span className="block text-xs text-muted">{g.title}</span>
                </span>
              ) : (
                ""
              ),
              <span key="lot" className="font-mono text-xs">
                {r.lot}
                {r.hu && <span className="ml-1.5 text-muted">in {r.hu}</span>}
                {g.key !== r.location && g.key !== "LD90-1" && <span className="ml-1.5 text-muted">{r.location}</span>}
              </span>,
              <span key="mat" className="block max-w-72 truncate">
                {MATERIAL_BY_ID.get(r.material)?.name ?? r.material}
              </span>,
              `${fmtQty(r.qty)} ${r.uom ?? ""}`,
              <Chip key="st" tone={STATUS_TONE[r.status] ?? "neutral"} dot>
                {r.status}
              </Chip>,
            ]),
          )}
        />
      </Card>
    </div>
  );
}
