import type { ReactNode } from "react";
import { Chip, type Tone } from "@/components/app/atoms";
import { KIND_LABEL, KIND_TONE, SOURCE_BY_ID, limitText, type Kind, type Param } from "@/lib/site";

/** Where a value comes from: regulation, guidance, vendor, method or a site assumption. */
export function KindChip({ kind, basis }: { kind: Kind; basis?: string }) {
  const src = basis ? SOURCE_BY_ID.get(basis) : undefined;
  return (
    <span title={src ? `${src.title} — ${src.ref}` : undefined} className="inline-flex items-center gap-1">
      <Chip tone={KIND_TONE[kind]}>{KIND_LABEL[kind]}</Chip>
      {src && <span className="font-mono text-[11px] text-faint">{src.id}</span>}
    </span>
  );
}

/** The source a value or plan rests on, with its title on hover. */
export function SourceTag({ id }: { id?: string }) {
  const src = id ? SOURCE_BY_ID.get(id) : undefined;
  if (!src) return null;
  return (
    <span title={`${src.title} — ${src.ref}`} className="inline-flex rounded border border-line px-1.5 py-px font-mono text-[11px] text-muted">
      {src.id}
    </span>
  );
}

/** Parameters as a compact list: name, limit, where the value comes from. */
export function ParamList({ params }: { params: Param[] }) {
  return (
    <ul className="divide-y divide-line rounded-lg border border-line">
      {params.map((p) => (
        <li key={p.name} className="grid gap-x-4 gap-y-1 px-3 py-2 text-[13px] sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_auto] sm:items-center">
          <span className="text-muted">{p.name}</span>
          <span className="tnum font-medium">
            {limitText(p)}
            {p.note && <span className="block text-xs font-normal text-muted">{p.note}</span>}
          </span>
          <KindChip kind={p.kind} basis={p.basis} />
        </li>
      ))}
    </ul>
  );
}

/** A number with a label, for the summary row at the top of a page. */
export function Tile({ label, value, tone = "neutral", hint }: { label: string; value: ReactNode; tone?: Tone; hint?: string }) {
  const color = { neutral: "text-ink", accent: "text-accent", ok: "text-ok", warn: "text-warn", alert: "text-alert", transfer: "text-transfer" }[tone];
  return (
    <div className="rounded-xl border border-line bg-bg px-4 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className={`tnum mt-0.5 text-2xl font-semibold tracking-tight ${color}`}>{value}</p>
      {hint && <p className="mt-0.5 truncate text-xs text-muted">{hint}</p>}
    </div>
  );
}

/** Legend for the value sources. */
export function KindLegend() {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted">
      <span>Each value says where it comes from:</span>
      {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
        <Chip key={k} tone={KIND_TONE[k]}>
          {KIND_LABEL[k]}
        </Chip>
      ))}
      <span>Hover a chip to see the source.</span>
    </p>
  );
}

/** Stock against min, reorder point and max on one bar. */
export function StockBar({ value, min, rop, max }: { value: number; min: number; rop: number; max: number }) {
  const top = Math.max(max, value) || 1;
  const pct = (n: number) => `${Math.min(100, (n / top) * 100)}%`;
  const fill = value < min ? "bg-alert" : value <= rop ? "bg-warn" : "bg-ok";
  return (
    <div className="relative h-2 w-28 rounded-full bg-surface-2" aria-hidden>
      <div className={`absolute inset-y-0 left-0 rounded-full ${fill}`} style={{ width: pct(value) }} />
      <span className="absolute -inset-y-0.5 w-px bg-alert/70" style={{ left: pct(min) }} />
      <span className="absolute -inset-y-0.5 w-px bg-warn/80" style={{ left: pct(rop) }} />
    </div>
  );
}
