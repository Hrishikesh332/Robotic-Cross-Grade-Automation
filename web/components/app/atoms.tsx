import type { ReactNode } from "react";
import { EXCEPTION_PHASES, PHASE_LABEL, type SimState } from "@/lib/sim";
import { Icon } from "@/components/app/Icon";

export type Tone = "neutral" | "accent" | "ok" | "warn" | "alert" | "transfer";

const CHIP: Record<Tone, string> = {
  neutral: "bg-surface-2 text-muted",
  accent: "bg-accent-soft text-accent",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  alert: "bg-alert-soft text-alert",
  transfer: "bg-transfer-soft text-transfer",
};
/**
 * A status badge. The colour carries the status, so there is no leading dot;
 * `dot` is accepted for older call sites and ignored.
 */
export function Chip({ tone = "neutral", children, className = "" }: { tone?: Tone; dot?: boolean; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ${CHIP[tone]} ${className}`}>{children}</span>;
}

/** The run's state in one chip: waiting on a person, exception, done or moving. */
export function phaseTone(sim: SimState | null): { tone: Tone; label: string } {
  const phase = sim?.phase;
  if (!phase) return { tone: "neutral", label: "Offline" };
  if (phase === "closed") {
    if (sim?.outcome === "delivered") return { tone: "ok", label: "Delivered" };
    if (sim?.outcome === "diverted") return { tone: "alert", label: "Diverted to quarantine" };
    if (sim?.outcome === "rejected") return { tone: "alert", label: "Rejected at Line 2" };
    if (sim?.outcome === "blocked") return { tone: "alert", label: "Blocked at 1a" };
    return { tone: "neutral", label: "Closed" };
  }
  if (EXCEPTION_PHASES.has(phase)) return { tone: phase === "await_quarantine" ? "warn" : "alert", label: PHASE_LABEL[phase] ?? phase };
  if (phase.startsWith("await_")) return { tone: "warn", label: PHASE_LABEL[phase] ?? phase };
  if (phase === "idle") return { tone: "neutral", label: "Ready" };
  return { tone: "accent", label: PHASE_LABEL[phase] ?? phase };
}

/** The icon for each role (keyed by its initials): what the person, or the machine, works with. */
const ROLE_ICON: Record<string, string> = {
  PL: "role-planner",      // production planner: the schedule
  WO: "role-warehouse",    // warehouse operator: boxes on a pallet
  LO: "role-line",         // line operator: a filled vial
  QC: "role-qc",           // QC coordinator: sample tubes in a rack
  QR: "role-reviewer",     // QC reviewer: a checked result sheet
  PS: "role-supervisor",   // production supervisor: signs the batch record
  FC: "role-flow",         // flow controller: routes on a control screen
  AL: "role-airlock",      // airlock MAL-2, automatic: its two doors
  OB: "role-observer",     // observer: watches
};

/** A round badge for a role: its icon, or the initials for a role without one. The role's name sits beside it. */
export function Avatar({ initials, tone = "accent", size = "md" }: { initials: string; tone?: Tone; size?: "sm" | "md" }) {
  const s = size === "sm" ? "size-7 text-[11px]" : "size-10 text-sm";
  const icon = ROLE_ICON[initials];
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-full font-semibold ${s} ${CHIP[tone]}`}>
      {icon ? <Icon name={icon} className={size === "sm" ? "size-4" : "size-5"} /> : initials}
    </span>
  );
}

export { ConnLink } from "@/components/app/details";

/** A titled panel. A long aside wraps under the title instead of squeezing it or running into it. */
export function Card({ title, aside, children, className = "", pad = true }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`min-w-0 rounded-xl border border-line bg-bg ${className}`}>
      {(title || aside) && (
        <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-4 py-2.5">
          <h2 className="min-w-0 text-[13px] font-semibold">{title}</h2>
          {aside && <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted">{aside}</div>}
        </header>
      )}
      <div className={pad ? "p-4" : ""}>{children}</div>
    </section>
  );
}

