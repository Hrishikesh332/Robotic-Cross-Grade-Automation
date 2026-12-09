"use client";

import { useState } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Chip, ConnLink, Empty, type Tone } from "@/components/app/atoms";
import { CHAIN, SIG_CONN, fmtT, type Custody } from "@/lib/sim";

function cpTone(st?: string): Tone {
  if (st === "done" || st === "signed") return "ok";
  if (st === "ready") return "warn";
  return "neutral";
}
function cpLabel(st?: string) {
  if (st === "done" || st === "signed") return "done";
  if (st === "ready") return "waiting";
  return "pending";
}

export function Equipment({ ids }: { ids?: string[] }) {
  const { sim, hello } = useSim();
  const robots = (sim?.robots ?? []).filter((r) => !ids || ids.includes(r.id));
  if (!robots.length) return <Empty>Equipment status shows once the simulation runs.</Empty>;
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {robots.map((r) => {
        const info = hello?.robots?.find((h) => h.id === r.id);
        const busy = !/IDLE|STORED|CHARGING|COMPLETE/.test(r.state ?? "");
        return (
          <li key={r.id} className="rounded-xl border border-line bg-bg p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-xs text-muted">{r.id}</p>
                <p className="mt-0.5 truncate text-sm font-semibold">{info?.model ?? r.kind}</p>
              </div>
              <Chip tone={busy ? "accent" : "neutral"} dot>
                {(r.state ?? "").toLowerCase().replace("_", " ")}
              </Chip>
            </div>
            <p className="mt-2 min-h-5 text-[13px] text-muted">{r.task || "No task"}</p>
            {(typeof r.battery === "number" || r.node) && (
              <div className="mt-3 flex items-center gap-3 text-xs text-muted">
                {typeof r.battery === "number" && (
                  <span className="flex items-center gap-1.5">
                    <span className="h-1.5 w-12 overflow-hidden rounded-full bg-surface-2">
                      <span className={`block h-full ${r.battery < 30 ? "bg-warn" : "bg-ok"}`} style={{ width: `${r.battery}%` }} />
                    </span>
                    <span className="tnum">{r.battery}%</span>
                  </span>
                )}
                {r.node && <span className="font-mono">at {r.node}</span>}
                {info?.vendor && <span className="ml-auto">{info.vendor}</span>}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ---------- Custody ----------

type Ev = Record<string, unknown> & { bizStep?: string; disposition?: string; eventTime?: string; readPoint?: { id?: string } };

function signer(e?: Ev) {
  const s = e?.["site:signedBy"] ?? e?.["site:approvedBy"];
  return typeof s === "string" ? s : undefined;
}

export function CustodyChain() {
  const { sim, custody, runFired } = useSim();
  const cps = sim?.checkpoints ?? {};
  const byCp = new Map<string, Custody[]>();
  for (const c of custody) byCp.set(c.checkpoint, [...(byCp.get(c.checkpoint) ?? []), c]);
  const extra = ["hold", "Q1"].filter((k) => byCp.has(k));

  return (
    <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {[...CHAIN, ...extra.map((k) => ({ cp: k, title: k === "hold" ? "Lot put on hold" : "Accepted into quarantine", who: k === "hold" ? "QA, in ERP" : "Warehouse operator", system: k === "hold" ? "ERP" : "WMS", automated: k === "hold" }))].map((c) => {
        const evs = byCp.get(c.cp) ?? [];
        const last = evs.at(-1);
        const ev = last?.event as Ev | undefined;
        const st = cps[c.cp] ?? (evs.length ? "done" : "pending");
        const sig = runFired.get(SIG_CONN[c.cp] ?? "");
        const sigUser = (sig?.payload as { user?: string; signedBy?: string } | undefined)?.user ?? (sig?.summary?.match(/by ([\w-]+)/)?.[1]);
        const who = signer(evs.map((x) => x.event as Ev).find((e) => signer(e))) ?? sigUser;
        const tone = c.cp === "hold" ? "alert" : cpTone(st);
        return (
          <li key={c.cp} className={`rounded-xl border bg-bg p-4 ${tone === "warn" ? "border-warn/40" : tone === "alert" ? "border-alert/30" : "border-line"}`}>
            <div className="flex items-start justify-between gap-3">
              <span
                className={`tnum grid size-9 place-items-center rounded-full font-mono text-xs font-semibold ${
                  tone === "ok" ? "bg-ok text-white" : tone === "warn" ? "bg-warn-soft text-warn" : tone === "alert" ? "bg-alert-soft text-alert" : c.automated ? "border border-dashed border-faint text-muted" : "border border-line text-muted"
                }`}
              >
                {c.cp}
              </span>
              <Chip tone={tone}>{c.cp === "hold" ? "hold" : cpLabel(st)}</Chip>
            </div>
            <p className="mt-3 font-semibold">{c.title}</p>
            <p className="text-xs text-muted">
              {c.automated ? "Recorded by" : "Signed by"} {c.who} in {c.system}
            </p>
            {/* Who, when and the EPCIS steps once the handover happened; a pending one shows only who will sign it. */}
            {(last || who) && (
              <dl className="mt-3 space-y-1 text-[13px]">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">Who</dt>
                  <dd className="font-mono text-xs">{who ?? (c.automated && ev ? "automatic" : "")}</dd>
                </div>
                {last && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted">When</dt>
                    <dd className="tnum font-mono text-xs">{fmtT(last.t)}</dd>
                  </div>
                )}
                {evs.length > 0 && (
                  <div className="flex justify-between gap-3">
                    <dt className="shrink-0 text-muted">EPCIS</dt>
                    <dd className="min-w-0 text-right text-xs [overflow-wrap:anywhere]">{evs.map((x) => (x.event as Ev)?.bizStep).filter(Boolean).join(" → ")}</dd>
                  </div>
                )}
              </dl>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function CustodyEvents() {
  const { custody, msgs } = useSim();
  const [open, setOpen] = useState<number | null>(null);
  if (!custody.length) return <Empty>No custody events yet. The first one is published when 1a is signed.</Empty>;
  return (
    <ul className="divide-y divide-line rounded-xl border border-line">
      {[...custody].reverse().map((c) => {
        const e = c.event as Ev | undefined;
        const m = msgs.find((x) => x.to === "Backbone" && Math.abs(x.t - c.t) < 0.01 && x.kind && /Event/.test(x.kind));
        return (
          <li key={c.seq} className="px-4 py-2.5 text-[13px]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="tnum w-10 font-mono text-[11px] text-muted">{fmtT(c.t)}</span>
              <Chip tone={c.checkpoint === "hold" ? "alert" : "transfer"}>{c.checkpoint}</Chip>
              <span className="font-medium">{e?.bizStep ?? "event"}</span>
              <span className="text-muted">{e?.disposition}</span>
              {m && <ConnLink id={m.conn} />}
              <button onClick={() => setOpen(open === c.seq ? null : c.seq)} className="ml-auto text-xs text-muted hover:text-accent">
                {open === c.seq ? "Hide event" : "EPCIS event"}
              </button>
            </div>
            <p className="mt-0.5 truncate pl-[3.25rem] font-mono text-[11px] text-muted">{e?.readPoint?.id}</p>
            {open === c.seq && <pre className="mt-2 max-h-80 overflow-auto rounded-lg bg-surface p-3 font-mono text-[11.5px] leading-relaxed">{JSON.stringify(e, null, 2)}</pre>}
          </li>
        );
      })}
    </ul>
  );
}
