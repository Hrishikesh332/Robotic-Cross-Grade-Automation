// Site master data shared with the simulation. lib/site_data.json is a copy of sim/site_data.json:
// refresh it with `cp ../sim/site_data.json lib/site_data.json`. sim/test_site_data.py checks the copy.
import data from "./site_data.json";
import type { Tone } from "@/components/app/atoms";

export type Kind = "reg" | "guide" | "vendor" | "method" | "site";
export type Param = {
  name: string;
  target?: string;
  min?: number;
  max?: number;
  uom?: string;
  text?: string;
  kind: Kind;
  basis?: string;
  note?: string;
};
export type Source = { id: string; title: string; ref: string };
export type Range = { min: number; max: number; alertMin?: number; alertMax?: number };
export type StorageCondition = {
  id: string;
  name: string;
  temp: Range;
  rh: { max: number; alertMax: number } | null;
  light: string;
  kind: Kind;
  basis: string;
  note: string;
};
export type Zone = {
  id: string;
  name: string;
  area: string;
  grade: string;
  temp: { set: number; min: number; max: number };
  rh: { min: number; max: number } | null;
  dp: { vs: string; min: number; target: number } | null;
  airflow?: { min: number; max: number; uom: string };
  ach?: number | null;
  recoveryMin?: number;
  particles?: string;
  micro?: string;
  monitoring: string;
  kind: Kind;
  basis: string;
  note?: string;
};
export type Category = "raw" | "packaging" | "consumable" | "lab" | "spare";
export type Material = {
  id: string;
  category: Category;
  type: string;
  name: string;
  grade: string;
  uom: string;
  pack: string;
  storage: string;
  shelfLifeMonths?: number | null;
  retestMonths?: number;
  hazards: string[];
  sampling: string;
  handling?: string;
  equipment?: string;
  criticality?: string;
  basis: string;
};
export type Lot = {
  lot: string;
  material: string;
  qty: number;
  location: string;
  status: string;
  retest?: string;
  expiry?: string | null;
  received: string | null;
  note?: string;
};
export type Policy = { material: string; min: number; rop: number; max: number; leadDays: number; dailyUse: number | null };
export type Plan = {
  id: string;
  task: string;
  type: string;
  every?: number;
  everyCount?: number;
  unit: string;
  last?: string;
  used?: number;
  gate: "block" | "warn";
  basis: string;
};
export type Equipment = {
  id: string;
  name: string;
  area: string;
  zone: string;
  gmp: string;
  qualification: string;
  limits: Param[];
  plans: Plan[];
};
export type Step = {
  id: string;
  title: string;
  checkpoint?: string;
  conns?: string[];
  recipe?: string;
  zone: string | null;
  who: string;
  system: string;
  params: Param[];
  record: string;
  onFail: string;
};
export type Phase = { phase: string; title: string; when: string; steps: Step[] };
export type Finding = { id: string; severity: "high" | "medium" | "low" | "resolved"; title: string; text: string };
export type Carrier = { id: string; name: string; kits: string[]; route: string; accepts: string; rules: Param[] };
export type KitLine = { material: string; lot?: string; qty: number; uom: string; note?: string; container?: string; hu?: string; bin?: string; grossKg?: number };
export type Kit = { kit: string; name: string; neededBy: string; carrier: string; lines: KitLine[] };

export const AS_OF = data.meta.asOf;
export const SOURCES = data.sources as Source[];
export const CONDITIONS = data.storageConditions as StorageCondition[];
export const ZONES = data.zones as Zone[];
export const MATERIALS = data.materials as Material[];
export const LOTS = data.lots as Lot[];
export const POLICIES = data.stockPolicy as Policy[];
export const EQUIPMENT = data.equipment as Equipment[];
export const PROCESS = data.process as Phase[];
export const FINDINGS = data.findings as Finding[];
export const RECIPE = data.airlockRecipe as {
  id: string;
  version: string;
  equipment: string;
  agent: string;
  wipe: string;
  simNote: string;
  steps: { step: string; name: string; params: Param[] }[];
  measured: Record<string, number>;
};
export const GRADES = data.gradeLimits;
export const BOM = data.bom as { order: string; product: string; formula: string; batchL: number; units: number; kits: Kit[] };
export const CARRIERS = data.carriers as Carrier[];
export const CARRIER_RULE = data.carrierRule;
export const MAINT_FLOW = data.maintenanceFlow;

