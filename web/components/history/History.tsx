"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Card, Chip, ConnLink, Empty, Facts, PageTitle, Std, type Tone } from "@/components/app/atoms";
import { ObjectTabs, Table } from "@/components/systems/parts";
import { MOVEMENT_TYPES } from "@/lib/erp";
import { PHASE_LABEL, fmtT, humanKind } from "@/lib/sim";

// ---------- Reply shapes (sim/PROTOCOL.md, version 4) ----------

type RunRow = {
  id: number;
  started_at: string;
  mode: string;
  outcome: string | null;
  sim_s: number | null;
  injected: string | null;
  message_count: number;
  erp_movements: string | null;
  custody_events: number;
};
type RunRec = {
  run: { id: number; mode: string; started_at: string; ended_at: string | null; site_start?: string; outcome: string | null; sim_duration: number | null; injected: string | null; message_count: number };
  messages: { seq: number; t: number; site_time?: string; conn: string; step: string; from_layer: string; to_layer: string; kind: string; standard: string; topic?: string; summary: string; payload: unknown }[];
  custody: { seq: number; t: number; checkpoint: string; biz_step: string; disposition: string; read_point: string; signed_by: string | null; seal: string | null }[];
  actions: { t: number; wall_time?: string; cmd: string; checkpoint: string | null; user: string | null; auto: number; detail: string | null }[];
  phases: { t: number; phase: string }[];
  checkpoints: { t: number; checkpoint: string; status: string }[];
  exceptions: { t: number; exception_id?: string; id?: string; title?: string; status?: string }[];
  transportOrders: { t: number; order_id: string; leg: string; carrier: string; status: string; priority: string }[];
  warehouseTasks: { t: number; wt: string; product: string; batch: string; qty: number; uom: string; src_bin: string; dst_bin: string; warehouse?: string; pmr?: string }[];
  equipment: { t: number; equipment_id: string; state: string; node?: string | null; task?: string | null }[];
  telemetry: { t: number; robot_id: string; x: number | null; y: number | null; yaw?: number | null; battery: number | null; state?: string; node?: string | null }[];
  erp: {
    materialDocs: { t: number; doc: string; mvt: string; text: string; conn: string }[];
    stock: { t: number; conn: string | null; material: string; batch: string; qty: number; uom: string; sloc: string; stock_type: string }[];
    status: { t: number; conn: string | null; object_type: string; object_id: string; status: string }[];
  };
};
type LotTrace = {
  batch: string;
  warehouseTasks: { run_id: number; t: number; wt: string; product: string; qty: number; uom: string; src_bin: string; dst_bin: string }[];
  stock: { run_id: number; t: number; conn: string | null; sloc: string; stock_type: string; qty: number; uom: string }[];
  status: { run_id: number; t: number; conn: string | null; status: string }[];
  custody: { run_id: number; t: number; checkpoint: string; biz_step: string; disposition: string; read_point: string; signed_by: string | null }[];
};

// ---------- Helpers ----------

export function outcomeTone(o?: string | null): Tone {
  if (o === "delivered") return "ok";
  if (o === "diverted" || o === "rejected" || o === "blocked") return "alert";
  if (o === "aborted" || o === "interrupted") return "neutral";
  return "accent";
}
const fmtDate = (s?: string | null) => {
  if (!s) return "–";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
};
const shortPoint = (urn?: string) => (urn ? (urn.split(":").pop() ?? urn).replace(/^\d+\./, "") : "–");
const stockTone = (t: string): Tone => (t === "in transfer" ? "transfer" : t === "blocked" ? "alert" : t === "consumed" ? "neutral" : "ok");
const CMD_LABEL: Record<string, string> = {
  start: "released the order",
  sign: "signed",
  accept: "accepted",
  approve: "approved",
  reject: "rejected",
  inject: "threw a curveball",
  resolve: "reset the airlock",
  auto: "switched auto-sign",
  speed: "changed speed",
  reset: "reset the run",
  refused: "was refused at",
};

// Actions sent from the cockpit with no signed-in user.
const CMD_NOUSER: Record<string, string> = {
  start: "Order released",
  inject: "Curveball thrown",
  resolve: "Airlock reset",
  auto: "Auto-sign switched",
  speed: "Speed changed",
  reset: "Run reset",
};

// ---------- Page ----------

export function History() {
  const params = useSearchParams();
  const id = Number(params.get("run"));
  return id > 0 ? <RunDetail id={id} /> : <RunList />;
}

