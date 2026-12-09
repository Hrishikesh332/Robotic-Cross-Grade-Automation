"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { WS_URL, type Custody, type Hello, type Msg, type Reply, type ServerError, type ServerMessage, type SimState, type Status } from "@/lib/sim";

// One WebSocket for the whole app. It lives in the root layout, so it survives page changes.

const MAX_MSGS = 600;
const SESSION_KEY = "sim-fired";

type Ctx = {
  status: Status;
  connected: boolean;
  wsUrl: string;
  hello: Hello | null;
  sim: SimState | null;
  msgs: Msg[];
  custody: Custody[];
  /** Connection ids fired in the current run. */
  runFired: Map<string, Msg>;
  /** Connection ids fired since this browser tab opened, across resets. */
  sessionFired: Set<string>;
  error: string | null;
  /** The last signature the simulation refused (role or training), until the run resets. */
  refusal: (NonNullable<ServerError["refused"]> & { message: string }) | null;
  hasFrame: boolean;
  send: (cmd: Record<string, unknown>) => void;
  /** Send a query and wait for its reply (history, history_run, lot_trace). */
  request: <T = Reply>(cmd: Record<string, unknown>, reply: Reply["type"]) => Promise<T>;
  retryNow: () => void;
  /** Callback ref for an <img> that should show the live frames. */
  frameRef: (el: HTMLImageElement | null) => void | (() => void);
  /** Subscribe to every msg as it arrives (toasts, map animation). */
  onMsg: (fn: (m: Msg) => void) => () => void;
};

const SimContext = createContext<Ctx | null>(null);

export function useSim() {
  const c = useContext(SimContext);
  if (!c) throw new Error("useSim outside SimProvider");
  return c;
}

const readWsUrl = () => new URLSearchParams(window.location.search).get("ws") || WS_URL;
const noSubscribe = () => () => {};

