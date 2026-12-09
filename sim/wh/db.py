"""How the warehouse is stored: SQLite tables, views and the recorder that writes each change as it happens.

Master data
  md_locations           the location hierarchy (one row per location; refreshed from site_data.json)

Per run (run_id → runs.id)
  wh_opening             stock at the start of the run (lot, location, unit, status, quantity)
  wh_movements           the ledger: double entry, append-only, hash-chained       (no UPDATE, no DELETE)
  wh_task_events         every status of every warehouse task                       (append-only)
  wh_rule_checks         every rule gate, pass, warn or fail                        (append-only)
  wh_units               handling units with their GS1 identifier
  wh_unit_events         loaded, unloaded, moved, sealed, seal broken               (append-only)
  wh_seals               each seal and the units it closes, with who applied and broke it
  wh_transport_events    the transport-order contract at every status change        (append-only)
  wh_closing             stock at the end of the run, and the ledger head
  wh_purge               transient marker: set by purge_run only while it deletes one run

Views
  v_wh_balance           opening + movements, replayed in SQL: stock per lot, location, unit, status
  v_wh_reconcile         where the replayed balance differs from the closing stock (empty when correct)
  v_wh_task_now          the latest status of each task
  v_wh_lot_trail         every movement of a lot, in order
  v_wh_gate_summary      pass, warn and fail per gate and rule
  v_wh_transit           released to delivered per order and run, with the ETA it was given (the ETA's history)
"""
from __future__ import annotations

from .master import LOCATIONS

