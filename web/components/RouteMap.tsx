"use client";

import { useEffect, useRef, useState } from "react";
import { AREAS, CHECKPOINTS, type Area } from "@/lib/content";
import { AreaDot, TINT } from "@/components/ui";
import { CheckpointDetail } from "@/components/CheckpointDetail";

// Forward route only; returns (Ra, Rb) are shown on the workflow page.
const STOPS = [
  { id: "1a", x: 0.2 },
  { id: "1b", x: 0.3 },
  { id: "1c", x: 0.41 },
  { id: "2a", x: 0.57 },
  { id: "2b", x: 0.75 },
  { id: "3", x: 0.915 },
];

const ZONES: { area: Area; from: number; to: number; task: string }[] = [
  { area: "wh", from: 0, to: 0.3, task: "Kardex, MoMa picks to cart" },
  { area: "mfg", from: 0.3, to: 0.665, task: "Airlock, line supply, samples" },
  { area: "qc", from: 0.665, to: 1, task: "Test and report" },
];

// Robot script: move between stops, pause at each. "jump" = item changes (materials → sample).
type Step = { kind: "move"; a: number; b: number; d: number } | { kind: "stop"; i: number; d: number } | { kind: "jump"; d: number };
const START = 0.035;
const SCRIPT: Step[] = [
  { kind: "move", a: START, b: 0.2, d: 1.4 },
  { kind: "stop", i: 0, d: 1 },
  { kind: "move", a: 0.2, b: 0.3, d: 1 },
  { kind: "stop", i: 1, d: 1 },
  { kind: "move", a: 0.3, b: 0.41, d: 1 },
  { kind: "stop", i: 2, d: 1 },
  { kind: "jump", d: 0.6 },
  { kind: "stop", i: 3, d: 1 },
  { kind: "move", a: 0.57, b: 0.75, d: 1.6 },
  { kind: "stop", i: 4, d: 1 },
  { kind: "stop", i: 5, d: 1.4 },
  { kind: "jump", d: 0.8 },
];
const TOTAL = SCRIPT.reduce((s, x) => s + x.d, 0);
const ease = (e: number) => (e < 0.5 ? 2 * e * e : 1 - (2 - 2 * e) ** 2 / 2);

