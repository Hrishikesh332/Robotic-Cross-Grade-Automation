"use client";

import { Card, Chip, type Tone } from "@/components/app/atoms";
import { Table } from "@/components/systems/parts";
import { ParamList, SourceTag, Tile } from "@/components/site/parts";
import {
  AS_OF,
  EQUIPMENT,
  FINDINGS,
  MAINT_FLOW,
  MATERIALS,
  ZONE_BY_ID,
  fmtQty,
  interval,
  planDue,
  stockRows,
  type Equipment,
} from "@/lib/site";

const SEV_TONE: Record<string, Tone> = { high: "alert", medium: "warn", low: "neutral", resolved: "ok" };

function allPlans() {
  return EQUIPMENT.flatMap((e) => e.plans.map((p) => ({ e, p, due: planDue(p) })));
}

export function MaintenanceSummary() {
  const plans = allPlans();
  const blocked = plans.filter((x) => x.due.tone === "alert" && x.p.gate === "block");
  const soon = plans.filter((x) => x.due.tone === "warn");
  const spares = stockRows().filter((r) => r.m.category === "spare" && r.tone !== "ok");
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Tile label="Equipment" value={EQUIPMENT.length} hint={`${plans.length} maintenance and calibration plans`} />
      <Tile label="Overdue, blocking use" value={blocked.length} tone={blocked.length ? "alert" : "ok"} hint={blocked.map((x) => x.e.id).join(", ") || "None"} />
      <Tile label="Due within 14 days" value={soon.length} tone={soon.length ? "warn" : "ok"} hint={[...new Set(soon.map((x) => x.e.id))].join(", ")} />
      <Tile label="Spare parts short" value={spares.length} tone={spares.length ? "warn" : "ok"} hint={spares.map((r) => r.m.id).join(", ")} />
    </div>
  );
}

export function Findings() {
  return (
    <Card title="Findings from the data" aside={<span>As of {AS_OF}</span>} pad={false}>
      <ul className="divide-y divide-line">
        {FINDINGS.map((f) => (
          <li key={f.id} className="flex gap-3 px-4 py-2.5 text-[13px]">
            <Chip tone={SEV_TONE[f.severity]} className="mt-px h-fit">
              {f.severity}
            </Chip>
            <div className="min-w-0">
              <p className="font-medium">{f.title}</p>
              <p className="text-muted">{f.text}</p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function DueList() {
  const plans = allPlans()
    .filter((x) => x.due.tone === "alert" || x.due.tone === "warn")
    .sort((a, b) => (a.due.days ?? 0) - (b.due.days ?? 0));
  return (
    <Card title="Needs action" aside={<span>Overdue or due within 14 days, or a counter at 90 %</span>} pad={false}>
      <div className="p-3">
        <Table
          head={["Equipment", "Task", "Type", "Interval", "Next due", "Status", "If overdue, MES"]}
          rows={plans.map(({ e, p, due }) => [
            <span key="e" className="font-mono text-xs">{e.id}</span>,
            <span key="t" className="block min-w-56">{p.task}</span>,
            p.type,
            interval(p),
            due.next ?? due.usage ?? "—",
            <Chip key="s" tone={due.tone} dot>{due.label}</Chip>,
            <Chip key="g" tone={p.gate === "block" ? "alert" : "neutral"}>{p.gate === "block" ? "Blocks the step" : "Warns"}</Chip>,
          ])}
        />
      </div>
    </Card>
  );
}

function EquipmentCard({ e }: { e: Equipment }) {
  const spares = stockRows().filter((r) => r.m.category === "spare" && r.m.equipment === e.id);
  const zone = ZONE_BY_ID.get(e.zone);
  return (
    <Card
      title={
        <span>
          <span className="font-mono text-xs text-muted">{e.id}</span> {e.name}
        </span>
      }
      aside={<Chip tone={e.gmp.startsWith("Direct") ? "accent" : "neutral"}>{e.gmp.split(/[,:]/)[0]} GMP impact</Chip>}
    >
      <div className="mb-3 space-y-0.5 text-[13px] text-muted">
        <p>
          {zone?.name} ({zone?.grade})
        </p>
        <p>{e.qualification}</p>
        <p>{e.gmp}</p>
      </div>
      <p className="mb-1.5 text-xs font-medium text-muted">Operating limits</p>
      <ParamList params={e.limits} />
      <p className="mb-1.5 mt-4 text-xs font-medium text-muted">Maintenance, calibration and qualification</p>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {e.plans.map((p) => {
          const due = planDue(p);
          return (
            <li key={p.id} className="grid gap-x-3 gap-y-1 px-3 py-2 text-[13px] sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <span className="min-w-0">
                <span className="font-mono text-[11px] text-faint">{p.id}</span> {p.task}
                <span className="flex flex-wrap gap-x-3 text-xs text-muted">
                  <span>
                    {p.type}, {interval(p)}
                  </span>
                  {p.last && <span>Last {p.last}</span>}
                  {due.next && <span>Next {due.next}</span>}
                  {due.usage && <span>{due.usage}</span>}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-1.5">
                <Chip tone={due.tone} dot>
                  {due.label}
                </Chip>
                {p.gate === "block" && <Chip tone="neutral">MES gate</Chip>}
                <SourceTag id={p.basis} />
              </span>
            </li>
          );
        })}
      </ul>
      {spares.length > 0 && (
        <>
          <p className="mb-1.5 mt-4 text-xs font-medium text-muted">Spare parts in the warehouse (MRO store)</p>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {spares.map((r) => (
              <li key={r.m.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13px]">
                <span className="min-w-0">
                  <span className="font-mono text-[11px] text-faint">{r.m.id}</span> {r.m.name}
                  <span className="block text-xs text-muted">
                    {r.m.type}, criticality {r.m.criticality}, lead time {r.policy?.leadDays} d
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="tnum text-xs text-muted">
                    {fmtQty(r.released)} on hand, min {r.policy?.min}
                  </span>
                  <Chip tone={r.tone} dot>
                    {r.label}
                  </Chip>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

export function EquipmentList() {
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {EQUIPMENT.map((e) => (
        <EquipmentCard key={e.id} e={e} />
      ))}
    </div>
  );
}

export function MaintenanceFlow() {
  const spareCount = MATERIALS.filter((m) => m.category === "spare").length;
  return (
    <Card title="From a due plan to a released machine">
      <ol className="grid gap-3 sm:grid-cols-5">
        {MAINT_FLOW.map((s, i) => (
          <li key={s.step} className="rounded-lg border border-line bg-surface p-3 text-[13px]">
            <p className="text-xs text-muted">
              <span className="tnum mr-1.5 font-mono">{i + 1}</span>
              {s.system}
            </p>
            <p className="font-medium">{s.step}</p>
            <p className="mt-1 text-muted">{s.text}</p>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs text-muted">
        The warehouse keeps {spareCount} spare parts in a separate MRO storage location. A spare for GMP equipment is like-for-like with a certificate; anything else
        goes through change control (EU GMP Annex 15).
      </p>
    </Card>
  );
}
