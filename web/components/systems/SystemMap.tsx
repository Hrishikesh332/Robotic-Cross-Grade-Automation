"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Chip, ConnLink, StatusSteps, Std } from "@/components/app/atoms";
import { useTechnical } from "@/components/app/details";
import { Icon } from "@/components/app/Icon";
import { StepMark, SystemConnections } from "@/components/systems/parts";
import { CONN_STEPS, CONNECTIONS, RUNS, type Conn } from "@/lib/connections";
import { EQUIPMENT, planDue, stockRows } from "@/lib/site";
import { STEPS_BAR, deviceOf, fmtT, humanKind, type Msg } from "@/lib/sim";

// ---------- Layout ----------
//
// Rows are ISA-95 levels, top to bottom. Columns line up the systems that talk
// most, so most links drop straight down. The order of the columns came from a
// search for the fewest crossings, weighted by how many messages each link carries.

const VW = 1000;
const VH = 462;
const X0 = 104; // left edge of column 0; the level names sit left of it
const COL = 148; // column pitch
const W = 132; // node width
const H = 50; // node height
const ROW = { L4: 28, L3: 128, L2: 294, L1: 394 } as const;
type Row = keyof typeof ROW;
const BUS = { x: X0, y: 226, w: 5 * COL + W, h: 24 };

type MapNode = {
  id: string;
  layer: string;
  label: string;
  sub: string;
  row: Row;
  /** Column, 0 to 5. Halves sit between two columns. */
  c: number;
  /** Width in columns, for ERP that spans the systems under it. */
  span?: number;
  device?: string;
  links?: [href: string, label: string][];
  /** In the data model, but the simulation sends it no messages yet. */
  modelOnly?: boolean;
  /** Where its link to the backbone leaves it, when straight down would hit a node. */
  busX?: number;
  about: string;
};

const NODES_RAW: MapNode[] = [
  // Level 4, business
  { id: "ERP", layer: "ERP", label: "ERP", sub: "SAP S/4HANA", row: "L4", c: 0.5, span: 2, busX: X0 + 1.5 * COL - (COL - W) / 2, links: [["/erp", "ERP"], ["/materials", "Materials"]], about: "Plans the order, owns the material master, stock value and batch status, keeps the official postings." },
  { id: "Identity", layer: "Identity", label: "Identity", sub: "users and training", row: "L4", c: 2.5, modelOnly: true, links: [["/admin", "Admin"]], about: "People, roles and training. The custody app lets someone sign a checkpoint only if their role and training allow it." },
  { id: "QMS", layer: "QMS", label: "QMS", sub: "deviations, CAPA", row: "L4", c: 4, about: "Receives a deviation draft from the site orchestrator when an exception needs one." },
  { id: "EAM", layer: "EAM", label: "Maintenance", sub: "EAM / CMMS", row: "L4", c: 5, modelOnly: true, links: [["/maintenance", "Maintenance"]], about: "Equipment, maintenance and calibration plans, and maintenance orders. Publishes the equipment gate that MES checks before each step, and asks WMS for spare parts." },
  // Level 3, operations
  { id: "WMS", layer: "WMS", label: "WMS", sub: "SAP EWM", row: "L3", c: 0.5, links: [["/warehouse", "Warehouse"], ["/materials", "Materials"]], about: "Allocates lots by FEFO, assigns each kit line to a carrier, creates warehouse tasks, records 1a, raises transport orders." },
  { id: "MES", layer: "MES", label: "MES", sub: "eBR, Line 2", row: "L3", c: 1.5, links: [["/mes", "MES"], ["/process", "Process"]], about: "Runs the order on Line 2 from the master recipe and keeps the batch record. Checks the equipment gate, records each robot leg and handover as a phase, accepts the kit at 1c, releases the sample at 2a and asks the supervisor to sign BR." },
  { id: "Custody", layer: "People", label: "Custody app", sub: "people sign here", row: "L3", c: 2.5, links: [["/custody", "Custody"]], about: "The handheld app the warehouse operator, line operator, production supervisor, QC coordinator and reviewer, and flow controller sign on. Each signature lands in the system that owns the checkpoint." },
  { id: "LIMS", layer: "LIMS", label: "LIMS", sub: "with QM", row: "L3", c: 3.5, links: [["/qc", "QC"]], about: "Logs the sample, plans the test, records 2b and the approved result at 3." },
  // Level 2, control
  { id: "WCS", layer: "WCS", label: "WCS", sub: "Kardex Power Pick", row: "L2", c: 0, links: [["/warehouse", "Warehouse"]], about: "Drives the Kardex lift and tray for EWM." },
  { id: "LINE-2", layer: "Robots", label: "Line 2", sub: "vessel, filter, filler", row: "L2", c: 1, links: [["/mes", "MES"], ["/maintenance", "Maintenance"]], about: "Vessel VSL-L2, filter FIT-L2 and FILLER-L2. MES sends them ISA-95 job orders over OPC UA, and the filler reports PackML states and counts." },
  { id: "Fleet", layer: "Fleet", label: "Fleet manager", sub: "VDA 5050", row: "L2", c: 2, links: [["/warehouse", "Warehouse"]], about: "One queue for three vendors. Sends VDA 5050 orders to the MoMa, the LD-90 and the Sterimove, within each robot's payload limits." },
  { id: "Building", layer: "Building", label: "Airlock PLC", sub: "OPC UA", row: "L2", c: 3, links: [["/process", "Airlock recipe"]], about: "Door interlock, transfer table and the spray, wipe and unpack recipe MAL2-MAT-01. Records 1b." },
  { id: "Orchestrator", layer: "Orchestrator", label: "Site orchestrator", sub: "timers, holds, gates", row: "L2", c: 4, about: "Watches acceptance timers, lot holds, equipment gates and exceptions, and reroutes when needed. A fault opens a maintenance order." },
  { id: "Lab", layer: "Lab", label: "Lab orchestrator", sub: "SiLA 2", row: "L2", c: 5, links: [["/qc", "QC"]], about: "Turns the LIMS test plan into instrument runs." },
  // Level 1 and 0, devices
  { id: "KARDEX-1", layer: "Robots", device: "KARDEX-1", label: "Kardex VLM", sub: "KARDEX-1", row: "L1", c: 0, links: [["/warehouse", "Warehouse"], ["/maintenance", "Maintenance"]], about: "Kardex Remstar vertical lift module. Presents tray 14." },
  { id: "LD90-1", layer: "Robots", device: "LD90-1", label: "LD-90", sub: "Omron", row: "L1", c: 1, links: [["/warehouse", "Warehouse"], ["/maintenance", "Maintenance"]], about: "Omron warehouse AMR with a roller top. Restocks the dispensing booth with totes of released stock, in the same fleet queue as the MoMa and the Sterimove." },
  { id: "YUMI-MOMA-1", layer: "Robots", device: "YUMI-MOMA-1", label: "YuMi MoMa", sub: "ABB", row: "L1", c: 2, links: [["/warehouse", "Warehouse"], ["/maintenance", "Maintenance"]], about: "ABB YuMi IRB 14000 on a mobile base. Picks KC-40 containers up to 0.45 kg onto the cart and tows it." },
  { id: "STERIMOVE-1", layer: "Robots", device: "STERIMOVE-1", label: "Sterimove", sub: "Stäubli", row: "L1", c: 3, links: [["/warehouse", "Warehouse"], ["/maintenance", "Maintenance"]], about: "Stäubli cleanroom AMR. Carries the clean cart and the sample box." },
  { id: "MAL-2", layer: "Building", device: "MAL-2", label: "Airlock MAL-2", sub: "doors and cycle", row: "L1", c: 4, links: [["/process", "Airlock recipe"], ["/maintenance", "Maintenance"]], about: "Automated airlock between the warehouse and Grade D." },
  { id: "HPLC-1", layer: "Robots", device: "HPLC-1", label: "HPLC-1", sub: "OPC UA LADS", row: "L1", c: 5, links: [["/qc", "QC"], ["/maintenance", "Maintenance"]], about: "At-line HPLC in the QC lab. Runs method ASSAY-12." },
];

