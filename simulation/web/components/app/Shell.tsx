"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Chip, phaseTone } from "@/components/app/atoms";
import { Icon } from "@/components/app/Icon";
import { NAV, OPERATE, isStory, type NavItem } from "@/lib/nav";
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

function Sidebar({ pathname, onClose }: { pathname: string; onClose: () => void }) {
  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="flex h-14 items-center justify-between px-4">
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
      <NavGroup title="Operate" items={OPERATE} pathname={pathname} />
      <NavGroup title="Story" items={NAV} pathname={pathname} />
      <p className="mt-auto px-4 py-4 text-[11px] leading-snug text-faint">
        A simulated site. SAP S/4HANA, EWM and the named robots are examples.
      </p>
    </div>
  );
}

function NavGroup({ title, items, pathname }: { title: string; items: NavItem[]; pathname: string }) {
  return (
    <nav aria-label={title} className="px-2 pb-3">
      <p className="px-2 pb-1 pt-3 text-[11px] font-medium uppercase tracking-wider text-faint">{title}</p>
      <ul>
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
          <Link href={`/history?run=${sim.history.runId}`} className="tnum hidden items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs font-medium text-alert hover:bg-alert-soft md:flex" title="This run is being recorded in the history database">
            <span aria-hidden className="size-2 animate-pulse rounded-full bg-alert" />
            Recording run #{sim.history.runId}
          </Link>
        )}
        {connected && <span className="tnum hidden font-mono text-xs text-muted sm:inline">{fmtT(sim?.t)}</span>}
        {connected && (
          <div role="group" aria-label="Simulation speed" className="hidden items-center rounded-lg border border-line p-0.5 sm:flex">
            {[1, 2, 4].map((x) => (
              <button
                key={x}
                onClick={() => send({ cmd: "speed", x })}
                aria-pressed={speed === x}
                className={`tnum rounded-md px-2 py-0.5 font-mono text-xs ${speed === x ? "bg-ink text-white" : "text-muted hover:text-ink"}`}
              >
                {x}×
              </button>
            ))}
          </div>
        )}
        <span className="flex items-center gap-1.5 text-xs text-muted" title={connected ? "Connected to the simulation" : "Simulation not reachable"}>
          <span aria-hidden className={`size-2 rounded-full ${connected ? "bg-ok" : status === "connecting" ? "bg-warn" : "bg-faint"}`} />
          <span className="hidden sm:inline">{connected ? "Live" : status === "connecting" ? "Connecting" : "Offline"}</span>
        </span>
      </div>
    </header>
  );
}

type Toast = { id: number; m: Msg };

/** A short toast whenever a connection fires. Quiet on the story pages. */
function Toasts({ muted, cockpit }: { muted: boolean; cockpit: boolean }) {
  const { onMsg, error } = useSim();
  const [toasts, setToasts] = useState<Toast[]>([]);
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
          <span className="tnum font-mono text-[11px] text-muted">{m.conn}</span>
        </Link>
      ))}
    </div>
  );
}
