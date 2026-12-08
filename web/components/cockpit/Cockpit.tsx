"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useSim } from "@/components/sim/SimProvider";
import {
  Avatar,
  Chip,
  ConnLink,
  Std,
  StatusSteps,
  type Tone,
} from "@/components/app/atoms";
import { Icon } from "@/components/app/Icon";
import { useTechnical } from "@/components/app/details";
import { RUNS } from "@/lib/connections";
import {
  ACTIONS,
  AIRLOCK_STEPS,
  CHAIN,
  EXCEPTION_PHASES,
  LAYERS,
  NEXT_HUMAN,
  PHASE_LABEL,
  PHASE_STORY,
  REJECT_REASONS,
  START_CMD,
  STEPS_BAR,
  VIDEO_URL,
  fmtT,
  humanKind,
  stepIndex,
  type SimState,
} from "@/lib/sim";

const CAMERA_LABEL: Record<string, string> = {
  focus: "Follow task",
  overview: "Overview",
  warehouse: "Warehouse",
  inventory: "Stock",
  kardex: "Kardex",
  moma: "MoMa",
  ld90: "LD-90",
  airlock: "Airlock",
  sterimove: "Sterimove",
  line: "Line 2",
  lab: "QC lab",
};
const FALLBACK_CAMERAS = [
  "focus",
  "overview",
  "warehouse",
  "inventory",
  "kardex",
  "moma",
  "ld90",
  "airlock",
  "sterimove",
  "line",
  "lab",
];

export function Cockpit() {
  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4 lg:h-[calc(100dvh-3.5rem)] lg:min-h-[680px]">
      <StepBar />
      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="contents lg:flex lg:min-h-0 lg:min-w-0 lg:flex-col lg:gap-3">
          <Viewport />
          <ActivityFeed />
        </div>
        <div className="order-2 flex min-h-0 flex-col gap-3 lg:order-none">
          <NextAction />
          <RunSnapshot />
        </div>
      </div>
    </div>
  );
}

// ---------- Step progress ----------

function StepBar() {
  const { sim, connected } = useSim();
  const phase = connected ? sim?.phase : undefined;
  const cur = stepIndex(phase);
  const bad =
    !!phase &&
    (EXCEPTION_PHASES.has(phase) ||
      sim?.outcome === "diverted" ||
      sim?.outcome === "rejected");
  // Remember the last normal step reached, so a diverted or rejected run
  // shows where it stopped instead of a full green bar.
  const [reached, setReached] = useState(-1);
  const normal = cur >= 0 && cur < 9 && !!phase && !EXCEPTION_PHASES.has(phase);
  if (normal && cur !== reached) setReached(cur);
  if (phase === "idle" && reached !== -1) setReached(-1);
  const stopped = cur === 9 && bad;
  const outcomeLabel = sim?.outcome === "rejected" ? "Rejected" : "Diverted";
  const current = stopped
    ? { id: "done", title: outcomeLabel, short: outcomeLabel }
    : cur >= 0
      ? STEPS_BAR[Math.min(cur, STEPS_BAR.length - 1)]
      : null;
  return (
    <div className="rounded-xl border border-line bg-bg px-3 py-2.5">
      <ol className="grid grid-cols-9 gap-1">
        {STEPS_BAR.map((s, i) => {
          const last = s.id === "done";
          const done = stopped ? i < reached : cur > i || (last && cur === 9);
          const isCur = stopped ? last : cur === i;
          const tone = isCur
            ? bad
              ? "bg-alert"
              : last
                ? "bg-ok"
                : "bg-accent"
            : done
              ? "bg-ok"
              : "bg-surface-2";
          return (
            <li
              key={s.id}
              title={`${s.id === "done" ? "" : `Step ${s.id}: `}${s.title}`}
              className="min-w-0"
            >
              <div
                className={`h-1.5 rounded-full ${tone} ${isCur && !bad ? "anim-pulse" : ""}`}
              />
              <p
                className={`mt-1.5 hidden truncate text-[11px] sm:block ${isCur ? "font-semibold text-ink" : done ? "text-muted" : "text-faint"}`}
              >
                {last && stopped ? (
                  <span className="text-alert">✕ {outcomeLabel}</span>
                ) : (
                  <>
                    <span className="tnum font-mono">{last ? "✓" : s.id}</span>{" "}
                    {s.short}
                  </>
                )}
              </p>
            </li>
          );
        })}
      </ol>
      <p className="mt-1.5 truncate text-xs text-muted sm:hidden">
        {current ? (
          <>
            <b className="font-semibold text-ink">
              {stopped
                ? "Stopped"
                : current.id === "done"
                  ? "Done"
                  : `Step ${current.id}`}
            </b>{" "}
            · {current.title}
          </>
        ) : (
          "Eight steps from process order to released result"
        )}
      </p>
    </div>
  );
}