type Placed = MapNode & { x: number; y: number; w: number; h: number };
const NODES: Placed[] = NODES_RAW.map((n) => ({ ...n, x: X0 + n.c * COL, y: ROW[n.row], w: (n.span ?? 1) * COL - (COL - W), h: H }));
const BY_ID = new Map(NODES.map((n) => [n.id, n]));

const LEVELS: { row: Row | "bus"; word: string; level: string }[] = [
  { row: "L4", word: "Business", level: "Level 4" },
  { row: "L3", word: "Operations", level: "Level 3" },
  { row: "bus", word: "Shared", level: "all areas" },
  { row: "L2", word: "Control", level: "Level 2" },
  { row: "L1", word: "Devices", level: "Level 1 and 0" },
];
const levelY = (r: Row | "bus") => (r === "bus" ? BUS.y + BUS.h / 2 : ROW[r] + H / 2);
/** Lines between the bands, halfway between rows. */
const BANDS = [(ROW.L4 + H + ROW.L3) / 2, (ROW.L3 + H + BUS.y) / 2, (BUS.y + BUS.h + ROW.L2) / 2, (ROW.L2 + H + ROW.L1) / 2];

/** Line 2 process equipment shares one node on the map. */
const LINE2 = new Set(["VSL-L2", "FIT-L2", "FILLER-L2"]);

/** The map node a message endpoint lands on. */
function nodeFor(layer: string, m: { summary?: string }): string {
  if (layer === "Robots") {
    const d = deviceOf(m as Msg);
    if (d && LINE2.has(d)) return "LINE-2";
    return d && BY_ID.has(d) ? d : "YUMI-MOMA-1";
  }
  if (layer === "People") return "Custody";
  return layer;
}

// ---------- Geometry ----------

type Pt = { x: number; y: number };
type Rect = { x: number; y: number; w: number; h: number };
type Geo = { p: Pt; c1: Pt; c2: Pt; q: Pt; bus: boolean };

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const cubic = (p: Pt, c1: Pt, c2: Pt, q: Pt, bus = false): Geo => ({ p, c1, c2, q, bus });
const rev = (g: Geo): Geo => ({ p: g.q, c1: g.c2, c2: g.c1, q: g.p, bus: g.bus });
const pathD = (g: Geo) => `M${g.p.x},${g.p.y} C${g.c1.x},${g.c1.y} ${g.c2.x},${g.c2.y} ${g.q.x},${g.q.y}`;
function at(g: Geo, t: number): Pt {
  const u = 1 - t;
  const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return { x: k[0] * g.p.x + k[1] * g.c1.x + k[2] * g.c2.x + k[3] * g.q.x, y: k[0] * g.p.y + k[1] * g.c1.y + k[2] * g.c2.y + k[3] * g.q.y };
}