/** Label and value pairs in an object-page header. */
export function Facts({ items, cols = 4 }: { items: { k: string; v: ReactNode }[]; cols?: 2 | 4 }) {
  return (
    <dl className={`grid grid-cols-2 gap-x-6 gap-y-3 ${cols === 4 ? "sm:grid-cols-4" : ""}`}>
      {items.map((f) => (
        <div key={f.k} className="min-w-0">
          <dt className="text-xs text-muted">{f.k}</dt>
          <dd className="tnum mt-0.5 text-sm font-medium [overflow-wrap:anywhere]">{f.v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Status steps such as CRTD → REL → PCNF. */
export function StatusSteps({ steps, current }: { steps: string[]; current?: string }) {
  const i = current ? steps.indexOf(current) : -1;
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      {steps.map((s, k) => (
        <span key={s} className="inline-flex items-center gap-1">
          <span
            className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-medium ${
              k === i ? "bg-accent text-white" : k < i ? "bg-ok-soft text-ok" : "bg-surface-2 text-faint"
            }`}
          >
            {s}
          </span>
          {k < steps.length - 1 && <span aria-hidden className="text-faint">→</span>}
        </span>
      ))}
    </span>
  );
}

const BAR: Record<Tone, string> = {
  neutral: "bg-faint",
  accent: "bg-accent",
  ok: "bg-ok",
  warn: "bg-warn",
  alert: "bg-alert",
  transfer: "bg-transfer",
};

/** A thin progress bar: how far a run, an order or a sample got. */
export function Progress({ done, total, tone = "accent", label, className = "" }: { done: number; total: number; tone?: Tone; label: string; className?: string }) {
  const pct = total ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <span className="shrink-0 text-xs text-muted">{label}</span>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className="h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-surface-2"
      >
        <div className={`h-full rounded-full transition-[width] duration-500 ${BAR[tone]}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="tnum shrink-0 text-xs font-medium text-ink">
        {done}
        <span className="font-normal text-muted"> of {total}</span>
      </span>
    </div>
  );
}

/**
 * The header of an object page: what the object is, its id, its state on the right,
 * its key facts, and a progress footer that ticks as the run moves.
 */
export function ObjectHeader({
  eyebrow,
  title,
  sub,
  status,
  facts,
  progress,
  children,
}: {
  eyebrow: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  status?: ReactNode;
  facts?: { k: string; v: ReactNode }[];
  progress?: { done: number; total: number; label: string; tone?: Tone; note?: ReactNode };
  children?: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-line bg-bg">
      <div className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <p className="text-xs text-muted">{eyebrow}</p>
            <p className="tnum mt-0.5 text-2xl font-semibold tracking-tight">{title}</p>
            {sub && <p className="mt-1 max-w-[62ch] text-[13px] text-muted">{sub}</p>}
          </div>
          {status && <div className="flex flex-wrap items-center gap-2">{status}</div>}
        </div>
        {facts && (
          <div className="mt-5">
            <Facts items={facts} />
          </div>
        )}
        {children}
      </div>
      {progress && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 border-t border-line bg-surface/60 px-5 py-2.5">
          <Progress {...progress} className="min-w-[240px] flex-1" />
          {progress.note && <span className="text-xs text-muted">{progress.note}</span>}
        </div>
      )}
    </section>
  );
}

/**
 * A measured value against its specification. The green band is the specification;
 * the marker is the result. Empty until a value arrives.
 */
export function SpecBar({ value, lo, hi, unit, label }: { value?: number | null; lo: number; hi: number; unit: string; label?: string }) {
  const span = hi - lo || 1;
  const min = lo - span * 0.75;
  const max = hi + span * 0.75;
  const at = (v: number) => `${Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100))}%`;
  const has = typeof value === "number";
  const pass = has && value >= lo && value <= hi;
  return (
    <div>
      {label && (
        <div className="mb-1.5 flex items-baseline justify-between gap-3 text-xs">
          <span className="text-muted">{label}</span>
          <span className="tnum text-muted">
            Spec {lo.toFixed(1)}–{hi.toFixed(1)} {unit}
          </span>
        </div>
      )}
      <div className="relative h-6" aria-label={has ? `${value} ${unit}, specification ${lo} to ${hi} ${unit}` : `Specification ${lo} to ${hi} ${unit}, no result yet`}>
        <div className="absolute inset-x-0 top-2 h-2 rounded-full bg-surface-2" />
        <div className="absolute top-2 h-2 rounded-full bg-ok/25" style={{ left: at(lo), width: `calc(${at(hi)} - ${at(lo)})` }} />
        {has && (
          <div className="absolute top-0 h-6 -translate-x-1/2" style={{ left: at(value) }}>
            <span className={`absolute left-1/2 top-0 h-6 w-0.5 -translate-x-1/2 rounded-full ${pass ? "bg-ok" : "bg-alert"}`} />
            <span className={`absolute left-1/2 top-1.5 size-3 -translate-x-1/2 rounded-full border-2 border-white ${pass ? "bg-ok" : "bg-alert"} shadow`} />
          </div>
        )}
      </div>
      <div className="tnum relative mt-0.5 h-4 text-[11px] text-faint">
        <span className="absolute -translate-x-1/2" style={{ left: at(lo) }}>
          {lo.toFixed(1)}
        </span>
        <span className="absolute -translate-x-1/2" style={{ left: at(hi) }}>
          {hi.toFixed(1)}
        </span>
      </div>
    </div>
  );
}

export function PageTitle({ eyebrow, title, children, aside }: { eyebrow?: string; title: ReactNode; children?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pb-5">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-xs font-medium text-muted">{eyebrow}</p>}
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {children && <p className="mt-1 max-w-[70ch] text-sm text-muted">{children}</p>}
      </div>
      {aside}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-sm text-muted">{children}</p>;
}

const STD_TONE: Record<string, string> = {
  "ISA-95 (B2MML)": "text-accent bg-accent-soft",
  "VDA 5050": "text-ok bg-ok-soft",
  "OPC UA": "text-warn bg-warn-soft",
  "OPC UA LADS": "text-warn bg-warn-soft",
  "EPCIS 2.0": "text-transfer bg-transfer-soft",
  "SiLA 2": "text-[#0e7490] bg-[#ecfeff]",
  AnIML: "text-[#0e7490] bg-[#ecfeff]",
  "SAP standard connection": "text-[#1d4ed8] bg-[#eef2ff]",
};

export function Std({ s }: { s?: string }) {
  if (!s) return null;
  return <span className={`inline-flex whitespace-nowrap rounded px-1.5 py-px text-[11px] font-medium ${STD_TONE[s] ?? "bg-surface-2 text-muted"}`}>{s}</span>;
}