function RunList() {
  const { connected, request, sim } = useSim();
  const router = useRouter();
  const [runs, setRuns] = useState<RunRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const runId = sim?.history?.runId;
  const recording = sim?.history?.recording;

  const load = useCallback(() => {
    request<{ runs: RunRow[] }>({ cmd: "history", limit: 100 }, "history")
      .then((r) => {
        setRuns(r.runs ?? []);
        setErr(null);
      })
      .catch((e: Error) => setErr(e.message));
  }, [request]);

  useEffect(() => {
    if (connected) load();
  }, [connected, load, runId, recording]);

  return (
    <>
      <PageTitle
        eyebrow="Recorded in SQLite by the simulation server"
        title="History"
        aside={
          connected && (
            <button onClick={load} className="rounded-lg border border-line px-3 py-1.5 text-[13px] font-medium hover:bg-surface">
              Refresh
            </button>
          )
        }
      >
        Every run is recorded as it happens, with its messages, signatures, postings and robot tracks. Open a run, or trace one batch across all of them.
      </PageTitle>
      <LotTraceBox />
      <div className="mt-6">
        {!connected ? (
          <Empty>History lives in the simulation server. Start it from the cockpit to browse recorded runs.</Empty>
        ) : err ? (
          <Empty>{err}</Empty>
        ) : !runs ? (
          <p className="text-sm text-muted">Loading runs…</p>
        ) : runs.length === 0 ? (
          <Empty>No runs recorded yet. Release the order in the cockpit to record the first one.</Empty>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-surface text-xs text-muted">
                <tr>
                  {["Run", "Started", "Mode", "Outcome", "Sim time", "Messages", "ERP movements", "Custody"].map((h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {runs.map((r) => {
                  const live = recording && r.id === runId;
                  return (
                    <tr key={r.id} onClick={() => router.push(`/history?run=${r.id}`)} className="tnum cursor-pointer hover:bg-surface/70">
                      <td className="px-3 py-2">
                        <Link href={`/history?run=${r.id}`} className="font-mono font-semibold text-accent">
                          #{r.id}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">{fmtDate(r.started_at)}</td>
                      <td className="px-3 py-2">{r.mode}</td>
                      <td className="px-3 py-2">
                        <span className="flex flex-wrap gap-1">
                          <Chip tone={live ? "alert" : outcomeTone(r.outcome)} dot>
                            {live ? "recording" : (r.outcome ?? "open")}
                          </Chip>
                          {r.injected && <Chip tone="warn">{r.injected}</Chip>}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">{r.sim_s != null ? fmtT(r.sim_s) : "–"}</td>
                      <td className="px-3 py-2">{r.message_count}</td>
                      <td className="px-3 py-2 font-mono text-xs">{r.erp_movements || "–"}</td>
                      <td className="px-3 py-2">{r.custody_events}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

// ---------- Lot trace ----------

function LotTraceBox() {
  const { connected, request } = useSim();
  const [batch, setBatch] = useState("L2402-11");
  const [res, setRes] = useState<LotTrace | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!batch.trim()) return;
    setBusy(true);
    request<LotTrace>({ cmd: "lot_trace", batch: batch.trim() }, "lot_trace")
      .then((r) => {
        setRes(r);
        setErr(null);
      })
      .catch((e: Error) => setErr(e.message))
      .finally(() => setBusy(false));
  };

  const runLink = (n: number) => (
    <Link href={`/history?run=${n}`} className="font-mono text-accent hover:underline">
      #{n}
    </Link>
  );

  return (
    <Card
      title="Trace a batch"
      aside={
        res && (
          <button onClick={() => setRes(null)} className="hover:text-ink">
            Clear
          </button>
        )
      }
    >
      <form onSubmit={submit} className="flex flex-wrap gap-2">
        <input
          value={batch}
          onChange={(e) => setBatch(e.target.value)}
          placeholder="L2402-11"
          aria-label="Batch"
          className="min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm outline-none focus:border-accent sm:max-w-xs"
        />
        <button disabled={!connected || busy} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent/90 disabled:opacity-50">
          {busy ? "Tracing…" : "Trace"}
        </button>
        <span className="self-center text-xs text-muted">Try L2410-05 or L2402-11.</span>
      </form>
      {err && <p className="mt-3 text-sm text-alert">{err}</p>}
      {res && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-medium text-muted">Stock ledger, all runs</p>
            <Table
              head={["Run", "Time", "SLoc", "Type", "Qty", "By"]}
              technical={[5]}
              empty="No stock records for this batch."
              rows={res.stock.map((s) => [
                runLink(s.run_id),
                <span key="t" className="font-mono text-xs">{fmtT(s.t)}</span>,
                <span key="l" className="font-mono">{s.sloc}</span>,
                <Chip key="k" tone={stockTone(s.stock_type)}>{s.stock_type}</Chip>,
                `${s.qty} ${s.uom}`,
                <ConnLink key="c" id={s.conn ?? undefined} />,
              ])}
            />
          </div>
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-xs font-medium text-muted">Custody events</p>
              <Table
                head={["Run", "Time", "Checkpoint", "Event", "Signed by", "Where"]}
                empty="No custody events for this batch."
                rows={res.custody.map((c) => [
                  runLink(c.run_id),
                  <span key="t" className="font-mono text-xs">{fmtT(c.t)}</span>,
                  <Chip key="c" tone="transfer">{c.checkpoint}</Chip>,
                  c.biz_step,
                  <span key="s" className="font-mono text-xs">{c.signed_by ?? "automatic"}</span>,
                  <span key="w" className="font-mono text-xs">{shortPoint(c.read_point)}</span>,
                ])}
              />
            </div>
            <div className="grid gap-4 2xl:grid-cols-2">
              <div>
                <p className="mb-2 text-xs font-medium text-muted">Warehouse tasks</p>
                <Table
                  head={["Run", "Task", "From → to"]}
                  rows={res.warehouseTasks.map((w) => [runLink(w.run_id), <span key="w" className="whitespace-nowrap font-mono">{w.wt}</span>, <span key="b" className="whitespace-nowrap font-mono text-xs">{w.src_bin} → {w.dst_bin}</span>])}
                />
              </div>
              <div>
                <p className="mb-2 text-xs font-medium text-muted">Batch status</p>
                <Table
                  head={["Run", "Time", "Status"]}
                  rows={res.status.map((s) => [runLink(s.run_id), <span key="t" className="font-mono text-xs">{fmtT(s.t)}</span>, <Chip key="s" tone={s.status === "unrestricted" ? "ok" : "alert"}>{s.status}</Chip>])}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

// ---------- Run detail ----------

function RunDetail({ id }: { id: number }) {
  const { connected, request, sim } = useSim();
  const [rec, setRec] = useState<RunRec | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const live = sim?.history?.recording && sim.history.runId === id;
  const phase = sim?.phase;

  useEffect(() => {
    if (!connected) return;
    let on = true;
    request<RunRec>({ cmd: "history_run", id }, "history_run")
      .then((r) => {
        if (!on) return;
        setRec(r);
        setErr(null);
      })
      .catch((e: Error) => on && setErr(e.message));
    return () => {
      on = false;
    };
    // Reload a live run when its phase moves on.
  }, [connected, request, id, live ? phase : null]); // eslint-disable-line react-hooks/exhaustive-deps

  const back = (
    <Link href="/history" className="text-[13px] font-medium text-accent hover:underline">
      ← All runs
    </Link>
  );
  if (!connected) return <>{back}<div className="mt-4"><Empty>History lives in the simulation server. Start it to open run #{id}.</Empty></div></>;
  if (err) return <>{back}<div className="mt-4"><Empty>{err}</Empty></div></>;
  if (!rec) return <>{back}<p className="mt-4 text-sm text-muted">Loading run #{id}…</p></>;

  const r = rec.run;
  return (
    <>
      <div className="mb-3">{back}</div>
      <div className="rounded-xl border border-line bg-bg p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs text-muted">Recorded run of process order 24-117</p>
            <p className="tnum mt-0.5 text-2xl font-semibold tracking-tight">Run #{r.id}</p>
          </div>
          <span className="flex flex-wrap gap-1.5">
            <Chip tone={live ? "alert" : outcomeTone(r.outcome)} dot>
              {live ? "recording" : (r.outcome ?? "open")}
            </Chip>
            {r.injected && <Chip tone="warn">exception {r.injected}</Chip>}
          </span>
        </div>
        <div className="mt-5">
          <Facts
            items={[
              { k: "Started", v: fmtDate(r.started_at) },
              { k: "Mode", v: r.mode },
              { k: "Sim time", v: r.sim_duration != null ? fmtT(r.sim_duration) : "–" },
              { k: "Messages", v: String(rec.messages.length) },
            ]}
          />
        </div>
      </div>
      <div className="mt-6">
        <ObjectTabs
          tabs={[
            { id: "timeline", label: "Timeline", count: rec.actions.length + rec.phases.length, node: <Timeline rec={rec} /> },
            { id: "custody", label: "Custody", count: rec.custody.length, node: <RunCustody rec={rec} /> },
            { id: "warehouse", label: "Warehouse", node: <RunWarehouse rec={rec} /> },
            { id: "erp", label: "ERP", count: rec.erp.materialDocs.length, node: <RunErp rec={rec} /> },
            { id: "messages", label: "Messages", count: rec.messages.length, node: <RunMessages rec={rec} /> },
            { id: "robots", label: "Robots", node: <RunRobots rec={rec} /> },
          ]}
        />
      </div>
    </>
  );
}

function Timeline({ rec }: { rec: RunRec }) {
  type Row = { t: number; kind: "action" | "phase" | "exception"; node: React.ReactNode; tone: Tone };
  const rows: Row[] = [
    ...rec.actions.map((a) => ({
      t: a.t,
      kind: "action" as const,
      tone: (a.cmd === "reject" || a.cmd === "inject" || a.cmd === "refused" ? "alert" : a.auto ? "neutral" : "warn") as Tone,
      node: (
        <span>
          {a.user ? <b className="font-mono text-xs font-semibold">{a.user} </b> : null}
          {a.user ? (CMD_LABEL[a.cmd] ?? a.cmd) : (CMD_NOUSER[a.cmd] ?? CMD_LABEL[a.cmd] ?? a.cmd)}
          {a.checkpoint && <b className="font-semibold"> {a.checkpoint}</b>}
          {a.auto ? <span className="ml-1.5 text-xs text-muted">(auto-signed)</span> : null}
          {a.detail && <span className="block text-xs text-muted">{detailText(a.detail)}</span>}
        </span>
      ),
    })),
    ...rec.phases.map((p) => ({
      t: p.t,
      kind: "phase" as const,
      tone: "accent" as Tone,
      node: <span className="text-muted">Phase · {PHASE_LABEL[p.phase] ?? p.phase}</span>,
    })),
    ...rec.exceptions.map((e) => ({
      t: e.t,
      kind: "exception" as const,
      tone: "alert" as Tone,
      node: (
        <span>
          Exception {e.exception_id ?? e.id} · {e.title} <span className="text-muted">({e.status})</span>
        </span>
      ),
    })),
  ].sort((a, b) => a.t - b.t || (a.kind === "action" ? -1 : 1));

  const DOT: Record<Tone, string> = { neutral: "bg-faint", accent: "bg-accent", ok: "bg-ok", warn: "bg-warn", alert: "bg-alert", transfer: "bg-transfer" };
  return (
    <ol className="rounded-xl border border-line">
      {rows.map((r, i) => (
        <li key={i} className={`grid grid-cols-[3.25rem_0.75rem_minmax(0,1fr)] items-start gap-x-3 px-4 py-2 text-[13px] ${r.kind === "action" ? "bg-surface/50" : ""} ${i ? "border-t border-line" : ""}`}>
          <span className="tnum font-mono text-[11px] text-muted">{fmtT(r.t)}</span>
          <span className={`mt-1.5 size-2 rounded-full ${DOT[r.tone]}`} />
          {r.node}
        </li>
      ))}
    </ol>
  );
}

function detailText(d: string) {
  try {
    const o = JSON.parse(d) as Record<string, unknown>;
    return Object.values(o).map(String).join(", ");
  } catch {
    return d;
  }
}

function RunCustody({ rec }: { rec: RunRec }) {
  return (
    <Table
      head={["Time", "Checkpoint", "Event", "Disposition", "Signed by", "Seal", "Read point"]}
      empty="No custody events in this run."
      rows={rec.custody.map((c) => [
        <span key="t" className="font-mono text-xs">{fmtT(c.t)}</span>,
        <Chip key="c" tone={c.checkpoint === "hold" ? "alert" : "transfer"}>{c.checkpoint}</Chip>,
        c.biz_step,
        <span key="d" className="text-muted">{c.disposition}</span>,
        <span key="s" className="font-mono text-xs">{c.signed_by ?? "automatic"}</span>,
        <span key="e" className="font-mono text-xs">{c.seal ?? "–"}</span>,
        <span key="r" className="font-mono text-xs" title={c.read_point}>{shortPoint(c.read_point)}</span>,
      ])}
    />
  );
}

function RunWarehouse({ rec }: { rec: RunRec }) {
  const orders = useMemo(() => {
    const m = new Map<string, RunRec["transportOrders"]>();
    for (const o of rec.transportOrders) m.set(o.order_id, [...(m.get(o.order_id) ?? []), o]);
    return [...m.entries()];
  }, [rec]);
  const tone = (s: string): Tone => (s === "IN_TRANSIT" ? "transfer" : s === "DELIVERED" || s === "CLOSED" ? "ok" : s === "DIVERTED" ? "alert" : s === "RELEASED" ? "accent" : "neutral");
  return (
    <div className="space-y-5">
      <Card title="Warehouse tasks">
        <Table
          head={["Time", "Task", "Product", "Batch", "Qty", "From", "To"]}
          empty="No warehouse tasks in this run."
          rows={rec.warehouseTasks.map((w) => [
            <span key="t" className="font-mono text-xs">{fmtT(w.t)}</span>,
            <span key="w" className="font-mono">{w.wt}</span>,
            <span key="p" className="font-mono">{w.product}</span>,
            <span key="b" className="font-mono">{w.batch}</span>,
            `${w.qty} ${w.uom}`,
            <span key="s" className="font-mono text-xs">{w.src_bin}</span>,
            <span key="d" className="font-mono text-xs">{w.dst_bin}</span>,
          ])}
        />
      </Card>
      <Card title="Transport orders, status history" pad={false}>
        <ul className="divide-y divide-line">
          {orders.map(([id, hist]) => (
            <li key={id} className="px-4 py-3 text-[13px]">
              <p className="flex flex-wrap items-center gap-2">
                <b className="font-mono font-semibold">{id}</b>
                <span className="text-muted">{hist[0]?.leg}</span>
                <span className="font-mono text-xs text-muted">{hist[0]?.carrier}</span>
                <Chip tone={hist[0]?.priority === "P1" ? "warn" : "neutral"}>{hist[0]?.priority}</Chip>
              </p>
              <ol className="mt-2 flex flex-wrap items-center gap-1">
                {hist.map((h, i) => (
                  <li key={i} className="flex items-center gap-1">
                    <Chip tone={tone(h.status)}>
                      {h.status.toLowerCase().replace("_", " ")} <span className="tnum font-mono opacity-70">{fmtT(h.t)}</span>
                    </Chip>
                    {i < hist.length - 1 && <span className="text-faint">→</span>}
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function RunErp({ rec }: { rec: RunRec }) {
  const status = useMemo(() => {
    const m = new Map<string, RunRec["erp"]["status"]>();
    for (const s of rec.erp.status) {
      const k = `${s.object_type} ${s.object_id}`;
      m.set(k, [...(m.get(k) ?? []), s]);
    }
    return [...m.entries()];
  }, [rec]);
  return (
    <div className="space-y-5">
      <Card title="Material documents">
        <Table
          head={["Time", "Material doc", "Mvt", "Meaning", "Text", "By"]}
          technical={[5]}
          empty="No material documents in this run."
          rows={rec.erp.materialDocs.map((d) => [
            <span key="t" className="font-mono text-xs">{fmtT(d.t)}</span>,
            <span key="d" className="font-mono">{d.doc}</span>,
            <span key="m" className="rounded bg-ink px-1.5 py-0.5 font-mono text-[11px] text-white">{d.mvt}</span>,
            <span key="x" className="text-muted">{MOVEMENT_TYPES[d.mvt] ?? ""}</span>,
            d.text,
            <ConnLink key="c" id={d.conn} />,
          ])}
        />
      </Card>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Card title="Stock ledger">
          <Table
            head={["Time", "Batch", "Qty", "SLoc", "Stock type", "By"]}
            technical={[5]}
            rows={rec.erp.stock.map((s) => [
              <span key="t" className="font-mono text-xs">{fmtT(s.t)}</span>,
              <span key="b" className="font-mono">{s.batch}</span>,
              `${s.qty} ${s.uom}`,
              <span key="l" className="font-mono">{s.sloc}</span>,
              <Chip key="k" tone={stockTone(s.stock_type)}>{s.stock_type}</Chip>,
              <ConnLink key="c" id={s.conn ?? undefined} />,
            ])}
          />
        </Card>
        <Card title="Status history" pad={false}>
          <ul className="divide-y divide-line">
            {status.map(([k, hist]) => (
              <li key={k} className="px-4 py-2.5 text-[13px]">
                <p className="font-medium">{k.replace(/([a-z])([A-Z])/g, "$1 $2")}</p>
                <ol className="mt-1.5 flex flex-wrap items-center gap-1">
                  {hist.map((h, i) => (
                    <li key={i} className="flex items-center gap-1">
                      <span className="tnum rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[11px]" title={`at ${fmtT(h.t)}${h.conn ? ` by ${h.conn}` : ""}`}>
                        {h.status}
                        {h.conn && <span className="ml-1 text-muted">{h.conn}</span>}
                      </span>
                      {i < hist.length - 1 && <span className="text-faint">→</span>}
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function RunMessages({ rec }: { rec: RunRec }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <ul className="divide-y divide-line rounded-xl border border-line">
      {rec.messages.map((m) => (
        <li key={m.seq} className="px-4 py-2 text-[13px]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="tnum w-10 font-mono text-[11px] text-muted">{fmtT(m.t)}</span>
            <ConnLink id={m.conn} always />
            <span className="font-medium">
              {m.from_layer} → {m.to_layer}
            </span>
            <span>{humanKind(m.kind)}</span>
            <Std s={m.standard} />
            <button onClick={() => setOpen(open === m.seq ? null : m.seq)} className="ml-auto text-xs text-muted hover:text-accent">
              {open === m.seq ? "Hide payload" : "Payload"}
            </button>
          </div>
          <p className="mt-0.5 text-muted sm:pl-[3.25rem]">{m.summary}</p>
          {open === m.seq && (
            <pre className="mt-2 max-h-96 overflow-auto rounded-lg bg-surface p-3 font-mono text-[11.5px] leading-relaxed">{JSON.stringify(m.payload, null, 2)}</pre>
          )}
        </li>
      ))}
    </ul>
  );
}

// ---------- Robots: tracks over the floor plan ----------

// Floor plan in metres, from sim/scene.py and sim/warehouse.py: warehouse -11 < x < 9, airlock 9–12, Grade D x > 12.
const X0 = -11;
const X1 = 23;
const Y0 = -4;
const Y1 = 3.5;
const S = 40; // px per metre
const sx = (x: number) => (x - X0) * S;
const sy = (y: number) => (Y1 - y) * S;
const POINTS: Record<string, [number, number]> = {
  "CH-L": [-2.1, -2.3],
  "WH-P1": [-2.1, 2.95],
  "WH-SAMP": [-5.2, 2.45],
  "CH-W": [1.0, -1.6],
  KDX: [1.62, 1.92],
  "AL-OUT": [8.42, 0],
  Q1: [5.6, -3.15],
  "AL-IN": [12.95, 0],
  L2: [17.2, 1.55],
  "QC-AL": [20.9, -0.25],
  "CH-D": [17.6, -2.6],
};
const LANES: [number, number, number, number][] = [
  [1.0, -1.6, 1.0, -0.4], [1.0, -0.4, 1.62, 0.3], [1.62, 0.3, 1.62, 1.92], [1.62, 0.5, 2.6, 0], [2.6, 0, 8.42, 0], [3.5, 0, 3.2, -1.5],
  [3.2, -1.5, 3.4, -3.15], [3.4, -3.15, 5.6, -3.15], [12.95, 0, 17.6, 0], [17.6, 0, 17.6, -2.6], [14.9, 0, 14.9, 1.55], [14.9, 1.55, 18.6, 1.55],
  [18.6, 1.1, 18.6, 1.85], [18.6, 1.1, 20.9, 0.3], [20.9, 0.3, 20.9, -0.25], [20.9, 0.2, 17.6, -0.9],
  [-2.1, -2.3, -2.1, 2.95], [-2.1, 2.45, -5.2, 2.45],
];
const COLORS: Record<string, string> = { "YUMI-MOMA-1": "#2563eb", "STERIMOVE-1": "#7c3aed", "LD90-1": "#0d9488" };

function RunRobots({ rec }: { rec: RunRec }) {
  const tracks = useMemo(() => {
    const m = new Map<string, RunRec["telemetry"]>();
    for (const p of rec.telemetry) if (p.x != null && p.y != null) m.set(p.robot_id, [...(m.get(p.robot_id) ?? []), p]);
    return [...m.entries()];
  }, [rec]);
  const W = (X1 - X0) * S;
  const H = (Y1 - Y0) * S;

  return (
    <div className="space-y-5">
      <Card title="Robot tracks" aside={<span>a point every 0.2 s of sim time while a robot moves</span>}>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Robot tracks over the floor plan">
          <rect x={sx(X0)} y={0} width={sx(9) - sx(X0)} height={H} fill="var(--wh)" />
          <rect x={sx(9)} y={0} width={sx(12) - sx(9)} height={H} fill="var(--surface-2)" />
          <rect x={sx(12)} y={0} width={sx(X1) - sx(12)} height={H} fill="var(--mfg)" />
          <text x={sx(-10.7)} y={16} fontSize={12} fill="var(--muted)">Warehouse (CNC) with storage hall, Kardex, quarantine</text>
          <text x={sx(9.2)} y={16} fontSize={12} fill="var(--muted)">Airlock MAL-2</text>
          <text x={sx(12.3)} y={16} fontSize={12} fill="var(--muted)">Grade D with Line 2 and QC lab</text>
          {LANES.map(([a, b, c, d], i) => (
            <line key={i} x1={sx(a)} y1={sy(b)} x2={sx(c)} y2={sy(d)} stroke="var(--line)" strokeWidth={6} strokeLinecap="round" />
          ))}
          {Object.entries(POINTS).map(([k, [x, y]]) => (
            <g key={k}>
              <circle cx={sx(x)} cy={sy(y)} r={4} fill="var(--bg)" stroke="var(--faint)" strokeWidth={1.5} />
              <text x={sx(x) + 7} y={sy(y) - 6} fontSize={11} fill="var(--muted)" fontFamily="var(--font-geist-mono)">
                {k}
              </text>
            </g>
          ))}
          {tracks.map(([id, pts]) => {
            const c = COLORS[id] ?? "#0f172a";
            const end = pts[pts.length - 1];
            return (
              <g key={id}>
                <polyline points={pts.map((p) => `${sx(p.x!)},${sy(p.y!)}`).join(" ")} fill="none" stroke={c} strokeWidth={2.5} strokeOpacity={0.85} strokeLinejoin="round" />
                <circle cx={sx(pts[0].x!)} cy={sy(pts[0].y!)} r={5} fill="var(--bg)" stroke={c} strokeWidth={2} />
                <circle cx={sx(end.x!)} cy={sy(end.y!)} r={6} fill={c} />
                <text x={sx(end.x!) + 9} y={sy(end.y!) + 16} fontSize={12} fontWeight={600} fill={c}>
                  {end.battery != null ? `${end.battery}%` : ""}
                </text>
              </g>
            );
          })}
        </svg>
        <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
          {tracks.map(([id, pts]) => {
            let d = 0;
            for (let i = 1; i < pts.length; i++) d += Math.hypot(pts[i].x! - pts[i - 1].x!, pts[i].y! - pts[i - 1].y!);
            const b0 = pts[0].battery;
            const b1 = pts[pts.length - 1].battery;
            return (
              <li key={id} className="flex items-center gap-2">
                <span className="h-1 w-5 rounded-full" style={{ background: COLORS[id] ?? "#0f172a" }} />
                <span className="font-mono text-xs">{id}</span>
                <span className="tnum text-muted">
                  {d.toFixed(1)} m
                  <span className="ml-3">
                    Battery {b0}% → {b1}%
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      </Card>
      <Card title="Equipment events">
        <Table
          head={["Time", "Equipment", "State", "Where", "Task"]}
          rows={rec.equipment.map((e) => [
            <span key="t" className="font-mono text-xs">{fmtT(e.t)}</span>,
            <span key="i" className="font-mono text-xs">{e.equipment_id}</span>,
            <Chip key="s" tone={/IDLE|STORED|CHARGING|COMPLETE|CLOSED/.test(e.state) ? "neutral" : /FAULT/.test(e.state) ? "alert" : "accent"}>
              {e.state.toLowerCase().replace("_", " ")}
            </Chip>,
            <span key="n" className="font-mono text-xs">{e.node ?? ""}</span>,
            <span key="k" className="text-muted">{e.task ?? ""}</span>,
          ])}
        />
      </Card>
    </div>
  );
}
