"use client";

import { useState } from "react";

export function CodeBlock({ title, code }: { title: string; code: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setState("copied");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 1600);
  };

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-2.5">
        <span className="text-sm font-medium">{title}</span>
        <button type="button" onClick={copy} className="rounded-full px-3 py-1 text-xs text-muted hover:bg-bg hover:text-ink">
          {state === "copied" ? "Copied" : state === "failed" ? "Select and copy" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto p-5 font-mono text-[12.5px] leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}