SCHEMA = """
CREATE TABLE IF NOT EXISTS md_locations (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, parent TEXT REFERENCES md_locations(id),
  area TEXT, zone TEXT, condition TEXT, segregation TEXT, sloc TEXT, equipment TEXT, sgln TEXT UNIQUE, path TEXT);

CREATE TABLE IF NOT EXISTS wh_opening (
  run_id INTEGER NOT NULL REFERENCES runs(id), lot TEXT NOT NULL, material TEXT NOT NULL, location TEXT NOT NULL,
  unit TEXT, status TEXT NOT NULL, qty REAL NOT NULL, uom TEXT);
CREATE TABLE IF NOT EXISTS wh_closing (
  run_id INTEGER NOT NULL REFERENCES runs(id), lot TEXT NOT NULL, material TEXT NOT NULL, location TEXT NOT NULL,
  unit TEXT, status TEXT NOT NULL, qty REAL NOT NULL, uom TEXT);
CREATE TABLE IF NOT EXISTS wh_ledger_heads (
  run_id INTEGER PRIMARY KEY REFERENCES runs(id), movements INTEGER, head TEXT, verified INTEGER, broken_at TEXT);

CREATE TABLE IF NOT EXISTS wh_movements (
  run_id INTEGER NOT NULL REFERENCES runs(id), id TEXT NOT NULL, seq INTEGER NOT NULL, t REAL NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('STAGE','UNIT_MOVE','UNLOAD','LOAD','STATUS','CONSUME','RECEIVE','REVERSAL')),
  lot TEXT NOT NULL, material TEXT NOT NULL, qty REAL NOT NULL CHECK (qty > 0), uom TEXT,
  from_loc TEXT, from_unit TEXT, from_status TEXT, to_loc TEXT, to_unit TEXT, to_status TEXT,
  task TEXT, transport TEXT, conn TEXT, user TEXT, reason TEXT, reverses TEXT,
  prev_hash TEXT NOT NULL, hash TEXT NOT NULL,
  PRIMARY KEY (run_id, id), UNIQUE (run_id, seq), UNIQUE (run_id, hash),
  CHECK (from_loc IS NOT NULL OR to_loc IS NOT NULL));
CREATE TRIGGER IF NOT EXISTS wh_movements_append_only_u BEFORE UPDATE ON wh_movements
  BEGIN SELECT RAISE(ABORT, 'wh_movements is append-only: post a reversal instead'); END;
CREATE TABLE IF NOT EXISTS wh_purge (run_id INTEGER PRIMARY KEY);

CREATE TABLE IF NOT EXISTS wh_task_events (
  run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL, task TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('CREATED','RELEASED','IN_PROGRESS','CONFIRMED','BLOCKED','CANCELLED')),
  process TEXT, lot TEXT, material TEXT, qty REAL, uom TEXT, src TEXT, dst TEXT, unit TEXT, carrier TEXT,
  request TEXT, conn TEXT, user TEXT, reason TEXT);
CREATE TRIGGER IF NOT EXISTS wh_task_events_append_only BEFORE UPDATE ON wh_task_events
  BEGIN SELECT RAISE(ABORT, 'wh_task_events is append-only'); END;

CREATE TABLE IF NOT EXISTS wh_rule_checks (
  run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL, gate TEXT NOT NULL, rule TEXT NOT NULL,
  subject TEXT, lot TEXT, result TEXT NOT NULL CHECK (result IN ('pass','warn','fail')), detail TEXT, basis TEXT,
  conn TEXT, task TEXT);
CREATE TRIGGER IF NOT EXISTS wh_rule_checks_append_only BEFORE UPDATE ON wh_rule_checks
  BEGIN SELECT RAISE(ABORT, 'wh_rule_checks is append-only'); END;

CREATE TABLE IF NOT EXISTS wh_units (
  run_id INTEGER NOT NULL REFERENCES runs(id), unit TEXT NOT NULL, type TEXT, name TEXT, epc TEXT,
  returnable INTEGER, home TEXT, gross_kg REAL, PRIMARY KEY (run_id, unit));
CREATE TABLE IF NOT EXISTS wh_unit_events (
  run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL, unit TEXT NOT NULL, event TEXT NOT NULL,
  detail TEXT, location TEXT, parent TEXT, seal TEXT, conn TEXT, user TEXT);
CREATE TABLE IF NOT EXISTS wh_seals (
  run_id INTEGER NOT NULL REFERENCES runs(id), seal_no TEXT NOT NULL, unit TEXT NOT NULL, applied_t REAL,
  applied_by TEXT, state TEXT, broken_t REAL, broken_by TEXT, reason TEXT, PRIMARY KEY (run_id, seal_no, unit));

CREATE TABLE IF NOT EXISTS wh_transport_events (
  run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL, transport TEXT NOT NULL, status TEXT NOT NULL,
  requested_by TEXT, request TEXT, unit TEXT, from_loc TEXT, to_loc TEXT, diverted_to TEXT, leg TEXT, carrier TEXT,
  priority TEXT, needed_by TEXT, max_transit_min REAL, version TEXT, conn TEXT,
  next_order TEXT, plan_p50_min REAL, plan_p90_min REAL, dispatch_by TEXT, eta_t REAL, eta TEXT, eta_basis TEXT,
  eta_n INTEGER, late INTEGER, final_eta_t REAL, final_eta TEXT);

CREATE INDEX IF NOT EXISTS ix_wh_mv_lot ON wh_movements(lot, run_id, seq);
CREATE INDEX IF NOT EXISTS ix_wh_mv_unit ON wh_movements(run_id, to_unit);
CREATE INDEX IF NOT EXISTS ix_wh_task ON wh_task_events(run_id, task, t);
CREATE INDEX IF NOT EXISTS ix_wh_checks ON wh_rule_checks(run_id, result);

CREATE VIEW IF NOT EXISTS v_wh_balance AS
  SELECT run_id, lot, location, unit, status, round(sum(qty), 6) AS qty FROM (
    SELECT run_id, lot, location, unit, status, qty FROM wh_opening
    UNION ALL SELECT run_id, lot, to_loc, to_unit, to_status, qty FROM wh_movements WHERE to_loc IS NOT NULL
    UNION ALL SELECT run_id, lot, from_loc, from_unit, from_status, -qty FROM wh_movements WHERE from_loc IS NOT NULL)
  GROUP BY run_id, lot, location, unit, status HAVING abs(sum(qty)) > 1e-6;
CREATE VIEW IF NOT EXISTS v_wh_reconcile AS
  SELECT b.run_id, b.lot, b.location, b.unit, b.status, b.qty AS replayed, c.qty AS closing
  FROM v_wh_balance b LEFT JOIN wh_closing c ON c.run_id = b.run_id AND c.lot = b.lot AND c.location = b.location
    AND c.unit IS b.unit AND c.status = b.status
  WHERE b.run_id IN (SELECT run_id FROM wh_ledger_heads) AND (c.qty IS NULL OR abs(c.qty - b.qty) > 1e-6)
  UNION ALL
  SELECT c.run_id, c.lot, c.location, c.unit, c.status, NULL, c.qty FROM wh_closing c
  WHERE NOT EXISTS (SELECT 1 FROM v_wh_balance b WHERE b.run_id = c.run_id AND b.lot = c.lot AND b.location = c.location
    AND b.unit IS c.unit AND b.status = c.status);
CREATE VIEW IF NOT EXISTS v_wh_task_now AS
  SELECT e.* FROM wh_task_events e
  WHERE e.rowid = (SELECT e2.rowid FROM wh_task_events e2 WHERE e2.run_id = e.run_id AND e2.task = e.task
                   ORDER BY e2.t DESC, e2.rowid DESC LIMIT 1);
CREATE VIEW IF NOT EXISTS v_wh_lot_trail AS
  SELECT run_id, lot, seq, t, kind, qty, uom, from_loc, from_status, to_loc, to_status, coalesce(to_unit, from_unit) AS unit,
         task, transport, conn, user, reason FROM wh_movements ORDER BY lot, run_id, seq;
CREATE VIEW IF NOT EXISTS v_wh_gate_summary AS
  SELECT run_id, gate, rule, sum(result = 'pass') AS pass, sum(result = 'warn') AS warn, sum(result = 'fail') AS fail
  FROM wh_rule_checks GROUP BY run_id, gate, rule;
"""

