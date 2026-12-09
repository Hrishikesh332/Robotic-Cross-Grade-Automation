"use client";

import { useCallback, useEffect, type ReactNode } from "react";
import { Chip, type Tone } from "@/components/app/atoms";
import { Icon } from "@/components/app/Icon";
import { useEscape } from "@/components/app/details";
import { CHECKPOINT_DEFS } from "@/lib/checkpoints";

/*
 * "How to read this": the one place that explains the run, the checkpoint codes,
 * the status colours and the words the pages use. Opens from the ? button in the
 * top bar or the ? key, and closes with Escape.
 */

const COLOURS: { tone: Tone; label: string; means: string }[] = [
  { tone: "accent", label: "Moving", means: "Robots or machines are working" },
  { tone: "warn", label: "Waiting", means: "A person needs to sign" },
  { tone: "alert", label: "Exception", means: "Something went wrong" },
  { tone: "ok", label: "Done", means: "Signed, passed or delivered" },
];

const TERMS: { term: string; means: string }[] = [
  { term: "ERP", means: "SAP S/4HANA. The official order, stock and quality status." },
  { term: "MES", means: "Runs the recipe on Line 2 and keeps the electronic batch record." },
  { term: "WMS", means: "SAP EWM. Warehouse stock, bins and pick tasks." },
  { term: "LIMS", means: "Plans the lab tests and holds the results." },
  { term: "Fleet manager", means: "Gives every robot its transport order." },
  { term: "Kardex", means: "Automated vertical storage. It brings a tray to the picker." },
  { term: "YuMi MoMa", means: "Mobile robot arm. Picks the lots and tows the cart." },
  { term: "Airlock MAL-2", means: "Sprays, wipes and unpacks items on the way into the cleanroom." },
  { term: "Sterimove", means: "Cleanroom robot. Carries the cart to Line 2 and the sample to the lab." },
  { term: "LD-90", means: "Warehouse robot. Restocks totes while the run goes on." },
  { term: "Kit", means: "The materials one production step needs. This run delivers kit 2 of 3." },
  { term: "Lot", means: "One batch of a material, with its own release status." },
];

export function Guide({ open, onClose, onTour }: { open: boolean; onClose: () => void; onTour?: () => void }) {
  useEscape(open, onClose);
  if (!open) return null;
  return (
    <>
      <button aria-label="Close help" className="fixed inset-0 z-50 cursor-default bg-ink/20" onClick={onClose} />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="guide-title"
        className="anim-toast fixed inset-y-0 right-0 z-50 flex w-[min(440px,100vw)] flex-col border-l border-line bg-bg shadow-[0_0_48px_-12px_rgb(15_23_42/0.3)]"
      >
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-line px-5">
          <h2 id="guide-title" className="text-sm font-semibold">
            How to read this
          </h2>
          <button onClick={onClose} autoFocus className="rounded-md p-1 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Close help">
            <Icon name="close" />
          </button>
        </header>
        <div className="flex-1 space-y-7 overflow-y-auto px-5 py-5 text-sm">
          {onTour && (
            <button
              onClick={onTour}
              className="flex w-full items-center gap-3 rounded-xl border border-accent/30 bg-accent-soft px-4 py-3 text-left transition-colors hover:border-accent"
            >
              <span className="min-w-0 flex-1">
                <b className="block font-semibold text-accent">Take the guided tour</b>
                <span className="block text-xs text-muted">A one-minute walk through the portal, part by part.</span>
              </span>
              <span aria-hidden className="text-accent">→</span>
            </button>
          )}
          <Section title="The run">
            <p className="text-muted">
              One process order, <b className="font-medium text-ink">24-117</b>, goes from the warehouse shelf to a QC result. Robots carry the
              materials through an airlock to Line 2, a sample goes to the lab, and the result comes back. Every page is a different system&apos;s
              view of this same run.
            </p>
          </Section>

          <Section title="What you do">
            <ol className="space-y-2 text-muted">
              <Step n={1}>
                Open the <b className="font-medium text-ink">Cockpit</b> and release the order.
              </Step>
              <Step n={2}>
                When the run stops, <b className="font-medium text-ink">Your next action</b> says who signs and what they confirm. Sign it, or turn on
                Auto-sign.
              </Step>
              <Step n={3}>
                Press <b className="font-medium text-ink">Throw a curveball</b> to see how an exception is handled.
              </Step>
            </ol>
          </Section>

          <Section title="Checkpoints">
            <p className="mb-3 text-muted">
              A checkpoint is a handover between teams. The number is the handover (1 materials, 2 sample, 3 result), the letter is the step.{" "}
              <b className="font-medium text-ink">a</b> is the sender releasing, and the last letter is the receiver accepting.
            </p>
            <ul className="divide-y divide-line rounded-lg border border-line">
              {CHECKPOINT_DEFS.map((d) => (
                <li key={d.id} className="flex items-baseline gap-3 px-3 py-2">
                  <span className="tnum w-6 shrink-0 font-mono text-xs font-medium text-accent">{d.id}</span>
                  <span className="min-w-0 flex-1 font-medium">{d.name}</span>
                  <span className="shrink-0 text-xs text-muted">{d.signer ?? "Machine records it"}</span>
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Colours">
            <ul className="space-y-2">
              {COLOURS.map((c) => (
                <li key={c.label} className="flex items-center gap-3">
                  <Chip tone={c.tone} className="w-20 justify-center">
                    {c.label}
                  </Chip>
                  <span className="text-muted">{c.means}</span>
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Words">
            <dl className="space-y-2.5">
              {TERMS.map((t) => (
                <div key={t.term} className="grid grid-cols-[7.5rem_1fr] gap-3">
                  <dt className="font-medium">{t.term}</dt>
                  <dd className="text-muted">{t.means}</dd>
                </div>
              ))}
            </dl>
          </Section>

          <p className="border-t border-line pt-4 text-xs text-faint">
            Turn on <span className="text-muted">Technical details</span> at the bottom of the menu to see connection ids, standards and raw messages.
          </p>
        </div>
      </aside>
    </>
  );
}

/** Opens the guide with the ? key, unless the user is typing. */
export function useGuideKey(toggle: () => void) {
  const onKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.key !== "?" || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      toggle();
    },
    [toggle],
  );
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-[11px] font-medium uppercase tracking-wider text-faint">{title}</h3>
      {children}
    </section>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="tnum grid size-5 shrink-0 place-items-center rounded-full bg-surface-2 text-[11px] font-medium text-ink">{n}</span>
      <span>{children}</span>
    </li>
  );
}
