"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Chip, ConnLink, StatusSteps, Std } from "@/components/app/atoms";
import { Icon } from "@/components/app/Icon";
import { SessionCounter } from "@/components/systems/Connections";
import { SystemConnections } from "@/components/systems/parts";
import { CONNECTIONS } from "@/lib/connections";
import { EQUIPMENT, planDue, stockRows } from "@/lib/site";
import { deviceOf, fmtT, humanKind, type Msg } from "@/lib/sim";

// ---------- Layout (SVG units) ----------

type MapNode = {
  id: string;
  layer: string;
  label: string;
  sub: string;
  x: number;
  y: number;
  w: number;
  h: number;
  device?: string;
  links?: [href: string, label: string][];
  /** In the data model, but the simulation sends it no messages yet. */
  modelOnly?: boolean;
  about: string;
};

const H3 = 54;
const NODES: MapNode[] = [
  { id: "ERP", layer: "ERP", label: "ERP", sub: "SAP S/4HANA", x: 100, y: 28, w: 240, h: H3, links: [["/erp", "ERP"], ["/materials", "Materials"]], about: "Plans the order, owns the material master, stock value and batch status, keeps the official postings." },
  { id: "QMS", layer: "QMS", label: "QMS", sub: "deviations, CAPA", x: 360, y: 28, w: 130, h: H3, about: "Receives a deviation draft when an exception needs one." },
  { id: "Identity", layer: "Identity", label: "Identity", sub: "users and training", x: 510, y: 28, w: 130, h: H3, modelOnly: true, about: "People, roles and training. The custody app lets someone sign a checkpoint only if their role and training allow it." },
  { id: "EAM", layer: "EAM", label: "Asset management", sub: "EAM / CMMS", x: 660, y: 28, w: 150, h: H3, links: [["/maintenance", "Maintenance"]], modelOnly: true, about: "Equipment, maintenance and calibration plans, and maintenance orders. Publishes the equipment gate that MES checks before each step, and asks WMS for spare parts." },
  { id: "WMS", layer: "WMS", label: "WMS", sub: "SAP EWM", x: 100, y: 128, w: 160, h: H3, links: [["/warehouse", "Warehouse"], ["/materials", "Materials"]], about: "Allocates lots by FEFO, assigns each kit line to a carrier, creates warehouse tasks, records 1a, raises transport orders." },
  { id: "MES", layer: "MES", label: "MES", sub: "eBR, Line 2", x: 280, y: 128, w: 160, h: H3, links: [["/mes", "MES"], ["/process", "Process"]], about: "Runs the order on Line 2 from the master recipe, checks the equipment gate before each step, accepts the kit at 1c, releases the sample at 2a." },
  { id: "LIMS", layer: "LIMS", label: "LIMS", sub: "with QM", x: 460, y: 128, w: 160, h: H3, links: [["/qc", "QC"]], about: "Logs the sample, plans the test, records 2b and the approved result at 3." },
  { id: "WCS", layer: "WCS", label: "WCS", sub: "Kardex Power Pick", x: 100, y: 300, w: 128, h: H3, links: [["/warehouse", "Warehouse"]], about: "Drives the Kardex lift and tray for EWM." },
  { id: "Fleet", layer: "Fleet", label: "Fleet manager", sub: "VDA 5050", x: 244, y: 300, w: 128, h: H3, links: [["/warehouse", "Warehouse"]], about: "One queue for three vendors. Sends VDA 5050 orders to the MoMa, the LD-90 and the Sterimove, within each robot's payload limits." },
  { id: "Orchestrator", layer: "Orchestrator", label: "Site orchestrator", sub: "timers, holds, gates", x: 388, y: 300, w: 128, h: H3, about: "Watches acceptance timers, lot holds, equipment gates and exceptions, and reroutes when needed. A fault opens a maintenance order." },
  { id: "Building", layer: "Building", label: "Airlock PLC", sub: "OPC UA", x: 532, y: 300, w: 128, h: H3, links: [["/process", "Airlock recipe"]], about: "Door interlock, transfer table and the spray, wipe and unpack recipe MAL2-MAT-01. Records 1b." },
  { id: "Lab", layer: "Lab", label: "Lab orchestrator", sub: "SiLA 2", x: 676, y: 300, w: 128, h: H3, links: [["/qc", "QC"]], about: "Turns the LIMS test plan into instrument runs." },
  { id: "KARDEX-1", layer: "Robots", device: "KARDEX-1", label: "Kardex VLM", sub: "KARDEX-1", x: 100, y: 418, w: 128, h: H3, links: [["/warehouse", "Warehouse"], ["/maintenance", "Maintenance"]], about: "Kardex Remstar vertical lift module. Presents tray 14." },
  { id: "YUMI-MOMA-1", layer: "Robots", device: "YUMI-MOMA-1", label: "YuMi MoMa", sub: "ABB", x: 244, y: 418, w: 128, h: H3, links: [["/warehouse", "Warehouse"], ["/maintenance", "Maintenance"]], about: "ABB YuMi IRB 14000 on a mobile base. Picks KC-40 containers up to 0.45 kg onto the cart and tows it." },
  { id: "STERIMOVE-1", layer: "Robots", device: "STERIMOVE-1", label: "Sterimove", sub: "Stäubli", x: 388, y: 418, w: 128, h: H3, links: [["/warehouse", "Warehouse"], ["/maintenance", "Maintenance"]], about: "Stäubli cleanroom AMR. Carries the clean cart and the sample box." },
  { id: "MAL-2", layer: "Building", device: "MAL-2", label: "Airlock MAL-2", sub: "doors and cycle", x: 532, y: 418, w: 128, h: H3, links: [["/process", "Airlock recipe"], ["/maintenance", "Maintenance"]], about: "Automated airlock between the warehouse and Grade D." },
  { id: "LD90-1", layer: "Robots", device: "LD90-1", label: "LD-90", sub: "Omron", x: 820, y: 418, w: 128, h: H3, links: [["/warehouse", "Warehouse"], ["/maintenance", "Maintenance"]], about: "Omron warehouse AMR with a roller top. Restocks the dispensing booth with totes of released stock, in the same fleet queue as the MoMa and the Sterimove." },
  { id: "HPLC-1", layer: "Robots", device: "HPLC-1", label: "HPLC-1", sub: "OPC UA LADS", x: 676, y: 418, w: 128, h: H3, links: [["/qc", "QC"], ["/maintenance", "Maintenance"]], about: "At-line HPLC in the QC lab. Runs method ASSAY-12." },
  { id: "People", layer: "People", label: "People", sub: "operators, QC, QA", x: 850, y: 28, w: 130, h: H3, links: [["/custody", "Custody"]], about: "Warehouse operator, line operator, QC coordinator and reviewer, flow controller." },
  { id: "Custody", layer: "People", label: "Custody app", sub: "handheld signatures", x: 850, y: 128, w: 130, h: H3, links: [["/custody", "Custody"]], about: "The handheld app. Each signature lands in the system that owns the checkpoint." },
];
const BUS = { x: 100, y: 222, w: 880, h: 30 };
const BY_ID = new Map(NODES.map((n) => [n.id, n]));
const LEVELS = [
  { y: 28, label: "Level 4" },
  { y: 128, label: "Level 3" },
  { y: 222, label: "Shared" },
  { y: 300, label: "Level 2" },
  { y: 418, label: "Level 1/0" },
];

