"use client";

import { useState } from "react";
import { useSim } from "@/components/sim/SimProvider";
import { Avatar, Chip, ConnLink, ObjectHeader } from "@/components/app/atoms";
import { MASTER_RECIPE, RECIPE_PHASES, type RecipeClock } from "@/lib/site";
import { ACTIONS, REJECT_REASONS, fmtT, type MesSnap } from "@/lib/sim";
import { cpDef } from "@/lib/checkpoints";
import { CLOCKS, PEOPLE, STATE, clockLimitS, currentPhase, useMes, wall } from "@/components/mes/shared";

const MR = MASTER_RECIPE;
const SEEDED = RECIPE_PHASES.filter((r) => r.ph.seeded).length;

/** The control recipe of 24-117: ISA-88 state, where MES is in the recipe, and the record so far. */
export function MesHeader() {
  const mes = useMes();
  const { sim } = useSim();
  const st = STATE[mes?.state ?? "idle"];
  const cur = mes ? currentPhase(mes) : undefined;
  const rb = mes?.rbe;
  const done = rb?.phases.done ?? SEEDED;
  const yieldV = mes?.phases["P6.1.1"]?.v?.Yield;
  const held = mes?.exceptions.find((e) => e.severity === "deviation" && mes.state === "held");
  const waitingBR = sim?.awaiting?.some((a) => a.checkpoint === "BR");
  return (
    <ObjectHeader
      eyebrow={`Control recipe ${MR.id} v${MR.version} for Line 2`}
      title={mes?.order ?? "24-117"}
      sub={`${MR.product}. Batch ${MR.batchL} L, ${MR.theoreticalUnits.toLocaleString("en-GB")} vials in theory.`}
      status={
        <>
          <span className="text-xs text-muted">ISA-88 procedure</span>
          <Chip tone={st.tone}>
            {st.label}
          </Chip>
          {mes?.review?.status === "signed" && <Chip tone="ok">BR signed</Chip>}
        </>
      }
      facts={[
        {
          k: "Now in the recipe",
          v: mes?.state === "complete" ? "Record complete" : cur ? (
            <span>
              <span className="font-mono text-xs text-muted">{cur.ph.id}</span> {cur.ph.title}
            </span>
          ) : (
            <span className="text-faint">Starts at release</span>
          ),
        },
        { k: "Unit", v: cur ? `${cur.up.title} (${cur.up.unit})` : "LINE-2" },
        // Vials and yield appear once there is something to say: an empty "not filling" adds nothing.
        ...(mes && mes.filler.filled
          ? [{ k: "Vials", v: `${mes.filler.filled.toLocaleString("en-GB")} filled, ${mes.filler.state.toLowerCase()}` }]
          : []),
        ...(typeof yieldV === "number" ? [{ k: "Yield", v: `${yieldV} % of theoretical` }] : []),
      ]}
      progress={{
        done,
        total: RECIPE_PHASES.length,
        label: "Phases recorded",
        tone: mes?.state === "held" ? "alert" : mes?.state === "complete" ? "ok" : "accent",
        note: held ? (
          <span className="text-alert">Held · {held.title}</span>
        ) : waitingBR ? (
          <span className="font-medium text-warn">Waiting for the production supervisor to sign BR</span>
        ) : rb && rb.checked > 0 ? (
          [
            `${rb.checked} values checked`,
            rb.signatures ? `${rb.signatures} signatures` : "",
            rb.counts.attention ? `${rb.counts.attention} to assess` : "",
            rb.counts.open ? `${rb.counts.open} open` : "",
          ]
            .filter(Boolean)
            .join(", ")
        ) : mes?.state === "idle" ? (
          "Starts when ERP releases the order"
        ) : rb ? (
          "Recording"
        ) : (
          "Starts when ERP releases the order"
        ),
      }}
    />
  );
}

