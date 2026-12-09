"use client";

import { useSim } from "@/components/sim/SimProvider";
import { Card, Chip, ConnLink, ObjectHeader, SpecBar, StatusSteps, type Tone } from "@/components/app/atoms";
import { Tile } from "@/components/site/parts";
import { StepMark, Table } from "@/components/systems/parts";
import { ERP_INTERFACES, MOVEMENT_TYPES } from "@/lib/erp";
import { BOM, LOTS, MATERIAL_BY_ID, lotDate } from "@/lib/site";
import { fmtT, type Erp } from "@/lib/sim";

/** Kit 2 of 3: the two dispensed lots this use case moves. */
const KIT = BOM.kits.find((k) => k.kit === "2 of 3") ?? BOM.kits[0];
const KIT_LOTS = KIT.lines.filter((l) => l.lot);
const LOT_BY_ID = new Map(LOTS.map((l) => [l.lot, l]));

/** Inspection plan IPC-07, characteristic ASSAY. */
const ASSAY = { lo: 98.0, hi: 102.0, unit: "%" };

/** ERP before the simulation runs: the state the sim starts from (sim/layers/erp.py). */
const IDLE: Erp = {
  processOrder: { id: "24-117", type: "PI01", status: "CRTD", resource: "LINE-2", reservation: "" },
  pmr: null,
  inspectionLots: [
    { id: "010000003301", type: "01", status: "UD", result: "Incoming L2410-05, accepted" },
    { id: "010000003305", type: "01", status: "UD", result: "Incoming L2402-11, accepted" },
  ],
  batches: KIT_LOTS.map((l) => ({ material: l.material, batch: l.lot!, status: "unrestricted" })),
  stock: KIT_LOTS.map((l) => ({ material: l.material, batch: l.lot!, qty: l.qty, uom: l.uom, sloc: "1000", type: "unrestricted" })),
  materialDocs: [],
};

function useErp(): Erp {
  const { sim, connected } = useSim();
  return (connected && sim?.erp) || IDLE;
}

const SHORT: Record<string, string> = { "M-20817": "Octreotide acetate" };
const matName = (id: string) => SHORT[id] ?? MATERIAL_BY_ID.get(id)?.name ?? id;
const qty = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 3, minimumFractionDigits: n < 1 ? 2 : 0 });

function useException() {
  const { runFired } = useSim();
  const keys = [...runFired.keys()];
  return { a: keys.some((k) => /^A\d/.test(k)), b: keys.some((k) => /^B\d/.test(k)) };
}

/** What ERP records for 24-117 during the run, in order. Each row is proven by its connection. */
const FLOW: { conn: string; doc: string; ref: string; at?: string }[] = [
  { conn: "C01", doc: "Order released", ref: "Lot 030000004711" },
  { conn: "C02b", doc: "Material request to EWM", ref: "PMR 24117" },
  { conn: "C02", doc: "Order scheduled in MES", ref: "LINE-2" },
  { conn: "C03", doc: `Kit ${KIT.kit} called off`, ref: "PMR 24117" },
  { conn: "C15", doc: "Transfer posted, 313", ref: "In transfer", at: "1a" },
  { conn: "C33", doc: "Transfer posted, 315", ref: "SLoc 1100", at: "1c" },
  { conn: "C34", doc: "Staging confirmed", ref: "PCNF" },
  { conn: "S20", doc: "Inspection result", ref: "ASSAY" },
  { conn: "S22", doc: "Goods issue, 261", ref: "Consumed" },
];

// ---------- Stock stages ----------

type StageId = "wh" | "transfer" | "line" | "consumed";
const STAGES: { id: StageId; title: string; sloc: string; tone: Tone }[] = [
  { id: "wh", title: "Warehouse", sloc: "SLoc 1000", tone: "neutral" },
  { id: "transfer", title: "In transfer", sloc: "313 → 315", tone: "transfer" },
  { id: "line", title: "Line 2", sloc: "SLoc 1100", tone: "accent" },
  { id: "consumed", title: "Consumed", sloc: "Order 24-117", tone: "ok" },
];
type StockLine = NonNullable<Erp["stock"]>[number];
function stageOf(s: StockLine): StageId {
  if (s.type === "consumed") return "consumed";
  if (s.type === "in transfer") return "transfer";
  if (s.sloc === "1100") return "line";
  return "wh";
}
const TEXT: Record<Tone, string> = { neutral: "text-ink", transfer: "text-transfer", accent: "text-accent", ok: "text-ok", warn: "text-warn", alert: "text-alert" };