/** The map node a message endpoint lands on. */
function nodeFor(layer: string, m: { summary?: string }): string {
  if (layer === "Robots") return deviceOf(m as Msg) ?? "YUMI-MOMA-1";
  if (layer === "People") return "Custody";
  return layer;
}

type Pt = { x: number; y: number };
function anchor(id: string, toward: Pt): Pt {
  if (id === "Backbone") return { x: Math.min(Math.max(toward.x, BUS.x + 20), BUS.x + BUS.w - 20), y: toward.y < BUS.y ? BUS.y : BUS.y + BUS.h };
  const n = BY_ID.get(id)!;
  const cx = n.x + n.w / 2;
  const cy = n.y + n.h / 2;
  if (Math.abs(toward.y - cy) < n.h) return { x: toward.x < cx ? n.x : n.x + n.w, y: cy };
  return { x: cx, y: toward.y < cy ? n.y : n.y + n.h };
}
function center(id: string, other?: string): Pt {
  if (id === "Backbone") {
    const o = other ? BY_ID.get(other) : undefined;
    return { x: o ? o.x + o.w / 2 : BUS.x + BUS.w / 2, y: BUS.y + BUS.h / 2 };
  }
  const n = BY_ID.get(id)!;
  return { x: n.x + n.w / 2, y: n.y + n.h / 2 };
}
function edgePath(a: string, b: string, bend = 0) {
  const ca = center(a, b);
  const cb = center(b, a);
  const p = anchor(a, cb);
  const q = anchor(b, ca);
  const dy = Math.abs(q.y - p.y);
  const vertical = dy > 20;
  const c1 = vertical ? { x: p.x + bend, y: p.y + (q.y - p.y) * 0.5 } : { x: (p.x + q.x) / 2, y: p.y - 40 - bend };
  const c2 = vertical ? { x: q.x + bend, y: p.y + (q.y - p.y) * 0.5 } : { x: (p.x + q.x) / 2, y: q.y - 40 - bend };
  const mid = { x: (p.x + 3 * c1.x + 3 * c2.x + q.x) / 8, y: (p.y + 3 * c1.y + 3 * c2.y + q.y) / 8 };
  return { d: `M${p.x},${p.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${q.x},${q.y}`, mid };
}

