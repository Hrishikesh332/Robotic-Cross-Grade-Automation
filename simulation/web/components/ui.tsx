import type { ReactNode } from "react";
import type { Area } from "@/lib/content";
import { AREAS } from "@/lib/content";

const DOT: Record<Area, string> = {
  wh: "bg-wh-dot",
  mfg: "bg-mfg-dot",
  qc: "bg-qc-dot",
  qa: "bg-qa-dot",
};

export const TINT: Record<Area, string> = {
  wh: "bg-wh",
  mfg: "bg-mfg",
  qc: "bg-qc",
  qa: "bg-qa",
};

export function AreaDot({ area, className = "" }: { area: Area; className?: string }) {
  return <span aria-hidden className={`inline-block size-2 shrink-0 rounded-full ${DOT[area]} ${className}`} />;
}

export function AreaLabel({ area }: { area: Area }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-muted">
      <AreaDot area={area} />
      {AREAS[area].name}
    </span>
  );
}

export function PageHeader({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="pb-10 pt-10">
      <p className="mb-3 text-xs font-medium text-muted">{eyebrow}</p>
      <h1 className="max-w-[28ch] text-balance text-3xl font-semibold leading-[1.12] tracking-tight sm:text-[34px]">
        {title}
      </h1>
      {children && <div className="mt-4 max-w-[68ch] text-base leading-relaxed text-muted">{children}</div>}
    </header>
  );
}

export function Section({
  title,
  intro,
  children,
  id,
}: {
  title: string;
  intro?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section id={id} className="border-t border-line py-10">
      <div className="mb-6 max-w-[70ch]">
        <h2 className="text-balance text-lg font-semibold tracking-tight">{title}</h2>
        {intro && <p className="mt-2 text-sm leading-relaxed text-muted">{intro}</p>}
      </div>
      {children}
    </section>
  );
}

export function Pill({
  children,
  tone = "default",
}: {
  children: ReactNode;
  tone?: "default" | "accent" | "alert" | "muted";
}) {
  const tones = {
    default: "border-line text-ink",
    accent: "border-transparent bg-accent-soft text-accent",
    alert: "border-transparent bg-alert-soft text-alert",
    muted: "border-line text-muted",
  };
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function CheckpointBadge({
  id,
  signed = false,
  automated = false,
  size = "md",
}: {
  id: string;
  signed?: boolean;
  automated?: boolean;
  size?: "sm" | "md";
}) {
  const s = size === "sm" ? "size-7 text-[11px]" : "size-9 text-xs";
  return (
    <span
      className={`inline-grid shrink-0 place-items-center rounded-full font-mono font-semibold ${s} ${
        signed ? "bg-accent text-bg" : automated ? "border-2 border-dashed border-ink bg-bg text-ink" : "border-2 border-ink bg-bg text-ink"
      }`}
    >
      {id}
    </span>
  );
}
