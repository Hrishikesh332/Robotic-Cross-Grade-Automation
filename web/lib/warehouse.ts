// The warehouse module (sim/wh): location master data from site_data.json, and the
// types of the `warehouse` snapshot the simulation sends in every state message.
import data from "./site_data.json";
import type { Tone } from "@/components/app/atoms";

export type LocType = "site" | "area" | "section" | "bin" | "point" | "handover" | "resource";
export type LocationRow = {
  id: string;
  name: string;
  type: LocType;
  parent: string | null;
  zone?: string;
  condition?: string;
  segregation?: string;
  sloc?: string;
  equipment?: string;
  note?: string;
  gln?: string;
  ext?: string;
  /** Hazard storage classes the location takes (TRGS 510); a material without one is class 10-13. */
  classes?: string[];
  /** A compartment that keeps acids apart from bases. */
  chem?: "acid" | "base";
  /** Material types or categories the location is for. */
  holds?: string[];
};
/** A location with what it inherits from its parents: zone, storage condition, area and SGLN. */
export type Location = LocationRow & { area: string | null; depth: number; path: string[]; sgln: string };

const GS1 = "4012345";
const RAW = (data as unknown as { locations: LocationRow[] }).locations;
const RAW_BY_ID = new Map(RAW.map((l) => [l.id, l]));

function resolve(id: string, seen = new Map<string, Location>()): Location {
  const hit = seen.get(id);
  if (hit) return hit;
  const r = RAW_BY_ID.get(id)!;
  const p = r.parent ? resolve(r.parent, seen) : null;
  const area = r.type === "area" || r.type === "handover" ? r.id : (p?.area ?? null);
  const gln = r.gln ?? (area ? RAW_BY_ID.get(area)?.gln : undefined) ?? "00000";
  const loc: Location = {
    ...r,
    zone: r.zone ?? p?.zone,
    condition: r.condition ?? p?.condition,
    segregation: r.segregation ?? (p && p.type !== "area" ? p.segregation : undefined),
    sloc: r.sloc ?? p?.sloc,
    classes: r.classes ?? p?.classes,
    chem: r.chem ?? p?.chem,
    holds: r.holds ?? p?.holds,
    area,
    depth: p ? p.depth + 1 : 0,
    path: [...(p?.path ?? []), r.id],
    sgln: `urn:epc:id:sgln:${GS1}.${gln}.${r.ext ?? r.id.replace(/-/g, "")}`,
  };
  seen.set(id, loc);
  return loc;
}

const SEEN = new Map<string, Location>();
export const LOCATIONS: Location[] = RAW.map((r) => resolve(r.id, SEEN));
export const LOCATION_BY_ID = new Map(LOCATIONS.map((l) => [l.id, l]));
export const childrenOf = (id: string | null) => LOCATIONS.filter((l) => l.parent === id);

/** What one step of a QC test takes from the QC lab store (site_data.json `labConsumption`). */
export type LabUse = {
  step: string;
  method: string;
  store: string;
  for: string;
  lines: { material: string; qty: number; uom: string; use: string }[];
};
export const LAB_USE = (data as unknown as { labConsumption?: LabUse[] }).labConsumption ?? [];
/** Every location at or below `id`. */
export function subtree(id: string): string[] {
  return [id, ...childrenOf(id).flatMap((c) => subtree(c.id))];
}

export const TYPE_LABEL: Record<LocType, string> = {
  site: "Site",
  area: "Area",
  section: "Section",
  bin: "Bin",
  point: "Point",
  handover: "Hand-over",
  resource: "Carrier",
};

// ---------- the live snapshot (sim/wh/service.py Warehouse.snapshot) ----------