/** ISA-88 master recipe: procedure → unit procedure → operation → phase. MES copies it into a control recipe per order. */
export type RecipeParam = Param & { cpp?: boolean };
export type RecipePhase = {
  id: string;
  title: string;
  type: "manual" | "auto" | "handover" | "ipc" | "signature";
  sign: "perform" | "perform-verify" | "custody" | "none" | "approve";
  who: string;
  params: RecipeParam[];
  cp?: string;
  conns?: string[];
  step?: string;
  seeded?: boolean;
  note?: string;
  needs?: string;
  repeat?: boolean;
  resources?: string[];
};
export type Operation = { id: string; title: string; phases: RecipePhase[] };
export type UnitProcedure = { id: string; title: string; unit: string; zone: string; operations: Operation[] };
export type RecipeClock = {
  id: string;
  title: string;
  start: string;
  stop: string;
  startConn?: string;
  startPhase?: string;
  stopConn?: string;
  stopPhase?: string;
  max: number;
  uom: string;
  kind: Kind;
  basis?: string;
  spans: string;
};
export type MasterRecipe = {
  id: string;
  version: string;
  status: string;
  effective: string;
  approvedBy: string;
  product: string;
  batchL: number;
  theoreticalUnits: number;
  model: string;
  simNote: string;
  unitProcedures: UnitProcedure[];
  clocks: RecipeClock[];
  reviewRules: { id: string; title: string; text: string; basis?: string }[];
  recordContents: { ref: string; item: string; where: string }[];
};
export const MASTER_RECIPE = data.masterRecipe as MasterRecipe;
/** Every phase of the master recipe in order, with its unit procedure and operation. */
export const RECIPE_PHASES = MASTER_RECIPE.unitProcedures.flatMap((up) =>
  up.operations.flatMap((op) => op.phases.map((ph) => ({ up, op, ph }))),
);

export const SOURCE_BY_ID = new Map(SOURCES.map((s) => [s.id, s]));
export const MATERIAL_BY_ID = new Map(MATERIALS.map((m) => [m.id, m]));
export const CONDITION_BY_ID = new Map(CONDITIONS.map((c) => [c.id, c]));
export const ZONE_BY_ID = new Map(ZONES.map((z) => [z.id, z]));
export const POLICY_BY_ID = new Map(POLICIES.map((p) => [p.material, p]));

export const CATEGORY_LABEL: Record<Category, string> = {
  raw: "Raw materials",
  packaging: "Packaging",
  consumable: "Consumables",
  lab: "Lab chemicals and labware",
  spare: "Spare parts",
};

export const KIND_LABEL: Record<Kind, string> = {
  reg: "Regulation",
  guide: "Guidance",
  vendor: "Vendor",
  method: "Method",
  site: "Site assumption",
};
export const KIND_TONE: Record<Kind, Tone> = { reg: "accent", guide: "transfer", vendor: "neutral", method: "ok", site: "warn" };

const fmtNum = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 3 });

/** "15–25 °C", "≤ 60 min", "≥ 10 Pa", a target or the parameter's text. */
export function limitText(p: Param) {
  const u = p.uom ? ` ${p.uom}` : "";
  if (p.min != null && p.max != null) return `${fmtNum(p.min)}–${fmtNum(p.max)}${u}`;
  if (p.max != null) return `≤ ${fmtNum(p.max)}${u}`;
  if (p.min != null) return `≥ ${fmtNum(p.min)}${u}`;
  if (p.target) return `${p.target}${u}`;
  return p.text ?? "";
}

/** "15–25 °C", or "−25 to −10 °C" when the band is below zero (a dash between minus signs misreads). */
export function tempRange(min: number, max: number) {
  const t = (v: number) => (v < 0 ? `−${-v}` : `${v}`);
  return min < 0 ? `${t(min)} to ${t(max)} °C` : `${min}–${max} °C`;
}

export function conditionText(id: string) {
  const c = CONDITION_BY_ID.get(id);
  if (!c) return id;
  return `${tempRange(c.temp.min, c.temp.max)}${c.rh ? `, ≤ ${c.rh.max} % RH` : ""}`;
}

