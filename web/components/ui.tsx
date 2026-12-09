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

/**
 * A titled part of a story page. The title and intro always show; the detail folds
 * away under them, closed unless `open`. Native <details>, so it works without JS,
 * find-in-page opens it, and a link to its id opens it too (see useOpenHashTarget).
 */
export function Section({
  title,
  intro,
  children,
  id,
  open = false,
}: {
  title: string;
  intro?: ReactNode;
  children: ReactNode;
  id?: string;
  open?: boolean;
}) {
  return (
    <section id={id} className="border-t border-line">
      <details data-fold open={open} className="group/fold">
        <summary className="group/sum flex cursor-pointer list-none items-start gap-4 py-7 [&::-webkit-details-marker]:hidden">
          <div className="min-w-0 max-w-[70ch] flex-1">
            <h2 className="text-balance text-lg font-semibold tracking-tight group-hover/sum:text-accent">{title}</h2>
            {intro && <p className="mt-2 text-sm leading-relaxed text-muted">{intro}</p>}
          </div>
          <span className="mt-0.5 inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-muted transition-colors group-hover/sum:border-accent group-hover/sum:text-accent">
            <span className="group-open/fold:hidden">Show</span>
            <span className="hidden group-open/fold:inline">Hide</span>
            <svg
              aria-hidden
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="size-3.5 transition-transform duration-200 group-open/fold:rotate-90"
            >
              <path d="m6 4 4 4-4 4" />
            </svg>
          </span>
        </summary>
        <div className="pb-10 pt-1">{children}</div>
      </details>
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
