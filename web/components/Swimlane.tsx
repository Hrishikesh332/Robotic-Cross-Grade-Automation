"use client";

import { useState, type ReactNode } from "react";
import { CHECKPOINTS } from "@/lib/content";
import { CheckpointDetail } from "@/components/CheckpointDetail";

const CP: { id: string; x: number; y: number; label: string; sub?: string; lx?: number; ly?: number; anchor?: "start" | "middle" }[] = [
  { id: "1a", x: 830, y: 115, label: "Release cart", sub: "Kardex pick station" },
  { id: "1b", x: 950, y: 300, label: "Airlock", sub: "automated cycle" },
  { id: "1c", x: 1070, y: 300, label: "Accept", sub: "line or machine" },
  { id: "2a", x: 1310, y: 300, label: "Release sample", ly: 268 },
  { id: "Ra", x: 1370, y: 230, label: "Release returns", lx: 1395, ly: 262, anchor: "start" },
  { id: "2b", x: 1430, y: 430, label: "Accept sample" },
  { id: "Rb", x: 1550, y: 115, label: "Accept returns", sub: "stock or quarantine" },
  { id: "3", x: 1670, y: 430, label: "Approve", sub: "result", lx: 1696, ly: 426, anchor: "start" },
];
const WAREHOUSE = new Set(["1a", "Rb"]);

const BOXES = [
  { x: 180, y: 90, t: "Receive", s: "into quarantine" },
  { x: 420, y: 90, t: "Put away", s: "into the Kardex" },
  { x: 540, y: 90, t: "Pick to cart", s: "Kardex, MoMa" },
  { x: 660, y: 90, t: "Seal cart", s: "scan every lot" },
  { x: 420, y: 275, t: "Order released", s: "ERP → MES → WMS" },
  { x: 1140, y: 275, t: "Make, sample", s: "eBR step" },
  { x: 1620, y: 275, t: "eBR records", s: "next step" },
  { x: 1500, y: 405, t: "Test", s: "prep, HPLC" },
  { x: 300, y: 515, t: "Release lot", s: "LIMS → WMS" },
  { x: 1620, y: 515, t: "Disposition", s: "QA decides lot" },
];

const LANES = [
  { cls: "lane-wh", y: 40, h: 150, name: "Warehouse", sub: "WMS, operators", us: true },
  { cls: "lane-mfg", y: 190, h: 180, name: "Manufacturing", sub: "MES, eBR" },
  { cls: "lane-qc", y: 370, h: 120, name: "QC lab", sub: "LIMS, orchestrator" },
  { cls: "lane-qa", y: 490, h: 100, name: "QA", sub: "disposition" },
];