// ---------- Viewport ----------

function Viewport() {
  const { sim, hello, connected, hasFrame, frameRef, send } = useSim();
  const cameras = hello?.cameras?.length ? hello.cameras : FALLBACK_CAMERAS;
  const cam = sim?.camera ?? "focus";
  const phase = sim?.phase;
  const [videoOk, setVideoOk] = useState(true);
  const screen = useRef<HTMLDivElement>(null);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void screen.current?.requestFullscreen();
  };

  return (
    <section className="order-1 min-w-0 overflow-hidden rounded-xl border border-line bg-bg lg:order-none">
      <header className="flex items-center gap-2 border-b border-line px-2 py-1.5">
        <div
          role="tablist"
          aria-label="Camera"
          className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto [scrollbar-width:none]"
        >
          {connected ? (
            cameras.map((c) => (
              <button
                key={c}
                role="tab"
                aria-selected={cam === c}
                onClick={() => send({ cmd: "camera", name: c })}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs transition-colors ${cam === c ? "bg-surface-2 font-medium text-ink" : "text-muted hover:text-ink"}`}
              >
                {CAMERA_LABEL[c] ?? c}
              </button>
            ))
          ) : (
            <span className="px-2 py-1 text-xs text-muted">Recorded run</span>
          )}
        </div>
        <Curveball />
      </header>
      <div className="relative">
        <div
          ref={screen}
          className="relative aspect-video w-full bg-surface-2 lg:max-h-[calc(100dvh-24rem)] [&:fullscreen]:max-h-none [&:fullscreen]:bg-black"
        >
          {connected ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- live JPEG frames from the simulation */}
              <img
                ref={frameRef}
                alt={`Simulation camera: ${CAMERA_LABEL[cam] ?? cam}`}
                className={`absolute inset-0 size-full object-contain ${hasFrame ? "" : "invisible"}`}
              />
              {!hasFrame && (
                <p className="absolute inset-0 grid place-items-center text-sm text-muted">
                  Waiting for the first frame…
                </p>
              )}
              {phase && <PhaseOverlay sim={sim} />}
              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label="Toggle full screen"
                title="Full screen"
                className="absolute right-2.5 top-2.5 rounded-lg bg-white/90 p-1.5 text-ink shadow-sm backdrop-blur hover:bg-white"
              >
                <Icon name="expand" />
              </button>
            </>
          ) : videoOk ? (
            <video
              src={VIDEO_URL}
              autoPlay
              muted
              loop
              playsInline
              controls
              onError={() => setVideoOk(false)}
              className="absolute inset-0 size-full bg-black object-contain"
            />
          ) : (
            <p className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-muted">
              Start the simulation to see the scene.
            </p>
          )}
        </div>
        {connected && <Outcome />}
      </div>
    </section>
  );
}

function PhaseOverlay({ sim }: { sim: SimState | null }) {
  const phase = sim?.phase ?? "idle";
  const ex = EXCEPTION_PHASES.has(phase);
  const air = sim?.airlock;
  return (
    <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-2.5 flex items-end justify-between gap-2">
      <span
        className={`rounded-lg px-2.5 py-1 text-xs font-medium shadow-sm backdrop-blur ${ex ? "bg-alert text-white" : "bg-white/90 text-ink"}`}
      >
        {PHASE_LABEL[phase] ?? phase}
        {air &&
          air.step !== "IDLE" &&
          (phase === "airlock_cycle" ||
            phase === "airlock_load" ||
            phase === "airlock_fault") && (
            <span className="tnum ml-1.5 font-mono text-[11px] opacity-80">
              {air.step}
              {air.remaining ? ` · ${Math.ceil(air.remaining)} s` : ""}
            </span>
          )}
      </span>
      <span className="tnum rounded-lg bg-white/90 px-2 py-1 font-mono text-[11px] text-muted shadow-sm">
        {fmtT(sim?.t)}
      </span>
    </div>
  );
}

/** The calm end-of-run moment, laid over the scene. */
function Outcome() {
  const { sim, runFired, send } = useSim();
  const [hidden, setHidden] = useState(false);
  const [lastPhase, setLastPhase] = useState(sim?.phase);
  if (lastPhase !== sim?.phase) {
    setLastPhase(sim?.phase);
    setHidden(false);
  }
  if (sim?.phase !== "closed" || hidden) return null;
  const erp = sim.erp;
  const lot = erp?.inspectionLots?.find((l) => l.type === "03");
  const docs = erp?.materialDocs ?? [];
  const delivered = sim.outcome === "delivered";
  const run = delivered
    ? RUNS.normal
    : sim.outcome === "diverted"
      ? RUNS.exceptionA
      : [];
  const fired = run.filter((id) => runFired.has(id)).length;
  const signed = CHAIN.filter(
    (c) => c.cp !== "1b" && sim.checkpoints?.[c.cp] === "done",
  ).length;

  const stats: { k: string; v: string }[] = delivered
    ? [
        { k: "Sim time", v: fmtT(sim.t) },
        { k: "Connections", v: `${fired} / ${run.length}` },
        { k: "Signatures", v: `${signed} / 5` },
        { k: "ERP postings", v: docs.map((d) => d.mvt).join(" · ") || "–" },
        { k: "Result", v: lot?.result ?? "–" },
        { k: "Robot legs", v: String(sim.orders?.length ?? 0) },
      ]
    : [
        { k: "Sim time", v: fmtT(sim.t) },
        { k: "Exception connections", v: `${fired} / ${run.length}` },
        { k: "ERP postings", v: docs.map((d) => d.mvt).join(" · ") || "–" },
        {
          k: "Lot L2402-11",
          v: erp?.batches?.find((b) => b.batch === "L2402-11")?.status ?? "–",
        },
      ];

  return (
    <div className="anim-rise border-t border-line sm:absolute sm:inset-0 sm:grid sm:place-items-center sm:border-0 sm:bg-white/75 sm:p-4 sm:backdrop-blur-[2px]">
      <div className="w-full bg-bg p-4 sm:max-w-md sm:rounded-xl sm:border sm:border-line sm:p-5 sm:shadow-[0_16px_40px_-12px_rgb(15_23_42/0.25)]">
        <div className="flex items-center gap-3">
          <span
            className={`grid size-10 place-items-center rounded-full ${delivered ? "bg-ok-soft text-ok" : "bg-alert-soft text-alert"}`}
          >
            <Icon
              name={delivered ? "check" : "exceptions"}
              className="size-5"
            />
          </span>
          <div>
            <p className="text-lg font-semibold tracking-tight">
              {delivered
                ? "Delivered"
                : sim.outcome === "diverted"
                  ? "Diverted to quarantine"
                  : "Rejected at Line 2"}
            </p>
            <p className="text-sm text-muted">
              {delivered
                ? "Kit 2 of 3 reached Line 2, and the sample result came back released."
                : sim.outcome === "diverted"
                  ? "The held lot never reached the cleanroom. It sits in blocked stock at Q1."
                  : "The line operator refused the cart. Stock stays in transfer."}
            </p>
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-3">
          {stats.map((s) => (
            <div key={s.k} className="bg-bg px-3 py-2">
              <dt className="text-[11px] text-muted">{s.k}</dt>
              <dd className="tnum mt-0.5 truncate text-sm font-semibold">
                {s.v}
              </dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            onClick={() => send({ cmd: "reset" })}
            className="rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-white hover:bg-accent/90"
          >
            Run again
          </button>
          {sim.history?.runId != null ? (
            <Link
              href={`/history?run=${sim.history.runId}`}
              className="rounded-lg border border-line px-3.5 py-2 text-sm font-medium hover:bg-surface"
            >
              Open run #{sim.history.runId}
            </Link>
          ) : (
            <Link
              href="/system"
              className="rounded-lg border border-line px-3.5 py-2 text-sm font-medium hover:bg-surface"
            >
              See the system map
            </Link>
          )}
          <button
            onClick={() => setHidden(true)}
            className="ml-auto rounded-lg px-2 py-2 text-sm text-muted hover:text-ink"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- Curveballs ----------

function Curveball() {
  const { sim, connected, send } = useSim();
  const phase = sim?.phase ?? "";
  const injected = new Set((sim?.exceptions ?? []).map((e) => e.id));
  const items = [
    {
      key: "A",
      label: "Lot goes on QA hold",
      hint: "While picking, waiting for 1a or on the way to the airlock",
      on:
        ["picking", "await_1a", "to_airlock"].includes(phase) &&
        !injected.has("A"),
      cmd: { cmd: "inject", exception: "A" },
    },
    {
      key: "B",
      label: "Airlock spray fault",
      hint: "While the airlock loads or runs its cycle",
      on:
        ["airlock_load", "airlock_cycle"].includes(phase) && !injected.has("B"),
      cmd: { cmd: "inject", exception: "B" },
    },
    {
      key: "R",
      label: "Reset the airlock",
      hint: "After the airlock fault",
      on: phase === "airlock_fault",
      cmd: { cmd: "resolve", exception: "B" },
    },
  ];
  const anyOn = items.some((i) => i.on);
  return (
    <details className="group relative shrink-0">
      <summary
        className={`flex cursor-pointer list-none items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors [&::-webkit-details-marker]:hidden ${
          anyOn
            ? "border-warn/40 bg-warn-soft text-warn"
            : "border-line text-muted hover:text-ink"
        } ${connected ? "" : "pointer-events-none opacity-50"}`}
      >
        <Icon name="bolt" className="size-3.5" />
        Throw a curveball
      </summary>
      <div className="absolute right-0 top-full z-[60] mt-1.5 w-72 rounded-xl border border-line bg-bg p-1.5 shadow-[0_12px_32px_-8px_rgb(15_23_42/0.22)]">
        {items.map((i) => (
          <button
            key={i.key}
            disabled={!i.on}
            onClick={(e) => {
              send(i.cmd);
              (
                e.currentTarget.closest("details") as HTMLDetailsElement | null
              )?.removeAttribute("open");
            }}
            className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-surface disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent"
          >
            <span
              className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded font-mono text-[11px] font-semibold ${i.key === "R" ? "bg-ok-soft text-ok" : "bg-alert-soft text-alert"}`}
            >
              {i.key === "R" ? "B" : i.key}
            </span>
            <span>
              <span className="block text-sm font-medium">{i.label}</span>
              <span className="block text-xs text-muted">{i.hint}</span>
            </span>
          </button>
        ))}
        <div className="my-1 border-t border-line" />
        <button
          disabled={!connected || phase === "idle"}
          onClick={(e) => {
            send({ cmd: "reset" });
            (
              e.currentTarget.closest("details") as HTMLDetailsElement | null
            )?.removeAttribute("open");
          }}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-muted hover:bg-surface hover:text-ink disabled:opacity-45 disabled:hover:bg-transparent"
        >
          <Icon name="reset" className="size-4" />
          Reset the run
        </button>
      </div>
    </details>
  );
}