/** Where a vertical link leaves a node: straight down when the other node is below it, else leaning toward it. */
function anchorX(n: Placed, o: Placed) {
  const cx = n.x + n.w / 2;
  const ox = o.x + o.w / 2;
  if (n.w > W) return clamp(ox, n.x + 16, n.x + n.w - 16);
  const near = clamp(cx, o.x + 16, o.x + o.w - 16);
  return clamp(cx + (near - cx) * 0.35, n.x + 14, n.x + n.w - 14);
}

const GEO = new Map<string, Geo>();
/** The path from a to b. Same-row links arc over the top; links to the backbone are short stubs. */
function geo(a: string, b: string): Geo {
  const key = `${a}>${b}`;
  const hit = GEO.get(key);
  if (hit) return hit;
  let g: Geo;
  if (a === "Backbone" || b === "Backbone") {
    const n = BY_ID.get(a === "Backbone" ? b : a)!;
    const x = n.busX ?? n.x + n.w / 2;
    const above = n.y < BUS.y;
    const p = { x, y: above ? n.y + n.h : n.y };
    const q = { x, y: above ? BUS.y : BUS.y + BUS.h };
    const s = cubic(p, p, q, q, true);
    g = a === "Backbone" ? rev(s) : s;
  } else {
    const A = BY_ID.get(a)!;
    const B = BY_ID.get(b)!;
    if (A.y === B.y) {
      const [L, R] = A.x < B.x ? [A, B] : [B, A];
      const over = NODES.some((n) => n.y === A.y && n.x > L.x && n.x < R.x);
      const p = { x: L.x + L.w - 26, y: L.y };
      const q = { x: R.x + 26, y: R.y };
      const k = ((over ? 36 : 22) * 4) / 3;
      const s = cubic(p, { x: p.x, y: p.y - k }, { x: q.x, y: q.y - k }, q);
      g = L === A ? s : rev(s);
    } else {
      const [U, D] = A.y < B.y ? [A, B] : [B, A];
      const p = { x: anchorX(U, D), y: U.y + U.h };
      const q = { x: anchorX(D, U), y: D.y };
      const my = (p.y + q.y) / 2;
      const s = cubic(p, { x: p.x, y: my }, { x: q.x, y: my }, q);
      g = U === A ? s : rev(s);
    }
  }
  GEO.set(key, g);
  return g;
}

/** Direct links that pass over the backbone get a gap in it, so they read as crossing, not joining. */
const crossesBus = (g: Geo) => !g.bus && Math.min(g.p.y, g.q.y) < BUS.y && Math.max(g.p.y, g.q.y) > BUS.y + BUS.h;

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const OBSTACLES: Rect[] = [...NODES.map((n) => ({ x: n.x - 3, y: n.y - 3, w: n.w + 6, h: n.h + 6 })), { x: BUS.x, y: BUS.y - 2, w: BUS.w, h: BUS.h + 4 }];
/** Spots along a path to try for a label, from the middle outwards. */
const TS = Array.from({ length: 43 }, (_, i) => 0.08 + i * 0.02).sort((a, b) => Math.abs(a - 0.5) - Math.abs(b - 0.5));

/** A spot on the path for a label that covers no node, the backbone or another label. */
function place(g: Geo, w: number, h: number, taken: Rect[]): Rect {
  let best: Rect | null = null;
  let bestCost = Infinity;
  for (const t of TS) {
    const c = at(g, t);
    const r = { x: c.x - w / 2, y: c.y - h / 2, w, h };
    if (r.x < 96 || r.x + r.w > VW - 2 || r.y < 2 || r.y + r.h > VH - 2) continue;
    // another label is worst, a node or the backbone next
    const cost = taken.filter((o) => overlaps(r, o)).length * 10 + OBSTACLES.filter((o) => overlaps(r, o)).length;
    if (!cost) return r;
    if (cost < bestCost) [best, bestCost] = [r, cost];
  }
  if (best) return best;
  const c = at(g, 0.5);
  return { x: c.x - w / 2, y: c.y - h / 2, w, h };
}

// Static structure: every distinct pair the connection map uses.
const pairKey = (a: string, b: string) => [a, b].sort().join("|");
const STATIC = (() => {
  const set = new Map<string, [string, string]>();
  for (const c of CONNECTIONS) {
    const a = nodeFor(c.from, c);
    const b = nodeFor(c.to, c);
    if (a === b) continue;
    if (!set.has(pairKey(a, b))) set.set(pairKey(a, b), [a, b]);
  }
  set.set(pairKey("Building", "MAL-2"), ["Building", "MAL-2"]);
  return [...set.values()];
})();

/** Links in the site design that the simulation does not send yet, drawn dashed. */
const MODEL_ONLY: [string, string][] = [
  ["EAM", "Backbone"],
  ["Identity", "Custody"],
];

const BUS_ENDS = [...new Set(STATIC.filter(([a, b]) => a === "Backbone" || b === "Backbone").map(([a, b]) => (a === "Backbone" ? b : a)))];

type Live = { key: number; a: string; b: string; m: Msg };

// ---------- Steps ----------

