"use client";

import { useSim } from "@/components/sim/SimProvider";
import { Card, Chip, ConnLink, ObjectHeader, type Tone } from "@/components/app/atoms";
import { HandoverCard, useHandoverShown } from "@/components/systems/Handover";
import { StepMark, Table, useConn, usePayload } from "@/components/systems/parts";
import { BOM } from "@/lib/site";
import { clock, kitTiming } from "@/lib/warehouse";
import { fmtT, type SimState } from "@/lib/sim";

const KIT = BOM.kits.find((k) => k.kit === "2 of 3") ?? BOM.kits[0];

/** What the warehouse does for kit 2 of 3, each step proven by its connection. */
export const WH_STEPS: { label: string; conn: string }[] = [
  { label: "Material request from the order", conn: "C02b" },
  { label: "Kit called off by MES", conn: "C03" },
  { label: "Kardex presents tray 14", conn: "C06" },
  { label: "Pick confirmed, 2 of 2 lots", conn: "C11" },
  { label: "1a signed, cart released", conn: "C13" },
  { label: "313 posted, in transfer", conn: "C15" },
  { label: "1c accepted at Line 2", conn: "C32" },
  { label: "315 posted, at PSA-L2", conn: "C33" },
  { label: "Empty carts back", conn: "C35" },
];

function cartW(sim: SimState | null) {
  const p = sim?.phase ?? "idle";
  if (["idle", "order_released", "kardex_present"].includes(p)) return "At KDX dock";
  if (["picking", "await_1a"].includes(p)) return "At KDX, loading";
  if (p === "to_airlock") return "Towed by YUMI-MOMA-1";
  if (p === "diverting") return "Towed to Q1";
  if (p === "await_quarantine" || (p === "closed" && (sim?.outcome === "diverted" || sim?.outcome === "blocked"))) return "At Q1, blocked";
  if (p === "returning") return "Returning to KDX";
  if (p === "closed") return "At KDX";
  return "At AL-OUT";
}
function cartD(sim: SimState | null) {
  const p = sim?.phase ?? "idle";
  if (sim?.outcome === "diverted" || sim?.outcome === "blocked") return "At AL-IN, empty";
  if (["idle", "order_released", "kardex_present", "picking", "await_1a", "to_airlock", "airlock_load", "airlock_cycle", "airlock_fault", "diverting", "await_quarantine"].includes(p))
    return "At AL-IN, empty";
  if (p === "clean_transfer") return "At AL-IN, loading";
  if (p === "transport_d") return "Carried by STERIMOVE-1";
  return "At L2";
}

function cpTone(st?: string): Tone {
  if (st === "done" || st === "signed") return "ok";
  if (st === "ready") return "warn";
  if (st === "blocked") return "alert";
  return "neutral";
}

export function WarehouseHeader() {
  const { sim, runFired } = useSim();
  const kdx = sim?.robots?.find((r) => r.id === "KARDEX-1");
  const cps = sim?.checkpoints ?? {};
  const done = WH_STEPS.filter((s) => runFired.has(s.conn)).length;
  const next = WH_STEPS.find((s) => !runFired.has(s.conn));
  const diverted = sim?.phase === "diverting" || sim?.phase === "await_quarantine" || sim?.outcome === "diverted" || sim?.outcome === "blocked";
  const signed = cps["1a"] === "done" || cps["1a"] === "signed";
  return (
    <ObjectHeader
      eyebrow={`Material request for kit ${KIT.kit}`}
      title="PMR 24117"
      status={
        <Chip tone={diverted ? "alert" : cpTone(cps["1a"])}>
          {diverted ? "Diverted to Q1" : done === WH_STEPS.length ? "Delivered" : signed ? "1a signed" : cps["1a"] === "ready" ? "Waiting for 1a" : done ? "Picking" : "Not started"}
        </Chip>
      }
      facts={[
        { k: "Kardex", v: kdx ? kdx.task || kdx.state : "Tray 14 stored" },
        { k: "CART-W-07", v: cartW(sim) },
        { k: "CART-D-03", v: cartD(sim) },
        { k: "Needed at Line 2", v: <NeededBy at={KIT.neededBy} timing={kitTiming(sim?.warehouse?.transport)} /> },
      ]}
      progress={{
        done,
        total: WH_STEPS.length,
        label: "Kit steps",
        tone: diverted ? "alert" : done === WH_STEPS.length ? "ok" : "accent",
        note: diverted ? <span className="text-alert">Stopped by QA hold</span> : next ? <>Next · {next.label}</> : "Complete",
      }}
    />
  );
}

function NeededBy({ at, timing }: { at: string; timing: ReturnType<typeof kitTiming> }) {
  return (
    <span className="block">
      {at.includes("T") ? clock(at) : at}
      {timing && (
        <span className={`block text-xs ${timing.tone === "alert" ? "text-alert" : timing.tone === "ok" ? "text-ok" : "text-muted"}`}>
          {timing.text}
        </span>
      )}
    </span>
  );
}

type WT = { WT: string; product: string; batch: string; qty: number; uom: string; srcBin: string; dstBin: string };

export function WarehouseTasks() {
  const p = usePayload<{ warehouseTasks?: WT[]; strategy?: string }>("C04");
  const pick = useConn("C11");
  const tasks = p?.warehouseTasks ?? [];
  const handover = useHandoverShown("1a");
  // The side column holds the 1a handover and the pick tasks; until either exists, the steps take the full width.
  const side = handover || tasks.length > 0;
  return (
    <div className={`grid gap-4 ${side ? "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]" : ""}`}>
      <Card title="Kit steps" pad={false}>
        <KitSteps />
      </Card>
      {side && (
      <div className="space-y-4">
        <HandoverCard cp="1a" />
        {tasks.length > 0 && (
        <Card title="Warehouse tasks" pad={false} aside={p?.strategy ? <span>{p.strategy}</span> : undefined}>
          <Table
            bare
            head={["Task", "Batch", "Qty", "From → to", "Status"]}
            empty="None yet."
            rows={tasks.map((t) => [
              <span key="w" className="font-mono">{t.WT}</span>,
              <span key="b" className="font-mono">{t.batch}</span>,
              <span key="q" className="whitespace-nowrap">
                {t.qty} {t.uom}
              </span>,
              <span key="s" className="font-mono text-xs">
                {t.srcBin} → {t.dstBin}
              </span>,
              <Chip key="st" tone={pick ? "ok" : "accent"}>{pick ? "Confirmed" : "Open"}</Chip>,
            ])}
          />
        </Card>
        )}
      </div>
      )}
    </div>
  );
}

function KitSteps() {
  const { runFired } = useSim();
  const fired = WH_STEPS.map((s) => runFired.get(s.conn));
  const nextAt = fired.findIndex((m) => !m);
  return (
    <Table
      bare
      head={["", "Step", "Time"]}
      fold={nextAt < 0 ? undefined : nextAt + 1}
      rowClass={(i) => (i === nextAt ? "bg-accent-soft/50" : "")}
      rows={WH_STEPS.map((s, i) => {
        const m = fired[i];
        return [
          <StepMark key="m" done={!!m} next={i === nextAt} />,
          <span key="l" className={m || i === nextAt ? "font-medium" : "text-muted"}>
            {s.label}
          </span>,
          <span key="t" className="flex items-center justify-end gap-1.5 font-mono text-xs text-muted">
            {m ? fmtT(m.t) : i === nextAt ? <span className="font-sans font-medium text-accent">Next</span> : ""}
            {m && <ConnLink id={s.conn} />}
          </span>,
        ];
      })}
    />
  );
}
