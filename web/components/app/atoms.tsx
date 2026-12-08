import Link from "next/link";
import type { ReactNode } from "react";
import { EXCEPTION_PHASES, PHASE_LABEL, type SimState } from "@/lib/sim";

export type Tone = "neutral" | "accent" | "ok" | "warn" | "alert" | "transfer";

const CHIP: Record<Tone, string> = {
  neutral: "bg-surface-2 text-muted",
  accent: "bg-accent-soft text-accent",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  alert: "bg-alert-soft text-alert",
  transfer: "bg-transfer-soft text-transfer",
};
const DOT: Record<Tone, string> = {
  neutral: "bg-faint",
  accent: "bg-accent",
  ok: "bg-ok",
  warn: "bg-warn",
  alert: "bg-alert",
  transfer: "bg-transfer",
};

export function Chip({ tone = "neutral", dot = false, children, className = "" }: { tone?: Tone; dot?: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ${CHIP[tone]} ${className}`}>
      {dot && <span aria-hidden className={`size-1.5 rounded-full ${DOT[tone]}`} />}
      {children}
    </span>
  );
}

/** The run's state in one chip: waiting on a person, exception, done or moving. */
export function phaseTone(sim: SimState | null): { tone: Tone; label: string } {
  const phase = sim?.phase;
  if (!phase) return { tone: "neutral", label: "Offline" };
  if (phase === "closed") {
    if (sim?.outcome === "delivered") return { tone: "ok", label: "Delivered" };
    if (sim?.outcome === "diverted") return { tone: "alert", label: "Diverted to Q1" };
    if (sim?.outcome === "rejected") return { tone: "alert", label: "Rejected at 1c" };
    return { tone: "neutral", label: "Closed" };
  }
  if (EXCEPTION_PHASES.has(phase)) return { tone: phase === "await_quarantine" ? "warn" : "alert", label: PHASE_LABEL[phase] ?? phase };
  if (phase.startsWith("await_")) return { tone: "warn", label: PHASE_LABEL[phase] ?? phase };
  if (phase === "idle") return { tone: "neutral", label: "Ready" };
  return { tone: "accent", label: PHASE_LABEL[phase] ?? phase };
}

export function Avatar({ initials, tone = "accent", size = "md" }: { initials: string; tone?: Tone; size?: "sm" | "md" }) {
  const s = size === "sm" ? "size-7 text-[11px]" : "size-10 text-sm";
  return <span className={`grid shrink-0 place-items-center rounded-full font-semibold ${s} ${CHIP[tone]}`}>{initials}</span>;
}

/** A connection id that links to its row on the Connections page. */
export function ConnLink({ id, className = "" }: { id?: string; className?: string }) {
  if (!id) return null;
  return (
    <Link
      href={`/connections?c=${encodeURIComponent(id)}`}
      className={`tnum inline-flex rounded border border-line bg-bg px-1.5 py-px font-mono text-[11px] text-muted transition-colors hover:border-accent hover:text-accent ${className}`}
      title={`Open connection ${id}`}
    >
      {id}
    </Link>
  );
}

export function Card({ title, aside, children, className = "", pad = true }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`min-w-0 rounded-xl border border-line bg-bg ${className}`}>
      {(title || aside) && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
          <h2 className="truncate text-[13px] font-semibold">{title}</h2>
          {aside && <div className="flex shrink-0 items-center gap-2 text-xs text-muted">{aside}</div>}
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
          <dd className="tnum mt-0.5 truncate text-sm font-medium">{f.v}</dd>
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