function parseAssay(result?: string | null) {
  const m = result?.match(/ASSAY\s+(\d+(?:\.\d+)?)/i);
  return m ? Number(m[1]) : null;
}

// ---------- Header, exception, KPIs ----------

export function ErpHeader() {
  const erp = useErp();
  const { runFired } = useSim();
  const { a } = useException();
  const po = erp.processOrder;
  const done = FLOW.filter((f) => runFired.has(f.conn)).length;
  const next = FLOW.find((f) => !runFired.has(f.conn));
  return (
    <ObjectHeader
      eyebrow="Process order"
      title={po?.id ?? "24-117"}
      status={
        <>
          <StatusSteps steps={["CRTD", "REL", "PCNF"]} current={po?.status} />
          {po?.status === "REL" && <ConnLink id="C01" />}
          {po?.status === "PCNF" && <ConnLink id="C34" />}
        </>
      }
      facts={[
        { k: "Product", v: `Octreotide 200 µg/mL, ${BOM.batchL} L` },
        { k: "Line", v: po?.resource || "LINE-2" },
        ...(erp.pmr ? [{ k: "Material request", v: `PMR ${erp.pmr.id}` }] : []),
        { k: `Kit ${KIT.kit}`, v: erp.pmr?.status?.replace(/^Kit 2 of 3[:,]?\s*/i, "") || "Not called off" },
      ]}
      progress={{
        done,
        total: FLOW.length,
        label: "ERP records",
        tone: a ? "alert" : done === FLOW.length ? "ok" : "accent",
        note: a ? <span className="text-alert">Stopped by QA hold</span> : next ? <>Next · {next.doc}</> : "Complete",
      }}
    />
  );
}

export function ErpException() {
  const { a, b } = useException();
  if (!a && !b) return null;
  return (
    <p className={`rounded-xl border px-4 py-2.5 text-[13px] ${a ? "border-alert/30 bg-alert-soft/60" : "border-warn/30 bg-warn-soft/60"}`}>
      {a ? (
        <>
          <b className="font-semibold text-alert">QA hold on L2402-11.</b> Kit diverted to Q1; 344 posts after the Q1 signature.
        </>
      ) : (
        <>
          <b className="font-semibold text-warn">Airlock fault.</b> No posting; stock stays in transfer.
        </>
      )}
    </p>
  );
}

export function ErpKpis() {
  const erp = useErp();
  const stock = erp.stock ?? [];
  const docs = erp.materialDocs ?? [];
  const lot03 = erp.inspectionLots?.find((l) => l.type === "03");
  const held = (erp.batches ?? []).filter((b) => b.status !== "unrestricted");
  const blocked = stock.some((s) => s.type === "blocked");
  const stage = STAGES[Math.max(0, ...stock.map((s) => STAGES.findIndex((st) => st.id === stageOf(s))))];
  const total = stock.reduce((n, s) => n + s.qty, 0);
  const assay = parseAssay(lot03?.result);
  const pass = assay != null && assay >= ASSAY.lo && assay <= ASSAY.hi;

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-3">
      <Tile label={`Kit ${KIT.kit}`} value={blocked ? "Blocked" : stage.title} tone={blocked ? "alert" : stage.tone} hint={`${qty(total)} kg in ${blocked ? "Q1" : stage.sloc}`} />
      {docs.length > 0 && <Tile label="Material documents" value={docs.length} hint={`Movements ${docs.map((d) => d.mvt).join(", ")}`} />}
      {assay != null && (
        <Tile label="Assay" value={`${assay.toFixed(1)} %`} tone={pass ? "ok" : "alert"} hint={`Spec ${ASSAY.lo.toFixed(1)}–${ASSAY.hi.toFixed(1)} %`} />
      )}
      <Tile label="Batches" value={held.length ? `${held.length} on hold` : "Released"} tone={held.length ? "alert" : "ok"} hint={(held.length ? held.map((b) => b.batch) : KIT_LOTS.map((l) => l.lot)).join(", ")} />
    </div>
  );
}

// ---------- Overview ----------

export function ErpOverview() {
  const erp = useErp();
  // The in-process inspection lot exists once the order is released; before that there is no result to show.
  const lot03 = erp.inspectionLots?.some((l) => l.type === "03");
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <Card title="Document flow" pad={false}>
        <DocumentFlow />
      </Card>
      <div className="space-y-4">
        <Card title={`Kit ${KIT.kit} stock`} pad={false}>
          <KitStock />
        </Card>
        {lot03 && (
          <Card title="In-process result">
            <AssayResult />
          </Card>
        )}
      </div>
    </div>
  );
}

