"use client";

import { useState } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Card, Chip, ConnLink, Empty, Facts, StatusSteps, type Tone } from "@/components/app/atoms";
import { Milestones, Table, useConn, usePayload } from "@/components/systems/parts";
import { CHAIN, fmtT, type Custody, type SimState } from "@/lib/sim";

function cpTone(st?: string): Tone {
  if (st === "done" || st === "signed") return "ok";
  if (st === "ready") return "warn";
  return "neutral";
}
function cpLabel(st?: string) {
  if (st === "done" || st === "signed") return "done";
  if (st === "ready") return "waiting";
  return "pending";
}

// ---------- MES ----------

export function MesHeader() {
  const { sim } = useSim();
  const po = sim?.erp?.processOrder;
  const cps = sim?.checkpoints ?? {};
  const kit = cps["1c"] === "done" ? "Accepted at Line 2" : cps["1a"] === "done" || cps["1a"] === "signed" ? "In transit" : sim?.erp?.pmr?.status ?? "Not called off";
  const sample = cps["3"] === "done" ? "Result approved" : cps["2b"] === "done" ? "In the lab" : cps["2a"] === "done" ? "To the QC lab" : cps["2a"] === "ready" ? "Waiting for 2a" : "Not taken";
  return (
    <div className="rounded-xl border border-line bg-bg p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs text-muted">Order in MES · electronic batch record</p>
          <p className="tnum mt-0.5 text-2xl font-semibold tracking-tight">24-117</p>
        </div>
        <StatusSteps steps={["CRTD", "REL", "PCNF"]} current={po?.status ?? "CRTD"} />
      </div>
      <div className="mt-5">
        <Facts
          items={[
            { k: "Line", v: "LINE-2" },
            { k: "Kit 2 of 3", v: kit },
            { k: "In-process sample", v: sample },
            { k: "Signs here", v: "1c, 2a" },
          ]}
        />
      </div>
    </div>
  );
}

export function MesOverview() {
  const { sim } = useSim();
  const stock = sim?.erp?.stock ?? [];
  const cps = sim?.checkpoints ?? {};
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <Card title="Order phases">
        <Milestones
          items={[
            { label: "Order received and scheduled", conn: "C02" },
            { label: "Kit 2 of 3 called off from EWM", conn: "C03" },
            { label: "Kit accepted at 1c", conn: "C30" },
            { label: "Staging confirmed, order PCNF", conn: "C34" },
            { label: "In-process sampling step", conn: "S01" },
            { label: "Sample logged in LIMS", conn: "S02" },
            { label: "Sample released at 2a", conn: "S04" },
            { label: "Result written to the eBR", conn: "S19" },
            { label: "Dispensing and IPC confirmed, goods issue 261", conn: "S22" },
          ]}
        />
      </Card>
      <div className="space-y-4">
        <Card title="Kit 2 of 3" aside={<Chip tone={cpTone(cps["1c"])}>1c {cpLabel(cps["1c"])}</Chip>}>
          <Table
            head={["Material", "Batch", "Qty", "Where"]}
            rows={stock.map((s) => [
              <span key="m" className="font-mono">{s.material}</span>,
              <span key="b" className="font-mono">{s.batch}</span>,
              `${s.qty} ${s.uom ?? ""}`,
              <Chip key="w" tone={s.type === "in transfer" ? "transfer" : s.type === "blocked" ? "alert" : "neutral"}>
                {s.sloc}
              </Chip>,
            ])}
            empty="The kit shows once the simulation runs."
          />
        </Card>
        <Card title="Sampling" aside={<Chip tone={cpTone(cps["2a"])}>2a {cpLabel(cps["2a"])}</Chip>}>
          <Facts
            items={[
              { k: "Sample", v: "S-24117-012" },
              { k: "Test plan", v: "IPC-07" },
              { k: "Box seal", v: "T-77120" },
              { k: "Route", v: "L2 → QC-AL, P1" },
            ]}
            cols={2}
          />
        </Card>
      </div>
    </div>
  );
}

