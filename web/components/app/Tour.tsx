"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/*
 * The guided tour. A spotlight zooms in on one part of the portal at a time and a
 * card says what it is for. It walks the cockpit first, then visits a few pages.
 * Starts by itself on the first visit, from the Tour button in the top bar, from
 * Help, or with ?tour in the URL. Arrow keys move, Escape ends it.
 */

type Step = {
  /** The page the step is on. The tour opens it first. */
  path?: string;
  /** Selectors tried in order; the first visible match gets the spotlight. None: a centred card. */
  target?: string[];
  title: string;
  body: ReactNode;
  /** Skip the step when its target is not on screen (for example a panel that only shows on wide screens). */
  optional?: boolean;
  /** Space between the element and the spotlight edge. */
  pad?: number;
  /** Selector of a folded toggle to open first, so the step shows what it talks about. */
  expand?: string;
};

const B = ({ children }: { children: ReactNode }) => <b className="font-semibold text-ink">{children}</b>;

const STEPS: Step[] = [
  {
    title: "Welcome to Connected Site",
    body: (
      <>
        One process order, <B>24-117</B>, travels from the warehouse shelf to a QC result. Robots carry the kit through an airlock to Line 2, a
        sample goes to the lab, and the result comes back. This tour shows you around in about a minute.
      </>
    ),
  },
  {
    path: "/",
    target: ['[data-tour="steps"]'],
    title: "Where the run is",
    body: (
      <>
        The eight steps of the brief, from request to released result. The step running now pulses <B>blue</B>, finished steps turn{" "}
        <B>green</B>, and an exception turns <B>red</B>.
      </>
    ),
  },
  {
    path: "/",
    target: ['[data-tour="scene"]'],
    title: "The live site",
    body: (
      <>
        A physics simulation of the real equipment, with the Kardex store, the YuMi mobile robot, airlock MAL-2 and the Sterimove. Switch cameras
        with the tabs, or go full screen with the corner button.
      </>
    ),
  },
  {
    path: "/",
    target: ['[data-tour="next-action"]'],
    title: "Your next action",
    body: (
      <>
        This card always says <B>who you are</B> and <B>the one thing to do now</B>. Whenever a person has to sign, the run waits here for you.
      </>
    ),
  },
  {
    path: "/",
    target: ['[data-tour="action-details"]'],
    optional: true,
    pad: 4,
    title: "Detail stays folded",
    body: (
      <>
        The checks the systems already did, and what your signature means, sit behind this line. Open it when you want the evidence, and the card
        stays short when you don&apos;t.
      </>
    ),
  },
  {
    path: "/",
    target: ['[data-tour="action-button"]'],
    title: "The button is always in view",
    body: (
      <>
        Release, sign or reject here. It stays pinned at the bottom of the card, so you never scroll for it. You can also sign as someone else and
        watch the role and training checks refuse it.
      </>
    ),
  },
  {
    path: "/",
    target: ['[data-tour="auto-sign"]'],
    pad: 8,
    title: "Auto-sign",
    body: <>Just want to watch? Turn this on and every signature is given for you, so the run goes end to end by itself.</>,
  },
  {
    path: "/",
    target: ['[data-tour="curveball"]'],
    pad: 6,
    title: "Throw a curveball",
    body: (
      <>
        Put a lot on <B>QA hold</B> or make the <B>airlock fault</B>, then see how every system handles the exception and who has to decide.
      </>
    ),
  },
  {
    path: "/",
    target: ['[data-tour="activity"]'],
    title: "Activity",
    body: <>Every message between the systems, newest on top. ERP talks to MES, the warehouse to the robot fleet, the robots to the event backbone.</>,
  },
  {
    path: "/",
    target: ['[data-tour="handovers"]'],
    optional: true,
    title: "The six handovers",
    body: (
      <>
        Each circle is a point where custody changes hands. <B>Amber</B> needs a signature, <B>green</B> is signed, and a dashed circle is recorded
        by a machine. Click one to open the custody chain.
      </>
    ),
  },
  {
    path: "/",
    target: ['aside nav[aria-label="Main"]'],
    pad: 4,
    title: "Every system has its own view",
    body: (
      <>
        <B>ERP</B>, <B>MES</B>, <B>Warehouse</B> and <B>QC</B> each show their own live records of this same run. Open one while the run goes on
        and watch it fill in.
      </>
    ),
  },
  {
    path: "/",
    target: ['aside nav[aria-label="Records"]'],
    expand: 'aside nav[aria-label="Records"] > button[aria-expanded="false"]',
    pad: 4,
    title: "Records",
    body: <>Materials and stock, every process step with its limits, maintenance, the custody chain, and every recorded run to replay.</>,
  },
  {
    path: "/system",
    target: ['svg[aria-label="System map by ISA-95 level"]', "main"],
    pad: 4,
    title: "The system map",
    body: (
      <>
        How every system connects, by ISA-95 level, from ERP at the top to the robots at the bottom. The lines light up as messages fire. Click a box
        to see its connections.
      </>
    ),
  },
  {
    path: "/mes",
    target: ['main section:has(> button[aria-expanded="true"])', "main section:has(> button[aria-expanded])"],
    pad: 4,
    title: "Long lists fold away",
    body: (
      <>
        Pages like the MES batch record open only the part the run is in now. Click any header with an arrow to open or close it. Story pages fold
        the same way, with an <B>Expand all</B> button at the top.
      </>
    ),
  },
  {
    path: "/brief",
    target: ['aside nav[aria-label="Pitch"]'],
    pad: 4,
    title: "The pitch",
    body: (
      <>
        The 10-minute story for the jury, one page per deliverable. The <B>← →</B> keys move through it in order.
      </>
    ),
  },
  {
    path: "/",
    target: ['aside button[role="switch"]'],
    pad: 4,
    title: "Technical details",
    body: <>Off by default, to keep things simple. Turn it on to see connection ids, standards, interfaces and raw messages everywhere.</>,
  },
  {
    path: "/",
    target: ['[data-tour="help"]'],
    pad: 6,
    title: "Help, and this tour",
    body: (
      <>
        <B>Help</B> (or the <B>?</B> key) explains every word and colour. <B>Tour</B> replays this walk-through whenever you like.
      </>
    ),
  },
  {
    path: "/",
    target: ['[data-tour="action-button"]'],
    title: "Your turn",
    body: <>Press the button to take the next action, and watch every system react. Enjoy the run.</>,
  },
];

