"use client";

import { useState } from "react";
import { Card, Chip, ConnLink, Empty, SpecBar, StatusSteps } from "@/components/app/atoms";
import { EQUIPMENT } from "@/lib/site";
import type { MesSnap } from "@/lib/sim";
import { PHASE_BY_ID, useMes, wall } from "@/components/mes/shared";
import { MASTER_RECIPE } from "@/lib/site";

/** A limit of the master recipe, so the charts follow site_data.json, not numbers typed here. */
function limit(pid: string, name: string) {
  const p = PHASE_BY_ID.get(pid)?.ph.params.find((x) => x.name === name);
  return { lo: p?.min, hi: p?.max, target: p?.target != null ? Number(p.target) : undefined };
}

const FILL = limit("P5.2.1", "Fill volume");
const LO = FILL.lo ?? 0;
const HI = FILL.hi ?? 0;
const SET = limit("P5.1.1", "Fill volume set point").target ?? (LO + HI) / 2;
const PH = limit("P3.5.1", "pH");
const VOL = limit("P3.5.2", "Final volume");
const OSMO = limit("P3.5.3", "Osmolality");
const BUBBLE = limit("P4.1.1", "Bubble point").lo;
const UNITS = MASTER_RECIPE.theoreticalUnits;
const PACKML = ["IDLE", "EXECUTE", "COMPLETE"];

/** Line 2 as MES sees it: the equipment gate, the vessel and filter values, the filler and its fill-weight checks. */
export function Line() {
  const mes = useMes();
  return (
    <div className="space-y-4">
      <Gate mes={mes} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Bulk mes={mes} />
        <Filler mes={mes} />
      </div>
      <FillWeights mes={mes} />
    </div>
  );
}