MOVEMENT_COLS = ("id", "seq", "t", "kind", "lot", "material", "qty", "uom", "from_loc", "from_unit", "from_status",
                 "to_loc", "to_unit", "to_status", "task", "transport", "conn", "user", "reason", "reverses",
                 "prev_hash", "hash")
TASK_COLS = ("t", "task", "status", "process", "lot", "material", "qty", "uom", "src", "dst", "unit", "carrier",
             "request", "conn", "user", "reason")
CHECK_COLS = ("t", "gate", "rule", "subject", "lot", "result", "detail", "basis", "conn", "task")
UNIT_EVENT_COLS = ("t", "unit", "event", "detail", "location", "parent", "seal", "conn", "user")
TRANSPORT_COLS = ("t", "id", "status", "requested_by", "request", "unit", "from_loc", "to_loc", "diverted_to", "leg",
                  "carrier", "priority", "needed_by", "max_transit_min", "version", "conn", "next_order", "plan_p50_min",
                  "plan_p90_min", "dispatch_by", "eta_t", "eta", "eta_basis", "eta_n", "late", "final_eta_t",
                  "final_eta")
TIMING_COLS = (("next_order", "TEXT"), ("plan_p50_min", "REAL"), ("plan_p90_min", "REAL"), ("dispatch_by", "TEXT"),
               ("eta_t", "REAL"), ("eta", "TEXT"), ("eta_basis", "TEXT"), ("eta_n", "INTEGER"), ("late", "INTEGER"),
               ("final_eta_t", "REAL"), ("final_eta", "TEXT"))

# Transit per order and run: released to delivered, with the ETA it was given. Diverted orders never deliver.
TRANSIT_VIEW = """CREATE VIEW IF NOT EXISTS v_wh_transit AS
  SELECT r.run_id, r.transport, r.from_loc, r.to_loc, r.carrier, r.t AS released_t, d.t AS delivered_t,
         round(d.t - r.t, 2) AS transit_s, r.eta_t, r.eta_basis, r.eta_n, d.late, r.plan_p90_min, r.dispatch_by
  FROM wh_transport_events r
  JOIN wh_transport_events d ON d.run_id = r.run_id AND d.transport = r.transport AND d.status = 'DELIVERED'
  WHERE r.status = 'RELEASED'"""


# A movement can be deleted only while purge_run has marked its run in wh_purge, inside one transaction.
DELETE_GUARD = """CREATE TRIGGER wh_movements_append_only_d BEFORE DELETE ON wh_movements
  WHEN NOT EXISTS (SELECT 1 FROM wh_purge WHERE run_id = OLD.run_id)
  BEGIN SELECT RAISE(ABORT, 'wh_movements is append-only: post a reversal instead'); END"""