const SEEN_KEY = "cs.tour.seen";
const EVENT = "cs:tour";

/** Start the tour from anywhere: a button, the Help panel, a link. */
export function startTour() {
  window.dispatchEvent(new Event(EVENT));
}

type Box = { top: number; left: number; width: number; height: number };

function visible(el: Element) {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth;
}

/** The first visible match. Next keeps pages visited earlier in the DOM, hidden, so a plain querySelector could pick one of those. */
function first(sel: string): HTMLElement | null {
  try {
    return [...document.querySelectorAll<HTMLElement>(sel)].find(visible) ?? null;
  } catch {
    return null; // a selector this browser cannot parse
  }
}

function find(step: Step): HTMLElement | null {
  for (const sel of step.target ?? []) {
    const el = first(sel);
    if (el) return el;
  }
  return null;
}

export function Tour() {
  const router = useRouter();
  const pathname = usePathname();
  const [idx, setIdx] = useState<number | null>(null);
  // The target's box, and whether the spotlight is still at full screen, about to zoom in on it.
  const [hole, setHole] = useState<Box | null>(null);
  const [zoomFrom, setZoomFrom] = useState(false);
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState(false);
  const dir = useRef(1);
  const target = useRef<HTMLElement | null>(null);
  const holeRef = useRef<Box | null>(null);
  const pushed = useRef<number | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const nextBtn = useRef<HTMLButtonElement>(null);
  const [cardH, setCardH] = useState(220);
  const [vp, setVp] = useState({ w: 1280, h: 800 });

  const step = idx == null ? null : STEPS[idx];
  const last = idx === STEPS.length - 1;

  const close = useCallback(() => {
    setIdx(null);
    setHole(null);
    holeRef.current = null;
    pushed.current = null;
    target.current = null;
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {}
  }, []);

  const go = useCallback((d: 1 | -1) => {
    dir.current = d;
    setIdx((i) => (i == null ? i : Math.max(0, Math.min(STEPS.length - 1, i + d))));
  }, []);

  // Open from the Tour button, Help, ?tour in the URL, or by itself on the first visit.
  useEffect(() => {
    const open = () => {
      dir.current = 1;
      setHole(null);
      holeRef.current = null;
      pushed.current = null;
      setIdx(0);
    };
    window.addEventListener(EVENT, open);
    let t: ReturnType<typeof setTimeout> | undefined;
    const forced = new URLSearchParams(location.search).has("tour");
    let seen = false;
    try {
      seen = localStorage.getItem(SEEN_KEY) === "1";
    } catch {}
    if (forced || !seen) t = setTimeout(open, forced ? 300 : 900);
    return () => {
      window.removeEventListener(EVENT, open);
      if (t) clearTimeout(t);
    };
  }, []);

  // Each step: open its page, find its element, bring it into view, then follow it as the page moves.
  useEffect(() => {
    if (!step) return;
    target.current = null;
    let cancelled = false;
    let timer = 0;
    let tries = 0;
    const look = () => {
      if (cancelled) return;
      const el = find(step);
      if (!el) {
        if (++tries < 30) {
          timer = window.setTimeout(look, 100);
          return;
        }
        setSearching(false);
        if (step.optional) {
          setIdx((i) => (i == null ? i : Math.max(0, Math.min(STEPS.length - 1, i + dir.current))));
          return;
        }
        setHole(null);
        holeRef.current = null;
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.top < 64 || r.bottom > window.innerHeight - 8) el.scrollIntoView({ block: "center", behavior: "smooth" });
      target.current = el;
      setFound(true);
      setSearching(false);
    };
    const begin = () => {
      if (cancelled) return;
      setFound(false);
      // Open the step's page once. If the user then goes elsewhere, the step falls back to a centred card.
      if (step.path && step.path !== pathname && pushed.current !== idx) {
        pushed.current = idx;
        setSearching(true); // keep the last spotlight while the next page loads
        router.push(step.path);
        return;
      }
      if (!step.target) {
        setHole(null);
        holeRef.current = null;
        setSearching(false);
        return;
      }
      setSearching(true);
      if (step.expand) first(step.expand)?.click();
      look();
    };
    timer = window.setTimeout(begin, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [step, idx, pathname, router]);

  // Follow the element every frame, so the spotlight keeps up with scrolling, resizing and folds opening.
  useEffect(() => {
    if (idx == null) return;
    let raf = 0;
    let prev = "";
    const tick = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      setVp((v) => (v.w === w && v.h === h ? v : { w, h }));
      const el = target.current;
      if (el && el.isConnected) {
        const r = el.getBoundingClientRect();
        const pad = step?.pad ?? 8;
        const box = { top: r.top - pad, left: r.left - pad, width: r.width + pad * 2, height: r.height + pad * 2 };
        const key = `${Math.round(box.top)}|${Math.round(box.left)}|${Math.round(box.width)}|${Math.round(box.height)}`;
        if (key !== prev) {
          prev = key;
          // Coming from a centred step: the spotlight starts as the whole screen, then zooms in.
          if (!holeRef.current) {
            setZoomFrom(true);
            requestAnimationFrame(() => requestAnimationFrame(() => setZoomFrom(false)));
          }
          holeRef.current = box;
          setHole(box);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [idx, step]);

  // Keys: → next, ← back, Escape ends. Caught first, so the pitch pager does not also turn the page.
  useEffect(() => {
    if (idx == null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") {
        if (last) close();
        else go(1);
      }
      else if (e.key === "ArrowLeft") go(-1);
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [idx, last, go, close]);

  // Measure the card so it can sit beside the spotlight without running off screen.
  useLayoutEffect(() => {
    if (idx == null || !card.current) return;
    const el = card.current;
    const ro = new ResizeObserver(() => setCardH(el.offsetHeight));
    ro.observe(el);
    nextBtn.current?.focus({ preventScroll: true });
    return () => ro.disconnect();
  }, [idx]);

  if (idx == null || !step) return null;

  const centred = !step.target || !hole || (!found && !searching);
  const H = hole && !centred ? hole : null;
  const pos = place(H, cardH, vp.w, vp.h);
  const ease = "cubic-bezier(0.22, 0.8, 0.24, 1)";
  const move = zoomFrom ? "none" : `top 520ms ${ease}, left 520ms ${ease}, width 520ms ${ease}, height 520ms ${ease}, border-radius 520ms ${ease}`;
  const spot = H ? (zoomFrom ? { top: 0, left: 0, width: vp.w, height: vp.h } : H) : { top: vp.h / 2, left: vp.w / 2, width: 0, height: 0 };

  return (
    <div className="fixed inset-0 z-[80]" aria-live="polite">
      {/* Blockers around the spotlight: the page under the dim stays still, the highlighted part stays usable. */}
      {H ? (
        <>
          <div className="fixed inset-x-0 top-0" style={{ height: Math.max(0, H.top) }} />
          <div className="fixed inset-x-0 bottom-0" style={{ top: H.top + H.height }} />
          <div className="fixed left-0" style={{ top: H.top, height: H.height, width: Math.max(0, H.left) }} />
          <div className="fixed right-0" style={{ top: H.top, height: H.height, left: H.left + H.width }} />
        </>
      ) : (
        <div className="fixed inset-0" />
      )}

      {/* The spotlight: a hole in the dim that glides and shrinks onto each part, like a camera zooming in. */}
      <div
        aria-hidden
        className="pointer-events-none fixed rounded-xl"
        style={{
          ...spot,
          borderRadius: H && zoomFrom ? 0 : 12,
          boxShadow: "0 0 0 200vmax rgb(15 23 42 / 0.58)",
          transition: move,
        }}
      >
        {H && !zoomFrom && <span className="tour-ring absolute inset-0 rounded-xl" />}
      </div>

      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        key={idx}
        className="tour-card fixed w-[min(360px,calc(100vw-24px))] rounded-2xl border border-line bg-bg p-5 shadow-[0_24px_64px_-16px_rgb(15_23_42/0.45)]"
        style={{ top: pos.top, left: pos.left, transition: `top 520ms ${ease}, left 520ms ${ease}` }}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="tnum text-[11px] font-medium uppercase tracking-wider text-faint">
            {idx === 0 ? "Guided tour" : `Step ${idx} of ${STEPS.length - 1}`}
          </span>
          <button onClick={close} className="rounded-md px-1.5 py-0.5 text-xs text-muted hover:bg-surface-2 hover:text-ink">
            {idx === 0 ? "Not now" : "End tour"}
          </button>
        </div>
        <h2 id="tour-title" className="mt-2 text-[17px] font-semibold tracking-tight">
          {step.title}
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">{step.body}</p>
        <div className="mt-4 flex items-center gap-3">
          {/* Progress: one dot per step, the current one stretched. */}
          <div aria-hidden className="flex flex-1 flex-wrap items-center gap-1">
            {STEPS.slice(1).map((_, i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-all duration-300 ${i + 1 === idx ? "w-4 bg-accent" : i + 1 < idx ? "w-1.5 bg-accent/40" : "w-1.5 bg-surface-2"}`}
              />
            ))}
          </div>
          {idx > 0 && (
            <button onClick={() => go(-1)} className="rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-muted hover:text-ink">
              Back
            </button>
          )}
          <button
            ref={nextBtn}
            onClick={() => (last ? close() : go(1))}
            className="rounded-lg bg-accent px-3.5 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-accent/90"
          >
            {idx === 0 ? "Start the tour" : last ? "Finish" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Where the card goes: below or above a wide element, beside a tall one, centred when there is none. */
function place(h: Box | null, cardH: number, vw: number, vh: number) {
  const M = 12;
  const GAP = 14;
  const W = Math.min(360, vw - 24);
  const clampX = (x: number) => Math.max(M, Math.min(vw - W - M, x));
  const clampY = (y: number) => Math.max(M, Math.min(vh - cardH - M, y));
  if (!h) return { top: clampY((vh - cardH) / 2), left: clampX((vw - W) / 2) };
  const below = vh - (h.top + h.height) - GAP - M;
  const above = h.top - GAP - M;
  const right = vw - (h.left + h.width) - GAP - M;
  const left = h.left - GAP - M;
  const midY = clampY(h.top + h.height / 2 - cardH / 2);
  const midX = clampX(h.left + h.width / 2 - W / 2);
  const tall = h.height > vh * 0.45;
  if (!tall && below >= cardH) return { top: h.top + h.height + GAP, left: midX };
  if (!tall && above >= cardH) return { top: h.top - GAP - cardH, left: midX };
  if (right >= W) return { top: midY, left: h.left + h.width + GAP };
  if (left >= W) return { top: midY, left: h.left - GAP - W };
  if (below >= cardH) return { top: h.top + h.height + GAP, left: midX };
  if (above >= cardH) return { top: h.top - GAP - cardH, left: midX };
  // No room beside it: float over the bottom of the screen.
  return { top: vh - cardH - M, left: clampX((vw - W) / 2) };
}
