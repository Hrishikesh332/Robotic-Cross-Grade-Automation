"use client";

import Link from "next/link";
import { useSim } from "@/components/sim/SimProvider";
import { Chip, ConnLink, type Tone } from "@/components/app/atoms";
import { ACTIONS, CHAIN, SIG_CONN, fmtT } from "@/lib/sim";

/** Who signed a handover, read from its signature message. */
export function signerOf(payload: unknown, summary?: string) {
  const p = payload as { user?: string; signedBy?: string } | undefined;
  return p?.user ?? p?.signedBy ?? summary?.match(/by ([\w-]+)/)?.[1];
}

/** Whether a handover has anything to show yet: it is waiting for its signature, or it is done. */
export function useHandoverShown(cp: string) {
  const { sim, runFired } = useSim();
  const st = sim?.checkpoints?.[cp];
  return runFired.has(SIG_CONN[cp] ?? "") || st === "done" || st === "signed" || st === "ready";
}

/**
 * One handover in one line: what it is, who signs it in which system, and who did and when.
 * While it waits for a signature, the live checks from the simulation show underneath.
 * Before it is due it shows nothing: a card that only says "pending" is noise.
 */
export function HandoverCard({ cp }: { cp: string }) {
  const { sim, runFired } = useSim();
  const c = CHAIN.find((x) => x.cp === cp);
  const st = sim?.checkpoints?.[cp];
  const m = runFired.get(SIG_CONN[cp] ?? "");
  const done = !!m || st === "done" || st === "signed";
  const waiting = !done && st === "ready";
  if (!c || (!done && !waiting)) return null;
  const live = waiting ? sim?.awaiting?.find((a) => a.checkpoint === cp) : undefined;
  const tone: Tone = done ? "ok" : waiting ? "warn" : "neutral";
  const who = c.automated ? "MAL-2" : signerOf(m?.payload, m?.summary);

  return (
    <section className={`rounded-xl border bg-bg ${waiting ? "border-warn/50" : "border-line"}`}>
      <div className="flex items-center gap-3 px-4 py-3">
        <span
          className={`tnum grid size-8 shrink-0 place-items-center rounded-full font-mono text-xs font-semibold ${
            done ? "bg-ok text-white" : waiting ? "bg-warn-soft text-warn" : "border border-line text-muted"
          }`}
        >
          {cp}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold">{c.title}</p>
          <p className="truncate text-xs text-muted">
            {done ? (
              <>
                {who && <span className="mr-2 font-mono text-ink">{who}</span>}
                <span className="tnum">{fmtT(m?.t)}</span>
              </>
            ) : (
              `${c.who} in ${c.system}`
            )}
          </p>
        </div>
        <Chip tone={tone}>{done ? (c.automated ? "Recorded" : "Signed") : "Waiting"}</Chip>
        <ConnLink id={SIG_CONN[cp]} />
      </div>
      {live?.checks?.length ? (
        <div className="border-t border-line px-4 py-2.5">
          <dl className="grid gap-1 text-[13px]">
            {live.checks.map((ch) => (
              <div key={ch.label} className="flex flex-wrap items-baseline justify-between gap-x-3">
                <dt className="text-muted">{ch.label}</dt>
                <dd className="tnum min-w-0 text-right font-medium [overflow-wrap:anywhere]">{ch.value}</dd>
              </div>
            ))}
          </dl>
          {!c.automated && (
            <Link href="/" className="mt-2 inline-block text-xs font-medium text-accent hover:underline">
              Sign in the cockpit as {ACTIONS[cp]?.user ?? c.who} →
            </Link>
          )}
        </div>
      ) : null}
    </section>
  );
}