# Children first; every table here carries run_id. md_locations is master data and is never purged.
PURGE_ORDER = ("wh_rule_checks", "wh_task_events", "wh_unit_events", "wh_seals", "wh_transport_events",
               "wh_units", "wh_movements", "wh_opening", "wh_closing", "wh_ledger_heads")


def install(db):
    """Create the tables and refresh the location master."""
    db.executescript(SCHEMA)
    row = db.execute("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'wh_movements_append_only_d'").fetchone()
    if row is None or "wh_purge" not in row[0]:
        db.execute("DROP TRIGGER IF EXISTS wh_movements_append_only_d")
        db.execute(DELETE_GUARD)
    have = {r[1] for r in db.execute("PRAGMA table_info(wh_transport_events)")}
    for col, typ in TIMING_COLS:          # databases made before the ETA fields: add them, nothing else changes
        if col not in have:
            db.execute(f"ALTER TABLE wh_transport_events ADD COLUMN {col} {typ}")
    db.execute(TRANSIT_VIEW)
    db.executemany("INSERT OR REPLACE INTO md_locations VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                   [tuple(l.row()[k] for k in ("id", "name", "type", "parent", "area", "zone", "condition", "segregation",
                                               "sloc", "equipment", "sgln", "path")) for l in LOCATIONS.values()])


def _ins(db, table, cols, run_id, row):
    db.execute(f"INSERT INTO {table} VALUES ({','.join('?' * (len(cols) + 1))})",
               (run_id, *[row.get(c) for c in cols]))


class Recorder:
    """Listens to the Warehouse and writes each change for the store's current run."""

    def __init__(self, store, wh):
        self.store, self.wh = store, wh
        wh.listeners.append(self.on_event)
        wh.transport.eta.history = self.leg_history

    def leg_history(self, from_loc, to_loc):
        """Recorded transit seconds of a leg in earlier runs, most recent first (the live ETA learns from these)."""
        from .eta import HISTORY_LIMIT
        rows = self.db.execute("SELECT transit_s FROM v_wh_transit WHERE from_loc = ? AND to_loc = ? AND run_id IS NOT ? "
                               "ORDER BY run_id DESC LIMIT ?", (from_loc, to_loc, self.store.run_id, HISTORY_LIMIT))
        return [r[0] for r in rows]

    @property
    def db(self):
        return self.store.db

    def on_event(self, kind, row):
        rid = self.store.run_id
        if rid is None or self.store.closed:
            return
        if kind == "movement":
            _ins(self.db, "wh_movements", MOVEMENT_COLS, rid, row)
        elif kind == "task":
            _ins(self.db, "wh_task_events", TASK_COLS, rid, row)
        elif kind == "check":
            _ins(self.db, "wh_rule_checks", CHECK_COLS, rid, row)
        elif kind == "unit":
            _ins(self.db, "wh_unit_events", UNIT_EVENT_COLS, rid, row)
        elif kind == "seal":
            for u in row["units"]:
                self.db.execute("INSERT OR REPLACE INTO wh_seals VALUES (?,?,?,?,?,?,?,?,?)",
                                (rid, row["seal_no"], u, row["applied_t"], row["applied_by"], row["state"],
                                 row["broken_t"], row["broken_by"], row["reason"]))
        elif kind == "transport":
            _ins(self.db, "wh_transport_events", TRANSPORT_COLS, rid, row)

    def _balance(self, table, rid):
        self.db.executemany(f"INSERT INTO {table} VALUES (?,?,?,?,?,?,?,?)",
                            [(rid, r["lot"], r["material"], r["location"], r["unit"], r["status"], r["qty"], r["uom"])
                             for r in self.wh.ledger.balance()])

    def opening(self):
        rid = self.store.run_id
        self._balance("wh_opening", rid)
        L = self.wh.ledger
        self.db.executemany("INSERT OR REPLACE INTO wh_units VALUES (?,?,?,?,?,?,?,?)",
                            [(rid, u.id, u.type, u.name, u.epc, int(u.returnable), L.where(u.id), L.gross_kg(u.id))
                             for u in L.units.values()])

    def closing(self):
        rid = self.store.run_id
        if self.db.execute("SELECT 1 FROM wh_ledger_heads WHERE run_id = ?", (rid,)).fetchone():
            return
        self._balance("wh_closing", rid)
        ok, bad = self.wh.ledger.verify()
        self.db.execute("INSERT INTO wh_ledger_heads VALUES (?,?,?,?,?)",
                        (rid, len(self.wh.ledger.movements), self.wh.ledger.head, int(ok), bad))