type FlowRow = { key: string; done: boolean; next: boolean; alert: boolean; doc: string; ref: string; at: string; t?: number; conn: string };

function DocumentFlow() {
  const { runFired } = useSim();
  const erp = useErp();
  const { a } = useException();
  const docs = erp.materialDocs ?? [];
  const docFor = (mvt: string) => docs.find((d) => d.mvt === mvt)?.id;
  const lot03 = erp.inspectionLots?.find((l) => l.type === "03");
  const assay = parseAssay(lot03?.result);
  const nextAt = a ? -1 : FLOW.findIndex((f) => !runFired.has(f.conn));
  const all: FlowRow[] = FLOW.map((f, i) => {
    const m = runFired.get(f.conn);
    const mvt = f.doc.match(/\b(313|315|261)\b/)?.[1];
    // A reference only once the record exists: a document number for a record not yet made means nothing.
    const ref = m ? (mvt && docFor(mvt)) || (f.conn === "S20" && assay != null ? `ASSAY ${assay.toFixed(1)} %` : f.ref) : "";
    return { key: f.conn, done: !!m, next: i === nextAt, alert: false, doc: f.doc, ref, at: f.at ?? "", t: m?.t, conn: f.conn };
  });
  // After a QA hold the rest of the normal flow will not happen, so only what was recorded stays.
  const rows = a ? all.filter((r) => r.done) : all;
  if (a) {
    const hold = runFired.get("A1");
    const q1 = runFired.get("A9");
    rows.push({ key: "A1", done: !!hold, next: false, alert: true, doc: "Batch L2402-11 restricted", ref: "QA hold", at: "", t: hold?.t, conn: "A1" });
    rows.push({ key: "A9", done: !!q1, next: false, alert: true, doc: "Accepted into quarantine", ref: "Q1", at: "Q1", t: q1?.t, conn: "A9" });
    for (const d of docs.filter((x) => x.mvt === "314" || x.mvt === "344"))
      rows.push({ key: d.id, done: true, next: false, alert: true, doc: `Transfer posted, ${d.mvt}`, ref: d.id, at: "", t: d.t, conn: d.conn ?? "A11" });
  }
  return (
    <Table
      bare
      head={["", "Record", "Reference", "Handover", "Time"]}
      fold={nextAt < 0 ? undefined : nextAt + 1}
      rowClass={(i) => (rows[i].next ? "bg-accent-soft/50" : rows[i].alert ? "bg-alert-soft/30" : "")}
      rows={rows.map((r) => [
        <StepMark key="m" done={r.done} next={r.next} alert={r.alert} />,
        <span key="d" className={r.done || r.next ? "font-medium" : "text-muted"}>
          {r.doc}
        </span>,
        <span key="r" className="font-mono text-xs">
          {r.ref}
        </span>,
        <span key="a" className="font-mono text-xs text-muted">
          {r.at}
        </span>,
        <span key="t" className="flex items-center justify-end gap-1.5 font-mono text-xs text-muted">
          {r.done ? fmtT(r.t) : r.next ? <span className="font-sans font-medium text-accent">Next</span> : ""}
          {r.done && <ConnLink id={r.conn} />}
        </span>,
      ])}
    />
  );
}