export type StockStatus = "released" | "quarantine" | "blocked" | "in_transfer";
export type Movement = {
  id: string;
  seq: number;
  t: number;
  kind: "STAGE" | "UNIT_MOVE" | "UNLOAD" | "LOAD" | "STATUS" | "CONSUME" | "RECEIVE" | "REVERSAL";
  lot: string;
  material: string;
  qty: number;
  uom: string;
  from_loc: string | null;
  from_unit: string | null;
  from_status: StockStatus | null;
  to_loc: string | null;
  to_unit: string | null;
  to_status: StockStatus | null;
  task: string | null;
  transport: string | null;
  conn: string | null;
  user: string | null;
  reason: string | null;
  reverses: string | null;
  hash: string;
};
export type RuleCheck = {
  t: number;
  gate: "task_create" | "pick" | "dispatch" | "putaway" | "hold";
  rule: string;
  subject: string;
  result: "pass" | "warn" | "fail";
  detail: string;
  basis?: string;
  lot?: string | null;
  conn?: string | null;
  task?: string | null;
};
export type WhTask = {
  id: string;
  process: "KIT_PICK" | "REPLENISH" | "RETURN";
  lot: string;
  material: string;
  qty: number;
  uom: string;
  src: string;
  dst: string;
  unit: string | null;
  carrier: string | null;
  request: string | null;
  order: string | null;
  status: "CREATED" | "RELEASED" | "IN_PROGRESS" | "CONFIRMED" | "BLOCKED" | "CANCELLED";
  created_t: number;
  done_t: number | null;
  checks: string[];
  history: { t: number; status: string; reason: string | null }[];
};
export type WhUnit = {
  id: string;
  type: "cart" | "tote" | "container";
  name: string;
  epc: string;
  returnable: boolean;
  location: string | null;
  parent: string | null;
  where: string | null;
  grossKg: number | null;
  clean?: string | null;
  seal: string | null;
  sealState: "intact" | "broken" | "reported_broken" | "none";
  note?: string | null;
  contents: { lot: string; qty: number; uom: string; status: StockStatus; in: string }[];
};
export type Contract = {
  id: string;
  leg?: string;
  carrier?: string | null;
  status: string;
  priority: string;
  requestedBy: string;
  request: string | null;
  unit: string | null;
  from: string;
  to: string;
  neededBy: string | null;
  maxTransitMin: number | null;
  /** Timing (sim/wh/eta.py): plan minutes of the leg, release-by, and the live ETA learned from recorded runs. */
  nextOrder?: string | null;
  planP50Min?: number | null;
  planP90Min?: number | null;
  dispatchBy?: string | null;
  eta?: string | null;
  etaT?: number | null;
  etaBasis?: "recorded" | "plan" | "no history" | null;
  etaN?: number | null;
  finalEta?: string | null;
  late?: boolean | null;
  etaStatus?: "on track" | "overdue" | "on time" | "late" | null;
  slackMin?: number | null;
  history: { t: number; status: string; conn: string | null }[];
};

/** Clock time of an ISO timestamp, as the site shows it (HH:MM, or HH:MM:SS). */
export const clock = (iso?: string | null, seconds = false) => (iso ? iso.slice(11, seconds ? 19 : 16) : null);

/** The kit's timing at Line 2: release-by before the MoMa leaves, then the predicted arrival and its slack. */
export function kitTiming(transport: Contract[] | undefined, head = "TO-004181", last = "TO-004182") {
  const a = transport?.find((o) => o.id === head);
  const b = transport?.find((o) => o.id === last);
  if (!a) return null;
  if (a.status === "DIVERTED") return { text: "Diverted", tone: "alert" as const };
  const eta = b?.eta ?? a.finalEta;
  const slack = b?.slackMin ?? a.slackMin;
  if (eta) {
    const late = b?.etaStatus === "late" || b?.etaStatus === "overdue" || (slack != null && slack < 0);
    const s = slack == null ? "" : slack >= 0 ? ` · ${Math.round(slack)} min early` : ` · ${Math.round(-slack)} min late`;
    return { text: `ETA ${clock(eta, true)}${s}`, tone: late ? ("alert" as const) : ("ok" as const) };
  }
  if (a.dispatchBy) return { text: `Release by ${clock(a.dispatchBy)}`, tone: "neutral" as const };
  return null;
}
export type Seal = {
  seal_no: string;
  units: string[];
  applied_t: number;
  applied_by: string;
  state: string;
  broken_t: number | null;
  broken_by: string | null;
  reason: string | null;
};
export type WarehouseSnap = {
  ledger: { movements: number; head: string; verified: boolean; brokenAt: string | null };
  measures: {
    picksConfirmed: number;
    pickAccuracy: number | null;
    dockToLineS: number | null;
    openTasks: number;
    blockedTasks: number;
    checks: { pass: number; warn: number; fail: number };
  };
  units: WhUnit[];
  tasks: WhTask[];
  movements: Movement[];
  checks: RuleCheck[];
  transport: Contract[];
  seals: Seal[];
};

export const STATUS_TONE: Record<string, Tone> = { released: "ok", quarantine: "warn", blocked: "alert", in_transfer: "transfer" };
export const RESULT_TONE: Record<string, Tone> = { pass: "ok", warn: "warn", fail: "alert" };
export const TASK_TONE: Record<string, Tone> = {
  CREATED: "neutral",
  RELEASED: "accent",
  IN_PROGRESS: "transfer",
  CONFIRMED: "ok",
  BLOCKED: "alert",
  CANCELLED: "neutral",
};
export const GATE_LABEL: Record<string, string> = {
  task_create: "Task created",
  pick: "Before pick",
  dispatch: "Dispatch 1a",
  putaway: "Put-away",
  hold: "QA hold",
  issue: "QC issue",
};
export const label = (s: string) => s.toLowerCase().replace(/_/g, " ");