def verify_run(db, run_id):
    """Recompute the hash chain of a stored run from the database alone. Returns (ok, first bad id)."""
    from .ledger import GENESIS, chain_hash
    cur = db.execute(f"SELECT {','.join(MOVEMENT_COLS)} FROM wh_movements WHERE run_id = ? ORDER BY seq", (run_id,))
    prev = GENESIS
    for row in cur.fetchall():
        m = dict(zip(MOVEMENT_COLS, row))
        h = m.pop("hash")
        if m["prev_hash"] != prev or chain_hash(prev, m) != h:
            return False, m["id"]
        prev = h
    return True, None


def purge_run(db, run_id):
    """Hard-delete every warehouse row of one run, in the caller's transaction (no commit).

    Returns {table: rows deleted}. The append-only guard on wh_movements opens only for this run, and only
    while the wh_purge marker exists; the marker is removed before returning. The caller logs the deletion
    and refuses the run that is recording."""
    if not isinstance(run_id, int):
        raise TypeError("run_id must be an int")
    counts = {}
    db.execute("INSERT OR IGNORE INTO wh_purge (run_id) VALUES (?)", (run_id,))
    try:
        for table in PURGE_ORDER:
            counts[table] = db.execute(f"DELETE FROM {table} WHERE run_id = ?", (run_id,)).rowcount
    finally:
        db.execute("DELETE FROM wh_purge WHERE run_id = ?", (run_id,))
    return counts


def run_record(query, run_id):
    q = lambda sql: query(sql, (run_id,))
    return {
        "opening": q("SELECT lot, material, location, unit, status, qty, uom FROM wh_opening WHERE run_id = ?"),
        "closing": q("SELECT lot, material, location, unit, status, qty, uom FROM wh_closing WHERE run_id = ?"),
        "movements": q(f"SELECT {','.join(MOVEMENT_COLS)} FROM wh_movements WHERE run_id = ? ORDER BY seq"),
        "tasks": q(f"SELECT {','.join(TASK_COLS)} FROM wh_task_events WHERE run_id = ? ORDER BY rowid"),
        "checks": q(f"SELECT {','.join(CHECK_COLS)} FROM wh_rule_checks WHERE run_id = ? ORDER BY rowid"),
        "units": q("SELECT unit, type, name, epc, returnable, home, gross_kg FROM wh_units WHERE run_id = ?"),
        "unitEvents": q(f"SELECT {','.join(UNIT_EVENT_COLS)} FROM wh_unit_events WHERE run_id = ? ORDER BY rowid"),
        "seals": q("SELECT seal_no, unit, applied_t, applied_by, state, broken_t, broken_by, reason FROM wh_seals WHERE run_id = ?"),
        "transport": q("SELECT t, transport, status, requested_by, request, unit, from_loc, to_loc, diverted_to, carrier, priority, "
                       "needed_by, max_transit_min, next_order, plan_p50_min, plan_p90_min, dispatch_by, eta_t, eta, "
                       "eta_basis, eta_n, late, final_eta FROM wh_transport_events WHERE run_id = ? ORDER BY rowid"),
        "transit": q("SELECT transport, from_loc, to_loc, carrier, released_t, delivered_t, transit_s, eta_t, eta_basis, eta_n, "
                     "late, plan_p90_min, dispatch_by FROM v_wh_transit WHERE run_id = ? ORDER BY released_t"),
        "ledger": (q("SELECT movements, head, verified, broken_at FROM wh_ledger_heads WHERE run_id = ?") or [None])[0],
    }


__all__ = ["SCHEMA", "install", "Recorder", "verify_run", "purge_run", "run_record"]