function KitStock() {
  const erp = useErp();
  const stock = erp.stock ?? [];
  return (
    <ul className="divide-y divide-line">
      {STAGES.filter((st) => stock.some((s) => stageOf(s) === st.id)).map((st) => {
        const lots = stock.filter((s) => stageOf(s) === st.id);
        const here = lots.length > 0;
        const blocked = lots.some((l) => l.type === "blocked");
        return (
          <li key={st.id} className={`flex items-start justify-between gap-3 px-4 py-2.5 text-[13px] ${here ? "" : "text-muted"}`}>
            <span className="min-w-0">
              <span className={here ? `font-semibold ${blocked ? "text-alert" : TEXT[st.tone]}` : ""}>{st.title}</span>
              <span className="ml-2 text-xs text-muted">{st.sloc}</span>
            </span>
            <span className="tnum text-right text-xs">
              {here
                ? lots.map((l) => (
                    <span key={l.batch} className="block whitespace-nowrap">
                      <span className="font-mono">{l.batch}</span>
                      <span className="ml-2">
                        {qty(l.qty)} {l.uom}
                      </span>
                      {l.type === "blocked" && <span className="ml-1 font-medium text-alert">blocked</span>}
                    </span>
                  ))
                : "–"}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function AssayResult() {
  const erp = useErp();
  const lot03 = erp.inspectionLots?.find((l) => l.type === "03");
  return (
    <>
      <SpecBar value={parseAssay(lot03?.result)} lo={ASSAY.lo} hi={ASSAY.hi} unit={ASSAY.unit} label="Assay, plan IPC-07" />
      <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted">
        <span>
          Lot <span className="font-mono">{lot03?.id ?? "030000004711"}</span>
        </span>
        {lot03?.status && <span>Status {lot03.status}</span>}
      </p>
    </>
  );
}

// ---------- Tabs ----------

export function ErpDocuments() {
  const erp = useErp();
  const docs = erp.materialDocs ?? [];
  return (
    <Table
      head={["Material document", "Movement", "Description", "Posted", ""]}
      empty="No material documents yet."
      technical={[4]}
      rows={docs.map((d) => [
        <span key="i" className="font-mono font-medium">{d.id}</span>,
        <span key="m" className="font-mono">{d.mvt}</span>,
        MOVEMENT_TYPES[d.mvt] ?? d.text ?? "",
        <span key="t" className="font-mono text-xs text-muted">{fmtT(d.t)}</span>,
        <ConnLink key="c" id={d.conn} />,
      ])}
    />
  );
}

function stockTone(type: string): Tone {
  if (type === "in transfer") return "transfer";
  if (type === "blocked") return "alert";
  if (type === "consumed") return "neutral";
  return "ok";
}

export function ErpStock() {
  const erp = useErp();
  return (
    <Table
      head={["Batch", "Material", "Quantity", "Storage location", "Stock type"]}
      rows={(erp.stock ?? []).map((s) => [
        <span key="b" className="font-mono font-medium">{s.batch}</span>,
        <span key="m">
          {matName(s.material)} <span className="font-mono text-xs text-muted">{s.material}</span>
        </span>,
        `${qty(s.qty)} ${s.uom ?? ""}`,
        <span key="s" className="font-mono">{s.sloc === "transfer→1100" ? "1000 → 1100" : s.sloc === "24-117" ? "–" : s.sloc}</span>,
        <Chip key="t" tone={stockTone(s.type)}>
          {s.type}
        </Chip>,
      ])}
    />
  );
}

export function ErpQuality() {
  const erp = useErp();
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Inspection lots" pad={false}>
        <Table
          bare
          head={["Lot", "Type", "Status", "Result"]}
          rows={(erp.inspectionLots ?? []).map((l) => [
            <span key="i" className="font-mono">{l.id}</span>,
            l.type === "03" ? "In-process" : l.type === "01" ? "Goods receipt" : (l.type ?? ""),
            <span key="s" className="font-mono">{l.status}</span>,
            <span key="r" className={l.result ? "" : "text-faint"}>{l.result?.replace(/^Incoming \S+[:,]? /, "") ?? "–"}</span>,
          ])}
        />
      </Card>
      <Card title="Batches" pad={false}>
        <Table
          bare
          head={["Batch", "Material", "Status", "Retest or expiry"]}
          rows={(erp.batches ?? []).map((b) => {
            const d = LOT_BY_ID.get(b.batch);
            const date = d ? lotDate(d) : null;
            return [
              <span key="b" className="font-mono font-medium">{b.batch}</span>,
              matName(b.material),
              <Chip key="s" tone={b.status === "unrestricted" ? "ok" : "alert"}>
                {b.status === "unrestricted" ? "Unrestricted" : "QA hold"}
              </Chip>,
              date ? (
                <span key="d" className={`tnum ${date.days <= 30 ? "font-medium text-warn" : ""}`}>
                  {date.date} <span className="text-xs text-muted">({date.days} d)</span>
                </span>
              ) : (
                "–"
              ),
            ];
          })}
        />
      </Card>
    </div>
  );
}

export function ErpInterfaces() {
  const { runFired } = useSim();
  return (
    <Table
      head={["Connection", "Route", "Content", "SAP mechanism", "ISA-95", "Fired"]}
      rows={ERP_INTERFACES.map((i) => {
        const cs = i.conn.split(/[ ,]+/).filter(Boolean);
        const fired = cs.every((x) => runFired.has(x));
        return [
          <span key="c" className="inline-flex gap-1">
            {cs.map((x) => (
              <ConnLink key={x} id={x} always />
            ))}
          </span>,
          <span key="r" className="whitespace-nowrap">{i.route}</span>,
          i.content,
          <span key="s" className="text-muted">{i.sap}</span>,
          <span key="i" className="text-muted">{i.isa}</span>,
          <span key="f" className={fired ? "text-ok" : "text-faint"}>{fired ? "Yes" : "–"}</span>,
        ];
      })}
    />
  );
}