function Gate({ mes }: { mes: MesSnap | null }) {
  const ids = PHASE_BY_ID.get("P1.2.1")?.ph.resources ?? [];
  const gate = new Map((mes?.gate ?? []).map((g) => [g.id, g]));
  const tone = { ok: "ok", warn: "warn", block: "alert" } as const;
  return (
    <Card
      title="Equipment gate"
      aside={
        mes?.gate.length ? `${mes.gate.filter((g) => g.result !== "block").length} of ${mes.gate.length} fit for use` : "Runs at line preparation"
      }
      pad={false}
    >
      <ul className="grid divide-y divide-line sm:grid-cols-2 sm:divide-y-0">
        {ids.map((id, i) => {
          const g = gate.get(id);
          const eq = EQUIPMENT.find((e) => e.id === id);
          return (
            <li key={id} className={`px-4 py-2.5 text-[13px] ${i > 1 ? "sm:border-t sm:border-line" : ""} ${i % 2 ? "sm:border-l sm:border-line" : ""}`}>
              <div className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="font-mono text-xs text-muted">{id}</span>
                  <span className="block truncate font-medium">{g?.name ?? eq?.name ?? id}</span>
                </span>
                {g && <Chip tone={tone[g.result]}>{g.result === "ok" ? "Fit" : g.result === "warn" ? "Warning" : "Blocked"}</Chip>}
              </div>
              <p className="mt-0.5 text-xs text-muted">{g?.qualification ?? eq?.qualification}</p>
              {g?.notes.map((n) => (
                <p key={n} className="mt-0.5 text-xs text-warn">
                  {n}
                </p>
              ))}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function num(mes: MesSnap | null, pid: string, k: string) {
  const v = mes?.phases[pid]?.v?.[k];
  return typeof v === "number" ? v : null;
}

function Bulk({ mes }: { mes: MesSnap | null }) {
  const pre = num(mes, "P4.1.1", "Bubble point");
  const post = num(mes, "P4.3.1", "Bubble point");
  return (
    <Card title="Bulk in VSL-L2 and filter FIT-L2" aside={<span className="flex gap-1.5"><ConnLink id="M02" /><ConnLink id="M04" /></span>}>
      <div className="space-y-4">
        <SpecBar label="pH before filtration (CPP)" value={num(mes, "P3.5.1", "pH")} lo={PH.lo ?? 0} hi={PH.hi ?? 0} unit="" />
        <SpecBar label="Final volume, L" value={num(mes, "P3.5.2", "Final volume")} lo={VOL.lo ?? 0} hi={VOL.hi ?? 0} unit="L" />
        <SpecBar label="Osmolality, mOsm/kg" value={num(mes, "P3.5.3", "Osmolality")} lo={OSMO.lo ?? 0} hi={OSMO.hi ?? 0} unit="mOsm/kg" />
        <dl className="grid grid-cols-2 gap-3 text-[13px]">
          <div className="rounded-lg border border-line px-3 py-2">
            <dt className="text-xs text-muted">Bubble point before use (PUPSIT)</dt>
            <dd className="tnum mt-0.5 font-semibold">{pre != null && `${pre} bar `}<span className="text-xs font-normal text-muted">{pre != null ? "" : "Limit "}≥ {BUBBLE} bar</span></dd>
          </div>
          <div className="rounded-lg border border-line px-3 py-2">
            <dt className="text-xs text-muted">Bubble point after use</dt>
            <dd className="tnum mt-0.5 font-semibold">{post != null && `${post} bar `}<span className="text-xs font-normal text-muted">{post != null ? "" : "Limit "}≥ {BUBBLE} bar</span></dd>
          </div>
        </dl>
        <p className="text-xs text-muted">
          Bioburden before filtration · {mes?.phases["P3.5.4"]?.s === "open" ? "sample S-24117-010 in LIMS, result in 3 to 5 days, open for QA." : "taken after make-up to volume."}
        </p>
      </div>
    </Card>
  );
}

function Filler({ mes }: { mes: MesSnap | null }) {
  const f = mes?.filler;
  const share = f ? Math.min(1, f.filled / f.target) : 0;
  return (
    <Card title="FILLER-L2" aside={<span className="flex items-center gap-1.5"><span className="text-xs text-muted">PackML</span><ConnLink id="M05" /><ConnLink id="M06" /></span>}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatusSteps steps={PACKML} current={f?.state ?? "IDLE"} />
        <span className="tnum text-xs text-muted">{f ? `${f.hours} of ~8.1 h fill` : ""}</span>
      </div>
      <div className="mt-4">
        <div className="flex items-baseline justify-between text-xs text-muted">
          <span>Vials filled</span>
          <span className="tnum">
            <b className="text-base font-semibold text-ink">{(f?.filled ?? 0).toLocaleString("en-GB")}</b> of {(f?.target ?? UNITS).toLocaleString("en-GB")}
          </span>
        </div>
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={f?.filled ?? 0} aria-valuemax={f?.target ?? UNITS} aria-label="Vials filled">
          <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${share * 100}%` }} />
        </div>
      </div>
      {f && f.filled > 0 && (
      <dl className="mt-4 grid grid-cols-3 gap-3 text-[13px]">
        {[
          ["Good", f?.good ?? 0],
          ["Rejected", f?.rejected ?? 0],
          ["IPC samples", f?.samples ?? 0],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg border border-line px-3 py-2">
            <dt className="text-xs text-muted">{k}</dt>
            <dd className="tnum mt-0.5 font-semibold">{Number(v).toLocaleString("en-GB")}</dd>
          </div>
        ))}
      </dl>
      )}
    </Card>
  );
}

/** Fill-weight checks: the mean of 10 vials every half hour against the recipe limit, with the range of the ten as a whisker. */
function FillWeights({ mes }: { mes: MesSnap | null }) {
  const checks = mes?.checks ?? [];
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const W = 720;
  const H = 220;
  const P = { l: 44, r: 16, t: 14, b: 28 };
  const pad = (HI - LO) / 4;
  const ymin = LO - pad;
  const ymax = HI + pad;
  const xmax = 8.5;
  const x = (h: number) => P.l + (h / xmax) * (W - P.l - P.r);
  const y = (v: number) => P.t + (1 - (v - ymin) / (ymax - ymin)) * (H - P.t - P.b);
  const hv = hover != null ? checks[hover] : null;
  return (
    <Card
      title={`Fill-weight checks${checks.length ? ` (${checks.length})` : ""}`}
      aside={
        <button onClick={() => setTable((v) => !v)} className="text-xs text-muted hover:text-accent">
          {table ? "Show chart" : "Show table"}
        </button>
      }
    >
      {!checks.length ? (
        <Empty>The checks start when the filler goes to EXECUTE.</Empty>
      ) : table ? (
        <table className="w-full text-left text-[13px]">
          <thead className="text-xs text-muted">
            <tr className="border-b border-line">
              <th className="py-1.5 font-medium">#</th>
              <th className="py-1.5 font-medium">Fill time</th>
              <th className="py-1.5 font-medium">Mean</th>
              <th className="py-1.5 font-medium">Lowest–highest</th>
              <th className="py-1.5 font-medium">Recorded</th>
            </tr>
          </thead>
          <tbody className="tnum divide-y divide-line">
            {checks.map((c, i) => (
              <tr key={i}>
                <td className="py-1">{i + 1}</td>
                <td className="py-1">{c.h} h</td>
                <td className={`py-1 font-medium ${c.mean < LO || c.mean > HI ? "text-alert" : ""}`}>{c.mean} mL</td>
                <td className="py-1">
                  {c.min}–{c.max} mL
                </td>
                <td className="py-1 font-mono text-xs">{wall(c.t)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Fill-weight means, ${checks.length} checks, all between ${Math.min(...checks.map((c) => c.mean))} and ${Math.max(...checks.map((c) => c.mean))} mL`}>
            <rect x={P.l} y={y(HI)} width={W - P.l - P.r} height={y(LO) - y(HI)} className="fill-ok-soft" />
            {[LO, SET, HI].map((v) => (
              <g key={v}>
                <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} className={v === SET ? "stroke-line" : "stroke-ok/50"} strokeDasharray={v === SET ? "3 3" : undefined} />
                <text x={P.l - 6} y={y(v) + 3.5} textAnchor="end" className="fill-muted text-[10px]">
                  {v.toFixed(2)}
                </text>
              </g>
            ))}
            {[0, 2, 4, 6, 8].map((h) => (
              <text key={h} x={x(h)} y={H - 8} textAnchor="middle" className="fill-muted text-[10px]">
                {h} h
              </text>
            ))}
            <text x={W - P.r} y={y(HI) - 4} textAnchor="end" className="fill-ok text-[10px]">
              Limit {LO}–{HI} mL
            </text>
            <polyline points={checks.map((c) => `${x(c.h)},${y(c.mean)}`).join(" ")} fill="none" className="stroke-accent/40" strokeWidth={1.5} />
            {checks.map((c, i) => {
              const bad = c.mean < LO || c.mean > HI;
              return (
                <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                  <line x1={x(c.h)} x2={x(c.h)} y1={y(c.max)} y2={y(c.min)} className="stroke-faint" strokeWidth={1} />
                  <circle cx={x(c.h)} cy={y(c.mean)} r={hover === i ? 5.5 : 4} className={`${bad ? "fill-alert" : "fill-accent"} stroke-white`} strokeWidth={2} />
                  <rect x={x(c.h) - 12} y={P.t} width={24} height={H - P.t - P.b} fill="transparent" />
                </g>
              );
            })}
          </svg>
          {hv && hover != null && (
            <div
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs shadow-[0_8px_24px_-12px_rgb(15_23_42/0.3)]"
              style={{ left: `${(x(hv.h) / W) * 100}%`, top: `${(y(hv.max) / H) * 100}%` }}
            >
              <p className="font-medium">Check {hover + 1} at {hv.h} h</p>
              <p className="tnum text-muted">
                Mean <b className="text-ink">{hv.mean} mL</b>, range {hv.min}–{hv.max}
              </p>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
