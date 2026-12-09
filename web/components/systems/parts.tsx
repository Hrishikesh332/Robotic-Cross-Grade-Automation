"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Card, ConnLink, Empty, Std } from "@/components/app/atoms";
import { FoldCard } from "@/components/app/Fold";
import { useEscape, useTechnical } from "@/components/app/details";
import { Icon } from "@/components/app/Icon";
import { CONNECTIONS, RUNS, type Conn } from "@/lib/connections";
import { fmtT, humanKind, type Msg } from "@/lib/sim";

const CONN_BY_ID = new Map(CONNECTIONS.map((c) => [c.id, c]));

type Tab = { id: string; label: string; count?: number; node: ReactNode; technical?: boolean };

/** Tabs that belong to the technical layer unless a page says otherwise. */
const TECHNICAL_TABS = new Set(["interfaces", "messages", "reference", "connections"]);

/**
 * Tabs for an object page. Panels may be server-rendered and passed in.
 * Technical tabs (interfaces, messages, connections, reference) fold into a
 * "More" menu unless technical details are switched on.
 */
export function ObjectTabs({ tabs, initial }: { tabs: Tab[]; initial?: string }) {
  const [cur, setCur] = useState(initial ?? tabs[0]?.id);
  const [technical] = useTechnical();
  const [menu, setMenu] = useState(false);
  useEscape(menu, useCallback(() => setMenu(false), []));
  const isTech = (t: Tab) => t.technical ?? TECHNICAL_TABS.has(t.id);
  const inline = technical ? tabs : tabs.filter((t) => !isTech(t));
  const folded = technical ? [] : tabs.filter(isTech);
  const foldedCur = folded.find((t) => t.id === cur);
  const tabClass = (on: boolean) =>
    `-mb-px flex items-center gap-1 whitespace-nowrap border-b-2 px-3 py-2 text-[13px] transition-colors ${
      on ? "border-accent font-medium text-ink" : "border-transparent text-muted hover:text-ink"
    }`;
  return (
    <div>
      <div className="relative">
        <div role="tablist" className="-mx-1 flex gap-1 overflow-x-auto border-b border-line px-1 [scrollbar-width:none]">
          {inline.map((t) => (
            <button key={t.id} role="tab" aria-selected={cur === t.id} onClick={() => setCur(t.id)} className={tabClass(cur === t.id)}>
              {t.label}
              {typeof t.count === "number" && <span className="tnum ml-0.5 rounded bg-surface-2 px-1 text-[11px] text-muted">{t.count}</span>}
            </button>
          ))}
          {folded.length > 0 && (
            <button
              aria-haspopup="menu"
              aria-expanded={menu}
              onClick={() => setMenu((v) => !v)}
              className={`${tabClass(!!foldedCur)} ml-auto`}
            >
              {foldedCur ? foldedCur.label : "More"}
              <Icon name="chevron" className={`size-3.5 transition-transform ${menu ? "rotate-180" : ""}`} />
            </button>
          )}
        </div>
        {menu && folded.length > 0 && (
          <>
            <button aria-label="Close menu" className="fixed inset-0 z-10 cursor-default" onClick={() => setMenu(false)} />
            <div role="menu" className="anim-toast absolute right-0 top-full z-20 mt-1.5 w-56 rounded-xl border border-line bg-bg p-1 shadow-[0_12px_32px_-12px_rgb(15_23_42/0.25)]">
              <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wider text-faint">Technical</p>
              {folded.map((t) => (
                <button
                  key={t.id}
                  role="menuitem"
                  onClick={() => {
                    setCur(t.id);
                    setMenu(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[13px] hover:bg-surface-2 ${cur === t.id ? "font-medium text-ink" : "text-muted"}`}
                >
                  {t.label}
                  {cur === t.id && <Icon name="check" className="size-3.5 text-accent" />}
                </button>
              ))}
            </div>
          </>
        )}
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
        <ConnLink id={m.conn} always />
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
export function Table({
  head,
  rows,
  empty,
  technical = [],
  rowClass,
  bare = false,
  fold,
}: {
  head: ReactNode[];
  rows: ReactNode[][];
  empty?: string;
  technical?: number[];
  /** Extra classes per row, for the next or a flagged row. */
  rowClass?: (i: number) => string;
  /** No outer border, for a table that fills a card. */
  bare?: boolean;
  /** Rows from this index on are steps that have not happened yet: they fold under one "more to come" line. */
  fold?: number;
}) {
  const [showTech] = useTechnical();
  const [unfolded, setUnfolded] = useState(false);
  if (!rows.length) return <Empty>{empty ?? "No records yet."}</Empty>;
  if (!showTech && technical.length) {
    const keep = (_: unknown, i: number) => !technical.includes(i);
    head = head.filter(keep);
    rows = rows.map((r) => r.filter(keep));
  }
  const later = fold != null && fold >= 0 ? Math.max(0, rows.length - fold) : 0;
  const shown = later && !unfolded ? rows.slice(0, fold) : rows;
  return (
    <div className={bare ? "overflow-x-auto" : "overflow-x-auto rounded-lg border border-line"}>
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
          {shown.map((r, i) => (
            <tr key={i} className={`align-top transition-colors hover:bg-surface/70 ${rowClass?.(i) ?? ""}`}>
              {r.map((c, k) => (
                <td key={k} className="tnum px-3 py-2 [&_.font-mono]:whitespace-nowrap">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {later > 0 && (
        <button
          onClick={() => setUnfolded((v) => !v)}
          className="flex w-full items-center gap-1.5 border-t border-line px-3 py-2 text-left text-xs text-muted transition-colors hover:bg-surface/70 hover:text-ink"
        >
          <Icon name="chevron" className={`size-3.5 transition-transform ${unfolded ? "rotate-180" : ""}`} />
          {unfolded ? "Hide the steps still to come" : `${later} more ${later === 1 ? "step" : "steps"} to come`}
        </button>
      )}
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

/** Every connection this system takes part in, in run order, ticking as it fires. `folded` tucks the list under its header. */
export function SystemConnections({ system, also = [], folded = false }: { system: string; also?: string[]; folded?: boolean }) {
  const { runFired } = useSim();
  const names = new Set([system, ...also]);
  const ids = [...RUNS.normal, ...RUNS.exceptionA, ...RUNS.exceptionB];
  const list = ids.map((id) => CONN_BY_ID.get(id)).filter((c): c is Conn => !!c && (names.has(c.from) || names.has(c.to)));
  const done = list.filter((c) => runFired.has(c.id)).length;
  const Frame = folded ? FoldCard : Card;
  return (
    <Frame title="Connections" aside={<span className="tnum">{done} of {list.length} fired</span>} pad={false}>
      <ol className="divide-y divide-line">
        {list.map((c) => {
          const m = runFired.get(c.id);
          const ex = typeof c.step === "string" && /^[AB]$/.test(c.step);
          return (
            <li key={c.id} className={`grid grid-cols-[1rem_3.25rem_minmax(0,1fr)] items-start gap-x-2 px-4 py-2 text-[13px] ${m ? "" : "text-muted"}`}>
              <span className={`mt-1.5 size-2 rounded-full ${m ? "bg-ok" : ex ? "bg-alert-soft ring-1 ring-alert/30" : "bg-surface-2 ring-1 ring-line"}`} />
              <ConnLink id={c.id} always />
              <span className="min-w-0">
                <span className={m ? "font-medium text-ink" : ""}>
                  {c.from} → {c.to}
                </span>
                {m && <span className="tnum ml-1.5 font-mono text-[11px] text-muted">{fmtT(m.t)}</span>}
                <span className="block text-xs">{c.summary}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </Frame>
  );
}

/** Payload of the connection's latest message, typed loosely. */
export function usePayload<T = Record<string, unknown>>(id: string): T | undefined {
  const m = useConn(id);
  return m?.payload as T | undefined;
}

/** A step's mark in a flow list: a filled check when done, a ring when it is next, a faint ring otherwise. */
export function StepMark({ done, next = false, alert = false }: { done: boolean; next?: boolean; alert?: boolean }) {
  if (done)
    return (
      <span className={`mt-px grid size-4 place-items-center rounded-full text-white ${alert ? "bg-alert" : "bg-ok"}`} aria-label="Done">
        <svg viewBox="0 0 16 16" className="size-3" aria-hidden>
          <path d="M4 8.5l2.5 2.5L12 5.5" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  return <span className={`mt-px block size-4 rounded-full border-2 ${next ? "border-accent" : "border-line"}`} aria-label={next ? "Next" : "Open"} />;
}
