"use client";

import Link from "next/link";
import { useCallback, useEffect, useSyncExternalStore } from "react";

/*
 * One app-wide preference: show the technical layer (connection ids, standards,
 * interfaces, raw messages, reference tabs) or keep the business view clean.
 * Off by default; remembered in localStorage and shared across tabs.
 */

const KEY = "cs.technical";
const listeners = new Set<() => void>();

function read() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => e.key === KEY && fn();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
}

export function useTechnical(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, read, () => false);
  const set = useCallback((v: boolean) => {
    try {
      localStorage.setItem(KEY, v ? "1" : "0");
    } catch {}
    for (const fn of listeners) fn();
  }, []);
  return [on, set];
}

/** Close a popover with Escape. */
export function useEscape(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);
}

/** A small on/off switch for the technical layer. */
export function TechnicalSwitch({ className = "" }: { className?: string }) {
  const [on, set] = useTechnical();
  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={() => set(!on)}
      className={`flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-[13px] text-muted transition-colors hover:bg-surface-2 hover:text-ink ${className}`}
      title="Show connection ids, standards, interfaces and raw messages"
    >
      Technical details
      <span aria-hidden className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${on ? "bg-accent" : "bg-line"}`}>
        <span className={`absolute top-0.5 size-3 rounded-full bg-white shadow transition-[left] ${on ? "left-3.5" : "left-0.5"}`} />
      </span>
    </button>
  );
}

/** A connection id that links to its row on the Connections page. Hidden unless technical details are on. */
export function ConnLink({ id, className = "", always = false }: { id?: string; className?: string; always?: boolean }) {
  const [on] = useTechnical();
  if (!id || (!on && !always)) return null;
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
