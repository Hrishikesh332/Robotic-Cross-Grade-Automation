// Types and fixed facts for the live simulation client.
// Contract: sim/PROTOCOL.md (WebSocket ws://127.0.0.1:8765; binary JPEG frames, JSON hello/state/msg/custody/error).

export const WS_URL = "ws://127.0.0.1:8765";
export const VIDEO_URL = "/sim/warehouse_to_cleanroom.mp4";
export const START_CMD = "cd sim && .venv/bin/python server.py";
export const USERS = { wh: "wh-op-017", line: "line-op-022", qcCoord: "qc-coord-004", qcRev: "qc-rev-011" } as const;

// ---------- Protocol types ----------

export type CpState = "pending" | "ready" | "signed" | "done";
export type HelloRobot = { id: string; model: string; vendor: string };
export type Hello = { type: "hello"; version?: number; scenario?: string; cameras?: string[]; robots?: HelloRobot[] };
export type Order = { id: string; leg?: string; carrier?: string; status?: string; priority?: string };
export type Awaiting = { checkpoint: string; role?: string; title?: string; checks?: { label: string; value: string }[] };
/** One lot at one location, live: site master data, ERP batch status and where the LD-90's tote is. */
export type StockRow = { location: string; lot: string; material: string; qty: number; uom?: string; status: string; hu?: string };
export type RobotState = { id: string; kind?: string; x?: number; y?: number; yaw?: number; battery?: number; state?: string; node?: string; task?: string };
export type Erp = {
  processOrder?: { id: string; type?: string; status: string; resource?: string; reservation?: string } | null;
  pmr?: { id: string; psa?: string; status: string } | null;
  inspectionLots?: { id: string; type?: string; status: string; result?: string | null }[];
  batches?: { material: string; batch: string; status: string }[];
  stock?: { material: string; batch: string; qty: number; uom?: string; sloc: string; type: string }[];
  materialDocs?: { id: string; mvt: string; text?: string; t?: number; conn?: string }[];
};
export type SimState = {
  type: "state";
  t?: number;
  speed?: number;
  auto?: boolean;
  camera?: string;
  phase?: string;
  outcome?: "delivered" | "diverted" | "rejected" | null;
  orders?: Order[];
  checkpoints?: Record<string, CpState>;
  awaiting?: Awaiting[];
  robots?: RobotState[];
  doors?: { id: string; state: string }[];
  airlock?: { step: string; remaining?: number };
  lots?: { lot: string; material?: string; status: string }[];
  stock?: StockRow[];
  exceptions?: { id: string; title?: string; status?: string }[];
  erp?: Erp | null;
  history?: { recording?: boolean; runId?: number | null; db?: string } | null;
};
export type Msg = {
  type: "msg";
  seq: number;
  t: number;
  conn?: string;
  from: string;
  to: string;
  kind?: string;
  standard?: string;
  topic?: string;
  summary?: string;
  payload?: unknown;
};
export type Custody = { type: "custody"; seq: number; t: number; checkpoint: string; event?: Record<string, unknown> };
/** Replies to history, history_run and lot_trace, sent only to the client that asked. */
export type Reply = { type: "history" | "history_run" | "lot_trace"; [k: string]: unknown };
export type ServerMessage = Hello | SimState | Msg | Custody | Reply | { type: "error"; message?: string };
export type Status = "connecting" | "open" | "closed";

// ---------- Layers ----------

export const LAYERS = ["ERP", "QMS", "MES", "WMS", "LIMS", "Orchestrator", "Fleet", "WCS", "Building", "Lab", "Robots", "Backbone", "People"] as const;

export const LAYER_NAME: Record<string, string> = {
  ERP: "ERP",
  QMS: "QMS",
  MES: "MES",
  WMS: "WMS (EWM)",
  LIMS: "LIMS",
  Orchestrator: "Site orchestrator",
  Fleet: "Fleet manager",
  WCS: "WCS (Kardex)",
  Building: "Airlock PLC",
  Lab: "Lab orchestrator",
  Robots: "Robots and equipment",
  Backbone: "Event backbone",
  People: "People",
};