function loadSession(): Set<string> {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

export function SimProvider({ children }: { children: ReactNode }) {
  const wsUrl = useSyncExternalStore(noSubscribe, readWsUrl, () => WS_URL);
  const [status, setStatus] = useState<Status>("connecting");
  const [hello, setHello] = useState<Hello | null>(null);
  const [sim, setSim] = useState<SimState | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [custody, setCustody] = useState<Custody[]>([]);
  const [runFired, setRunFired] = useState<Map<string, Msg>>(() => new Map());
  const [sessionFired, setSessionFired] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<Ctx["refusal"]>(null);
  const [hasFrame, setHasFrame] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const imgs = useRef(new Set<HTMLImageElement>());
  const frameUrl = useRef<string | null>(null);
  const listeners = useRef(new Set<(m: Msg) => void>());
  const errTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPhase = useRef<string | undefined>(undefined);
  // After a reload mid-run, fill the run's messages and custody events from the history store.
  const seeded = useRef(false);
  const seed = useRef<(runId: number) => void>(() => {});
  const kick = useRef<() => void>(() => {});
  const pending = useRef(new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }[]>());

  const showError = useCallback((m: string) => {
    setError(m);
    if (errTimer.current) clearTimeout(errTimer.current);
    errTimer.current = setTimeout(() => setError(null), 4000);
  }, []);

  const clearRun = useCallback(() => {
    setRefusal(null);
    setMsgs([]);
    setCustody([]);
    setRunFired(new Map());
  }, []);

  // Restore the session counters after the first paint.
  useEffect(() => {
    const restored = loadSession();
    if (restored.size) queueMicrotask(() => setSessionFired((p) => new Set([...restored, ...p])));
  }, []);

  useEffect(() => {
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let lastTry = 0;
    const url = readWsUrl();

    const connect = () => {
      if (stopped || wsRef.current) return;
      if (retry) clearTimeout(retry);
      retry = null;
      lastTry = Date.now();
      setStatus("connecting");
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        schedule();
        return;
      }
      ws.binaryType = "blob";
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        seeded.current = false;
        setStatus("open");
      };
      ws.onmessage = (ev) => {
        if (typeof ev.data !== "string") {
          const blob = ev.data instanceof Blob ? ev.data : new Blob([ev.data], { type: "image/jpeg" });
          const next = URL.createObjectURL(blob);
          const prev = frameUrl.current;
          frameUrl.current = next;
          for (const img of imgs.current) img.src = next;
          if (prev) URL.revokeObjectURL(prev);
          setHasFrame(true);
          return;
        }
        let m: ServerMessage;
        try {
          m = JSON.parse(ev.data);
        } catch {
          return;
        }
        switch (m.type) {
          case "hello":
            setHello(m);
            clearRun();
            break;
          case "state":
            // Another client may reset the run: start the run's lists afresh when the phase drops back to idle.
            if (m.phase === "idle" && lastPhase.current && lastPhase.current !== "idle") clearRun();
            lastPhase.current = m.phase;
            if (!seeded.current) {
              seeded.current = true;
              const rid = m.history?.runId;
              if (m.phase && m.phase !== "idle" && typeof rid === "number") seed.current(rid);
            }
            setSim(m);
            break;
          case "msg": {
            setMsgs((p) => (p.length >= MAX_MSGS ? [...p.slice(p.length - MAX_MSGS + 1), m] : [...p, m]));
            const id = m.conn;
            if (id) {
              setRunFired((p) => (p.has(id) ? p : new Map(p).set(id, m)));
              setSessionFired((p) => {
                if (p.has(id)) return p;
                const n = new Set(p).add(id);
                try {
                  sessionStorage.setItem(SESSION_KEY, JSON.stringify([...n]));
                } catch {}
                return n;
              });
            }
            for (const fn of listeners.current) fn(m);
            break;
          }
          case "custody":
            setCustody((p) => [...p, m]);
            break;
          case "history":
          case "history_run":
          case "lot_trace":
          case "admin":
          case "export_run":
          case "delete_run":
          case "access_change": {
            const q = pending.current.get(m.type);
            q?.shift()?.resolve(m);
            break;
          }
          case "error": {
            // A query that failed gets the error; otherwise show it.
            const msg = m.message ?? "The simulation refused that command.";
            if (m.refused) setRefusal({ ...m.refused, message: msg.replace(/^Refused[:,]?\s*/, "") });
            const own = m.reply ? pending.current.get(m.reply)?.shift() : undefined;
            if (own) {
              own.reject(new Error(msg));
              break;
            }
            // An older server build does not know a newer query: fail that query quietly, without a toast.
            const unknown = msg.match(/^unknown command (\w+)/)?.[1];
            const old = unknown ? pending.current.get(unknown as Reply["type"])?.shift() : undefined;
            if (old) {
              old.reject(new Error(`The simulation running now is an older build without "${unknown}". Restart it on the current code.`));
              break;
            }
            if (/history|lot|run/i.test(msg)) {
              for (const q of pending.current.values()) {
                const w = q.shift();
                if (w) {
                  w.reject(new Error(msg));
                  break;
                }
              }
            }
            showError(msg);
            break;
          }
        }
      };
      ws.onclose = () => {
        if (wsRef.current === ws) wsRef.current = null;
        for (const q of pending.current.values()) while (q.length) q.shift()?.reject(new Error("Connection closed"));
        setStatus("closed");
        setHasFrame(false);
        schedule();
      };
      ws.onerror = () => {};
    };

    // Quiet retries. The browser logs every failed attempt, so keep them few:
    // one retry after 2 s, then every 30 s, and on focus if the last try is 10 s old.
    const schedule = () => {
      if (stopped) return;
      attempt += 1;
      retry = setTimeout(connect, attempt === 1 ? 2000 : 30000);
    };
    const onFocus = () => {
      if (!wsRef.current && Date.now() - lastTry > 10000) connect();
    };
    kick.current = () => {
      attempt = 0;
      connect();
    };

    connect();
    window.addEventListener("focus", onFocus);
    return () => {
      stopped = true;
      window.removeEventListener("focus", onFocus);
      if (retry) clearTimeout(retry);
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
      if (frameUrl.current) URL.revokeObjectURL(frameUrl.current);
      frameUrl.current = null;
      if (errTimer.current) clearTimeout(errTimer.current);
    };
  }, [showError, clearRun]);

  const send = useCallback(
    (cmd: Record<string, unknown>) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        showError("Not connected to the simulation.");
        return;
      }
      if (cmd.cmd === "reset") clearRun();
      ws.send(JSON.stringify(cmd));
    },
    [showError, clearRun],
  );

  const request = useCallback(<T,>(cmd: Record<string, unknown>, reply: Reply["type"]) => {
    return new Promise<T>((resolve, reject) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        reject(new Error("Not connected to the simulation."));
        return;
      }
      const q = pending.current.get(reply) ?? [];
      const entry = {
        resolve: (v: unknown) => {
          clearTimeout(timer);
          resolve(v as T);
        },
        reject: (e: Error) => {
          clearTimeout(timer);
          reject(e);
        },
      };
      const timer = setTimeout(() => {
        const i = q.indexOf(entry);
        if (i >= 0) q.splice(i, 1);
        reject(new Error("The simulation did not answer."));
      }, 10000);
      q.push(entry);
      pending.current.set(reply, q);
      ws.send(JSON.stringify(cmd));
    });
  }, []);

  useEffect(() => {
    seed.current = (runId: number) => {
      type Rec = {
        messages?: { seq: number; t: number; conn: string; from_layer: string; to_layer: string; kind: string; standard: string; topic?: string; summary: string; payload: unknown }[];
        custody?: { seq: number; t: number; checkpoint: string; biz_step: string; disposition: string; read_point: string; signed_by: string | null; seal: string | null }[];
      };
      request<Rec>({ cmd: "history_run", id: runId }, "history_run")
        .then((r) => {
          const old: Msg[] = (r.messages ?? []).map((x) => ({
            type: "msg",
            seq: x.seq,
            t: x.t,
            conn: x.conn,
            from: x.from_layer,
            to: x.to_layer,
            kind: x.kind,
            standard: x.standard,
            topic: x.topic,
            summary: x.summary,
            payload: x.payload,
          }));
          const oldCustody: Custody[] = (r.custody ?? []).map((c) => ({
            type: "custody",
            seq: c.seq,
            t: c.t,
            checkpoint: c.checkpoint,
            event: { bizStep: c.biz_step, disposition: c.disposition, readPoint: { id: c.read_point }, "site:signedBy": c.signed_by, "site:seal": c.seal },
          }));
          setMsgs((p) => {
            const seen = new Set(p.map((m) => m.seq));
            return [...old.filter((m) => !seen.has(m.seq)), ...p].sort((a, b) => a.seq - b.seq).slice(-MAX_MSGS);
          });
          setCustody((p) => {
            const seen = new Set(p.map((c) => c.seq));
            return [...oldCustody.filter((c) => !seen.has(c.seq)), ...p].sort((a, b) => a.seq - b.seq);
          });
          setRunFired((p) => {
            const n = new Map(p);
            for (const m of old) if (m.conn && !n.has(m.conn)) n.set(m.conn, m);
            return n;
          });
        })
        .catch(() => {});
    };
  }, [request]);

  const retryNow = useCallback(() => kick.current(), []);

  const frameRef = useCallback((el: HTMLImageElement | null) => {
    if (!el) return;
    const set = imgs.current;
    set.add(el);
    if (frameUrl.current) el.src = frameUrl.current;
    return () => {
      set.delete(el);
    };
  }, []);

  const onMsg = useCallback((fn: (m: Msg) => void) => {
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, []);

  const value = useMemo<Ctx>(
    () => ({
      status,
      connected: status === "open",
      wsUrl,
      hello,
      sim,
      msgs,
      custody,
      runFired,
      sessionFired,
      error,
      refusal,
      hasFrame,
      send,
      request,
      retryNow,
      frameRef,
      onMsg,
    }),
    [status, wsUrl, hello, sim, msgs, custody, runFired, sessionFired, error, refusal, hasFrame, send, request, retryNow, frameRef, onMsg],
  );

  return <SimContext.Provider value={value}>{children}</SimContext.Provider>;
}