// ---------- Your next action ----------

type Check = { label: string; value: string };

function ActionCard({
  role,
  initials,
  tone = "accent",
  title,
  children,
  checks,
  footer,
}: {
  role: string;
  initials: string;
  tone?: Tone;
  title: string;
  children?: ReactNode;
  checks?: Check[];
  footer?: ReactNode;
}) {
  return (
    <section className="anim-rise flex min-h-0 flex-col rounded-xl border border-line bg-bg">
      <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <h2 className="text-[13px] font-semibold">Your next action</h2>
        <AutoSign />
      </header>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
        <div className="flex items-center gap-3">
          <Avatar initials={initials} tone={tone} />
          <div className="min-w-0">
            <p className="text-xs text-muted">You are the</p>
            <p className="truncate font-semibold">{role}</p>
          </div>
        </div>
        <p className="mt-4 text-[15px] font-semibold leading-snug">{title}</p>
        {children}
        {checks && checks.length > 0 && (
          <ul className="mt-3 divide-y divide-line rounded-lg border border-line">
            {checks.map((c) => (
              <li
                key={c.label}
                className="flex items-baseline gap-2 px-3 py-1.5 text-[13px]"
              >
                <span className="text-ok">
                  <Icon name="check" className="size-3.5" />
                </span>
                <span className="min-w-0 flex-1 text-muted">{c.label}</span>
                <span className="tnum text-right font-medium">{c.value}</span>
              </li>
            ))}
          </ul>
        )}
        {footer && <div className="mt-auto pt-4">{footer}</div>}
      </div>
    </section>
  );
}