// ---------- Phases ----------

export const PHASE_LABEL: Record<string, string> = {
  idle: "Ready",
  order_released: "Order released",
  kardex_present: "Kardex presents tray",
  picking: "MoMa picks",
  await_1a: "Waiting for 1a",
  to_airlock: "To airlock",
  airlock_load: "Airlock loading",
  airlock_cycle: "Airlock cycle",
  clean_transfer: "Clean transfer",
  transport_d: "Sterimove to Line 2",
  await_1c: "Waiting for 1c",
  producing: "Producing",
  await_2a: "Waiting for 2a",
  sample_transport: "Sample to QC lab",
  await_2b: "Waiting for 2b",
  testing: "Testing",
  await_3: "Waiting for 3",
  returning: "Returning",
  closed: "Closed",
  diverting: "Diverting to Q1",
  await_quarantine: "Waiting for Q1",
  airlock_fault: "Airlock fault",
};

export const PHASE_STORY: Record<string, string> = {
  order_released: "ERP released 24-117. MES and EWM plan the kit; the LD-90 restocks the dispensing booth.",
  kardex_present: "The Kardex brings tray 14 to the access opening.",
  picking: "The YuMi MoMa picks both lots onto CART-W-07.",
  to_airlock: "The MoMa tows CART-W-07 to airlock MAL-2.",
  airlock_load: "The MoMa loads the items onto the airlock table.",
  airlock_cycle: "MAL-2 sprays, wipes and unpacks. It records 1b by itself.",
  clean_transfer: "The items move onto the clean-side cart CART-D-03.",
  transport_d: "The Sterimove carries CART-D-03 to Line 2.",
  producing: "Line 2 dispenses. An in-process sample is due.",
  sample_transport: "The Sterimove carries the sample box to the QC lab at P1.",
  testing: "HPLC-1 runs assay method ASSAY-12.",
  returning: "The robots bring the carts back and go to their chargers.",
  diverting: "Lot L2402-11 went on QA hold. The MoMa diverts to quarantine Q1.",
};

/** The next person action after a phase, so the cockpit can say what is coming. */
export const NEXT_HUMAN: Record<string, string> = {
  order_released: "1a",
  kardex_present: "1a",
  picking: "1a",
  to_airlock: "1c",
  airlock_load: "1c",
  airlock_cycle: "1c",
  clean_transfer: "1c",
  transport_d: "1c",
  producing: "2a",
  sample_transport: "2b",
  testing: "3",
  diverting: "Q1",
};

export const EXCEPTION_PHASES = new Set(["diverting", "await_quarantine", "airlock_fault"]);
export const AIRLOCK_STEPS = ["LOADING", "SPRAY", "WIPE", "UNPACK", "TRANSFER"];

// ---------- The brief's steps, as a progress bar ----------

export const STEPS_BAR: { id: string; short: string; title: string }[] = [
  { id: "1", short: "Request", title: "Manufacturing needs materials" },
  { id: "2", short: "Pick", title: "The warehouse prepares the items and asks a robot" },
  { id: "3", short: "Airlock", title: "The robot travels through the airlock into the cleanroom" },
  { id: "4", short: "Deliver", title: "Delivery to the production line" },
  { id: "5", short: "Sample", title: "A sample is taken during production" },
  { id: "6", short: "To lab", title: "A robot carries the sample to the at-line QC lab" },
  { id: "7", short: "Test", title: "The lab plans and performs the tests" },
  { id: "8", short: "Results", title: "Results and status go back to quality and manufacturing" },
  { id: "done", short: "Done", title: "Carts and robots return; the run closes" },
];

const PHASE_STEP: Record<string, number> = {
  idle: -1,
  order_released: 0,
  kardex_present: 1,
  picking: 1,
  await_1a: 1,
  diverting: 1,
  await_quarantine: 1,
  to_airlock: 2,
  airlock_load: 2,
  airlock_cycle: 2,
  airlock_fault: 2,
  clean_transfer: 2,
  transport_d: 3,
  await_1c: 3,
  producing: 4,
  await_2a: 4,
  sample_transport: 5,
  await_2b: 5,
  testing: 6,
  await_3: 7,
  returning: 8,
  closed: 9,
};