const CONN_BY_ID = new Map(CONNECTIONS.map((c) => [c.id, c]));
const SHORT: Record<string, string> = { R: "Return", W: "Restock", A: "QA hold", B: "Airlock fault" };
const STEP_OPTIONS = CONN_STEPS.map((st) => ({
  id: String(st.step),
  short: STEPS_BAR.find((b) => b.id === String(st.step))?.short ?? SHORT[String(st.step)] ?? String(st.step),
  title: st.title,
}));
const RUN_STEPS = STEP_OPTIONS.filter((o) => /^\d$/.test(o.id) || o.id === "R");
const SIDE_STEPS = STEP_OPTIONS.filter((o) => !RUN_STEPS.includes(o));
const isException = (id: string) => id === "A" || id === "B";

type StepConn = Conn & { a: string; b: string };
/** The step's connections in run order, each with the map nodes it joins. */
function stepConns(step: string): StepConn[] {
  const run = step === "A" ? [...RUNS.exceptionA] : step === "B" ? [...RUNS.exceptionB] : [...RUNS.normal];
  const order = new Map(run.map((id, i) => [id, i]));
  return CONNECTIONS.filter((c) => String(c.step) === step)
    .sort((x, y) => (order.get(x.id) ?? 999) - (order.get(y.id) ?? 999))
    .map((c) => ({ ...c, a: nodeFor(c.from, c), b: nodeFor(c.to, c) }));
}
const STEP_CONNS = new Map(STEP_OPTIONS.map((o) => [o.id, stepConns(o.id)]));
const NO_CONNS: StepConn[] = [];

const nodeLabel = (id: string) => (id === "Backbone" ? "Backbone" : (BY_ID.get(id)?.label ?? id));

/** The step the run is in, from the latest message, ignoring the background restock. */
function liveStep(msgs: Msg[]): string | null {
  for (let i = msgs.length - 1; i >= 0; i--) {
    const st = CONN_BY_ID.get(msgs[i].conn ?? "")?.step;
    if (st != null && String(st) !== "W") return String(st);
  }
  return null;
}

// ---------- Component ----------