function Primary({
  children,
  onClick,
  tone = "accent",
}: {
  children: ReactNode;
  onClick: () => void;
  tone?: "accent" | "alert";
}) {
  return (
    <button
      onClick={onClick}
      className={`w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors ${tone === "alert" ? "bg-alert hover:bg-alert/90" : "bg-accent hover:bg-accent/90"}`}
    >
      {children}
    </button>
  );
}

function AutoSign() {
  const { sim, connected, send } = useSim();
  const on = !!sim?.auto;
  if (!connected) return null;
  return (
    <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
      Auto-sign
      <button
        role="switch"
        aria-checked={on}
        onClick={() => send({ cmd: "auto", on: !on })}
        className={`relative h-4 w-7 rounded-full transition-colors ${on ? "bg-accent" : "bg-surface-2 ring-1 ring-line"}`}
      >
        <span
          className={`absolute top-0.5 size-3 rounded-full bg-white shadow transition-all ${on ? "left-3.5" : "left-0.5"}`}
        />
      </button>
    </label>
  );
}

function NextAction() {
  const { sim, connected, send } = useSim();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState(REJECT_REASONS[0]);

  if (!connected) return <OfflineCard />;
  const phase = sim?.phase ?? "idle";
  const aw = sim?.awaiting?.[0];

  if (phase === "idle") {
    return (
      <ActionCard
        role="Planner"
        initials="PL"
        title="Release process order 24-117"
        checks={[
          { label: "Order", value: "24-117 · PI01" },
          { label: "Resource", value: "LINE-2" },
          { label: "Kit", value: "2 of 3" },
          { label: "Lots", value: "L2410-05 · L2402-11" },
        ]}
        footer={
          <>
            <Primary onClick={() => send({ cmd: "start" })}>
              Release order
            </Primary>
            <p className="mt-2 text-center text-xs text-muted">
              ERP sends the order to MES. Then watch every system react.
            </p>
          </>
        }
      >
        <p className="mt-1 text-sm text-muted">
          You are the production planner. Release the order, and the robots take
          it from there.
        </p>
      </ActionCard>
    );
  }

  if (phase === "closed") {
    const ok = sim?.outcome === "delivered";
    return (
      <ActionCard
        role="Planner"
        initials="PL"
        tone={ok ? "ok" : "alert"}
        title={
          ok
            ? "Order 24-117 is delivered and tested"
            : sim?.outcome === "diverted"
              ? "The kit went to quarantine"
              : "The cart was rejected"
        }
        footer={
          <Primary onClick={() => send({ cmd: "reset" })}>Run again</Primary>
        }
      >
        <p className="mt-1 text-sm text-muted">
          Open{" "}
          <Link href="/erp" className="text-accent hover:underline">
            ERP
          </Link>
          ,{" "}
          <Link href="/custody" className="text-accent hover:underline">
            Custody
          </Link>{" "}
          or{" "}
          <Link href="/connections" className="text-accent hover:underline">
            Connections
          </Link>{" "}
          to see what each system recorded.
        </p>
      </ActionCard>
    );
  }

  if (aw && ACTIONS[aw.checkpoint]) {
    const a = ACTIONS[aw.checkpoint];
    const checks = [...(aw.checks ?? [])];
    if (a.cp === "1a" && sim?.erp?.stock?.length) {
      checks.splice(2, 0, {
        label: "Quantity",
        value: sim.erp.stock
          .map((s) => `${s.qty} ${s.uom ?? ""}`.trim())
          .join(" + "),
      });
    }
    return (
      <ActionCard
        role={
          aw.role === "QC sample coordinator"
            ? "QC coordinator"
            : (aw.role ?? a.role)
        }
        initials={a.initials}
        tone="warn"
        title={aw.title ?? a.label}
        checks={checks}
        footer={
          rejecting ? (
            <div className="space-y-2">
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm"
                aria-label="Reason for rejecting"
              >
                {REJECT_REASONS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
              <div className="flex gap-2">
                <button
                  onClick={() => setRejecting(false)}
                  className="flex-1 rounded-lg border border-line px-3 py-2 text-sm font-medium hover:bg-surface"
                >
                  Back
                </button>
                <button
                  onClick={() => {
                    send({
                      cmd: "reject",
                      checkpoint: "1c",
                      user: a.user,
                      reason,
                    });
                    setRejecting(false);
                  }}
                  className="flex-1 rounded-lg bg-alert px-3 py-2 text-sm font-semibold text-white hover:bg-alert/90"
                >
                  Reject 1c
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex gap-2">
                <div className="flex-1">
                  <Primary onClick={() => send(a.cmd)}>{a.label}</Primary>
                </div>
                {a.canReject && (
                  <button
                    onClick={() => setRejecting(true)}
                    className="rounded-lg border border-line px-3.5 text-sm font-medium text-alert hover:bg-alert-soft"
                  >
                    Reject
                  </button>
                )}
              </div>
              <p className="tnum mt-2 text-center text-xs text-muted">
                Signs in {a.system} as{" "}
                <span className="font-mono">{a.user}</span>
              </p>
            </>
          )
        }
      />
    );
  }

  if (phase === "airlock_fault") {
    return (
      <ActionCard
        role="Flow controller"
        initials="FC"
        tone="alert"
        title="Airlock MAL-2 stopped mid-cycle"
        footer={
          <Primary onClick={() => send({ cmd: "resolve", exception: "B" })}>
            Reset the airlock
          </Primary>
        }
      >
        <p className="mt-1 text-sm text-muted">
          The spray cycle faulted. The doors stay locked and the items stay
          inside. Reset MAL-2 to restart from spraying.
        </p>
      </ActionCard>
    );
  }

  if (
    phase === "airlock_load" ||
    phase === "airlock_cycle" ||
    phase === "clean_transfer"
  ) {
    const step = sim?.airlock?.step ?? "IDLE";
    const k = AIRLOCK_STEPS.indexOf(step);
    return (
      <ActionCard
        role="Airlock (automatic)"
        initials="AL"
        tone="neutral"
        title="Nothing to sign. MAL-2 records 1b by itself."
      >
        <ol className="mt-3 grid grid-cols-5 gap-1">
          {AIRLOCK_STEPS.map((s, i) => (
            <li key={s} className="min-w-0">
              <div
                className={`h-1.5 rounded-full ${i < k || phase === "clean_transfer" ? "bg-ok" : i === k ? "anim-pulse bg-accent" : "bg-surface-2"}`}
              />
              <p
                className={`mt-1 truncate text-[10px] ${i === k ? "font-semibold" : "text-muted"}`}
              >
                {s.toLowerCase()}
              </p>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-sm text-muted">{PHASE_STORY[phase]}</p>
        <p className="mt-2 flex flex-wrap gap-1.5">
          {(sim?.doors ?? []).map((d) => (
            <Chip key={d.id} tone={d.state === "OPEN" ? "ok" : "neutral"}>
              {d.id} {d.state.toLowerCase()}
            </Chip>
          ))}
        </p>
        <NextUp phase={phase} />
      </ActionCard>
    );
  }

  return (
    <ActionCard
      role="Observer"
      initials="··"
      tone="neutral"
      title="The robots are working"
    >
      <p className="mt-1 text-sm text-muted">
        {PHASE_STORY[phase] ?? "Wait for the next handover."}
      </p>
      <ul className="mt-3 space-y-1.5">
        {(sim?.robots ?? []).map((r) => (
          <li key={r.id} className="flex items-center gap-2 text-[13px]">
            <span
              className={`size-1.5 shrink-0 rounded-full ${/IDLE|STORED|CHARGING|COMPLETE/.test(r.state ?? "") ? "bg-faint" : "bg-accent"}`}
            />
            <span className="w-24 shrink-0 truncate font-mono text-[11px] text-muted">
              {r.id}
            </span>
            <span className="min-w-0 flex-1 truncate">
              {r.task || humanKind(r.state?.toLowerCase())}
            </span>
          </li>
        ))}
      </ul>
      <NextUp phase={phase} />
    </ActionCard>
  );
}

function NextUp({ phase }: { phase: string }) {
  const cp = NEXT_HUMAN[phase];
  const a = cp ? ACTIONS[cp] : null;
  if (!a) return null;
  return (
    <p className="mt-4 rounded-lg bg-surface px-3 py-2 text-xs text-muted">
      Next for you: <b className="font-semibold text-ink">{a.label}</b> as{" "}
      {a.role.toLowerCase()}.
    </p>
  );
}

function OfflineCard() {
  const { retryNow, status } = useSim();
  const [copied, setCopied] = useState(false);
  return (
    <section className="flex min-h-0 flex-col rounded-xl border border-line bg-bg p-4">
      <span className="grid size-10 place-items-center rounded-full bg-surface-2 text-muted">
        <Icon name="play" />
      </span>
      <h2 className="mt-3 text-[15px] font-semibold">Start the simulation</h2>
      <p className="mt-1 text-sm text-muted">
        Run this from the project folder. The cockpit connects by itself. Until
        then, the recorded run plays.
      </p>
      <div className="mt-3 flex items-center gap-2 rounded-lg border border-line bg-surface py-1.5 pl-3 pr-1.5">
        <code className="min-w-0 flex-1 truncate font-mono text-[12px]">
          {START_CMD}
        </code>
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(START_CMD);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {}
          }}
          className="flex items-center gap-1 rounded-md bg-bg px-2 py-1 text-xs font-medium shadow-[0_0_0_1px_var(--line)] hover:text-accent"
        >
          <Icon name={copied ? "check" : "copy"} className="size-3.5" />
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <button
        onClick={retryNow}
        className="mt-3 self-start text-sm font-medium text-accent hover:underline"
      >
        {status === "connecting" ? "Connecting…" : "Try again now"}
      </button>
    </section>
  );
}

// ---------- Snapshot of what the systems hold ----------

function RunSnapshot() {
  const { sim, connected } = useSim();
  if (!connected) return null;
  const erp = sim?.erp;
  const lastDoc = erp?.materialDocs?.at(-1);
  const lot = erp?.inspectionLots?.find((l) => l.type === "03");
  const held = erp?.batches?.find((b) => b.status !== "unrestricted");
  return (
    <section className="hidden rounded-xl border border-line bg-bg lg:block">
      <div className="grid grid-cols-6 gap-1 border-b border-line px-4 py-3">
        {CHAIN.map((c) => {
          const st = sim?.checkpoints?.[c.cp] ?? "pending";
          const done = st === "done" || st === "signed";
          const ready = st === "ready";
          return (
            <Link
              key={c.cp}
              href="/custody"
              title={`${c.cp} · ${c.title}`}
              className="flex flex-col items-center gap-1"
            >
              <span
                className={`tnum grid size-7 place-items-center rounded-full font-mono text-[11px] font-semibold ${
                  done
                    ? "bg-ok text-white"
                    : ready
                      ? "bg-warn-soft text-warn ring-1 ring-warn/40"
                      : c.automated
                        ? "border border-dashed border-faint bg-bg text-faint"
                        : "bg-bg text-faint ring-1 ring-line"
                }`}
              >
                {c.cp}
              </span>
            </Link>
          );
        })}
      </div>
      <Link
        href="/erp"
        className="block space-y-2 px-4 py-3 text-[13px] hover:bg-surface/60"
      >
        <span className="flex items-center justify-between gap-2">
          <span className="text-muted">Order 24-117</span>
          <StatusSteps
            steps={["CRTD", "REL", "PCNF"]}
            current={erp?.processOrder?.status}
          />
        </span>
        <span className="flex items-center justify-between gap-2">
          <span className="text-muted">Last posting</span>
          {lastDoc ? (
            <span className="tnum flex items-center gap-1.5">
              <b className="font-mono font-semibold">{lastDoc.mvt}</b>
              <span className="font-mono text-[11px] text-muted">
                {lastDoc.id}
              </span>
            </span>
          ) : (
            <span className="text-faint">none yet</span>
          )}
        </span>
        <span className="flex items-center justify-between gap-2">
          <span className="text-muted">Inspection lot</span>
          <span className="tnum font-medium">
            {lot ? `${lot.status}${lot.result ? ` · ${lot.result}` : ""}` : "–"}
          </span>
        </span>
        {held && (
          <span className="flex items-center justify-between gap-2">
            <span className="text-muted">Batch {held.batch}</span>
            <Chip tone="alert">{held.status}</Chip>
          </span>
        )}
      </Link>
    </section>
  );
}

// ---------- Activity feed ----------

function ActivityFeed() {
  const { msgs, connected } = useSim();
  const [technical] = useTechnical();
  const [picked, setLayer] = useState("All");
  const layer = technical ? picked : "All";
  const rows = useMemo(() => {
    const list =
      layer === "All"
        ? msgs
        : msgs.filter((m) => m.from === layer || m.to === layer);
    return list.slice(-120).reverse();
  }, [msgs, layer]);

  return (
    <section className="order-3 flex min-h-[220px] min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-bg lg:order-none">
      <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-2">
        <h2 className="text-[13px] font-semibold">
          Activity{" "}
          <span className="tnum font-normal text-muted">
            · {msgs.length} messages
          </span>
        </h2>
        {technical && (
        <label className="flex items-center gap-2 text-xs text-muted">
          Layer
          <select
            value={layer}
            onChange={(e) => setLayer(e.target.value)}
            className="rounded-md border border-line bg-bg px-1.5 py-0.5 text-xs text-ink"
          >
            <option>All</option>
            {LAYERS.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {rows.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-muted">
            {connected
              ? "Messages between the systems show up here as they happen."
              : "The feed fills once the simulation runs."}
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((m, i) => (
              <li
                key={m.seq}
                className={`grid grid-cols-[2.75rem_minmax(0,1fr)] gap-x-3 px-4 py-1.5 text-[13px] sm:items-center ${technical ? "sm:grid-cols-[2.75rem_10.5rem_minmax(0,1fr)_auto]" : "sm:grid-cols-[2.75rem_10.5rem_minmax(0,1fr)]"} ${i === 0 ? "anim-toast bg-accent-soft/40" : ""}`}
              >
                <span className="tnum font-mono text-[11px] text-muted">
                  {fmtT(m.t)}
                </span>
                <span className="truncate font-medium">
                  {m.from} <span className="text-faint">→</span> {m.to}
                </span>
                <span className="col-start-2 min-w-0 truncate text-muted sm:col-start-auto">
                  <span className="text-ink">{humanKind(m.kind)}</span> ·{" "}
                  {m.summary}
                </span>
                {technical && (
                  <span className="col-start-2 flex items-center gap-1.5 sm:col-start-auto">
                    <Std s={m.standard} />
                    <ConnLink id={m.conn} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
