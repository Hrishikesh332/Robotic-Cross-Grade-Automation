"use client";

import { usePathname } from "next/navigation";
import { useEffect, useId, useState, type ReactNode } from "react";

/*
 * Folding: dense detail stays one click away. A fold opens and closes with a
 * short height animation, and a link to an id inside a closed fold opens it.
 */

/** A small chevron that points right when closed and down when open. */
export function Chevron({ open, className = "" }: { open: boolean; className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`size-3.5 shrink-0 transition-transform duration-200 ${open ? "rotate-90" : ""} ${className}`}
    >
      <path d="m6 4 4 4-4 4" />
    </svg>
  );
}

/** The animated body of a fold. Closed content is inert, so it is skipped by Tab and screen readers. */
export function FoldBody({ open, id, children }: { open: boolean; id?: string; children: ReactNode }) {
  return (
    <div id={id} className={`grid transition-[grid-template-rows] duration-200 ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
      <div className="min-h-0 overflow-hidden" inert={!open}>
        {children}
      </div>
    </div>
  );
}

/** Open state that follows `want` when it changes (for example, the run reaching this group), but keeps the user's own click. */
export function useFold(want: boolean) {
  const [open, setOpen] = useState(want);
  const [last, setLast] = useState(want);
  if (last !== want) {
    setLast(want);
    if (want) setOpen(true);
  }
  return [open, setOpen] as const;
}

/**
 * A card whose body folds away under its header. Looks like the app's Card.
 * `open` lets the page open it when something inside becomes relevant.
 */
export function FoldCard({
  title,
  aside,
  children,
  open: want = false,
  pad = true,
  tone,
  className = "",
  id,
}: {
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  open?: boolean;
  pad?: boolean;
  /** A coloured edge for the group that is running now or has a problem. */
  tone?: "accent" | "alert";
  className?: string;
  id?: string;
}) {
  const [open, setOpen] = useFold(want);
  const bodyId = useId();
  return (
    <section
      id={id}
      className={`min-w-0 overflow-hidden rounded-xl border bg-bg ${tone === "accent" ? "border-accent/50" : tone === "alert" ? "border-alert/40" : "border-line"} ${className}`}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={bodyId}
        className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface/70 ${open ? "border-b border-line" : ""}`}
      >
        <Chevron open={open} className="text-faint" />
        <span className="min-w-0 flex-1 text-[13px] font-semibold">{title}</span>
        {aside && <span className="flex min-w-0 shrink-0 flex-wrap items-center justify-end gap-2 text-xs text-muted">{aside}</span>}
      </button>
      <FoldBody open={open} id={bodyId}>
        <div className={pad ? "p-4" : ""}>{children}</div>
      </FoldBody>
    </section>
  );
}

/** The folds on the page in view. Next keeps pages visited earlier in the DOM, hidden, so those are left out. */
function shownFolds(scope: string) {
  return [...document.querySelectorAll<HTMLDetailsElement>(`${scope} details[data-fold]`)].filter((d) => d.getClientRects().length > 0);
}

/** "Expand all" / "Collapse all" for a page of native <details> folds inside `scope`. Hidden when the page has none. */
export function FoldAll({ scope = "main", className = "" }: { scope?: string; className?: string }) {
  const pathname = usePathname();
  const [allOpen, setAllOpen] = useState(false);
  const [has, setHas] = useState(false);
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setAllOpen(false);
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the folds are only known once the page is in the DOM
    setHas(shownFolds(scope).length > 1);
  }, [scope, pathname]);
  if (!has) return null;
  return (
    <button
      type="button"
      onClick={() => {
        const next = !allOpen;
        shownFolds(scope).forEach((d) => (d.open = next));
        setAllOpen(next);
      }}
      className={`inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-muted transition-colors hover:text-ink ${className}`}
    >
      <Chevron open={allOpen} />
      {allOpen ? "Collapse all" : "Expand all"}
    </button>
  );
}

/** Opens any closed <details> that holds the element the URL hash points at, then scrolls to it. */
export function useOpenHashTarget(pathname: string) {
  useEffect(() => {
    const open = () => {
      const id = decodeURIComponent(location.hash.slice(1));
      if (!id) return;
      const el = document.getElementById(id);
      if (!el) return;
      let d: HTMLElement | null = el;
      let changed = false;
      while (d) {
        if (d instanceof HTMLDetailsElement && !d.open) {
          d.open = true;
          changed = true;
        }
        d = d.parentElement;
      }
      if (changed) requestAnimationFrame(() => el.scrollIntoView({ block: "start" }));
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [pathname]);
}