export function Swimlane() {
  const [sel, setSel] = useState("1a");
  const cp = CHECKPOINTS.find((c) => c.id === sel)!;

  return (
    <div>
      <div className="overflow-x-auto rounded-xl border border-line [scrollbar-width:thin]">
        <svg viewBox="0 0 1760 680" className="dg block h-auto w-full min-w-[1100px]" role="img" aria-label="Swimlane workflow across warehouse, manufacturing, QC lab and QA with signed checkpoints at every change of custody, each publishing a custody event to the shared event backbone.">
          <defs>
            <marker id="sw-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0,0L10,5L0,10z" className="ah" />
            </marker>
            <marker id="sw-r" viewBox="0 0 10 10" refX="2" refY="5" markerWidth="4" markerHeight="4" orient="auto">
              <path d="M0,0L10,5L0,10z" className="ah-ink" />
            </marker>
          </defs>

          {LANES.map((l) => (
            <g key={l.name}>
              <rect className={l.cls} x="0" y={l.y} width="1760" height={l.h} />
              <text className="ln" x="24" y={l.y + 34}>{l.name}</text>
              <text className="ls" x="24" y={l.y + 54}>{l.sub}</text>
              {l.us && (
                <g>
                  <rect x="24" y={l.y + 66} width="68" height="20" rx="10" fill="var(--bg)" />
                  <text x="58" y={l.y + 80} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--accent)">our team</text>
                </g>
              )}
            </g>
          ))}
          <line x1="170" y1="40" x2="170" y2="590" stroke="var(--line)" />

          {[
            [230, "Inbound"],
            [590, "Kit for the order"],
            [950, "Handover 1 · materials"],
            [1370, "Handover 2 (sample) and returns"],
            [1650, "Handover 3 · result"],
          ].map(([x, t]) => (
            <text key={t} className="who" x={x} y="24" textAnchor="middle">{t}</text>
          ))}

          {/* Data flows */}
          <path className="da" d="M230,140V540H298" markerEnd="url(#sw-a)" />
          <text className="al" x="238" y="415">lot sampled</text>
          <path className="da" d="M350,515V135Q350,115 370,115H418" markerEnd="url(#sw-a)" />
          <text className="al" x="358" y="415">released</text>
          <path className="da" d="M520,300H590V142" markerEnd="url(#sw-a)" />
          <text className="al" x="598" y="236">kit request</text>
          <path className="da" d="M1670,412V327" markerEnd="url(#sw-a)" />
          <text className="al" x="1678" y="374">result</text>
          <path className="da" d="M1670,452V513" markerEnd="url(#sw-a)" />
          <path className="da" d="M1618,540H402" markerEnd="url(#sw-a)" />
          <rect className="lbg" x="560" y="530" width="400" height="20" rx="4" />
          <text className="al" x="760" y="544" textAnchor="middle">lot status back to WMS, checked again at pick and at 1a</text>

          {/* In-area flows */}
          <path className="ar" d="M520,115H538" markerEnd="url(#sw-a)" />
          <path className="ar" d="M640,115H658" markerEnd="url(#sw-a)" />
          <path className="ar" d="M760,115H808" markerEnd="url(#sw-a)" />
          <path className="ar" d="M1088,300H1138" markerEnd="url(#sw-a)" />
          <path className="ar" d="M1240,300H1288" markerEnd="url(#sw-a)" />
          <path className="ar" d="M1190,275V230H1348" markerEnd="url(#sw-a)" />
          <text className="al" x="1270" y="222" textAnchor="middle">order close-out</text>
          <path className="ar" d="M1448,430H1498" markerEnd="url(#sw-a)" />
          <path className="ar" d="M1600,430H1648" markerEnd="url(#sw-a)" />

          {/* Robot roads */}
          <path className="road" d="M849,115H880Q900,115 900,135V280Q900,300 920,300H928" markerEnd="url(#sw-r)" />
          <text className="al" x="910" y="214">MoMa,</text>
          <text className="al" x="910" y="228">sealed cart</text>
          <path className="road" d="M969,300H1048" markerEnd="url(#sw-r)" />
          <text className="al" x="1010" y="286" textAnchor="middle">Sterimove</text>
          <path className="road" d="M1310,319V410Q1310,430 1330,430H1408" markerEnd="url(#sw-r)" />
          <text className="al" x="1320" y="392">robot, locked</text>
          <text className="al" x="1320" y="406">logged box</text>
          <path className="road" d="M1389,230H1460Q1480,230 1480,210V135Q1480,115 1500,115H1528" markerEnd="url(#sw-r)" />
          <text className="al" x="1490" y="170">robot</text>

          {BOXES.map((b) => (
            <g key={b.t}>
              <rect className="bx" x={b.x} y={b.y} width="100" height="50" rx="8" />
              <text className="bt" x={b.x + 50} y={b.y + 22} textAnchor="middle">{b.t}</text>
              <text className="bs" x={b.x + 50} y={b.y + 38} textAnchor="middle">{b.s}</text>
            </g>
          ))}

          {CP.map((c) => {
            const isSel = sel === c.id;
            const wh = WAREHOUSE.has(c.id);
            const fill = isSel ? "var(--accent)" : wh ? "var(--accent-soft)" : "var(--bg)";
            const stroke = isSel || wh ? "var(--accent)" : "var(--ink)";
            const lx = c.lx ?? c.x;
            const ly = c.ly ?? c.y + 36;
            return (
              <g
                key={c.id}
                role="button"
                tabIndex={0}
                aria-pressed={isSel}
                aria-label={`Checkpoint ${c.id}, ${c.label}`}
                onClick={() => setSel(c.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSel(c.id);
                  }
                }}
                className="cursor-pointer outline-none [&:focus-visible>circle:first-child]:stroke-[var(--accent)]"
              >
                <circle cx={c.x} cy={c.y} r="26" fill="transparent" stroke={isSel ? "var(--accent)" : "transparent"} strokeOpacity=".3" strokeWidth="6" />
                <circle cx={c.x} cy={c.y} r="18" fill={fill} stroke={stroke} strokeWidth="2.5" />
                <text x={c.x} y={c.y + 4} textAnchor="middle" fontSize="12" fontWeight="700" fill={isSel ? "var(--bg)" : "currentColor"} className="font-mono">
                  {c.id}
                </text>
                <text x={lx} y={ly} textAnchor={c.anchor ?? "middle"} fontSize="12.5" fontWeight="600" fill="currentColor">{c.label}</text>
                {c.sub && <text className="bs" x={lx} y={ly + 15} textAnchor={c.anchor ?? "middle"}>{c.sub}</text>}
              </g>
            );
          })}

          {/* Backbone */}
          <rect x="0" y="610" width="1760" height="56" fill="var(--ink)" />
          <text x="24" y="635" fontSize="14" fontWeight="600" fill="var(--bg)">Shared event backbone</text>
          <text x="24" y="653" fontSize="12" fill="var(--bg)" opacity=".7">custody events, EPCIS 2.0, archived</text>
          {CP.map((c) => (
            <g key={c.id}>
              <line x1={c.x} y1={c.y + 20} x2={c.x} y2="610" stroke="var(--ink)" strokeOpacity=".12" strokeDasharray="2 4" />
              <rect x={c.x - 14} y="628" width="28" height="20" rx="4" fill={sel === c.id ? "var(--accent)" : "var(--bg)"} fillOpacity={sel === c.id ? 1 : 0.15} />
              <text x={c.x} y="642" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="var(--bg)" className="font-mono">{c.id}</text>
            </g>
          ))}
        </svg>
      </div>

      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
        <Legend icon={<span className="h-1.5 w-8 rounded-full bg-ink" />}>A carrier moves the item</Legend>
        <Legend icon={<span className="w-8 border-t border-muted" />}>Work inside one area</Legend>
        <Legend icon={<span className="w-8 border-t border-dashed border-muted" />}>Data between systems</Legend>
        <Legend icon={<span className="size-3.5 rounded-full border-2 border-ink" />}>Signed checkpoint</Legend>
        <Legend icon={<span className="size-3.5 rounded-full border-2 border-accent bg-accent-soft" />}>Warehouse checkpoint</Legend>
      </div>
      <p className="mt-2 text-sm text-muted md:hidden">Scroll sideways to see the whole flow.</p>

      <div className="mt-8">
        <CheckpointDetail cp={cp} />
      </div>
    </div>
  );
}

function Legend({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className="inline-flex w-8 items-center justify-center">{icon}</span>
      {children}
    </span>
  );
}