export function RouteMap() {
  const [selected, setSelected] = useState("1a");
  const [active, setActive] = useState(-1);
  const [signed, setSigned] = useState(0); // how many stops signed in this loop
  const [paused, setPaused] = useState(false);
  const bot = useRef<HTMLDivElement>(null);
  const clock = useRef({ t: 0, last: 0 });

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // Static: robot parked mid-route, every checkpoint shown as signed.
      if (bot.current) bot.current.style.left = `${66}%`;
      const id = requestAnimationFrame(() => setSigned(STOPS.length));
      return () => cancelAnimationFrame(id);
    }
    let raf = 0;
    const frame = (ts: number) => {
      const c = clock.current;
      const dt = c.last ? Math.min((ts - c.last) / 1000, 0.1) : 0;
      c.last = ts;
      if (!paused) c.t = (c.t + dt) % TOTAL;
      let t = c.t, k = 0;
      while (k < SCRIPT.length - 1 && t > SCRIPT[k].d) { t -= SCRIPT[k].d; k++; }
      const st = SCRIPT[k];
      let x: number | null = null, op = 1, act = -1;
      if (st.kind === "move") x = st.a + (st.b - st.a) * ease(Math.min(t / st.d, 1));
      else if (st.kind === "stop") { act = st.i; x = STOPS[st.i].x; if (st.i === 5) op = 0; }
      else op = 0;
      const el = bot.current;
      if (el) {
        if (x !== null) el.style.left = `${x * 100}%`;
        el.style.opacity = String(op);
      }
      setActive((p) => (p === act ? p : act));
      // signed count = stops reached so far in this loop
      const reached = SCRIPT.slice(0, k + 1).filter((s) => s.kind === "stop").length;
      setSigned((p) => (p === reached ? p : reached));
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [paused]);

  const cp = CHECKPOINTS.find((c) => c.id === selected)!;

  return (
    <div>
      {/* Desktop map */}
      <div
        className="relative hidden overflow-hidden rounded-xl border border-line md:block"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <div className="relative h-72">
          {ZONES.map((z) => (
            <div
              key={z.area}
              className={`absolute inset-y-0 ${TINT[z.area]}`}
              style={{ left: `${z.from * 100}%`, width: `${(z.to - z.from) * 100}%` }}
            >
              <div className="p-5">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <AreaDot area={z.area} />
                  {AREAS[z.area].name}
                  {z.area === "wh" && <span className="rounded-full bg-bg px-2 py-0.5 text-[11px] font-medium text-accent">our team</span>}
                </div>
                <p className="mt-1 text-xs text-muted">
                  {z.task}
                  <span className="block text-faint">{AREAS[z.area].systems}</span>
                </p>
              </div>
            </div>
          ))}

          {/* Airlock */}
          <div className="absolute top-[45%] h-20 w-14 -translate-x-1/2 -translate-y-1/2 rounded-md border border-dashed border-ink/30" style={{ left: "30%" }} />

          {/* Robot roads (solid) and in-area work (dotted) */}
          <Road from={START} to={0.41} label="materials" />
          <Dotted from={0.41} to={0.57} />
          <Road from={0.57} to={0.75} label="sample" />
          <Dotted from={0.75} to={0.915} />

          {/* Robot */}
          <div ref={bot} aria-hidden className="pointer-events-none absolute top-[45%] z-20 -translate-x-1/2 -translate-y-1/2 transition-opacity duration-200" style={{ left: `${START * 100}%` }}>
            <div className="h-4 w-7 rounded-md border-2 border-ink bg-bg shadow-sm" />
          </div>

          {/* Checkpoints */}
          {STOPS.map((s, i) => {
            const c = CHECKPOINTS.find((x) => x.id === s.id)!;
            const isSel = selected === s.id;
            const isAct = active === i;
            const below = i % 2 === 0;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelected(s.id)}
                aria-pressed={isSel}
                aria-label={`Checkpoint ${s.id}, ${c.name}, ${c.where}`}
                className="group absolute top-[45%] z-10 -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${s.x * 100}%` }}
              >
                <span
                  className={`grid size-10 place-items-center rounded-full border-2 font-mono text-xs font-semibold transition-all duration-200 ${
                    isSel ? "border-accent bg-accent text-bg" : "border-ink bg-bg text-ink group-hover:scale-110"
                  } ${isAct && !isSel ? "ring-4 ring-accent/30" : ""}`}
                >
                  {s.id}
                </span>
                <span className={`absolute left-1/2 w-32 -translate-x-1/2 text-center text-xs font-medium ${below ? "top-12" : "bottom-12"}`}>
                  {c.name}
                </span>
              </button>
            );
          })}
        </div>

        {/* Backbone strip */}
        <div className="relative flex h-12 items-center bg-ink px-5 text-bg">
          <span className="w-28 text-sm font-semibold leading-tight">Shared event backbone</span>
          {STOPS.map((s, i) => (
            <span
              key={s.id}
              aria-hidden
              className={`absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-sm transition-colors duration-300 ${
                i < signed ? "bg-accent" : "bg-bg/20"
              }`}
              style={{ left: `${s.x * 100}%` }}
            />
          ))}
        </div>
      </div>

      {/* Mobile: vertical list */}
      <ol className="space-y-2 md:hidden">
        {STOPS.map((s) => {
          const c = CHECKPOINTS.find((x) => x.id === s.id)!;
          const isSel = selected === s.id;
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => setSelected(s.id)}
                aria-pressed={isSel}
                className={`flex w-full items-center gap-4 rounded-xl px-4 py-3 text-left ${TINT[c.area]} ${isSel ? "ring-2 ring-accent" : ""}`}
              >
                <span className={`grid size-9 place-items-center rounded-full border-2 font-mono text-xs font-semibold ${isSel ? "border-accent bg-accent text-bg" : "border-ink bg-bg"}`}>
                  {s.id}
                </span>
                <span>
                  <span className="block font-medium">{c.name}</span>
                  <span className="block text-sm text-muted">{c.where}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <p className="mt-4 text-sm text-muted">
        Select a checkpoint. A solid track means a carrier moves the item, a dotted one means work inside an area. Each checkpoint
        publishes one custody event to the shared event backbone; signatures stay in WMS, MES or LIMS. 1b is the
        automated airlock cycle, recorded without a signature. Hover the map to pause.
      </p>

      <div className="mt-8">
        <CheckpointDetail cp={cp} />
      </div>
    </div>
  );
}

function Road({ from, to, label }: { from: number; to: number; label: string }) {
  return (
    <div
      className="absolute top-[45%] h-2 -translate-y-1/2 rounded-full bg-ink"
      style={{ left: `${from * 100}%`, width: `${(to - from) * 100}%` }}
    >
      <span className="absolute left-3 top-4 text-[11px] font-medium uppercase tracking-[0.12em] text-muted">{label}</span>
    </div>
  );
}

function Dotted({ from, to }: { from: number; to: number }) {
  return (
    <div
      className="absolute top-[45%] -translate-y-1/2 border-t-2 border-dotted border-ink/40"
      style={{ left: `${from * 100}%`, width: `${(to - from) * 100}%` }}
    />
  );
}