// Static structure: every distinct pair the connection map uses.
const STATIC = (() => {
  const set = new Map<string, [string, string]>();
  for (const c of CONNECTIONS) {
    const a = nodeFor(c.from, c);
    const b = nodeFor(c.to, c);
    const k = [a, b].sort().join("|");
    if (!set.has(k)) set.set(k, [a, b]);
  }
  set.set("Building|MAL-2", ["Building", "MAL-2"]);
  set.set("Custody|People", ["People", "Custody"]);
  return [...set.values()];
})();

/** Links in DATA_MODEL.md that the simulation does not send yet: drawn dashed. */
const MODEL_ONLY: [string, string, string][] = [
  ["EAM", "Backbone", "equipment gate, faults"],
  ["EAM", "WMS", "spare parts"],
  ["Identity", "Custody", "roles, training"],
];

type Live = { key: number; a: string; b: string; m: Msg };

// ---------- Component ----------

export function SystemMap() {
  const { onMsg, msgs, connected } = useSim();
  const [live, setLive] = useState<Live[]>([]);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const off = onMsg((m) => {
      const a = nodeFor(m.from, m);
      const b = nodeFor(m.to, m);
      if (!BY_ID.has(a) && a !== "Backbone") return;
      if (!BY_ID.has(b) && b !== "Backbone") return;
      setLive((p) => [...p.slice(-5), { key: m.seq, a, b, m }]);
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

  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const m of msgs) {
      for (const id of new Set([nodeFor(m.from, m), nodeFor(m.to, m)])) c.set(id, (c.get(id) ?? 0) + 1);
      if (m.from === "Building" || m.to === "Building") c.set("MAL-2", (c.get("MAL-2") ?? 0) + 1);
      if (m.from === "People" || m.to === "People") c.set("People", (c.get("People") ?? 0) + 1);
    }
    return c;
  }, [msgs]);

  const hot = new Map<string, "from" | "to">();
  for (const l of live) {
    hot.set(l.b, hot.get(l.b) ?? "to");
    hot.set(l.a, "from");
    if (l.a === "Building" || l.b === "Building") hot.set("MAL-2", hot.get("MAL-2") ?? "to");
    if (l.a === "Custody" || l.b === "Custody") hot.set("People", hot.get("People") ?? "to");
  }
  const last = msgs.at(-1);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-bg px-4 py-3">
        <div className="min-w-0">
          <p className="text-xs text-muted">Connections fired this session</p>
          <SessionCounter className="mt-0.5 text-[15px]" />
        </div>
        <p className="min-w-0 max-w-full truncate text-[13px] text-muted sm:max-w-[55%]">
          {last ? (
            <>
              <span className="tnum font-mono text-[11px]">{fmtT(last.t)}</span>{" "}
              <b className="font-medium text-ink">
                {last.from} → {last.to}
              </b>{" "}
              · {last.summary}
            </>
          ) : connected ? (
            "Release the order in the cockpit and watch the lines light up."
          ) : (
            "The simulation is not running. The map shows the structure."
          )}
        </p>
      </div>

      <div className="overflow-hidden rounded-xl border border-line bg-bg">
        <svg viewBox="0 0 1000 500" className="block w-full select-none" role="img" aria-label="System map by ISA-95 level">
          <defs>
            <marker id="arr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L8,4 L0,8 z" fill="var(--accent)" />
            </marker>
          </defs>
          {LEVELS.map((l) => (
            <g key={l.label}>
              <line x1={10} x2={830} y1={l.y - 12} y2={l.y - 12} stroke="var(--line)" strokeDasharray="2 4" />
              <text x={12} y={l.y + 16} fontSize={11} fill="var(--faint)" fontWeight={500}>
                {l.label}
              </text>
            </g>
          ))}
          {/* Backbone bus */}
          <rect x={BUS.x} y={BUS.y} width={BUS.w} height={BUS.h} rx={8} fill={live.some((l) => l.a === "Backbone" || l.b === "Backbone") ? "var(--transfer-soft)" : "var(--surface)"} stroke="var(--line)" />
          <text x={BUS.x + 14} y={BUS.y + 19} fontSize={12} fontWeight={600} fill="var(--ink)">
            Shared event backbone
          </text>
          <text x={BUS.x + 172} y={BUS.y + 19} fontSize={11} fill="var(--muted)">
            EPCIS 2.0 custody events and status, one adapter per system
          </text>
          {/* Static structure */}
          {STATIC.map(([a, b]) => (
            <path key={`${a}|${b}`} d={edgePath(a, b).d} fill="none" stroke="var(--line)" strokeWidth={1.25} />
          ))}
          {MODEL_ONLY.map(([a, b]) => (
            <path key={`${a}|${b}`} d={edgePath(a, b).d} fill="none" stroke="#b8c0cc" strokeWidth={1.25} strokeDasharray="4 4" />
          ))}
          {/* Nodes */}
          {NODES.map((n) => {
            const h = hot.get(n.id);
            const c = counts.get(n.id) ?? 0;
            return (
              <g key={n.id} role="button" tabIndex={0} aria-label={`Open ${n.label}`} onClick={() => setOpen(n.id)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setOpen(n.id)} className="cursor-pointer outline-none">
                <rect
                  x={n.x}
                  y={n.y}
                  width={n.w}
                  height={n.h}
                  rx={10}
                  fill={h === "to" ? "var(--accent-soft)" : "var(--bg)"}
                  stroke={h ? "var(--accent)" : open === n.id ? "var(--ink)" : n.device ? "var(--line)" : "#cfd5dd"}
                  strokeWidth={h ? 2 : 1.25}
                  strokeDasharray={n.modelOnly && !h && open !== n.id ? "4 3" : undefined}
                  className="transition-[fill,stroke] duration-300"
                />
                <text x={n.x + 11} y={n.y + 23} fontSize={13} fontWeight={600} fill="var(--ink)">
                  {n.label}
                </text>
                <text x={n.x + 11} y={n.y + 41} fontSize={10.5} fill="var(--muted)">
                  {n.sub}
                </text>
                {c > 0 && (
                  <g>
                    <rect x={n.x + n.w - 28} y={n.y + n.h - 22} width={22} height={15} rx={7.5} fill="var(--surface-2)" />
                    <text x={n.x + n.w - 17} y={n.y + n.h - 11} fontSize={10} textAnchor="middle" fill="var(--muted)" className="tnum">
                      {c}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
          {/* Live edges */}
          {live.map((l, i) => {
            const { d, mid } = edgePath(l.a, l.b, (i % 3) * 6);
            const label = `${l.m.standard ?? ""} · ${l.m.conn ?? ""}`;
            const w = label.length * 6.1 + 16;
            return (
              <g key={l.key} className="anim-toast">
                <path d={d} fill="none" stroke="var(--accent)" strokeWidth={2.5} className="edge-live" markerEnd="url(#arr)" />
                <g transform={`translate(${mid.x - w / 2},${mid.y - 11})`}>
                  <rect width={w} height={22} rx={11} fill="var(--bg)" stroke="var(--accent)" />
                  <text x={w / 2} y={15} fontSize={11} fontWeight={600} textAnchor="middle" fill="var(--accent)">
                    {label}
                  </text>
                </g>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:hidden">
        {NODES.map((n) => (
          <button key={n.id} onClick={() => setOpen(n.id)} className={`rounded-lg border px-3 py-2 text-left text-[13px] ${hot.has(n.id) ? "border-accent bg-accent-soft" : "border-line"}`}>
            <span className="block font-medium">{n.label}</span>
            <span className="block truncate text-xs text-muted">{n.sub}</span>
          </button>
        ))}
      </div>
      <p className="hidden text-xs text-muted sm:block">
        Click a system to see its live records and connections. People sign in the custody app; their signature lands in WMS, MES or LIMS. Dashed
        systems and links are in the data model but not in the simulation yet: {MODEL_ONLY.map(([a, b, what]) => `${BY_ID.get(a)?.label} → ${BY_ID.get(b)?.label ?? "backbone"} (${what})`).join(", ")}.
      </p>

      {open && <Drawer id={open} onClose={() => setOpen(null)} />}
    </div>
  );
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
      const a = nodeFor(m.from, m);
      const b = nodeFor(m.to, m);
      if (id === "MAL-2") return m.from === "Building" || m.to === "Building";
      if (id === "People") return m.from === "People" || m.to === "People";
      return a === id || b === id;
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
            <p className="text-xs text-muted">{n.sub}</p>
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
                <Chip tone="accent" dot>
                  {(robot.state ?? "").toLowerCase().replace("_", " ")}
                </Chip>
              </p>
              <p className="mt-1">{robot.task || "No task"}</p>
              {typeof robot.battery === "number" && <p className="tnum mt-1 text-xs text-muted">Battery {robot.battery}% {robot.node ? `· at ${robot.node}` : ""}</p>}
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
                <span className="font-mono">{(erp.materialDocs ?? []).map((d) => d.mvt).join(" · ") || "none yet"}</span>
              </p>
            </div>
          )}
          <div>
            <h3 className="mb-2 text-[13px] font-semibold">Latest records</h3>
            {n.modelOnly ? (
              <p className="text-sm text-muted">The simulation sends this system no messages yet. Its entities and links are in the data model.</p>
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
          {!n.device && !n.modelOnly && <SystemConnections system={n.layer} />}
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
