"use client";

import { useMemo } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Card, Chip, ConnLink, ObjectHeader, SpecBar, StatusSteps } from "@/components/app/atoms";
import { HandoverCard, signerOf, useHandoverShown } from "@/components/systems/Handover";
import { StepMark, Table, usePayload } from "@/components/systems/parts";
import { LOTS, MATERIAL_BY_ID, fmtQty } from "@/lib/site";
import { fmtT, type StockRow } from "@/lib/sim";
import { LAB_USE, LOCATION_BY_ID, STATUS_TONE, label, subtree } from "@/lib/warehouse";

/** Inspection plan IPC-07, characteristic ASSAY: the in-process specification. */
const SPEC = { lo: 98.0, hi: 102.0, unit: "%" };

type Animl = { AnIML?: { ExperimentStepSet?: { name: string; Technique?: string; Result?: { name: string; value: number | string; unit?: string }[] }[] } };
type QResult = { QualityTestResult?: { Value?: number; Unit?: string; Spec?: string; Result?: string; ApprovedBy?: string } };

/** The sample's path from the sampling step to the result in ERP, each step proven by its connection. */
const SAMPLE_PATH: { conn: string; label: string; who: string; at?: string }[] = [
  { conn: "S01", label: "Sampling step opens", who: "MES" },
  { conn: "S02", label: "Sample logged", who: "LIMS" },
  { conn: "S04", label: "Released, box sealed", who: "Line operator", at: "2a" },
  { conn: "S08", label: "Arrives at QC airlock", who: "Sterimove" },
  { conn: "S11", label: "Accepted by the lab", who: "QC coordinator", at: "2b" },
  { conn: "S14", label: "HPLC run started", who: "HPLC-1" },
  { conn: "S15", label: "HPLC run complete", who: "HPLC-1" },
  { conn: "S16", label: "Results in LIMS", who: "Lab" },
  { conn: "S18", label: "Result approved", who: "QC reviewer", at: "3" },
  { conn: "S19", label: "Result in the batch record", who: "MES" },
  { conn: "S20", label: "Inspection lot updated", who: "ERP" },
];

function useTurnaround() {
  const { sim, runFired } = useSim();
  const start = runFired.get("S04");
  const end = runFired.get("S18");
  if (!start) return { text: "–", running: false };
  if (end) return { text: fmtT(end.t - start.t), running: false };
  return { text: fmtT((sim?.t ?? start.t) - start.t), running: true };
}

function useAssay() {
  const animl = usePayload<Animl>("S16");
  const res = usePayload<QResult>("S19")?.QualityTestResult;
  const step = animl?.AnIML?.ExperimentStepSet?.[0];
  const value = typeof res?.Value === "number" ? res.Value : Number(step?.Result?.find((r) => /assay/i.test(r.name))?.value) || null;
  return { value, pass: value != null && value >= SPEC.lo && value <= SPEC.hi, res, step };
}

export function QcHeader() {
  const { sim, runFired } = useSim();
  const cps = sim?.checkpoints ?? {};
  const lot = sim?.erp?.inspectionLots?.find((l) => l.type === "03");
  const { value, pass } = useAssay();
  const done = SAMPLE_PATH.filter((s) => runFired.has(s.conn)).length;
  const next = SAMPLE_PATH.find((s) => !runFired.has(s.conn));
  const tat = useTurnaround();
  const signed = (c: string) => cps[c] === "done" || cps[c] === "signed";
  const current = ["3", "2b", "2a"].find(signed);
  return (
    <ObjectHeader
      eyebrow="In-process sample"
      title="S-24117-012"
      status={<StatusSteps steps={["2a", "2b", "3"]} current={current} />}
      facts={[
        { k: "Test", v: "ASSAY-12 on HPLC-1" },
        { k: "Inspection lot", v: lot?.id ?? "030000004711" },
        // Turnaround and assay appear once the sample exists and has a result.
        ...(tat.text !== "–" ? [{ k: tat.running ? "Time so far" : "Turnaround", v: <span className={tat.running ? "text-accent" : ""}>{tat.text}</span> }] : []),
        ...(value != null ? [{ k: "Assay", v: <span className={pass ? "text-ok" : "text-alert"}>{value.toFixed(1)} %</span> }] : []),
      ]}
      progress={{
        done,
        total: SAMPLE_PATH.length,
        label: "Sample to result",
        tone: done === SAMPLE_PATH.length ? "ok" : "accent",
        note: next ? <>Next · {next.label}</> : "Complete",
      }}
    />
  );
}