/** Index into STEPS_BAR of the current step; 9 means everything is done. */
export function stepIndex(phase?: string) {
  return phase ? (PHASE_STEP[phase] ?? -1) : -1;
}

// ---------- People and their actions ----------

export type Action = {
  cp: string;
  role: string;
  initials: string;
  user: string;
  label: string;
  cmd: Record<string, unknown>;
  system: string;
  canReject?: boolean;
};

export const ACTIONS: Record<string, Action> = {
  "1a": { cp: "1a", role: "Warehouse operator", initials: "WO", user: USERS.wh, label: "Sign 1a", system: "WMS", cmd: { cmd: "sign", checkpoint: "1a", user: USERS.wh } },
  "1c": { cp: "1c", role: "Line operator", initials: "LO", user: USERS.line, label: "Accept 1c", system: "MES", canReject: true, cmd: { cmd: "accept", checkpoint: "1c", user: USERS.line } },
  "2a": { cp: "2a", role: "Line operator", initials: "LO", user: USERS.line, label: "Sign 2a", system: "MES", cmd: { cmd: "sign", checkpoint: "2a", user: USERS.line } },
  "2b": { cp: "2b", role: "QC coordinator", initials: "QC", user: USERS.qcCoord, label: "Accept 2b", system: "LIMS", cmd: { cmd: "accept", checkpoint: "2b", user: USERS.qcCoord } },
  "3": { cp: "3", role: "QC reviewer", initials: "QR", user: USERS.qcRev, label: "Approve 3", system: "LIMS", cmd: { cmd: "approve", checkpoint: "3", user: USERS.qcRev } },
  Q1: { cp: "Q1", role: "Warehouse operator", initials: "WO", user: USERS.wh, label: "Sign at Q1", system: "WMS", cmd: { cmd: "sign", checkpoint: "Q1", user: USERS.wh } },
};

export const REJECT_REASONS = ["Seal broken", "Wrong lot", "Out-of-storage time exceeded"];

// ---------- Custody chain ----------

export const CHAIN: { cp: string; title: string; who: string; system: string; automated?: boolean }[] = [
  { cp: "1a", title: "Release cart", who: "Warehouse operator", system: "WMS" },
  { cp: "1b", title: "Airlock cycle", who: "Airlock MAL-2", system: "Airlock PLC", automated: true },
  { cp: "1c", title: "Accept at Line 2", who: "Line operator", system: "MES" },
  { cp: "2a", title: "Release sample", who: "Line operator", system: "MES" },
  { cp: "2b", title: "Accept sample", who: "QC coordinator", system: "LIMS" },
  { cp: "3", title: "Approve result", who: "QC reviewer", system: "LIMS" },
];

// ---------- Formatting ----------

export const fmtT = (t?: number) => {
  if (typeof t !== "number") return "–";
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
};

/** "ProcessOrderAck" → "Process order ack". */
export function humanKind(kind?: string) {
  if (!kind) return "";
  const s = kind.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** A short label for a toast or a feed row. */
export function shortLabel(m: Msg) {
  const p = m.payload as { mvt?: string } | undefined;
  if (p && typeof p === "object" && typeof p.mvt === "string") return `${p.mvt} posted`;
  return humanKind(m.kind);
}

/** Which piece of equipment a Robots message is about, read from its summary. */
export function deviceOf(m: Msg): string | null {
  const s = m.summary ?? "";
  if (/KARDEX/i.test(s)) return "KARDEX-1";
  if (/LD90|LD-90|OMRON/i.test(s)) return "LD90-1";
  if (/YUMI|MOMA/i.test(s)) return "YUMI-MOMA-1";
  if (/STERIMOVE/i.test(s)) return "STERIMOVE-1";
  if (/HPLC/i.test(s)) return "HPLC-1";
  return null;
}
