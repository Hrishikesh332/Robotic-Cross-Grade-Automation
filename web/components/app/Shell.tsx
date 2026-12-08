"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Chip, phaseTone } from "@/components/app/atoms";
import { Icon } from "@/components/app/Icon";
import { NAV, SIDEBAR, isStory, type NavItem } from "@/lib/nav";
import { TechnicalSwitch, useEscape, useTechnical } from "@/components/app/details";
import { fmtT, shortLabel, type Msg } from "@/lib/sim";

export function Shell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }

  return (
    <div className="flex min-h-dvh">
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-60 shrink-0 border-r border-line bg-surface transition-transform lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0 ${
          open ? "translate-x-0 shadow-xl" : "-translate-x-full"
        }`}
      >
        <Sidebar pathname={pathname} onClose={() => setOpen(false)} />
      </aside>
      {open && <button aria-label="Close menu" className="fixed inset-0 z-30 bg-ink/20 lg:hidden" onClick={() => setOpen(false)} />}
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onMenu={() => setOpen(true)} />
        <main className="min-w-0 flex-1">{children}</main>
      </div>
      {/* The map draws each message itself, so it needs no toasts. */}
      <Toasts muted={isStory(pathname) || pathname === "/system"} cockpit={pathname === "/"} />
    </div>
  );
}

const GROUPS_KEY = "cs.nav.open";

function Sidebar({ pathname, onClose }: { pathname: string; onClose: () => void }) {
  // Which folded groups the user opened, remembered across visits.
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(GROUPS_KEY) ?? "{}");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after hydration
      if (saved && typeof saved === "object") setOpened(saved);
    } catch {}
  }, []);
  const toggle = (id: string, now: boolean) =>
    setOpened((p) => {
      const next = { ...p, [id]: !now };
      try {
        localStorage.setItem(GROUPS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  const groups = [...SIDEBAR, { id: "story", title: "Story", items: NAV }];

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="flex h-14 shrink-0 items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2 text-sm font-semibold tracking-tight">
          <span aria-hidden className="grid size-6 place-items-center rounded-md bg-accent text-white">
            <span className="size-2 rounded-sm bg-white" />
          </span>
          Connected Site
        </Link>
        <button onClick={onClose} className="rounded-md p-1 text-muted hover:bg-surface-2 lg:hidden" aria-label="Close menu">
          <Icon name="close" />
        </button>
      </div>
      <div className="px-2 pb-3">
        {groups.map((g) => {
          const active = g.items.some((it) => it.href === pathname);
          const open = !g.title || active || !!opened[g.id];
          return (
            <NavGroup
              key={g.id}
              title={g.title}
              items={g.items}
              pathname={pathname}
              open={open}
              locked={active}
              onToggle={() => toggle(g.id, open)}
            />
          );
        })}
      </div>
      <div className="mt-auto border-t border-line px-2 py-2">
        <TechnicalSwitch />
        <p className="px-2 pb-1 pt-1.5 text-[11px] leading-snug text-faint">A simulated site. SAP, EWM and the robots are examples.</p>
      </div>
    </div>
  );
}

function NavGroup({
  title,
  items,
  pathname,
  open,
  locked,
  onToggle,
}: {
  title?: string;
  items: NavItem[];
  pathname: string;
  open: boolean;
  locked: boolean;
  onToggle: () => void;
}) {
  return (
    <nav aria-label={title ?? "Main"} className={title ? "mt-3" : ""}>
      {title && (
        <button
          onClick={onToggle}
          disabled={locked}
          aria-expanded={open}
          className="flex w-full items-center justify-between rounded-md px-2 py-1 text-[11px] font-medium uppercase tracking-wider text-faint transition-colors hover:text-muted disabled:cursor-default disabled:hover:text-faint"
        >
          {title}
          {!locked && <Icon name="chevron" className={`size-3.5 transition-transform ${open ? "" : "-rotate-90"}`} />}
        </button>
      )}
      <div className={`grid transition-[grid-template-rows] duration-200 ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
        <ul className="overflow-hidden" inert={!open}>
          {items.map((it) => {
            const active = pathname === it.href;
            return (
              <li key={it.href}>
                <Link
                  href={it.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13px] transition-colors ${
                    active ? "bg-bg font-medium text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:bg-surface-2 hover:text-ink"
                  }`}
                >
                  <span className={active ? "text-accent" : "text-faint"}>
                    <Icon name={it.icon} />
                  </span>
                  {it.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const { sim, status, connected, send } = useSim();
  const chip = connected ? phaseTone(sim) : { tone: "neutral" as const, label: "Offline" };
  const speed = sim?.speed ?? 1;
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-bg/90 px-4 backdrop-blur sm:px-6">
      <button onClick={onMenu} className="-ml-1 rounded-md p-1.5 text-muted hover:bg-surface lg:hidden" aria-label="Open menu">
        <Icon name="menu" />
      </button>
      <div className="flex min-w-0 items-baseline gap-2">
        <span className="truncate text-sm font-semibold">Process order 24-117</span>
        <span className="hidden truncate text-sm text-muted md:inline">· Kit 2 of 3 → Line 2</span>
      </div>
      <Chip tone={chip.tone} dot>
        {chip.label}
      </Chip>
      <div className="ml-auto flex items-center gap-3">
        {connected && sim?.history?.recording && sim.history.runId != null && (
          <Link href={`/history?run=${sim.history.runId}`} className="tnum hidden items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs font-medium text-alert hover:bg-alert-soft md:flex" title={`Recording run #${sim.history.runId} in the history database`}>
            <span aria-hidden className="size-2 animate-pulse rounded-full bg-alert" />
            Rec
          </Link>
        )}
        {connected && <SimClock t={sim?.t} speed={speed} onSpeed={(x) => send({ cmd: "speed", x })} />}
        <span className="flex items-center gap-1.5 text-xs text-muted" title={connected ? "Connected to the simulation" : "Simulation not reachable"}>
          <span aria-hidden className={`size-2 rounded-full ${connected ? "bg-ok" : status === "connecting" ? "bg-warn" : "bg-faint"}`} />
          <span className="hidden sm:inline">{connected ? "Live" : status === "connecting" ? "Connecting" : "Offline"}</span>
        </span>
      </div>
    </header>
  );
}

/** Sim time with the speed control folded behind it. */
function SimClock({ t, speed, onSpeed }: { t?: number; speed: number; onSpeed: (x: number) => void }) {
  const [open, setOpen] = useState(false);
  useEscape(open, useCallback(() => setOpen(false), []));
  return (
    <div className="relative hidden sm:block">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Simulation time and speed"
        className="tnum flex items-center gap-1.5 rounded-lg border border-line px-2 py-0.5 font-mono text-xs text-muted transition-colors hover:text-ink"
      >
        {fmtT(t)}
        {speed !== 1 && <span className="rounded bg-ink px-1 text-[10px] text-white">{speed}×</span>}
        <Icon name="chevron" className={`size-3 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <>
          <button aria-label="Close" className="fixed inset-0 z-10 cursor-default" onClick={() => setOpen(false)} />
          <div role="menu" className="anim-toast absolute right-0 top-full z-20 mt-1.5 w-44 rounded-xl border border-line bg-bg p-1 shadow-[0_12px_32px_-12px_rgb(15_23_42/0.25)]">
            <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wider text-faint">Speed</p>
            {[1, 2, 4].map((x) => (
              <button
                key={x}
                role="menuitemradio"
                aria-checked={speed === x}
                onClick={() => {
                  onSpeed(x);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[13px] hover:bg-surface-2 ${speed === x ? "font-medium text-ink" : "text-muted"}`}
              >
                {x === 1 ? "Real time" : `${x}× faster`}
                {speed === x && <Icon name="check" className="size-3.5 text-accent" />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

type Toast = { id: number; m: Msg };

/** A short toast whenever a connection fires. Quiet on the story pages. */
function Toasts({ muted, cockpit }: { muted: boolean; cockpit: boolean }) {
  const { onMsg, error } = useSim();
  const [technical] = useTechnical();
  const [all, setToasts] = useState<Toast[]>([]);
  const toasts = technical ? all : all.slice(-1);
  const mutedRef = useRef(muted);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const off = onMsg((m) => {
      if (mutedRef.current || !m.conn) return;
      const id = m.seq;
      setToasts((p) => [...p.slice(-2), { id, m }]);
      const tm = setTimeout(() => {
        setToasts((p) => p.filter((t) => t.id !== id));
        timers.delete(tm);
      }, 3200);
      timers.add(tm);
    });
    return () => {
      off();
      for (const t of timers) clearTimeout(t);
    };
  }, [onMsg]);

  return (
    <div aria-live="polite" className={`pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2 ${cockpit ? "lg:bottom-auto lg:right-[384px] lg:top-[11.75rem]" : ""}`}>
      {error && (
        <div className="anim-toast pointer-events-auto rounded-xl border border-alert/30 bg-bg px-4 py-3 text-sm text-alert shadow-lg">{error}</div>
      )}
      {toasts.map(({ id, m }) => (
        <Link
          key={id}
          href={`/connections?c=${m.conn}`}
          className="anim-toast pointer-events-auto flex items-center gap-3 rounded-xl border border-line bg-bg px-3.5 py-2.5 text-sm shadow-[0_8px_24px_-8px_rgb(15_23_42/0.18)]"
        >
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-accent" />
          <span className="min-w-0 flex-1 truncate">
            <b className="font-semibold">
              {m.from} → {m.to}
            </b>
            <span className="text-muted"> · {shortLabel(m)}</span>
          </span>
          {technical && <span className="tnum font-mono text-[11px] text-muted">{m.conn}</span>}
        </Link>
      ))}
    </div>
  );
}