export function SystemMap() {
  const { onMsg, msgs, runFired } = useSim();
  const [technical] = useTechnical();
  const [live, setLive] = useState<Live[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const off = onMsg((m) => {
      const a = nodeFor(m.from, m);
      const b = nodeFor(m.to, m);
      if (a === b) return;
      if (!BY_ID.has(a) && a !== "Backbone") return;
      if (!BY_ID.has(b) && b !== "Backbone") return;
      setLive((p) => [...p.slice(-4), { key: m.seq, a, b, m }]);
      const tm = setTimeout(() => {
        setLive((p) => p.filter((x) => x.key !== m.seq));
        timers.delete(tm);
      }, 2600);
      timers.add(tm);
    });
    return () => {
      off();
      for (const t of timers) clearTimeout(t);
    };
  }, [onMsg]);

  const following = pick == null;
  const current = liveStep(msgs);
  const step = pick === "all" ? null : (pick ?? current ?? "1");
  const opt = STEP_OPTIONS.find((o) => o.id === step);
  const conns = (step && STEP_CONNS.get(step)) || NO_CONNS;
  const fired = conns.filter((c) => runFired.has(c.id)).length;
  const hoverConn = hover ? conns.find((c) => c.id === hover) : undefined;
  const hoverPair = hoverConn ? pairKey(hoverConn.a, hoverConn.b) : null;

  // The step's links, one per pair of systems, numbered by their place in the step, with a label spot each.
  const pairs = useMemo(() => {
    const m = new Map<string, { k: string; a: string; b: string; n: number[]; done: boolean }>();
    conns.forEach((c, i) => {
      const k = pairKey(c.a, c.b);
      const e = m.get(k) ?? { k, a: c.a, b: c.b, n: [], done: true };
      e.n.push(i + 1);
      e.done = e.done && runFired.has(c.id);
      m.set(k, e);
    });
    const taken: Rect[] = [];
    return [...m.values()].map((e) => {
      const label = e.n.join(", ");
      const r = place(geo(e.a, e.b), label.length * 6 + 12, 18, taken);
      taken.push(r);
      return { ...e, label, r };
    });
  }, [conns, runFired]);

  const inStep = new Set(conns.flatMap((c) => [c.a, c.b]));
  if (inStep.has("Building")) inStep.add("MAL-2");
  const dim = (id: string) => step != null && !inStep.has(id);

  const hot = new Map<string, "from" | "to">();
  for (const l of live) {
    hot.set(l.b, hot.get(l.b) ?? "to");
    hot.set(l.a, "from");
  }

  const stepDone = (id: string) => {
    const cs = STEP_CONNS.get(id) ?? NO_CONNS;
    return cs.length > 0 && cs.every((c) => runFired.has(c.id));
  };

  const ends = step ? new Set(pairs.flatMap((e) => (e.a === "Backbone" ? [e.b] : e.b === "Backbone" ? [e.a] : []))) : new Set(BUS_ENDS);
  const busHot = live.some((l) => l.a === "Backbone" || l.b === "Backbone");
  const stroke = (k: string, done: boolean) => (hoverPair === k ? "var(--accent)" : done ? "var(--ok)" : "var(--ink)");
  const marker = `${uid}-arr`;
  const clip = `${uid}-bus`;

  return (
    <div className="space-y-4">
      {/* Step picker */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          onClick={() => setPick(null)}
          aria-pressed={following}
          title="Follow the run as it happens"
          className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${following ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-ink"}`}
        >
          <span className={`size-1.5 rounded-full ${following ? "anim-pulse bg-accent" : "border border-current"}`} />
          Live
        </button>
        <ol className="flex items-center" aria-label="Step of the run">
          {RUN_STEPS.map((o, i) => {
            const sel = step === o.id && !following;
            const now = o.id === current;
            const done = stepDone(o.id);
            const showName = step === o.id;
            return (
              <li key={o.id} className="flex items-center">
                {i > 0 && <span aria-hidden className={`h-px w-2.5 ${done ? "bg-ok/40" : "bg-line"}`} />}
                <button
                  onClick={() => setPick(o.id)}
                  aria-pressed={step === o.id}
                  aria-label={`${o.id === "R" ? "" : `Step ${o.id}, `}${o.short}`}
                  title={o.title}
                  className={`flex h-6 items-center gap-1.5 rounded-full text-xs transition-colors ${showName ? "pl-0.5 pr-2.5" : ""} ${
                    sel ? "bg-ink text-white" : showName ? "bg-accent-soft text-accent" : ""
                  }`}
                >
                  <span
                    className={`tnum grid size-5 place-items-center rounded-full text-[11px] font-semibold ${
                      sel
                        ? "bg-white/15"
                        : showName
                          ? "bg-accent text-white"
                          : now
                            ? "border border-accent text-accent"
                            : done
                              ? "bg-ok-soft text-ok"
                              : "border border-line text-muted hover:border-ink/40 hover:text-ink"
                    }`}
                  >
                    {o.id === "R" ? <Icon name="reset" className="size-3" /> : o.id}
                  </span>
                  {showName && <span className="font-medium">{o.short}</span>}
                </button>
              </li>
            );
          })}
        </ol>
        <div className="flex flex-wrap items-center gap-1 sm:ml-auto">
          {SIDE_STEPS.map((o) => {
            const sel = !following && pick === o.id;
            const alert = isException(o.id);
            return (
              <button
                key={o.id}
                onClick={() => setPick(o.id)}
                aria-pressed={sel}
                title={o.title}
                className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs transition-colors ${
                  sel ? (alert ? "bg-alert font-medium text-white" : "bg-ink font-medium text-white") : alert ? "text-alert hover:bg-alert-soft" : "text-muted hover:bg-surface-2 hover:text-ink"
                }`}
              >
                {alert && <span className={`size-1.5 rounded-full ${sel ? "bg-white" : "bg-alert"}`} />}
                {o.short}
              </button>
            );
          })}
          <span aria-hidden className="mx-1 hidden h-4 w-px bg-line sm:block" />
          <button
            onClick={() => setPick("all")}
            aria-pressed={pick === "all"}
            className={`rounded-full px-2.5 py-1 text-xs transition-colors ${pick === "all" ? "bg-ink font-medium text-white" : "text-muted hover:bg-surface-2 hover:text-ink"}`}
          >
            All systems
          </button>
        </div>
      </div>

      {/* Map */}
      <div className="overflow-hidden rounded-xl border border-line bg-bg">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line px-4 py-3">
          <p className="min-w-0 text-sm font-medium">{opt ? opt.title : "Every system and how they connect"}</p>
          {opt ? (
            <p className="tnum text-xs text-muted">
              {fired === conns.length && fired > 0 ? "All " : `${fired} of `}
              {conns.length} messages {fired === conns.length && fired > 0 ? "sent" : ""}
            </p>
          ) : (
            <p className="text-xs text-muted">Select a system to see its records</p>
          )}
        </div>

        <svg viewBox={`0 0 ${VW} ${VH}`} className="hidden w-full select-none sm:block" role="img" aria-label="System map by ISA-95 level">
          <defs>
            <marker id={marker} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M0,0 L8,4 L0,8 z" fill="var(--accent)" />
            </marker>
            <clipPath id={clip}>
              <rect x={BUS.x - 1} y={BUS.y - 1} width={BUS.w + 2} height={BUS.h + 2} />
            </clipPath>
          </defs>

          {/* Levels */}
          {BANDS.map((y) => (
            <line key={y} x1={0} x2={VW} y1={y} y2={y} stroke="var(--line)" />
          ))}
          {LEVELS.map((l) => (
            <g key={l.word}>
              <text x={16} y={levelY(l.row) - 2} fontSize={11.5} fontWeight={500} fill="var(--muted)">
                {l.word}
              </text>
              <text x={16} y={levelY(l.row) + 12} fontSize={10} fill="var(--faint)">
                {l.level}
              </text>
            </g>
          ))}

          {/* Backbone */}
          <g opacity={dim("Backbone") ? 0.4 : 1} className="transition-opacity duration-300">
            <rect x={BUS.x} y={BUS.y} width={BUS.w} height={BUS.h} rx={6} fill={busHot ? "var(--accent-soft)" : "var(--surface)"} stroke={busHot ? "var(--accent)" : "var(--line)"} className="transition-[fill,stroke] duration-300" />
          </g>

          {/* Structure, every link, faint when a step is shown */}
          <g className="transition-opacity duration-300" opacity={step ? 0.7 : 1}>
            {STATIC.map(([a, b]) => {
              const g = geo(a, b);
              return (
                <g key={pairKey(a, b)}>
                  {crossesBus(g) && <path d={pathD(g)} fill="none" stroke="var(--bg)" strokeWidth={6} clipPath={`url(#${clip})`} />}
                  <path d={pathD(g)} fill="none" stroke={step ? "var(--line)" : "#c9d0da"} strokeWidth={1.25} />
                </g>
              );
            })}
            {MODEL_ONLY.map(([a, b]) => (
              <path key={pairKey(a, b)} d={pathD(geo(a, b))} fill="none" stroke={step ? "var(--line)" : "#b8c0cc"} strokeWidth={1.25} strokeDasharray="4 4" />
            ))}
          </g>

          {/* The step's links */}
          {pairs.map((e) => {
            const g = geo(e.a, e.b);
            const faded = hoverPair != null && hoverPair !== e.k;
            return (
              <g key={`s-${e.k}`} opacity={faded ? 0.3 : 1} className="transition-opacity duration-200">
                {crossesBus(g) && <path d={pathD(g)} fill="none" stroke="var(--bg)" strokeWidth={7} clipPath={`url(#${clip})`} />}
                <path d={pathD(g)} fill="none" stroke={stroke(e.k, e.done)} strokeOpacity={hoverPair === e.k ? 1 : e.done ? 0.85 : 0.6} strokeWidth={hoverPair === e.k ? 2.5 : 1.75} />
              </g>
            );
          })}

          {/* Backbone labels, over the links that cross it */}
          <g opacity={dim("Backbone") ? 0.4 : 1} stroke={busHot ? "var(--accent-soft)" : "var(--surface)"} strokeWidth={4} strokeLinejoin="round" paintOrder="stroke" className="transition-opacity duration-300">
            <text x={BUS.x + 12} y={BUS.y + 16} fontSize={11.5} fontWeight={600} fill="var(--ink)">
              Event backbone
            </text>
            {technical && (
              <text x={BUS.x + BUS.w - 12} y={BUS.y + 16} fontSize={10.5} fill="var(--muted)" textAnchor="end">
                EPCIS 2.0
              </text>
            )}
          </g>

          {/* Where links join the backbone */}
          {[...ends].map((id) => {
            const g = geo(id, "Backbone");
            return <circle key={`j-${id}`} cx={g.q.x} cy={g.q.y} r={2.5} fill={step ? "var(--ink)" : "#9aa4b2"} opacity={step ? 0.6 : 1} />;
          })}

          {/* Nodes */}
          {NODES.map((n) => {
            const h = hot.get(n.id);
            const on = step != null && inStep.has(n.id);
            return (
              <g
                key={n.id}
                role="button"
                tabIndex={0}
                aria-label={`Open ${n.label}`}
                onClick={() => setOpen(n.id)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setOpen(n.id)}
                opacity={dim(n.id) && !h ? 0.4 : 1}
                className="group cursor-pointer outline-none transition-opacity duration-300"
              >
                <rect
                  x={n.x}
                  y={n.y}
                  width={n.w}
                  height={n.h}
                  rx={8}
                  fill={h === "to" ? "var(--accent-soft)" : "var(--bg)"}
                  stroke={h ? "var(--accent)" : open === n.id || on ? "var(--ink)" : "#d5dae1"}
                  strokeOpacity={on && !h && open !== n.id ? 0.7 : 1}
                  strokeWidth={h ? 2 : on ? 1.5 : 1}
                  strokeDasharray={n.modelOnly && !h && open !== n.id ? "4 3" : undefined}
                  className="transition-[fill,stroke] duration-300 group-hover:stroke-[var(--ink)] group-focus-visible:stroke-[var(--accent)]"
                />
                <text x={n.x + 12} y={n.y + 22} fontSize={13} fontWeight={600} fill="var(--ink)">
                  {n.label}
                </text>
                <text x={n.x + 12} y={n.y + 38} fontSize={10.5} fill="var(--muted)">
                  {n.sub}
                </text>
              </g>
            );
          })}

          {/* Order of the step's messages on each link */}
          {pairs.map((e) => {
            const hi = hoverPair === e.k;
            const faded = hoverPair != null && !hi;
            return (
              <g key={`n-${e.k}`} transform={`translate(${e.r.x},${e.r.y})`} opacity={faded ? 0.35 : 1} className="transition-opacity duration-200">
                <rect width={e.r.w} height={e.r.h} rx={9} fill={hi ? "var(--accent)" : e.done ? "var(--ok)" : "var(--bg)"} stroke={hi ? "var(--accent)" : e.done ? "var(--ok)" : "var(--ink)"} strokeOpacity={hi || e.done ? 1 : 0.35} />
                <text x={e.r.w / 2} y={12.5} fontSize={10.5} fontWeight={600} textAnchor="middle" fill={hi || e.done ? "#fff" : "var(--ink)"} className="tnum">
                  {e.label}
                </text>
              </g>
            );
          })}

          {/* Live messages */}
          {(() => {
            const taken = pairs.map((e) => e.r);
            return live.map((l) => {
              const g = geo(l.a, l.b);
              const label = technical ? [l.m.standard, l.m.conn].filter(Boolean).join("  ") : humanKind(l.m.kind);
              const r = place(g, label.length * 6.2 + 18, 22, taken);
              taken.push(r);
              return (
                <g key={l.key} className="anim-toast">
                  <path d={pathD(g)} fill="none" stroke="var(--accent)" strokeWidth={2.5} className="edge-live" markerEnd={`url(#${marker})`} />
                  <g transform={`translate(${r.x},${r.y})`}>
                    <rect width={r.w} height={r.h} rx={11} fill="var(--bg)" stroke="var(--accent)" />
                    <text x={r.w / 2} y={15} fontSize={11} fontWeight={600} textAnchor="middle" fill="var(--accent)">
                      {label}
                    </text>
                  </g>
                </g>
              );
            });
          })()}
        </svg>

        {/* Small screens, the same systems as a list by level */}
        <div className="space-y-4 p-4 sm:hidden">
          {LEVELS.filter((l) => l.row !== "bus").map((l) => (
            <div key={l.word}>
              <p className="mb-1.5 text-xs font-medium text-muted">
                {l.word} <span className="font-normal text-faint">{l.level}</span>
              </p>
              <div className="grid grid-cols-2 gap-2">
                {NODES.filter((n) => n.row === l.row).map((n) => (
                  <button
                    key={n.id}
                    onClick={() => setOpen(n.id)}
                    className={`rounded-lg border px-3 py-2 text-left text-[13px] transition-colors ${hot.has(n.id) ? "border-accent bg-accent-soft" : step && inStep.has(n.id) ? "border-ink/40" : "border-line"} ${dim(n.id) ? "opacity-40" : ""} ${n.modelOnly ? "border-dashed" : ""}`}
                  >
                    <span className="block font-medium">{n.label}</span>
                    <span className="block truncate text-xs text-muted">{n.sub}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="hidden flex-wrap items-center gap-x-5 gap-y-1 border-t border-line px-4 py-2.5 text-[11px] text-muted sm:flex">
          <Key>
            <svg width="22" height="8" aria-hidden>
              <line x1="0" x2="22" y1="4" y2="4" stroke="var(--ink)" strokeOpacity={0.6} strokeWidth={1.75} />
            </svg>
            Direct link
          </Key>
          <Key>
            <svg width="22" height="8" aria-hidden>
              <line x1="0" x2="16" y1="4" y2="4" stroke="var(--ink)" strokeOpacity={0.6} strokeWidth={1.75} />
              <circle cx="18" cy="4" r="2.5" fill="var(--ink)" opacity={0.6} />
            </svg>
            Joins the backbone
          </Key>
          <Key>
            <svg width="22" height="8" aria-hidden>
              <line x1="0" x2="22" y1="4" y2="4" stroke="var(--ok)" strokeWidth={1.75} />
            </svg>
            Sent in this run
          </Key>
          <Key>
            <svg width="22" height="8" aria-hidden>
              <line x1="0" x2="22" y1="4" y2="4" stroke="#b8c0cc" strokeWidth={1.25} strokeDasharray="4 4" />
            </svg>
            Planned, not in the simulation yet
          </Key>
        </div>
      </div>

      {/* The step's messages, in order */}
      {step && (
        <div className="overflow-x-auto rounded-xl border border-line bg-bg">
          <table className="w-full text-left text-[13px]">
            <thead className="bg-surface text-xs text-muted">
              <tr>
                <th className="w-16 px-4 py-2 font-medium">#</th>
                <th className="px-3 py-2 font-medium">From → to</th>
                <th className="px-3 py-2 font-medium">Message</th>
                {technical && <th className="px-3 py-2 font-medium">Standard</th>}
                <th className="px-4 py-2 text-right font-medium">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {conns.map((c, i) => {
                const m = runFired.get(c.id);
                return (
                  <tr
                    key={c.id}
                    onMouseEnter={() => setHover(c.id)}
                    onMouseLeave={() => setHover(null)}
                    className={`align-top transition-colors ${hover === c.id ? "bg-accent-soft/60" : ""}`}
                  >
                    <td className="px-4 py-2.5">
                      <span className="flex items-center gap-2">
                        <StepMark done={!!m} />
                        <span className="tnum text-muted">{i + 1}</span>
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-medium">
                      {nodeLabel(c.a)} <span className="text-faint">→</span> {nodeLabel(c.b)}
                    </td>
                    <td className={`px-3 py-2.5 ${m ? "" : "text-muted"}`} title={c.summary}>
                      {humanKind(c.kind)}
                    </td>
                    {technical && (
                      <td className="px-3 py-2.5">
                        <Std s={c.standard} />
                      </td>
                    )}
                    <td className="px-4 py-2.5">
                      <span className="flex items-center justify-end gap-1.5 font-mono text-xs text-muted">
                        {m ? fmtT(m.t) : <span className="text-faint">not yet</span>}
                        <ConnLink id={c.id} />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {open && <Drawer id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Key({ children }: { children: ReactNode }) {
  return <span className="flex items-center gap-1.5">{children}</span>;
}

// ---------- Drawer ----------

function Drawer({ id, onClose }: { id: string; onClose: () => void }) {
  const n = BY_ID.get(id)!;
  const { msgs, sim } = useSim();
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const mine = msgs
    .filter((m) => {
      if (id === "MAL-2") return m.from === "Building" || m.to === "Building";
      return nodeFor(m.from, m) === id || nodeFor(m.to, m) === id;
    })
    .slice(-12)
    .reverse();
  const robot = n.device ? sim?.robots?.find((r) => r.id === n.device) : undefined;
  const erp = sim?.erp;

  return (
    <>
      <button aria-label="Close" onClick={onClose} className="fixed inset-0 z-40 bg-ink/10" />
      <aside className="anim-rise fixed inset-y-0 right-0 z-50 flex w-[min(440px,100vw)] flex-col border-l border-line bg-bg shadow-[0_0_40px_-10px_rgb(15_23_42/0.3)]">
        <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <p className="text-xs text-muted">
              {n.sub} · {LEVELS.find((l) => l.row === n.row)?.level}
            </p>
            <h2 className="text-lg font-semibold">{n.label}</h2>
          </div>
          <button onClick={onClose} className="rounded-md p-1 text-muted hover:bg-surface" aria-label="Close">
            <Icon name="close" />
          </button>
        </header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <p className="text-sm text-muted">{n.about}</p>
          {robot && (
            <div className="rounded-lg border border-line p-3 text-[13px]">
              <p className="flex items-center justify-between">
                <span className="font-mono text-xs">{robot.id}</span>
                <Chip tone="accent">{(robot.state ?? "").toLowerCase().replace("_", " ")}</Chip>
              </p>
              <p className="mt-1">{robot.task || "No task"}</p>
              {typeof robot.battery === "number" && <p className="tnum mt-1 text-xs text-muted">Battery {robot.battery}%{robot.node ? `, at ${robot.node}` : ""}</p>}
            </div>
          )}
          {id === "MAL-2" && sim?.airlock && (
            <div className="flex flex-wrap gap-1.5 text-[13px]">
              <Chip tone={sim.airlock.step === "FAULT" ? "alert" : sim.airlock.step === "IDLE" ? "neutral" : "accent"}>step {sim.airlock.step.toLowerCase()}</Chip>
              {(sim.doors ?? []).map((d) => (
                <Chip key={d.id} tone={d.state === "OPEN" ? "ok" : "neutral"}>
                  {d.id} {d.state.toLowerCase()}
                </Chip>
              ))}
            </div>
          )}
          {id === "EAM" && <EamStatus />}
          {id === "ERP" && erp && (
            <div className="space-y-2 rounded-lg border border-line p-3 text-[13px]">
              <p className="flex items-center justify-between gap-2">
                <span className="text-muted">Order 24-117</span>
                <StatusSteps steps={["CRTD", "REL", "PCNF"]} current={erp.processOrder?.status} />
              </p>
              <p className="flex items-center justify-between gap-2">
                <span className="text-muted">Postings</span>
                <span className="font-mono">{(erp.materialDocs ?? []).map((d) => d.mvt).join(", ") || "none yet"}</span>
              </p>
            </div>
          )}
          <div>
            <h3 className="mb-2 text-[13px] font-semibold">Latest records</h3>
            {n.modelOnly ? (
              <p className="text-sm text-muted">The simulation sends this system no messages yet. Its records and links are in the data model.</p>
            ) : mine.length ? (
              <ul className="divide-y divide-line rounded-lg border border-line">
                {mine.map((m) => (
                  <li key={m.seq} className="px-3 py-2 text-[13px]">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="tnum font-mono text-[11px] text-muted">{fmtT(m.t)}</span>
                      <span className="font-medium">
                        {m.from} → {m.to}
                      </span>
                      <span className="text-muted">{humanKind(m.kind)}</span>
                      <Std s={m.standard} />
                      <ConnLink id={m.conn} always />
                    </p>
                    <p className="mt-0.5 text-muted">{m.summary}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">No messages in this run yet.</p>
            )}
          </div>
          {!n.device && !n.modelOnly && n.id !== "LINE-2" && <SystemConnections system={n.layer} />}
        </div>
        {!!n.links?.length && (
          <footer className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line px-5 py-3">
            {n.links.map(([href, label]) => (
              <Link key={href} href={href} className="text-sm font-medium text-accent hover:underline">
                Open {label} →
              </Link>
            ))}
          </footer>
        )}
      </aside>
    </>
  );
}

// ---------- Asset management status, from the site data ----------

function EamStatus() {
  const plans = EQUIPMENT.flatMap((e) => e.plans.map((p) => ({ e, p, due: planDue(p) })));
  const blocked = plans.filter((x) => x.due.tone === "alert" && x.p.gate === "block");
  const soon = plans.filter((x) => x.due.tone === "warn");
  const spares = stockRows().filter((r) => r.m.category === "spare" && r.tone !== "ok");
  const rows: [string, string, "alert" | "warn" | "ok" | "neutral"][] = [
    ["Equipment", `${EQUIPMENT.length}, ${plans.length} plans`, "neutral"],
    ["Overdue, blocking use", blocked.map((x) => x.e.id).join(", ") || "none", blocked.length ? "alert" : "ok"],
    ["Due within 14 days", [...new Set(soon.map((x) => x.e.id))].join(", ") || "none", soon.length ? "warn" : "ok"],
    ["Spare parts short", spares.map((r) => r.m.id).join(", ") || "none", spares.length ? "warn" : "ok"],
  ];
  return (
    <div className="space-y-2 rounded-lg border border-line p-3 text-[13px]">
      {rows.map(([k, v, tone]) => (
        <p key={k} className="flex items-center justify-between gap-3">
          <span className="text-muted">{k}</span>
          {tone === "neutral" ? <span>{v}</span> : <Chip tone={tone}>{v}</Chip>}
        </p>
      ))}
    </div>
  );
}