/** What MES needs from a person now: 1c, 2a or BR. A held record shows its deviation instead. */
export function MesAction() {
  const { sim, send } = useSim();
  const mes = useMes();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState(REJECT_REASONS[0]);
  const aw = sim?.awaiting?.find((a) => ACTIONS[a.checkpoint]?.system === "MES");
  const held = mes?.state === "held" ? mes.exceptions.filter((e) => e.severity === "deviation").at(-1) : undefined;

  if (held) {
    return (
      <section className="rounded-xl border border-alert/40 bg-alert-soft/40 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone="alert">
            Record held
          </Chip>
          <span className="text-sm font-semibold">{held.title}</span>
          {held.ref && <ConnLink id={held.ref} always />}
        </div>
        <p className="mt-1.5 max-w-[80ch] text-[13px] text-muted">{held.text}</p>
      </section>
    );
  }
  if (!aw) return null;
  const a = ACTIONS[aw.checkpoint];
  return (
    <section className="rounded-xl border border-warn/50 bg-bg shadow-[0_0_0_3px_var(--warn-soft)]">
      <div className="flex flex-wrap items-start gap-3 p-4">
        <Avatar initials={a.initials} tone="warn" />
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">{aw.role ?? a.role}, needed now</p>
          <p className="text-[15px] font-semibold">{aw.title ?? a.label}</p>
          {cpDef(a.cp) && (
            <p className="mt-0.5 max-w-[80ch] text-[13px] leading-snug text-muted">
              <span className="mr-1.5 rounded bg-surface-2 px-1.5 py-px font-mono text-[11px] font-semibold text-ink">{a.cp}</span>
              {cpDef(a.cp)!.means}
            </p>
          )}
          {aw.checks?.length ? (
            <dl className="mt-2 grid gap-x-6 gap-y-1 text-[13px] sm:grid-cols-2">
              {aw.checks.map((c) => (
                <div key={c.label} className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-line/70 py-1">
                  <dt className="text-muted">{c.label}</dt>
                  <dd className="tnum min-w-0 text-right font-medium [overflow-wrap:anywhere]">{c.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line bg-surface/60 px-4 py-3">
        {rejecting ? (
          <>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-label="Reason for rejecting"
              className="rounded-lg border border-line bg-bg px-3 py-1.5 text-sm"
            >
              {REJECT_REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
            <button onClick={() => setRejecting(false)} className="rounded-lg border border-line px-3 py-1.5 text-sm font-medium hover:bg-surface">
              Back
            </button>
            <button
              onClick={() => {
                send({ cmd: "reject", checkpoint: a.cp, user: a.user, reason });
                setRejecting(false);
              }}
              className="rounded-lg bg-alert px-3 py-1.5 text-sm font-semibold text-white hover:bg-alert/90"
            >
              Reject {a.cp}
            </button>
          </>
        ) : (
          <>
            <button onClick={() => send(a.cmd)} className="rounded-lg bg-accent px-4 py-1.5 text-sm font-semibold text-white hover:bg-accent/90">
              {a.label}
            </button>
            {a.canReject && (
              <button onClick={() => setRejecting(true)} className="rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-alert hover:bg-alert-soft">
                Reject
              </button>
            )}
          </>
        )}
        <span className="ml-auto text-right text-xs text-muted">
          Signs in MES as <span className="font-mono">{a.user}</span>
          {a.cp === "BR" && <span className="block">Meaning · batch record reviewed by exception</span>}
        </span>
      </div>
    </section>
  );
}

function ClockTile({ c, mes }: { c: RecipeClock; mes: MesSnap | null }) {
  const live = mes?.clocks[c.id];
  const el = live?.elapsed;
  const lim = clockLimitS(c);
  const share = typeof el === "number" ? el / lim : 0;
  const over = share > 1;
  const stopped = live?.stop != null;
  const running = live?.start != null && !stopped;
  return (
    <div className="rounded-xl border border-line bg-bg px-4 py-3" title={`From "${c.start}" to "${c.stop}". Spans ${c.spans}.`}>
      <p className="truncate text-xs text-muted">{c.title}</p>
      <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-2">
        {typeof el === "number" ? (
          <p className="tnum text-2xl font-semibold tracking-tight">
            {fmtT(el)}
            <span className="ml-1.5 text-xs font-normal text-muted">
              of {c.max} {c.uom}
            </span>
          </p>
        ) : (
          <p className="tnum py-1 text-sm text-muted">
            Limit {c.max} {c.uom}
          </p>
        )}
        <Chip tone={over ? "alert" : stopped ? "ok" : running ? "accent" : "neutral"}>
          {over ? "Over limit" : stopped ? "Stopped" : running ? "Running" : "Not started"}
        </Chip>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface-2" aria-hidden>
        <div className={`h-full rounded-full ${over ? "bg-alert" : stopped ? "bg-ok" : "bg-accent"}`} style={{ width: `${Math.max(running || stopped ? 2 : 0, Math.min(100, share * 100))}%` }} />
      </div>
    </div>
  );
}

/** Three clocks that run across systems, and the review by exception in one tile. */
export function MesKpis() {
  const mes = useMes();
  const rb = mes?.rbe;
  const attention = rb?.rules.filter((r) => r.status === "attention").length ?? 0;
  const passed = rb?.rules.filter((r) => r.status === "pass").length ?? 0;
  const idle = !mes || mes.state === "idle";
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {CLOCKS.map((c) => (
        <ClockTile key={c.id} c={c} mes={mes} />
      ))}
      <div className="rounded-xl border border-line bg-bg px-4 py-3">
        <p className="truncate text-xs text-muted">Review by exception</p>
        <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-2">
          {idle ? (
            <p className="tnum py-1 text-sm text-muted">{rb?.rules.length ?? 7} rules</p>
          ) : (
            <p className="tnum text-2xl font-semibold tracking-tight">
              {passed}
              <span className="ml-1.5 text-xs font-normal text-muted">of {rb?.rules.length ?? 7} rules pass</span>
            </p>
          )}
          <Chip tone={!rb || idle ? "neutral" : attention ? "alert" : mes?.review?.status === "signed" ? "ok" : "accent"}>
            {!rb || idle ? "Not started" : attention ? `${attention} to review` : mes?.review?.status === "signed" ? "Signed" : "Rules running"}
          </Chip>
        </div>
        <p className="mt-2 truncate text-xs text-muted">
          {mes?.review?.status === "signed" && mes.review.by
            ? `Signed by ${mes.review.by} at ${wall(mes.review.t)}`
            : rb && (rb.counts.notes || rb.counts.open)
              ? [rb.counts.notes ? `${rb.counts.notes} notes` : "", rb.counts.open ? `${rb.counts.open} results open` : ""].filter(Boolean).join(", ")
              : `${PEOPLE["prod-sup-031"]} signs at the end`}
        </p>
      </div>
    </div>
  );
}
