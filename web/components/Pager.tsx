"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { NAV, neighbours } from "@/lib/nav";

/** Prev / next links in pitch order, plus ← → keyboard navigation for presenting. */
export function Pager() {
  const pathname = usePathname();
  const router = useRouter();
  const { index, prev, next } = neighbours(pathname);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (e.key === "ArrowRight" && next) router.push(next.href);
      if (e.key === "ArrowLeft" && prev) router.push(prev.href);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, router]);

  if (index < 0) return null;

  return (
    <nav aria-label="Pitch order" className="mt-10 border-t border-line">
      <div className="grid grid-cols-2 gap-4 py-8">
        <div>
          {prev && (
            <Link href={prev.href} className="group block">
              <span className="text-xs text-muted">← Previous</span>
              <span className="mt-1 block font-medium group-hover:text-accent">{prev.label}</span>
            </Link>
          )}
        </div>
        <div className="text-right">
          {next && (
            <Link href={next.href} className="group block">
              <span className="text-xs text-muted">Next →</span>
              <span className="mt-1 block font-medium group-hover:text-accent">{next.label}</span>
              <span className="mt-0.5 hidden text-sm text-muted sm:block">{next.blurb}</span>
            </Link>
          )}
        </div>
      </div>
      <div className="flex items-center justify-between pb-10 text-xs text-muted">
        <span className="font-mono">
          {String(index + 1).padStart(2, "0")} / {String(NAV.length).padStart(2, "0")}
        </span>
        <span className="hidden sm:inline">
          Use <kbd className="rounded border border-line px-1 font-mono">←</kbd>{" "}
          <kbd className="rounded border border-line px-1 font-mono">→</kbd> to move through the story
        </span>
      </div>
    </nav>
  );
}
