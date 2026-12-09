"use client";

import { useMemo, useState } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Card, Chip } from "@/components/app/atoms";
import { Table } from "@/components/systems/parts";
import { KindChip, ParamList, SourceTag, StockBar, Tile } from "@/components/site/parts";
import {
  BOM,
  CARRIERS,
  CARRIER_RULE,
  CATEGORY_LABEL,
  CONDITIONS,
  LOTS,
  MATERIALS,
  MATERIAL_BY_ID,
  conditionText,
  fmtQty,
  lotDate,
  stockRows,
  tempRange,
  type Category,
  type Lot,
} from "@/lib/site";

const CATS = Object.keys(CATEGORY_LABEL) as Category[];

function CategoryFilter({ cur, set }: { cur: Category | "all"; set: (c: Category | "all") => void }) {
  const opts: (Category | "all")[] = ["all", ...CATS];
  return (
    <div className="flex flex-wrap gap-1.5">
      {opts.map((c) => (
        <button
          key={c}
          onClick={() => set(c)}
          className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
            cur === c ? "border-accent bg-accent-soft font-medium text-accent" : "border-line text-muted hover:text-ink"
          }`}
        >
          {c === "all" ? "All" : CATEGORY_LABEL[c]}
        </button>
      ))}
    </div>
  );
}

export function MaterialsSummary() {
  const rows = stockRows();
  const reorder = rows.filter((r) => r.label === "Reorder").length;
  const below = rows.filter((r) => r.label === "Below minimum" || r.label === "Out of stock");
  const quarantine = LOTS.filter((l) => l.status === "quarantine").length;
  const soon = LOTS.filter((l) => l.status === "released" && (lotDate(l)?.days ?? 999) < 60).length;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Tile label="Materials" value={MATERIALS.length} hint={`${LOTS.length} lots in ${new Set(LOTS.map((l) => l.location)).size} locations`} />
      <Tile label="Below minimum or out" value={below.length} tone={below.length ? "alert" : "ok"} hint={below.map((r) => r.m.id).join(", ")} />
      <Tile label="At reorder point" value={reorder} tone={reorder ? "warn" : "ok"} hint="Purchase requisition due" />
      <Tile
        label="Lots in quarantine"
        value={quarantine}
        tone={soon ? "warn" : "neutral"}
        hint={soon ? `${soon} released ${soon === 1 ? "lot expires" : "lots expire"} within 60 days` : "Awaiting QC release"}
      />
    </div>
  );
}

const STOCK_LIMIT = 10;

export function StockTable() {
  const [cat, setCat] = useState<Category | "all">("all");
  const [all, setAll] = useState(false);
  const rows = useMemo(() => stockRows().filter((r) => cat === "all" || r.m.category === cat), [cat]);
  // A long list shows ten rows, always including every row that needs attention, in the list's own order.
  const flagged = rows.filter((r) => r.tone === "warn" || r.tone === "alert");
  const keep = new Set([...flagged, ...rows].slice(0, Math.max(STOCK_LIMIT, flagged.length)));
  const folded = !all && rows.length > STOCK_LIMIT + 2;
  const shown = folded ? rows.filter((r) => keep.has(r)) : rows;
  return (
    <Card title="Stock against reorder rules" aside={<span>Bar marks the minimum (red) and reorder point (amber)</span>} pad={false}>
      <div className="border-b border-line p-3">
        <CategoryFilter cur={cat} set={setCat} />
      </div>
      <div className="p-3">
        <Table
          head={["Material", "Released", "Quarantine", "Min / ROP / Max", "", "Cover", "Lead time", "Storage", "Status"]}
          rows={shown.map((r) => [
            <span key="m" className="block min-w-48">
              <span className="font-mono text-[11px] text-muted">{r.m.id}</span>
              <span className="block">{r.m.name}</span>
            </span>,
            `${fmtQty(r.released)} ${r.m.uom}`,
            r.quarantine ? `${fmtQty(r.quarantine)} ${r.m.uom}` : "—",
            r.policy ? `${fmtQty(r.policy.min)} / ${fmtQty(r.policy.rop)} / ${fmtQty(r.policy.max)}` : "—",
            r.policy ? <StockBar key="b" value={r.released} min={r.policy.min} rop={r.policy.rop} max={r.policy.max} /> : null,
            r.cover != null ? `${r.cover} d` : "On demand",
            r.policy ? `${r.policy.leadDays} d` : "—",
            <span key="s" className="whitespace-nowrap text-muted">{conditionText(r.m.storage)}</span>,
            <Chip key="c" tone={r.tone} dot>
              {r.label}
            </Chip>,
          ])}
        />
        {rows.length > STOCK_LIMIT + 2 && (
          <button
            type="button"
            onClick={() => setAll((v) => !v)}
            className="mt-2 w-full rounded-lg border border-line px-3 py-2 text-xs font-medium text-muted transition-colors hover:bg-surface hover:text-ink"
          >
            {folded ? `Show all ${rows.length} materials` : "Show fewer"}
          </button>
        )}
      </div>
    </Card>
  );
}

function lotTone(l: Lot) {
  if (l.status === "quarantine") return "warn" as const;
  if (l.status === "blocked" || l.status === "restricted") return "alert" as const;
  return "ok" as const;
}

export function LotTable() {
  const { sim } = useSim();
  const live = new Map((sim?.erp?.batches ?? []).map((b) => [b.batch, b.status]));
  // where each lot is right now, from the simulation's EWM bins (a lot can sit in several, e.g. a tote moved by the LD-90)
  const where = new Map<string, { location: string; qty: number; hu?: string }[]>();
  for (const r of sim?.stock ?? []) where.set(r.lot, [...(where.get(r.lot) ?? []), r]);
  const rows = LOTS.filter((l) => MATERIAL_BY_ID.get(l.material)?.category !== "spare");
  rows.sort((a, b) => (lotDate(a)?.days ?? 1e9) - (lotDate(b)?.days ?? 1e9));
  return (
    <Card title="Lots by FEFO" aside={<span>Earliest retest or expiry first</span>} pad={false}>
      <div className="p-3">
        <Table
          head={["Lot", "Material", "Quantity", "Location", "Status", "Retest / expiry", "Received"]}
          rows={rows.map((l) => {
              const m = MATERIAL_BY_ID.get(l.material)!;
              const d = lotDate(l);
              const runStatus = live.get(l.lot);
              return [
                <span key="l" className="font-mono text-xs">{l.lot}</span>,
                <span key="m" className="block min-w-44">{m.name}</span>,
                `${fmtQty(l.qty)} ${m.uom}`,
                <span key="loc" className="font-mono text-xs">
                  {(where.get(l.lot) ?? [{ location: l.location, qty: l.qty }]).map((w, i, all) => (
                    <span key={`${w.location}-${w.hu ?? i}`} className="block whitespace-nowrap">
                      {w.location}
                      {all.length > 1 && <span className="ml-2 text-muted">{fmtQty(w.qty)}{w.hu ? ` in ${w.hu}` : ""}</span>}
                    </span>
                  ))}
                </span>,
                <span key="s" className="inline-flex flex-wrap gap-1">
                  <Chip tone={lotTone(l)}>{l.status}</Chip>
                  {runStatus && runStatus !== "unrestricted" && <Chip tone="alert">{runStatus} in this run</Chip>}
                </span>,
                d ? (
                  <span key="d" className="whitespace-nowrap">
                    {d.key} {d.date}{" "}
                    <span className={d.days < 30 ? "font-medium text-warn" : "text-muted"}>({d.days} d)</span>
                  </span>
                ) : (
                  "—"
                ),
                l.received ?? "—",
              ];
            })}
        />
      </div>
    </Card>
  );
}

export function MaterialMaster() {
  const [cat, setCat] = useState<Category | "all">("raw");
  const list = MATERIALS.filter((m) => cat === "all" || m.category === cat);
  return (
    <div className="space-y-4">
      <CategoryFilter cur={cat} set={setCat} />
      <div className="grid gap-3 lg:grid-cols-2">
        {list.map((m) => (
          <Card
            key={m.id}
            title={
              <span>
                <span className="font-mono text-xs text-muted">{m.id}</span> {m.name}
              </span>
            }
            aside={<Chip>{m.type}</Chip>}
          >
            <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[13px]">
              <dt className="text-muted">Grade</dt>
              <dd>{m.grade}</dd>
              <dt className="text-muted">Pack</dt>
              <dd>{m.pack}</dd>
              <dt className="text-muted">Storage</dt>
              <dd>
                {conditionText(m.storage)} <span className="font-mono text-xs text-muted">({m.storage})</span>
              </dd>
              <dt className="text-muted">{m.retestMonths ? "Retest" : "Shelf life"}</dt>
              <dd>{m.retestMonths ? `${m.retestMonths} months` : m.shelfLifeMonths ? `${m.shelfLifeMonths} months` : "Not limited"}</dd>
              <dt className="text-muted">Incoming check</dt>
              <dd>{m.sampling}</dd>
              {m.handling && (
                <>
                  <dt className="text-muted">Handling</dt>
                  <dd>{m.handling}</dd>
                </>
              )}
              {m.equipment && (
                <>
                  <dt className="text-muted">For</dt>
                  <dd>
                    {m.equipment}, criticality {m.criticality}
                  </dd>
                </>
              )}
              <dt className="text-muted">Hazards</dt>
              <dd className="flex flex-wrap gap-1">
                {m.hazards.length ? m.hazards.map((h) => <Chip key={h} tone={/^H/.test(h) ? "alert" : "warn"}>{h}</Chip>) : <span className="text-muted">None classified</span>}
              </dd>
              <dt className="text-muted">Basis</dt>
              <dd>
                <SourceTag id={m.basis} />
              </dd>
            </dl>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function StorageConditions() {
  return (
    <Card title="Storage conditions" pad={false}>
      <div className="p-3">
        <Table
          head={["Code", "Name", "Temperature", "Alert at", "Humidity", "Light", "Notes", "Basis"]}
          rows={CONDITIONS.map((c) => [
            <span key="id" className="font-mono text-xs">{c.id}</span>,
            c.name,
            tempRange(c.temp.min, c.temp.max),
            c.temp.alertMin != null ? `${c.temp.alertMin} / ${c.temp.alertMax} °C`.replace(/-/g, "−") : "—",
            c.rh ? `≤ ${c.rh.max} % RH` : "—",
            c.light,
            <span key="n" className="block min-w-64 text-muted">{c.note}</span>,
            <KindChip key="k" kind={c.kind} basis={c.basis} />,
          ])}
        />
      </div>
    </Card>
  );
}

export function KitBom() {
  const { sim } = useSim();
  const live = new Map((sim?.erp?.stock ?? []).map((s) => [s.batch, s]));
  return (
    <div className="space-y-4">
      <Card title={`Order ${BOM.order} · ${BOM.product}`}>
        <p className="text-sm text-muted">
          Batch {BOM.batchL} L, about {fmtQty(BOM.units)} vials. {BOM.formula}.
        </p>
        <p className="mt-2 text-sm">{CARRIER_RULE}</p>
      </Card>
      {BOM.kits.map((k) => {
        const yumi = k.lines.some((ln) => ln.container);
        return (
          <Card key={k.kit} title={`Kit ${k.kit} · ${k.name}`} aside={<span>Needed by {k.neededBy}</span>} pad={false}>
            <p className="px-4 pt-3 text-xs text-muted">Carried by {k.carrier}</p>
            <div className="p-3">
              <Table
                head={yumi ? ["Material", "Lot", "Net", "Container", "Gross", "Kardex bin", "In this run"] : ["Material", "Lot", "Quantity", "Storage"]}
                rows={k.lines.map((ln) => {
                  const m = MATERIAL_BY_ID.get(ln.material)!;
                  const s = ln.lot ? live.get(ln.lot) : undefined;
                  const name = (
                    <span key="m" className="block min-w-56">
                      <span className="font-mono text-[11px] text-muted">{m.id}</span> {m.name}
                      {ln.note && <span className="block text-xs text-muted">{ln.note}</span>}
                    </span>
                  );
                  const lot = ln.lot ? <span key="l" className="font-mono text-xs">{ln.lot}</span> : "FEFO at pick";
                  if (!yumi) return [name, lot, `${fmtQty(ln.qty)} ${ln.uom}`, conditionText(m.storage)];
                  return [
                    name,
                    lot,
                    `${fmtQty(ln.qty * 1000)} g`,
                    <span key="c" className="whitespace-nowrap">
                      {ln.container}
                      <span className="ml-2 font-mono text-xs">{ln.hu}</span>
                    </span>,
                    <Chip key="g" tone="ok">{`${fmtQty(ln.grossKg ?? 0)} kg ≤ 0.45`}</Chip>,
                    <span key="b" className="font-mono text-xs">{ln.bin}</span>,
                    s ? (
                      <Chip key="r" tone={s.type === "blocked" ? "alert" : s.type === "in transfer" ? "transfer" : "ok"}>{`${s.type}, SLoc ${s.sloc}`}</Chip>
                    ) : (
                      <span key="r" className="text-faint">—</span>
                    ),
                  ];
                })}
              />
            </div>
          </Card>
        );
      })}
      <div className="grid gap-4 lg:grid-cols-3">
        {CARRIERS.map((c) => (
          <Card key={c.id} title={c.name} aside={<span>Kit {c.kits.join(", ")}</span>}>
            <p className="text-[13px] text-muted">{c.route}</p>
            <p className="mb-3 text-[13px]">Accepts {c.accepts}</p>
            <ParamList params={c.rules} />
          </Card>
        ))}
      </div>
    </div>
  );
}
