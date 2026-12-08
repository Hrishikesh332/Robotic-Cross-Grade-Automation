"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Card, ConnLink, Empty, Std } from "@/components/app/atoms";
import { CONNECTIONS, RUNS, type Conn } from "@/lib/connections";
import { fmtT, humanKind, type Msg } from "@/lib/sim";

const CONN_BY_ID = new Map(CONNECTIONS.map((c) => [c.id, c]));

/** Tabs for an object page. Panels may be server-rendered and passed in. */
export function ObjectTabs({ tabs, initial }: { tabs: { id: string; label: string; count?: number; node: ReactNode }[]; initial?: string }) {
  const [cur, setCur] = useState(initial ?? tabs[0]?.id);
  return (
    <div>
      <div role="tablist" className="-mx-1 flex gap-1 overflow-x-auto border-b border-line px-1 [scrollbar-width:none]">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={cur === t.id}
            onClick={() => setCur(t.id)}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-[13px] transition-colors ${
              cur === t.id ? "border-accent font-medium text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {t.label}
            {typeof t.count === "number" && <span className="tnum ml-1.5 rounded bg-surface-2 px-1 text-[11px] text-muted">{t.count}</span>}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div key={t.id} role="tabpanel" hidden={cur !== t.id} className="pt-5">
          {t.node}
        </div>
      ))}
    </div>
  );
}

/** Page frame for an object page. */
export function ObjectPage({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">{children}</div>;
}

/** Every message this system sent or received in the current run, newest first. */
export function Records({ system, also = [] }: { system: string; also?: string[] }) {
  const { msgs } = useSim();
  const names = useMemo(() => new Set([system, ...also]), [system, also]);
  const rows = useMemo(() => msgs.filter((m) => names.has(m.from) || names.has(m.to)).reverse(), [msgs, names]);
  return (
    <Card title={`Messages in this run`} aside={<span className="tnum">{rows.length}</span>} pad={false}>
      {rows.length === 0 ? (
        <div className="p-4">
          <Empty>Nothing yet. Start the run from the cockpit and the records appear here.</Empty>
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((m) => (
            <RecordRow key={m.seq} m={m} self={system} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function RecordRow({ m, self }: { m: Msg; self: string }) {
  const [open, setOpen] = useState(false);
  const out = m.from === self;
  return (
    <li className="px-4 py-2 text-[13px]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="tnum w-10 font-mono text-[11px] text-muted">{fmtT(m.t)}</span>
        <span className={`w-16 text-xs font-medium ${out ? "text-accent" : "text-ok"}`}>
          {out ? `→ ${m.to}` : `← ${m.from}`}
        </span>
        <span className="font-medium">{humanKind(m.kind)}</span>
        <Std s={m.standard} />
        <ConnLink id={m.conn} />
        {m.payload != null && (
          <button onClick={() => setOpen((v) => !v)} className="ml-auto text-xs text-muted hover:text-accent">
            {open ? "Hide payload" : "Payload"}
          </button>
        )}
      </div>
      <p className="mt-0.5 text-muted sm:pl-[7.75rem]">{m.summary}</p>
      {open && (
        <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-surface p-3 font-mono text-[11.5px] leading-relaxed">{JSON.stringify(m.payload, null, 2)}</pre>
      )}
    </li>
  );
}

/** The latest message of one connection in this run, if it fired. */
export function useConn(id: string) {
  const { runFired } = useSim();
  return runFired.get(id);
}

/** A simple data table that never pushes the page sideways. */
export function Table({ head, rows, empty }: { head: ReactNode[]; rows: ReactNode[][]; empty?: string }) {
  if (!rows.length) return <Empty>{empty ?? "No records yet."}</Empty>;
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="w-full text-left text-[13px]">
        <thead className="bg-surface text-xs text-muted">
          <tr>
            {head.map((h, i) => (
              <th key={i} className="whitespace-nowrap px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r, i) => (
            <tr key={i} className="align-top">
              {r.map((c, k) => (
                <td key={k} className="tnum px-3 py-2">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Banner on live pages when the simulation is not running. */
export function OfflineNote() {
  const { connected } = useSim();
  if (connected) return null;
  return (
    <p className="mb-5 rounded-lg border border-line bg-surface px-4 py-2.5 text-sm text-muted">
      The simulation is not running, so these records are empty. Start it from the cockpit to see them fill.
    </p>
  );
}

/** Every connection this system takes part in, in run order, ticking as it fires. */
export function SystemConnections({ system, also = [] }: { system: string; also?: string[] }) {
  const { runFired } = useSim();
  const names = new Set([system, ...also]);
  const ids = [...RUNS.normal, ...RUNS.exceptionA, ...RUNS.exceptionB];
  const list = ids.map((id) => CONN_BY_ID.get(id)).filter((c): c is Conn => !!c && (names.has(c.from) || names.has(c.to)));
  const done = list.filter((c) => runFired.has(c.id)).length;
  return (
    <Card title="Connections" aside={<span className="tnum">{done} of {list.length} fired</span>} pad={false}>
      <ol className="divide-y divide-line">
        {list.map((c) => {
          const m = runFired.get(c.id);
          const ex = typeof c.step === "string" && /^[AB]$/.test(c.step);
          return (
            <li key={c.id} className={`grid grid-cols-[1rem_3.25rem_minmax(0,1fr)] items-start gap-x-2 px-4 py-2 text-[13px] ${m ? "" : "text-muted"}`}>
              <span className={`mt-1.5 size-2 rounded-full ${m ? "bg-ok" : ex ? "bg-alert-soft ring-1 ring-alert/30" : "bg-surface-2 ring-1 ring-line"}`} />
              <ConnLink id={c.id} />
              <span className="min-w-0">
                <span className={m ? "font-medium text-ink" : ""}>
                  {c.from} → {c.to}
                </span>{" "}
                · {c.summary}
                {m && <span className="tnum ml-1.5 font-mono text-[11px] text-muted">{fmtT(m.t)}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

/** A milestone list: label, the connection that proves it, and when it fired. */
export function Milestones({ items }: { items: { label: string; conn: string; note?: string }[] }) {
  const { runFired } = useSim();
  return (
    <ol className="space-y-0">
      {items.map((it, i) => {
        const m = runFired.get(it.conn);
        const next = !m && (i === 0 || runFired.has(items[i - 1].conn));
        return (
          <li key={it.label} className="relative flex gap-3 pb-3 last:pb-0">
            {i < items.length - 1 && <span aria-hidden className={`absolute left-[7px] top-4 h-full w-px ${m ? "bg-ok/40" : "bg-line"}`} />}
            <span className={`relative mt-1 size-[15px] shrink-0 rounded-full border-2 ${m ? "border-ok bg-ok" : next ? "border-accent bg-bg" : "border-line bg-bg"}`}>
              {m && (
                <svg viewBox="0 0 16 16" className="absolute inset-0 size-full p-[1px] text-white" aria-hidden>
                  <path d="M4 8.5l2.5 2.5L12 5.5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </span>
            <div className="min-w-0 flex-1 text-[13px]">
              <p className="flex flex-wrap items-center gap-x-2">
                <span className={m ? "font-medium" : "text-muted"}>{it.label}</span>
                <ConnLink id={it.conn} />
                {m && <span className="tnum font-mono text-[11px] text-muted">{fmtT(m.t)}</span>}
              </p>
              {it.note && <p className="text-xs text-muted">{it.note}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Payload of the connection's latest message, typed loosely. */
export function usePayload<T = Record<string, unknown>>(id: string): T | undefined {
  const m = useConn(id);
  return m?.payload as T | undefined;
}
