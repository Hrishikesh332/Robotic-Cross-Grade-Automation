// Who may sign what. The seed is the "access" section of lib/site_data.json (a copy of sim/site_data.json):
// a small crew, one person per signing role, a flow controller and one super admin. The simulation copies it into
// its database and refuses a signature the user's role or training does not allow. The Admin page reads the live
// tables ({"cmd":"admin"}) and, acting as the super admin, changes them ({"cmd":"access_change"}, sim/PROTOCOL.md).
import data from "./site_data.json";

export type AccessUser = { id: string; name: string; role: string; active: boolean; note?: string };
export type AccessRole = { id: string; name: string; area?: string };

const seed = (data as unknown as { access: { users: AccessUser[]; roles: AccessRole[] } }).access;
const ROLE_NAME = new Map(seed.roles.map((r) => [r.id, r.name]));

/** Active users from the seed, for the cockpit's "sign as" picker. The simulation decides who may sign. */
export const SIGNERS = seed.users.filter((u) => u.active).map((u) => ({ ...u, roleName: ROLE_NAME.get(u.role) ?? u.role }));

// ---------- Admin replies ----------

export type TrainingState = "valid" | "expiring" | "expired";
export type AdminUser = AccessUser & {
  roleName: string;
  admin: boolean;
  /** Checkpoints nobody else may sign if this user is deactivated. */
  onlySigner: string[];
  checkpoints: string[];
  canSign: string[];
  training: TrainingState | "missing" | null;
};
export type AccessChange = "activate" | "deactivate" | "train";
export type AdminLogDetail = {
  run?: { outcome?: string | null };
  rows?: number;
  user?: string;
  active?: boolean;
  course?: string;
  validUntil?: string;
};
export type AdminTraining = {
  user: string;
  name: string | null;
  course: string;
  title: string | null;
  completed: string | null;
  validUntil: string;
  daysLeft: number;
  state: TrainingState;
  checkpoints: string[];
};
export type AdminRun = {
  id: number;
  started_at: string;
  ended_at: string | null;
  mode: string;
  outcome: string | null;
  sim_s: number | null;
  injected: string | null;
  message_count: number;
  records: number;
  recording: boolean;
};
export type AdminData = {
  asOf: string;
  expiringDays: number;
  adminRole: string;
  courses: { id: string; title: string | null; validMonths: number | null }[];
  checkpoints: { id: string; title: string; system?: string; cmd?: string }[];
  roles: (AccessRole & { users: number })[];
  rights: { role: string; checkpoint: string; course: string | null; courseTitle: string | null }[];
  users: AdminUser[];
  training: AdminTraining[];
  runs: AdminRun[];
  refused: { run_id: number; t: number; wall_time: string; checkpoint: string; user: string; cmd: string | null; reason: string | null }[];
  log: { id: number; wall_time: string; action: string; run_ref: number | null; user: string | null; detail: AdminLogDetail | null }[];
  db: { path: string; bytes: number; schemaVersion: number; runTables: number } | null;
};

/** The one role that administers: users, training and stored runs. It signs no GMP record. */
export const ADMIN_ROLE = "SUPER-ADMIN";