// ---------- Warehouse ----------

function cartW(sim: SimState | null) {
  const p = sim?.phase ?? "idle";
  if (["idle", "order_released", "kardex_present"].includes(p)) return "At KDX dock";
  if (["picking", "await_1a"].includes(p)) return "At KDX, loading";
  if (p === "to_airlock") return "Towed by YUMI-MOMA-1";
  if (p === "diverting") return "Towed to Q1";
  if (p === "await_quarantine" || (p === "closed" && sim?.outcome === "diverted")) return "At Q1, blocked";
  if (p === "returning") return "Returning to KDX";
  if (p === "closed") return "At KDX";
  return "At AL-OUT";
}
function cartD(sim: SimState | null) {
  const p = sim?.phase ?? "idle";
  if (["idle", "order_released", "kardex_present", "picking", "await_1a", "to_airlock", "airlock_load", "airlock_cycle", "airlock_fault", "diverting", "await_quarantine"].includes(p))
    return "At AL-IN, empty";
  if (p === "clean_transfer") return "At AL-IN, loading";
  if (p === "transport_d") return "Carried by STERIMOVE-1";
  return "At L2";
}

export function WarehouseHeader() {
  const { sim } = useSim();
  const kdx = sim?.robots?.find((r) => r.id === "KARDEX-1");
  const cps = sim?.checkpoints ?? {};
  return (
    <div className="rounded-xl border border-line bg-bg p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs text-muted">Warehouse W001 · SAP EWM with Kardex Power Pick</p>
          <p className="tnum mt-0.5 text-2xl font-semibold tracking-tight">PMR 24117 · kit 2 of 3</p>
        </div>
        <Chip tone={cpTone(cps["1a"])} dot>
          1a {cpLabel(cps["1a"])}
        </Chip>
      </div>
      <div className="mt-5">
        <Facts
          items={[
            { k: "Kardex", v: kdx ? kdx.task || kdx.state : "–" },
            { k: "CART-W-07", v: cartW(sim) },
            { k: "CART-D-03", v: cartD(sim) },
            { k: "Seal", v: "T-77104" },
          ]}
        />
      </div>
    </div>
  );
}

type WT = { WT: string; product: string; batch: string; qty: number; uom: string; srcBin: string; dstBin: string };

export function WarehouseTasks() {
  const p = usePayload<{ warehouseTasks?: WT[]; strategy?: string }>("C04");
  const pick = useConn("C11");
  const tasks = p?.warehouseTasks ?? [];
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <Card title="Warehouse tasks" aside={tasks.length ? <ConnLink id="C04" /> : undefined}>
        <Table
          head={["Task", "Product", "Batch", "Qty", "From", "To", "Status"]}
          empty="EWM creates the warehouse tasks after MES calls off the kit (C03 → C04)."
          rows={tasks.map((t) => [
            <span key="w" className="font-mono">{t.WT}</span>,
            <span key="p" className="font-mono">{t.product}</span>,
            <span key="b" className="font-mono">{t.batch}</span>,
            `${t.qty} ${t.uom}`,
            <span key="s" className="font-mono text-xs">{t.srcBin}</span>,
            <span key="d" className="font-mono text-xs">{t.dstBin}</span>,
            <Chip key="st" tone={pick ? "ok" : "accent"}>{pick ? "confirmed" : "open"}</Chip>,
          ])}
        />
        {p?.strategy && <p className="mt-2 text-xs text-muted">Lots chosen by {p.strategy}: first expiry, first out.</p>}
      </Card>
      <Card title="Warehouse steps">
        <Milestones
          items={[
            { label: "Material request created from the order", conn: "C02b" },
            { label: "Kit 2 of 3 called off by MES", conn: "C03" },
            { label: "Kardex presents tray 14", conn: "C06" },
            { label: "Pick confirmed, 2 of 2 lots scanned", conn: "C11" },
            { label: "1a signed: cart released", conn: "C13" },
            { label: "313 posted: stock in transfer", conn: "C15" },
            { label: "1c accepted at Line 2", conn: "C32" },
            { label: "315 posted: placed at PSA-L2", conn: "C33" },
            { label: "Empty carts returned", conn: "C35" },
          ]}
        />
      </Card>
    </div>
  );
}

