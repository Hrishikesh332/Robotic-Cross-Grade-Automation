"use client";

import { useSim } from "@/components/sim/SimProvider";
import { Card, Chip, ConnLink, Facts, StatusSteps } from "@/components/app/atoms";
import { Table } from "@/components/systems/parts";
import { ERP_INTERFACES, MOVEMENT_TYPES } from "@/lib/erp";
import { fmtT, type Erp } from "@/lib/sim";

const IDLE: Erp = {
  processOrder: { id: "24-117", type: "PI01", status: "CRTD", resource: "LINE-2", reservation: "" },
  pmr: null,
  inspectionLots: [],
  batches: [
    { material: "M-10458", batch: "L2410-05", status: "unrestricted" },
    { material: "M-20817", batch: "L2402-11", status: "unrestricted" },
  ],
  stock: [
    { material: "M-10458", batch: "L2410-05", qty: 0.1, uom: "kg", sloc: "1000", type: "unrestricted" },
    { material: "M-20817", batch: "L2402-11", qty: 0.15, uom: "kg", sloc: "1000", type: "unrestricted" },
  ],
  materialDocs: [],
};

function useErp(): Erp {
  const { sim, connected } = useSim();
  return (connected && sim?.erp) || IDLE;
}

/** Who created a record: the connection that last changed it. */
const STATUS_CONN: Record<string, string> = { REL: "C01", PCNF: "C34" };

export function ErpHeader() {
  const erp = useErp();
  const po = erp.processOrder;
  return (
    <div className="rounded-xl border border-line bg-bg p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs text-muted">Process order · {po?.type ?? "PI01"}</p>
          <p className="tnum mt-0.5 text-2xl font-semibold tracking-tight">{po?.id ?? "24-117"}</p>
        </div>
        <div className="flex items-center gap-2">
          <StatusSteps steps={["CRTD", "REL", "PCNF"]} current={po?.status} />
          {po?.status && STATUS_CONN[po.status] && <ConnLink id={STATUS_CONN[po.status]} />}
        </div>
      </div>
      <div className="mt-5">
        <Facts
          items={[
            { k: "Resource", v: po?.resource || "LINE-2" },
            { k: "Reservation", v: po?.reservation || "–" },
            {
              k: "Material request (EWM)",
              v: erp.pmr ? (
                <span className="flex items-center gap-1.5">
                  PMR {erp.pmr.id} <ConnLink id="C02b" />
                </span>
              ) : (
                "–"
              ),
            },
            { k: "Kit status", v: erp.pmr?.status ?? "Not called off" },
          ]}
        />
      </div>
    </div>
  );
}

export function ErpDocuments() {
  const erp = useErp();
  const docs = erp.materialDocs ?? [];
  return (
    <Table
      head={["Material doc", "Mvt", "Meaning", "Text", "Sim time", "Created by"]}
      technical={[5]}
      empty="No material documents yet. 313 posts at 1a, 315 at 1c, 261 at consumption; 314 and 344 in exception A."
      rows={docs.map((d) => [
        <span key="i" className="font-mono">{d.id}</span>,
        <span key="m" className="rounded bg-ink px-1.5 py-0.5 font-mono text-[11px] text-white">{d.mvt}</span>,
        <span key="x" className="text-muted">{MOVEMENT_TYPES[d.mvt] ?? ""}</span>,
        d.text ?? "",
        <span key="t" className="font-mono text-xs text-muted">{fmtT(d.t)}</span>,
        <ConnLink key="c" id={d.conn} />,
      ])}
    />
  );
}

function stockTone(type: string) {
  if (type === "in transfer") return "transfer" as const;
  if (type === "blocked") return "alert" as const;
  if (type === "consumed") return "neutral" as const;
  return "ok" as const;
}

export function ErpStock() {
  const erp = useErp();
  const stock = erp.stock ?? [];
  return (
    <div className="space-y-3">
      <Table
        head={["Material", "Batch", "Quantity", "Storage location", "Stock type"]}
        rows={stock.map((s) => [
          <span key="m" className="font-mono">{s.material}</span>,
          <span key="b" className="font-mono">{s.batch}</span>,
          `${s.qty} ${s.uom ?? ""}`,
          <span key="s" className={`font-mono ${s.type === "in transfer" ? "font-semibold text-transfer" : ""}`}>{s.sloc}</span>,
          <Chip key="t" tone={stockTone(s.type)} dot>
            {s.type}
          </Chip>,
        ])}
      />
      <p className="text-xs text-muted">
        <Chip tone="transfer" dot>
          in transfer
        </Chip>{" "}
        means the stock left SLoc 1000 at 1a (313) and is not yet placed in 1100 at 1c (315). Custody is with the carrier.
      </p>
    </div>
  );
}

export function ErpQuality() {
  const erp = useErp();
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
      <Card title="Inspection lots (QM)" pad={false}>
        <div className="p-3">
          <Table
            head={["Lot", "Type", "Status", "Result"]}
            empty="Inspection lot 030000004711 is created when the order is released (C01)."
            rows={(erp.inspectionLots ?? []).map((l) => [
              <span key="i" className="font-mono">{l.id}</span>,
              <span key="ty" className="whitespace-nowrap">{l.type === "03" ? "03 in-process" : l.type === "01" ? "01 incoming" : (l.type ?? "")}</span>,
              <span key="s" className="flex items-center gap-1.5 whitespace-nowrap">
                <StatusSteps steps={["REL", "RREC", "UD"]} current={l.status} />
              </span>,
              <span key="r" className="flex flex-wrap items-center gap-1.5">
                {l.result ?? <span className="text-faint">No result yet</span>}
                {l.type === "03" && l.status !== "REL" && <ConnLink id="S20" />}
              </span>,
            ])}
          />
        </div>
      </Card>
      <Card title="Batch status" pad={false}>
        <ul className="divide-y divide-line">
          {(erp.batches ?? []).map((b) => {
            const bad = b.status !== "unrestricted";
            return (
              <li key={b.batch} className={`flex items-center justify-between gap-3 px-4 py-2.5 text-[13px] ${bad ? "bg-alert-soft/60" : ""}`}>
                <span>
                  <b className="font-mono font-semibold">{b.batch}</b> <span className="font-mono text-muted">{b.material}</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <Chip tone={bad ? "alert" : "ok"} dot>
                    {bad ? `${b.status}: QA hold` : b.status}
                  </Chip>
                  {bad && <ConnLink id="A1" />}
                </span>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}

export function ErpInterfaces() {
  const { runFired } = useSim();
  return (
    <Table
      head={["", "Connection", "Route", "Content", "SAP mechanism (example)", "ISA-95 / B2MML"]}
      rows={ERP_INTERFACES.map((i) => {
        const ids = i.conn.split(/[ ,]+/).filter(Boolean);
        const fired = ids.every((x) => runFired.has(x));
        return [
        <span key="f" title={fired ? "Fired in this run" : "Not fired yet"} className={`mt-1 inline-block size-2 rounded-full ${fired ? "bg-ok" : "bg-surface-2 ring-1 ring-line"}`} />,
        <span key="c" className="inline-flex gap-1">{ids.map((x) => <ConnLink key={x} id={x} always />)}</span>,
        <span key="r" className="whitespace-nowrap">{i.route}</span>,
        i.content,
        <span key="s" className="text-muted">{i.sap}</span>,
        <span key="i" className="text-muted">{i.isa}</span>,
        ];
      })}
    />
  );
}