export function QcOverview() {
  const { runFired } = useSim();
  const { value, pass, res, step } = useAssay();
  const approve = runFired.get("S18");
  const accept = useHandoverShown("2b");
  const result = useHandoverShown("3");
  // The left column holds the result and the two lab handovers; before the sample exists it stays out of the way.
  const side = value != null || accept || result;

  return (
    <div className={`grid gap-4 ${side ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]" : ""}`}>
      {side && (
      <div className="space-y-4">
        {value != null && (
        <Card title="Assay" aside={value != null ? <Chip tone={pass ? "ok" : "alert"}>{pass ? "In spec" : "Out of spec"}</Chip> : undefined}>
          <p className="tnum text-3xl font-semibold tracking-tight">
            {value != null ? value.toFixed(1) : "–"}
            <span className="ml-1 text-base font-medium text-muted">%</span>
          </p>
          <div className="mt-3">
            <SpecBar value={value} lo={SPEC.lo} hi={SPEC.hi} unit={SPEC.unit} label="IPC-07" />
          </div>
          {approve && (
            <p className="mt-2 text-xs text-muted">
              Approved by <span className="font-medium text-ink">{res?.ApprovedBy ?? signerOf(approve.payload, approve.summary)}</span> at{" "}
              <span className="tnum font-mono">{fmtT(approve.t)}</span>
            </p>
          )}
          {!!step?.Result?.length && (
            <dl className="mt-4 divide-y divide-line border-t border-line text-[13px]">
              {step.Result.map((r) => (
                <div key={r.name} className="flex justify-between gap-3 py-1.5">
                  <dt className="text-muted">{r.name}</dt>
                  <dd className="tnum font-medium">
                    {r.value}
                    {r.unit ? ` ${r.unit}` : ""}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </Card>
        )}
        <HandoverCard cp="2b" />
        <HandoverCard cp="3" />
      </div>
      )}
      <Card title="Sample to result" pad={false}>
        <SamplePath />
      </Card>
    </div>
  );
}

function SamplePath() {
  const { runFired } = useSim();
  const fired = SAMPLE_PATH.map((s) => runFired.get(s.conn));
  const nextAt = fired.findIndex((m) => !m);
  return (
    <Table
      bare
      head={["", "Step", "By", "Handover", "Time"]}
      fold={nextAt < 0 ? undefined : nextAt + 1}
      rowClass={(i) => (i === nextAt ? "bg-accent-soft/50" : "")}
      rows={SAMPLE_PATH.map((s, i) => {
        const m = fired[i];
        return [
          <StepMark key="m" done={!!m} next={i === nextAt} />,
          <span key="l" className={m || i === nextAt ? "font-medium" : "text-muted"}>
            {s.label}
          </span>,
          <span key="w" className="text-muted">{s.who}</span>,
          <span key="a" className="font-mono text-xs text-muted">{s.at ?? ""}</span>,
          <span key="t" className="flex items-center justify-end gap-1.5 font-mono text-xs text-muted">
            {m ? fmtT(m.t) : i === nextAt ? <span className="font-sans font-medium text-accent">Next</span> : ""}
            {m && <ConnLink id={s.conn} />}
          </span>,
        ];
      })}
    />
  );
}

const STORE = new Set(subtree("QC-ST"));

/** The QC lab store (storage location 1200): working stock at the point of use, and what ASSAY-12 takes
 * from it for this sample. Each line is issued from the lot that expires first (WMS gate `issue`). */
export function QcStore() {
  const { sim } = useSim();
  const stock: StockRow[] = useMemo(
    () =>
      (sim?.stock ??
        LOTS.map((l) => ({ location: l.location, lot: l.lot, material: l.material, qty: l.qty, uom: MATERIAL_BY_ID.get(l.material)?.uom, status: l.status }))
      ).filter((r) => STORE.has(r.location)),
    [sim?.stock],
  );
  const issued = (sim?.warehouse?.movements ?? []).filter((m) => m.kind === "CONSUME" && m.from_loc && STORE.has(m.from_loc));
  const lines = LAB_USE.flatMap((u) => u.lines.map((ln) => ({ ...ln, step: u.step })));
  const order = [...STORE];
  const rows = [...stock].sort((a, b) => order.indexOf(a.location) - order.indexOf(b.location) || a.lot.localeCompare(b.lot));
  const mat = (id: string) => MATERIAL_BY_ID.get(id)?.name ?? id;

  return (
    <div className="grid gap-4">
      <Card
        title="Used for this sample"
        aside={<Chip tone={issued.length ? "ok" : "neutral"}>{issued.length ? `${issued.length} of ${lines.length} issued` : "Planned"}</Chip>}
        pad={false}
      >
        <Table
          bare
          head={["Step", "Material", "Quantity", "What for", "Issued from"]}
          rows={lines.map((ln) => {
            const m = issued.find((x) => x.material === ln.material);
            return [
              <span key="s" className="font-mono text-xs">{ln.step}</span>,
              <span key="m" className="block max-w-64 truncate">{mat(ln.material)}</span>,
              <span key="q" className="tnum whitespace-nowrap">{fmtQty(ln.qty)} {ln.uom}</span>,
              <span key="u" className="text-muted">{ln.use}</span>,
              m ? (
                <span key="i" className="whitespace-nowrap font-mono text-xs">
                  {m.lot} <span className="text-muted">{m.from_loc} · {fmtT(m.t)}</span>
                </span>
              ) : (
                <span key="i" className="text-muted">–</span>
              ),
            ];
          })}
        />
      </Card>
      <Card title="QC lab store" aside={<span className="text-xs text-muted">Storage location 1200, refilled from the warehouse</span>} pad={false}>
        <Table
          bare
          head={["Location", "Lot", "Material", "Quantity", "Status"]}
          rows={rows.map((r, i) => [
            i === 0 || rows[i - 1].location !== r.location ? (
              <span key="l" className="block min-w-40">
                <span className="font-mono text-xs">{r.location}</span>
                <span className="block text-xs text-muted">{LOCATION_BY_ID.get(r.location)?.name}</span>
              </span>
            ) : (
              ""
            ),
            <span key="lot" className="font-mono text-xs">{r.lot}</span>,
            <span key="m" className="block max-w-72 truncate">{mat(r.material)}</span>,
            <span key="q" className="tnum whitespace-nowrap">{fmtQty(r.qty)} {r.uom ?? ""}</span>,
            <Chip key="st" tone={STATUS_TONE[r.status] ?? "neutral"}>{label(r.status)}</Chip>,
          ])}
        />
      </Card>
    </div>
  );
}