export function WarehouseTransport() {
  const { sim } = useSim();
  const orders = sim?.orders ?? [];
  const tone = (s?: string): Tone => (s === "IN_TRANSIT" ? "transfer" : s === "DELIVERED" || s === "CLOSED" ? "ok" : s === "DIVERTED" ? "alert" : s === "RELEASED" ? "accent" : "neutral");
  return (
    <Table
      head={["Transport order", "Leg", "Carrier", "Priority", "Status"]}
      empty="Transport orders show once the simulation runs."
      rows={orders.map((o) => [
        <span key="i" className="font-mono">{o.id}</span>,
        o.leg ?? "",
        <span key="c" className="font-mono text-xs">{o.carrier}</span>,
        <Chip key="p" tone={o.priority === "P1" ? "warn" : "neutral"}>{o.priority}</Chip>,
        <Chip key="s" tone={tone(o.status)} dot>
          {(o.status ?? "").toLowerCase().replace("_", " ")}
        </Chip>,
      ])}
    />
  );
}

export function Equipment({ ids }: { ids?: string[] }) {
  const { sim, hello } = useSim();
  const robots = (sim?.robots ?? []).filter((r) => !ids || ids.includes(r.id));
  if (!robots.length) return <Empty>Equipment status shows once the simulation runs.</Empty>;
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {robots.map((r) => {
        const info = hello?.robots?.find((h) => h.id === r.id);
        const busy = !/IDLE|STORED|CHARGING|COMPLETE/.test(r.state ?? "");
        return (
          <li key={r.id} className="rounded-xl border border-line bg-bg p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-xs text-muted">{r.id}</p>
                <p className="mt-0.5 truncate text-sm font-semibold">{info?.model ?? r.kind}</p>
              </div>
              <Chip tone={busy ? "accent" : "neutral"} dot>
                {(r.state ?? "").toLowerCase().replace("_", " ")}
              </Chip>
            </div>
            <p className="mt-2 min-h-5 text-[13px] text-muted">{r.task || "No task"}</p>
            {(typeof r.battery === "number" || r.node) && (
              <div className="mt-3 flex items-center gap-3 text-xs text-muted">
                {typeof r.battery === "number" && (
                  <span className="flex items-center gap-1.5">
                    <span className="h-1.5 w-12 overflow-hidden rounded-full bg-surface-2">
                      <span className={`block h-full ${r.battery < 30 ? "bg-warn" : "bg-ok"}`} style={{ width: `${r.battery}%` }} />
                    </span>
                    <span className="tnum">{r.battery}%</span>
                  </span>
                )}
                {r.node && <span className="font-mono">at {r.node}</span>}
                {info?.vendor && <span className="ml-auto">{info.vendor}</span>}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ---------- QC ----------

export function QcHeader() {
  const { sim } = useSim();
  const cps = sim?.checkpoints ?? {};
  const lot = sim?.erp?.inspectionLots?.find((l) => l.type === "03");
  return (
    <div className="rounded-xl border border-line bg-bg p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs text-muted">In-process sample · LIMS with QM</p>
          <p className="tnum mt-0.5 text-2xl font-semibold tracking-tight">S-24117-012</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {["2a", "2b", "3"].map((c) => (
            <Chip key={c} tone={cpTone(cps[c])} dot>
              {c} {cpLabel(cps[c])}
            </Chip>
          ))}
        </div>
      </div>
      <div className="mt-5">
        <Facts
          items={[
            { k: "Test plan", v: "IPC-07" },
            { k: "Method", v: "ASSAY-12 on HPLC-1" },
            { k: "Inspection lot", v: lot ? `${lot.id} · ${lot.status}` : "–" },
            { k: "Result", v: lot?.result ?? "–" },
          ]}
        />
      </div>
    </div>
  );
}

type Animl = { AnIML?: { ExperimentStepSet?: { name: string; Technique?: string; Result?: { name: string; value: number | string; unit?: string }[] }[] } };
type QResult = { QualityTestResult?: { Value?: number; Unit?: string; Spec?: string; Result?: string; ApprovedBy?: string } };

export function QcOverview() {
  const animl = usePayload<Animl>("S16");
  const res = usePayload<QResult>("S19")?.QualityTestResult;
  const transit = usePayload<Record<string, unknown>>("S09");
  const step = animl?.AnIML?.ExperimentStepSet?.[0];
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card title="Sample">
        <Milestones
          items={[
            { label: "Logged in LIMS", conn: "S02" },
            { label: "Released at 2a", conn: "S04" },
            { label: "Arrived at QC-AL", conn: "S08", note: typeof transit?.["site:transitTemp"] === "string" ? `Transit ${transit["site:transitTemp"]}` : undefined },
            { label: "Accepted at 2b, lab clock starts", conn: "S11" },
          ]}
        />
      </Card>
      <Card title="HPLC run">
        <Milestones
          items={[
            { label: "Lab orchestrator gets the test plan", conn: "S13", note: "SiLA 2" },
            { label: "HPLC-1 starts ASSAY-12", conn: "S14", note: "OPC UA LADS" },
            { label: "Run complete, raw data stored", conn: "S15" },
            { label: "Results to LIMS", conn: "S16", note: "AnIML" },
          ]}
        />
        {step && (
          <ul className="mt-3 divide-y divide-line rounded-lg border border-line text-[13px]">
            {(step.Result ?? []).map((r) => (
              <li key={r.name} className="flex justify-between px-3 py-1.5">
                <span className="text-muted">{r.name}</span>
                <span className="tnum font-medium">
                  {r.value}
                  {r.unit ? ` ${r.unit}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Result">
        <Milestones
          items={[
            { label: "Approved at 3", conn: "S18" },
            { label: "Result into the eBR", conn: "S19" },
            { label: "Inspection lot updated in ERP", conn: "S20" },
            { label: "Status on the backbone", conn: "S21" },
          ]}
        />
        {res && (
          <div className="mt-3 rounded-lg bg-ok-soft px-3 py-2 text-[13px]">
            <p className="tnum font-semibold text-ok">
              Assay {res.Value} {res.Unit} · {res.Result}
            </p>
            <p className="text-xs text-muted">
              Spec {res.Spec} · approved by <span className="font-mono">{res.ApprovedBy}</span>
            </p>
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------- Custody ----------

type Ev = Record<string, unknown> & { bizStep?: string; disposition?: string; eventTime?: string; readPoint?: { id?: string } };

function signer(e?: Ev) {
  const s = e?.["site:signedBy"] ?? e?.["site:approvedBy"];
  return typeof s === "string" ? s : undefined;
}
/** The signature message for each person checkpoint. */
const SIG_CONN: Record<string, string> = { "1a": "C13", "1c": "C30", "2a": "S04", "2b": "S11", "3": "S18", Q1: "A9" };

export function CustodyChain() {
  const { sim, custody, runFired } = useSim();
  const cps = sim?.checkpoints ?? {};
  const byCp = new Map<string, Custody[]>();
  for (const c of custody) byCp.set(c.checkpoint, [...(byCp.get(c.checkpoint) ?? []), c]);
  const extra = ["hold", "Q1"].filter((k) => byCp.has(k));

  return (
    <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {[...CHAIN, ...extra.map((k) => ({ cp: k, title: k === "hold" ? "Lot put on hold" : "Accepted into quarantine", who: k === "hold" ? "QA, in ERP" : "Warehouse operator", system: k === "hold" ? "ERP" : "WMS", automated: k === "hold" }))].map((c) => {
        const evs = byCp.get(c.cp) ?? [];
        const last = evs.at(-1);
        const ev = last?.event as Ev | undefined;
        const st = cps[c.cp] ?? (evs.length ? "done" : "pending");
        const sig = runFired.get(SIG_CONN[c.cp] ?? "");
        const sigUser = (sig?.payload as { user?: string; signedBy?: string } | undefined)?.user ?? (sig?.summary?.match(/by ([\w-]+)/)?.[1]);
        const who = signer(evs.map((x) => x.event as Ev).find((e) => signer(e))) ?? sigUser;
        const tone = c.cp === "hold" ? "alert" : cpTone(st);
        return (
          <li key={c.cp} className={`rounded-xl border bg-bg p-4 ${tone === "warn" ? "border-warn/40" : tone === "alert" ? "border-alert/30" : "border-line"}`}>
            <div className="flex items-start justify-between gap-3">
              <span
                className={`tnum grid size-9 place-items-center rounded-full font-mono text-xs font-semibold ${
                  tone === "ok" ? "bg-ok text-white" : tone === "warn" ? "bg-warn-soft text-warn" : tone === "alert" ? "bg-alert-soft text-alert" : c.automated ? "border border-dashed border-faint text-muted" : "border border-line text-muted"
                }`}
              >
                {c.cp}
              </span>
              <Chip tone={tone}>{c.cp === "hold" ? "hold" : cpLabel(st)}</Chip>
            </div>
            <p className="mt-3 font-semibold">{c.title}</p>
            <p className="text-xs text-muted">
              {c.automated ? "Recorded by" : "Signed by"} {c.who} in {c.system}
            </p>
            <dl className="mt-3 space-y-1 text-[13px]">
              <div className="flex justify-between gap-2">
                <dt className="text-muted">Who</dt>
                <dd className="font-mono text-xs">{who ?? (c.automated && ev ? "automatic" : "–")}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">When</dt>
                <dd className="tnum font-mono text-xs">{last ? fmtT(last.t) : "–"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">EPCIS</dt>
                <dd className="truncate text-xs">{evs.length ? evs.map((x) => (x.event as Ev)?.bizStep).filter(Boolean).join(" → ") : "–"}</dd>
              </div>
            </dl>
          </li>
        );
      })}
    </ol>
  );
}

export function CustodyEvents() {
  const { custody, msgs } = useSim();
  const [open, setOpen] = useState<number | null>(null);
  if (!custody.length) return <Empty>No custody events yet. The first one is published when 1a is signed.</Empty>;
  return (
    <ul className="divide-y divide-line rounded-xl border border-line">
      {[...custody].reverse().map((c) => {
        const e = c.event as Ev | undefined;
        const m = msgs.find((x) => x.to === "Backbone" && Math.abs(x.t - c.t) < 0.01 && x.kind && /Event/.test(x.kind));
        return (
          <li key={c.seq} className="px-4 py-2.5 text-[13px]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="tnum w-10 font-mono text-[11px] text-muted">{fmtT(c.t)}</span>
              <Chip tone={c.checkpoint === "hold" ? "alert" : "transfer"}>{c.checkpoint}</Chip>
              <span className="font-medium">{e?.bizStep ?? "event"}</span>
              <span className="text-muted">{e?.disposition}</span>
              {m && <ConnLink id={m.conn} />}
              <button onClick={() => setOpen(open === c.seq ? null : c.seq)} className="ml-auto text-xs text-muted hover:text-accent">
                {open === c.seq ? "Hide event" : "EPCIS event"}
              </button>
            </div>
            <p className="mt-0.5 truncate pl-[3.25rem] font-mono text-[11px] text-muted">{e?.readPoint?.id}</p>
            {open === c.seq && <pre className="mt-2 max-h-80 overflow-auto rounded-lg bg-surface p-3 font-mono text-[11.5px] leading-relaxed">{JSON.stringify(e, null, 2)}</pre>}
          </li>
        );
      })}
    </ul>
  );
}