const DAY = 86_400_000;
const asOf = new Date(`${AS_OF}T00:00:00Z`).getTime();

export function daysFromAsOf(date: string) {
  return Math.round((new Date(`${date}T00:00:00Z`).getTime() - asOf) / DAY);
}

export function addPeriod(date: string, every: number, unit: string) {
  const d = new Date(`${date}T00:00:00Z`);
  if (unit === "days") d.setUTCDate(d.getUTCDate() + every);
  else if (unit === "months") d.setUTCMonth(d.getUTCMonth() + every);
  else return null;
  return d.toISOString().slice(0, 10);
}

export type Due = { next: string | null; days: number | null; tone: Tone; label: string; usage?: string };

/** When a plan is next due on the demo date, and how urgent it is. */
export function planDue(p: Plan): Due {
  if (p.everyCount != null && p.used != null) {
    const left = p.everyCount - p.used;
    const share = p.used / p.everyCount;
    const tone: Tone = left <= 0 ? "alert" : share >= 0.9 ? "warn" : "ok";
    return {
      next: null,
      days: null,
      tone,
      label: left <= 0 ? "Overdue" : share >= 0.9 ? `${fmtNum(left)} ${p.unit} left` : "OK",
      usage: `${fmtNum(p.used)} of ${fmtNum(p.everyCount)} ${p.unit}`,
    };
  }
  if (!p.last || p.every == null) return { next: null, days: null, tone: "neutral", label: "—" };
  const next = addPeriod(p.last, p.every, p.unit);
  if (!next) return { next: null, days: null, tone: "ok", label: `Every ${p.unit.replace(/s$/, "")}` };
  const days = daysFromAsOf(next);
  // Warn ahead by half the interval, at most 14 days: a daily check done today is not "due soon".
  const period = p.unit === "days" ? p.every : p.every * 30;
  const ahead = Math.min(14, Math.floor(period / 2));
  if (days < 0) return { next, days, tone: "alert", label: `Overdue ${-days} d` };
  if (days === 0) return { next, days, tone: "warn", label: "Due today" };
  if (days <= ahead) return { next, days, tone: "warn", label: `Due in ${days} d` };
  return { next, days, tone: "ok", label: `In ${days} d` };
}

export function interval(p: Plan) {
  if (p.everyCount != null) return `Every ${fmtNum(p.everyCount)} ${p.unit}`;
  if (p.every == null) return "";
  const unit = p.every === 1 ? p.unit.replace(/s$/, "") : p.unit;
  return p.every === 1 ? `Every ${unit}` : `Every ${p.every} ${unit}`;
}

export type StockRow = {
  m: Material;
  policy?: Policy;
  released: number;
  quarantine: number;
  blocked: number;
  cover: number | null;
  tone: Tone;
  label: string;
  lots: Lot[];
};

/** Released stock against min, reorder point and max. Reorder when stock falls below the reorder point. */
export function stockRows(): StockRow[] {
  return MATERIALS.map((m) => {
    const lots = LOTS.filter((l) => l.material === m.id);
    const sum = (st: string) => lots.filter((l) => l.status === st).reduce((a, l) => a + l.qty, 0);
    const released = sum("released");
    const policy = POLICY_BY_ID.get(m.id);
    let tone: Tone = "ok";
    let label = "OK";
    if (policy) {
      if (released <= 0) [tone, label] = ["alert", "Out of stock"];
      else if (released < policy.min) [tone, label] = ["alert", "Below minimum"];
      else if (released < policy.rop) [tone, label] = ["warn", "Reorder"];
      else if (released > policy.max) [tone, label] = ["neutral", "Above max"];
    }
    const cover = policy?.dailyUse ? Math.floor(released / policy.dailyUse) : null;
    return { m, policy, released, quarantine: sum("quarantine"), blocked: sum("blocked"), cover, tone, label, lots };
  });
}

export function lotDate(l: Lot): { key: "Retest" | "Expiry"; date: string; days: number } | null {
  if (l.retest) return { key: "Retest", date: l.retest, days: daysFromAsOf(l.retest) };
  if (l.expiry) return { key: "Expiry", date: l.expiry, days: daysFromAsOf(l.expiry) };
  return null;
}

export const fmtQty = fmtNum;
