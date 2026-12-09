"""Site history store: every run of the simulation, recorded live in SQLite (sim/data/site.db).

What is kept, per run:
  messages           every connection that fired (id, from, to, kind, standard, topic, summary, full payload)
  custody_events     EPCIS 2.0 events with who signed, where and which checkpoint
  actions            what people did (release, sign, accept, reject, approve, inject, resolve), and auto-signs
  phases, checkpoints, exceptions        the run's progress
  transport_orders   status history of every transport order (who carried what, from where to where)
  warehouse_tasks    EWM warehouse tasks (product, batch, quantity, source and destination bin)
  equipment_events   state changes of the YuMi MoMa, Sterimove, Kardex, HPLC, airlock doors and cycle
  telemetry          robot position, heading, battery and state: every 0.2 s of sim time while a robot
                     moves, every 5 s while it stands, and at once when its state or node changes
  arm_telemetry      YuMi arm motion: the 7 joint angles and the tool point, every 0.2 s while an arm moves
  sensor_readings    every sensor and encoder as it changes: gripper force and jaw gap, wrist force,
                     the distance sensors on the rollers, robot power and energy, Kardex lift and tray,
                     airlock doors, wiper carriage and pusher, roller speeds
  grasp_checks       every YuMi grasp: the item, handling unit and lot, grip force, weight measured
                     on the wrist force sensor against the expected weight, pass or fail
  people_telemetry   where each person in the scene walks, and when they carry a load
  mes_record         the electronic batch record (ebr.py) as it changes: procedure state, every phase
                     (values, performed by, verified by), clocks, deviations, equipment gate, filler,
                     fill-weight checks and the review
  erp_material_docs  material documents with movement type (313, 315, 261, 314, 344)
  erp_stock          stock ledger: every change of storage location or stock type per batch
  erp_status         status history of the process order, PMR, inspection lots and batches
  wh_*               the warehouse in depth (wh/db.py): ledger of movements, task and transport-order
                     history, rule gates, handling units and seals, opening and closing stock

Master data, refreshed from site_data.json each time the store opens:
  users, roles, role_checkpoints, courses, training    who may sign which custody checkpoint (access.py)
  md_materials, md_lots, md_bom, md_kits, md_kit_lines ERP master data; v_erp_stock_md and v_erp_batch_md
                                                       join stock and batch status to the material and lot
  admin_log          the super admin's changes: runs deleted, users activated or deactivated, training
                     recorded (who, when, what); kept after a run is gone, and replayed on top of the seed

The store only observes: it never changes the run. Writes are batched and committed about twice a
second (WAL mode), so other programs can read the database while the server runs.

    store = Store("data/site.db"); store.attach(scenario)
"""
from __future__ import annotations

import datetime as _dt
import json
import math
import os
import socket
import sqlite3
import sys
import time

from access import Access
from layers import iso
from sitedata import DATA as SITE
from wh import db as whdb

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DB = os.path.join(HERE, "data", "site.db")
SCHEMA_VERSION = 4
# Sampling, in seconds of sim time. Motion is sampled while it happens; sensors are written when their
# reading moves by more than its deadband (SENSORS below), so a still machine costs nothing.
SAMPLE_PERIOD = 0.1         # how often motion, sensors and the batch record are looked at
MOVING_PERIOD = 0.2         # a robot, arm or person in motion: one sample this often
IDLE_PERIOD = 5.0           # a robot standing still: one sample this often (battery, charging)
SENSOR_HEARTBEAT = 10.0     # a sensor that drifts by less than its deadband: one reading this often
MES_PERIOD = 0.5            # the batch record is also looked at right after every message on the bus
EPS = 1e-6                  # sim time is a sum of float steps: 0.2 s may come out as 0.19999
TELEMETRY_PERIOD = IDLE_PERIOD
MOMA, KARDEX = "YUMI-MOMA-1", "KARDEX-1"
RANGE_DEVICE = {"ld_rear_eye": "LD90-1", "hatch_eye": "HATCH"}     # which machine each distance sensor sits on

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scenario TEXT NOT NULL, source TEXT NOT NULL, mode TEXT NOT NULL,
  started_at TEXT NOT NULL, ended_at TEXT, site_start TEXT,
  outcome TEXT, sim_duration REAL, injected TEXT, message_count INTEGER DEFAULT 0, note TEXT);
CREATE TABLE IF NOT EXISTS messages (
  run_id INTEGER NOT NULL REFERENCES runs(id), seq INTEGER NOT NULL, t REAL NOT NULL, site_time TEXT,
  conn TEXT NOT NULL, step TEXT, from_layer TEXT NOT NULL, to_layer TEXT NOT NULL, kind TEXT, standard TEXT,
  topic TEXT, summary TEXT, payload TEXT, PRIMARY KEY (run_id, seq));
CREATE TABLE IF NOT EXISTS custody_events (
  run_id INTEGER NOT NULL REFERENCES runs(id), seq INTEGER NOT NULL, t REAL NOT NULL, checkpoint TEXT,
  biz_step TEXT, disposition TEXT, read_point TEXT, signed_by TEXT, seal TEXT, event TEXT, PRIMARY KEY (run_id, seq));
CREATE TABLE IF NOT EXISTS actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL,
  wall_time TEXT NOT NULL, cmd TEXT NOT NULL, checkpoint TEXT, user TEXT, auto INTEGER DEFAULT 0, detail TEXT);
CREATE TABLE IF NOT EXISTS phases (run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL, phase TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS checkpoints (run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL,
  checkpoint TEXT NOT NULL, status TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS exceptions (run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL,
  exception_id TEXT NOT NULL, title TEXT, status TEXT);
CREATE TABLE IF NOT EXISTS transport_orders (run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL,
  order_id TEXT NOT NULL, leg TEXT, carrier TEXT, status TEXT, priority TEXT);
CREATE TABLE IF NOT EXISTS warehouse_tasks (run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL,
  wt TEXT NOT NULL, product TEXT, batch TEXT, qty REAL, uom TEXT, src_bin TEXT, dst_bin TEXT, warehouse TEXT,
  pmr TEXT, conn TEXT);
CREATE TABLE IF NOT EXISTS equipment_events (run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL,
  equipment_id TEXT NOT NULL, state TEXT, node TEXT, task TEXT);
CREATE TABLE IF NOT EXISTS telemetry (run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL,
  robot_id TEXT NOT NULL, x REAL, y REAL, yaw REAL, battery INTEGER, state TEXT, node TEXT);
CREATE TABLE IF NOT EXISTS erp_material_docs (run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL,
  doc TEXT NOT NULL, mvt TEXT NOT NULL, text TEXT, conn TEXT, PRIMARY KEY (run_id, doc));
CREATE TABLE IF NOT EXISTS erp_stock (run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL, conn TEXT,
  material TEXT NOT NULL, batch TEXT NOT NULL, qty REAL, uom TEXT, sloc TEXT, stock_type TEXT);
CREATE TABLE IF NOT EXISTS erp_status (run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL, conn TEXT,
  object_type TEXT NOT NULL, object_id TEXT NOT NULL, status TEXT, detail TEXT);
-- Robot motion, sensors and the batch record (schema 4: new tables only, existing ones unchanged)
CREATE TABLE IF NOT EXISTS arm_telemetry (run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL,
  robot_id TEXT NOT NULL, arm TEXT NOT NULL, q TEXT NOT NULL, tcp_x REAL, tcp_y REAL, tcp_z REAL, moving INTEGER);
CREATE TABLE IF NOT EXISTS sensor_readings (run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL,
  device TEXT NOT NULL, sensor TEXT NOT NULL, value REAL, uom TEXT);
CREATE TABLE IF NOT EXISTS grasp_checks (run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL,
  robot_id TEXT NOT NULL, item TEXT NOT NULL, hu TEXT, lot TEXT, place TEXT, attempt INTEGER, ok INTEGER,
  grip_n REAL, gap_mm REAL, kg REAL, expect_kg REAL);
CREATE TABLE IF NOT EXISTS people_telemetry (run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL,
  person TEXT NOT NULL, x REAL, y REAL, yaw REAL, walking INTEGER, carrying INTEGER);
CREATE TABLE IF NOT EXISTS mes_record (run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL,
  object_type TEXT NOT NULL, object_id TEXT NOT NULL, status TEXT, data TEXT);
-- Which process records each run, so a server that starts can tell a run still being recorded from one whose
-- server stopped without closing it (close_interrupted)
CREATE TABLE IF NOT EXISTS run_owner (run_id INTEGER PRIMARY KEY REFERENCES runs(id), pid INTEGER NOT NULL, host TEXT,
  source TEXT);

CREATE INDEX IF NOT EXISTS ix_arm ON arm_telemetry(run_id, robot_id, arm, t);
CREATE INDEX IF NOT EXISTS ix_sensor ON sensor_readings(run_id, device, sensor, t);
CREATE INDEX IF NOT EXISTS ix_people ON people_telemetry(run_id, person, t);
CREATE INDEX IF NOT EXISTS ix_mes ON mes_record(run_id, object_type, object_id);
CREATE INDEX IF NOT EXISTS ix_messages_conn ON messages(run_id, conn);
CREATE INDEX IF NOT EXISTS ix_telemetry ON telemetry(run_id, robot_id, t);
CREATE INDEX IF NOT EXISTS ix_stock_batch ON erp_stock(batch, run_id, t);
CREATE INDEX IF NOT EXISTS ix_wt_batch ON warehouse_tasks(batch, run_id);

-- Where each batch is, after the last stock change of each run
CREATE VIEW IF NOT EXISTS v_stock_now AS
  SELECT s.* FROM erp_stock s
  WHERE s.rowid = (SELECT s2.rowid FROM erp_stock s2 WHERE s2.run_id = s.run_id AND s2.batch = s.batch
                   ORDER BY s2.t DESC, s2.rowid DESC LIMIT 1);
-- Custody chain: who signed what, where and when
CREATE VIEW IF NOT EXISTS v_custody_chain AS
  SELECT run_id, t, checkpoint, biz_step, disposition, read_point, signed_by, seal FROM custody_events ORDER BY run_id, t, seq;
-- One line per run
CREATE VIEW IF NOT EXISTS v_runs AS
  SELECT r.id, r.started_at, r.mode, r.outcome, round(r.sim_duration, 1) AS sim_s, r.injected, r.message_count,
         (SELECT group_concat(mvt, ' ') FROM (SELECT mvt FROM erp_material_docs d WHERE d.run_id = r.id ORDER BY t)) AS erp_movements,
         (SELECT count(*) FROM custody_events c WHERE c.run_id = r.id) AS custody_events
  FROM runs r ORDER BY r.id;
-- How far each robot drove in each run, and what it drew from its battery
CREATE VIEW IF NOT EXISTS v_robot_travel AS
  SELECT run_id, robot_id, count(*) AS samples, round(sum(step), 2) AS distance_m, min(t) AS t0, max(t) AS t1,
         (SELECT battery FROM telemetry b WHERE b.run_id = d.run_id AND b.robot_id = d.robot_id ORDER BY t, rowid LIMIT 1) AS battery_start,
         (SELECT battery FROM telemetry b WHERE b.run_id = d.run_id AND b.robot_id = d.robot_id ORDER BY t DESC, rowid DESC LIMIT 1) AS battery_end,
         (SELECT max(value) FROM sensor_readings s WHERE s.run_id = d.run_id AND s.device = d.robot_id AND s.sensor = 'energy') AS energy_wh
  FROM (SELECT run_id, robot_id, t, coalesce(sqrt((x - lag(x) OVER w) * (x - lag(x) OVER w) + (y - lag(y) OVER w) * (y - lag(y) OVER w)), 0) AS step
        FROM telemetry WINDOW w AS (PARTITION BY run_id, robot_id ORDER BY t, rowid)) d
  GROUP BY run_id, robot_id;
-- The batch record as it stands at the end of each run: the last state of every phase, clock and deviation
CREATE VIEW IF NOT EXISTS v_mes_now AS
  SELECT m.* FROM mes_record m
  WHERE m.rowid = (SELECT m2.rowid FROM mes_record m2 WHERE m2.run_id = m.run_id AND m2.object_type = m.object_type
                   AND m2.object_id = m.object_id ORDER BY m2.t DESC, m2.rowid DESC LIMIT 1);
"""

# Master data, refreshed from site_data.json every time the store opens (read-only for the run).
# Access: who may sign which custody checkpoint, and the training each signature needs (access.py).
# ERP master data: materials, lots with retest and expiry, the BOM of order 24-117 and its kits.
MASTER_SCHEMA = """
CREATE TABLE IF NOT EXISTS roles (id TEXT PRIMARY KEY, name TEXT NOT NULL, area TEXT);
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT, role TEXT NOT NULL REFERENCES roles(id),
  active INTEGER NOT NULL DEFAULT 1, note TEXT);
CREATE TABLE IF NOT EXISTS custody_checkpoints (id TEXT PRIMARY KEY, ord INTEGER, title TEXT, system TEXT, cmd TEXT);
CREATE TABLE IF NOT EXISTS courses (id TEXT PRIMARY KEY, title TEXT, valid_months INTEGER);
CREATE TABLE IF NOT EXISTS role_checkpoints (role TEXT NOT NULL REFERENCES roles(id),
  checkpoint TEXT NOT NULL REFERENCES custody_checkpoints(id), course TEXT REFERENCES courses(id),
  PRIMARY KEY (role, checkpoint));
CREATE TABLE IF NOT EXISTS training (user TEXT NOT NULL REFERENCES users(id), course TEXT NOT NULL REFERENCES courses(id),
  completed TEXT, valid_until TEXT NOT NULL, PRIMARY KEY (user, course, valid_until));

CREATE TABLE IF NOT EXISTS md_materials (id TEXT PRIMARY KEY, category TEXT, type TEXT, name TEXT, grade TEXT, uom TEXT,
  storage TEXT, retest_months INTEGER, shelf_life_months INTEGER, criticality TEXT, basis TEXT);
CREATE TABLE IF NOT EXISTS md_lots (lot TEXT PRIMARY KEY, material TEXT NOT NULL REFERENCES md_materials(id), qty REAL,
  uom TEXT, location TEXT, status TEXT, retest TEXT, expiry TEXT, received TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS md_bom (order_id TEXT PRIMARY KEY, product TEXT, formula TEXT, batch_l REAL, units INTEGER);
CREATE TABLE IF NOT EXISTS md_kits (order_id TEXT NOT NULL REFERENCES md_bom(order_id), kit TEXT NOT NULL, name TEXT,
  needed_by TEXT, carrier TEXT, PRIMARY KEY (order_id, kit));
CREATE TABLE IF NOT EXISTS md_kit_lines (order_id TEXT NOT NULL, kit TEXT NOT NULL, line INTEGER NOT NULL,
  material TEXT NOT NULL REFERENCES md_materials(id), lot TEXT REFERENCES md_lots(lot), qty REAL, uom TEXT,
  container TEXT, hu TEXT, bin TEXT, gross_kg REAL, note TEXT, PRIMARY KEY (order_id, kit, line),
  FOREIGN KEY (order_id, kit) REFERENCES md_kits(order_id, kit));

-- The super admin's changes (a run deleted, a user deactivated, training recorded): kept when a run is gone
CREATE TABLE IF NOT EXISTS admin_log (id INTEGER PRIMARY KEY AUTOINCREMENT, wall_time TEXT NOT NULL, action TEXT NOT NULL,
  run_ref INTEGER, user TEXT, detail TEXT);

-- Who may sign what, by role
CREATE VIEW IF NOT EXISTS v_signing_rights AS
  SELECT r.id AS role, r.name AS role_name, c.id AS checkpoint, c.title, rc.course, co.title AS course_title
  FROM role_checkpoints rc JOIN roles r ON r.id = rc.role JOIN custody_checkpoints c ON c.id = rc.checkpoint
  LEFT JOIN courses co ON co.id = rc.course ORDER BY c.ord, r.id;
-- Stock moves with the material and lot master: name, retest and expiry next to each change
CREATE VIEW IF NOT EXISTS v_erp_stock_md AS
  SELECT s.run_id, s.t, s.conn, s.material, m.name AS material_name, s.batch, s.qty, s.uom, s.sloc, s.stock_type,
         l.status AS lot_status, l.retest, l.expiry, m.storage
  FROM erp_stock s LEFT JOIN md_materials m ON m.id = s.material LEFT JOIN md_lots l ON l.lot = s.batch;
-- Batch status changes with the lot master
CREATE VIEW IF NOT EXISTS v_erp_batch_md AS
  SELECT e.run_id, e.t, e.conn, e.object_id AS batch, e.status, l.material, m.name AS material_name, l.retest, l.expiry
  FROM erp_status e LEFT JOIN md_lots l ON l.lot = e.object_id LEFT JOIN md_materials m ON m.id = l.material
  WHERE e.object_type = 'Batch';
"""
# What each schema version adds. All additive so far: new tables and views come from the CREATE IF NOT EXISTS above.
MIGRATIONS = {
    2: [],      # wh_* tables (wh/db.py)
    3: [],      # access (users, roles, role_checkpoints, courses, training), ERP master data (md_*), admin_log
    4: [],      # arm_telemetry, sensor_readings, grasp_checks, people_telemetry, mes_record, run_owner, v_robot_travel, v_mes_now
}
# Tables with a run_id that are not records of the run itself
NOT_RUN_DATA = {"runs", "admin_log"}


def _now():
    return _dt.datetime.now().astimezone().isoformat(timespec="seconds")


def _alive(pid):
    """True if a process with this id runs on this machine."""
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def _plain(x):
    """numpy numbers and arrays as plain JSON numbers and lists; anything else as text."""
    return x.tolist() if hasattr(x, "tolist") else str(x)


def _j(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"), default=_plain)


class Store:
    def __init__(self, path=DEFAULT_DB, source="server"):
        self.path = path
        self.source = source
        if path != ":memory:":
            os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=NORMAL")
        self.db.execute("PRAGMA foreign_keys=ON")
        self._migrate()
        self.sc = None
        self.run_id = None
        self.closed = False
        self._last_commit = time.perf_counter()
        self.broken = set()      # parts of the record that failed once (see _safe)
        self._clear_seen()
        self.interrupted = self.close_interrupted() if source == "server" else []

    # ------------------------------------------------------------ schema
    def _migrate(self):
        """Bring the database to SCHEMA_VERSION. Every step so far only adds tables and views, so data stays as it
        is. A database written by newer code is refused rather than changed."""
        has_meta = self.db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='meta'").fetchone()
        row = self.db.execute("SELECT value FROM meta WHERE key='schema_version'").fetchone() if has_meta else None
        old = int(row[0]) if row else 0
        if old > SCHEMA_VERSION:
            raise RuntimeError(f"{self.path} has schema version {old}, newer than this code ({SCHEMA_VERSION})")
        self.db.executescript(SCHEMA + MASTER_SCHEMA)
        whdb.install(self.db)
        try:
            for v in range(old + 1, SCHEMA_VERSION + 1):
                for sql in MIGRATIONS.get(v, []):
                    self.db.execute(sql)
            self.db.execute("INSERT OR REPLACE INTO meta VALUES ('schema_version', ?)", (str(SCHEMA_VERSION),))
            if old and old < SCHEMA_VERSION:
                self.db.execute("INSERT OR REPLACE INTO meta VALUES ('migrated', ?)", (f"{old} -> {SCHEMA_VERSION} at {_now()}",))
            self.seed_master()
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise

    def seed_master(self):
        """Refresh the access tables and the ERP master data from site_data.json (in the caller's transaction)."""
        A, ex, exm = SITE["access"], self.db.execute, self.db.executemany
        for t in ("training", "role_checkpoints", "users", "roles", "courses", "custody_checkpoints",
                  "md_kit_lines", "md_kits", "md_bom", "md_lots", "md_materials"):
            ex(f"DELETE FROM {t}")
        exm("INSERT INTO roles VALUES (?,?,?)", [(r["id"], r["name"], r.get("area")) for r in A["roles"]])
        exm("INSERT INTO users VALUES (?,?,?,?,?)",
            [(u["id"], u.get("name"), u["role"], int(u.get("active", True)), u.get("note")) for u in A["users"]])
        exm("INSERT INTO custody_checkpoints VALUES (?,?,?,?,?)",
            [(c["id"], i, c["title"], c.get("system"), c.get("cmd")) for i, c in enumerate(A["checkpoints"])])
        exm("INSERT INTO courses VALUES (?,?,?)", [(c["id"], c["title"], c.get("validMonths")) for c in A["courses"]])
        exm("INSERT INTO role_checkpoints VALUES (?,?,?)", [(r["role"], r["checkpoint"], r.get("course")) for r in A["rights"]])
        exm("INSERT INTO training VALUES (?,?,?,?)",
            [(t["user"], t["course"], t.get("completed"), t["validUntil"]) for t in A["training"]])
        # the super admin's access changes stay on top of the seed, in order; a user or course no longer seeded is skipped
        users, courses = {u["id"] for u in A["users"]}, {c["id"] for c in A["courses"]}
        for action, detail in ex("SELECT action, detail FROM admin_log WHERE action IN ('activate', 'deactivate', 'train') "
                                 "ORDER BY id").fetchall():
            rec = json.loads(detail or "{}")
            if rec.get("user") in users and (action != "train" or rec.get("course") in courses):
                self._write_change(action, rec)
        mats = {m["id"]: m for m in SITE["materials"]}
        exm("INSERT INTO md_materials VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            [(m["id"], m.get("category"), m.get("type"), m.get("name"), m.get("grade"), m.get("uom"), m.get("storage"),
              m.get("retestMonths"), m.get("shelfLifeMonths"), m.get("criticality"), m.get("basis")) for m in mats.values()])
        exm("INSERT INTO md_lots VALUES (?,?,?,?,?,?,?,?,?,?)",
            [(l["lot"], l["material"], l.get("qty"), mats.get(l["material"], {}).get("uom"), l.get("location"), l.get("status"),
              l.get("retest"), l.get("expiry"), l.get("received"), l.get("note")) for l in SITE["lots"]])
        bom = SITE["bom"]
        ex("INSERT INTO md_bom VALUES (?,?,?,?,?)", (bom["order"], bom.get("product"), bom.get("formula"), bom.get("batchL"), bom.get("units")))
        for k in bom["kits"]:
            ex("INSERT INTO md_kits VALUES (?,?,?,?,?)", (bom["order"], k["kit"], k.get("name"), k.get("neededBy"), k.get("carrier")))
            exm("INSERT INTO md_kit_lines VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                [(bom["order"], k["kit"], i + 1, li["material"], li.get("lot"), li.get("qty"), li.get("uom"), li.get("container"),
                  li.get("hu"), li.get("bin"), li.get("grossKg"), li.get("note")) for i, li in enumerate(k["lines"])])

    # ------------------------------------------------------------ wiring
    def attach(self, sc):
        """Observe a Scenario: bus messages, commands, phases and the state diffs after every step.
        The scenario checks signatures against the access tables of this database from now on."""
        self.sc = sc
        sc.store = self
        sc.access = Access.from_db(self.db)
        sc.bus.sinks.append(self._on_bus)
        self.wh = whdb.Recorder(self, sc.wh) if getattr(sc, "wh", None) else None
        return self

    def _clear_seen(self):
        self.seen = {"checkpoints": {}, "orders": {}, "exceptions": {}, "equipment": {}, "erp": {}, "docs": set(),
                     "stock": {}, "tele": {}, "arms": {}, "sensors": {}, "picks": 0, "people": {}, "mes": {}}
        self.next_sample = self.next_mes = 0.0
        self.last_conn = None

    # ------------------------------------------------------------ run lifecycle
    def start_run(self):
        sc = self.sc
        self.end_run("aborted")
        self._clear_seen()
        cur = self.db.execute(
            "INSERT INTO runs (scenario, source, mode, started_at, site_start) VALUES (?, ?, ?, ?, ?)",
            ("warehouse-to-cleanroom", self.source, "auto" if sc.auto else "manual", _now(), iso(0)))
        self.run_id = cur.lastrowid
        self.db.execute("INSERT OR REPLACE INTO run_owner VALUES (?, ?, ?, ?)",
                        (self.run_id, os.getpid(), socket.gethostname(), self.source))
        self.closed = False
        if self.wh:
            self.wh.opening()
        self.observe(force=True)
        self.commit()
        return self.run_id

    def end_run(self, outcome=None):
        """Close the run. Called when the phase reaches closed (outcome from the scenario) or on reset."""
        if self.run_id is None:
            return
        sc = self.sc
        if not self.closed:
            self.observe(force=True)
            if self.wh:
                self.wh.closing()
            n = self.db.execute("SELECT count(*) FROM messages WHERE run_id = ?", (self.run_id,)).fetchone()[0]
            self.db.execute(
                "UPDATE runs SET ended_at = ?, outcome = ?, sim_duration = ?, injected = ?, message_count = ?, mode = ? WHERE id = ?",
                (_now(), sc.outcome or outcome, round(sc.t, 2), ",".join(sorted(sc.injected)) or None, n,
                 "auto" if sc.auto else self._mode(), self.run_id))
            self.closed = True
        if outcome == "aborted" or sc.phase == "idle":
            self.run_id = None
        self.commit()

    def close_interrupted(self):
        """Close every run left open by a server that stopped without closing it (killed, crashed, machine off).
        A run still owned by a live process on this machine is left alone. The run gets outcome 'interrupted',
        its sim duration and message count from what was recorded, and ended_at set to the last moment the
        record shows (the latest action, or the start). Returns the ids closed."""
        host, closed = socket.gethostname(), []
        for rid, started in self.db.execute("SELECT id, started_at FROM runs WHERE ended_at IS NULL ORDER BY id").fetchall():
            owner = self.db.execute("SELECT pid, host FROM run_owner WHERE run_id = ?", (rid,)).fetchone()
            if owner and (owner[1] != host or (owner[0] != os.getpid() and _alive(owner[0]))):
                continue        # recorded right now by another server (or on another machine: not ours to judge)
            t = self.db.execute(" UNION ALL ".join(f"SELECT max(t) FROM {tb} WHERE run_id = ?" for tb in
                                ("messages", "telemetry", "phases", "actions", "equipment_events")),
                                (rid,) * 5).fetchall()
            sim = max((r[0] for r in t if r[0] is not None), default=None)
            n = self.db.execute("SELECT count(*) FROM messages WHERE run_id = ?", (rid,)).fetchone()[0]
            last = self.db.execute("SELECT max(wall_time) FROM actions WHERE run_id = ?", (rid,)).fetchone()[0] or started
            note = (f"Interrupted. The server recording this run stopped without closing it. Closed at {_now()} "
                    f"when the next server started, with the end time of the last recorded action.")
            self.db.execute("UPDATE runs SET ended_at = ?, outcome = 'interrupted', sim_duration = ?, message_count = ?, "
                            "note = ? WHERE id = ?", (last, round(sim, 2) if sim is not None else None, n, note, rid))
            closed.append(rid)
        if closed:
            self.db.commit()
            print(f"store: closed interrupted run{'s' if len(closed) > 1 else ''} {', '.join(map(str, closed))}", flush=True)
        return closed

    def _mode(self):
        row = self.db.execute("SELECT count(*), sum(auto) FROM actions WHERE run_id = ? AND checkpoint IS NOT NULL",
                              (self.run_id,)).fetchone()
        total, auto = row[0] or 0, row[1] or 0
        return "manual" if auto == 0 else ("auto" if auto == total else "mixed")

    def on_reset(self):
        if self.run_id is not None and not self.closed:
            self.end_run("aborted")
        elif self.run_id is not None:   # messages after closing (if any) still belong to the run
            n = self.db.execute("SELECT count(*) FROM messages WHERE run_id = ?", (self.run_id,)).fetchone()[0]
            self.db.execute("UPDATE runs SET message_count = ? WHERE id = ?", (n, self.run_id))
        self.run_id = None
        self.commit()

    # ------------------------------------------------------------ events from the scenario
    def _on_bus(self, item):
        if self.run_id is None:
            return
        if item["type"] == "msg":
            c = self.sc.bus.conns.get(item["conn"], {})
            self.last_conn = item["conn"]
            self.db.execute(
                "INSERT OR REPLACE INTO messages VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (self.run_id, item["seq"], item["t"], iso(item["t"]), item["conn"], str(c.get("step", "")),
                 item["from"], item["to"], item["kind"], item["standard"], item["topic"], item["summary"],
                 _j(item["payload"])))
            # warehouse task records (C04 kit picks, W1 replenishment); C07 only lists their ids
            if isinstance(item["payload"], dict):
                for wt in (w for w in item["payload"].get("warehouseTasks", []) if isinstance(w, dict)):
                    self.db.execute("INSERT INTO warehouse_tasks VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                                    (self.run_id, item["t"], wt["WT"], wt["product"], wt["batch"], wt["qty"], wt["uom"],
                                     wt["srcBin"], wt["dstBin"], item["payload"].get("warehouse"),
                                     item["payload"].get("pmr"), item["conn"]))
            self._observe_erp(item["t"])      # the ERP listener has already applied this connection
            self._safe("mes_record", self._observe_mes, item["t"])     # and so has the batch record
        elif item["type"] == "custody":
            ev = item["event"]
            self.db.execute(
                "INSERT OR REPLACE INTO custody_events VALUES (?,?,?,?,?,?,?,?,?,?)",
                (self.run_id, item["seq"], item["t"], item["checkpoint"], ev.get("bizStep"), ev.get("disposition"),
                 (ev.get("readPoint") or {}).get("id"), ev.get("site:signedBy"), ev.get("site:seal"), _j(ev)))

    def action(self, cmd, checkpoint=None, user=None, auto=False, **detail):
        if self.run_id is None:
            return
        self.db.execute("INSERT INTO actions (run_id, t, wall_time, cmd, checkpoint, user, auto, detail) VALUES (?,?,?,?,?,?,?,?)",
                        (self.run_id, round(self.sc.t, 2), _now(), cmd, checkpoint, user, int(auto),
                         _j(detail) if detail else None))

    def phase(self, ph):
        if self.run_id is None:
            return
        self.db.execute("INSERT INTO phases VALUES (?,?,?)", (self.run_id, round(self.sc.t, 2), ph))
        if ph == "closed":
            self.end_run()

    # ------------------------------------------------------------ state diffs (called after every step)
    def observe(self, force=False):
        if self.run_id is None or (self.closed and not force):
            return
        sc, t, rid, S = self.sc, round(self.sc.t, 2), self.run_id, self.seen
        ex = self.db.execute
        for cp, st in sc.checkpoints.items():
            if S["checkpoints"].get(cp) != st:
                S["checkpoints"][cp] = st
                ex("INSERT INTO checkpoints VALUES (?,?,?,?)", (rid, t, cp, st))
        for o in sc.orders:
            key = (o["status"], o["carrier"])
            if S["orders"].get(o["id"]) != key:
                S["orders"][o["id"]] = key
                ex("INSERT INTO transport_orders VALUES (?,?,?,?,?,?,?)",
                   (rid, t, o["id"], o["leg"], o["carrier"], o["status"], o.get("priority")))
        for e in sc.exceptions:
            if S["exceptions"].get(e["id"]) != e["status"]:
                S["exceptions"][e["id"]] = e["status"]
                ex("INSERT INTO exceptions VALUES (?,?,?,?,?)", (rid, t, e["id"], e["title"], e["status"]))
        robots = sc.robot_list()
        equip = [(r["id"], r["state"], r.get("node"), r.get("task")) for r in robots]
        equip += [(d, sc.door_state(d), None, None) for d in ("AL-OUT", "AL-IN")]
        equip.append(("MAL-2", sc.al_step, None, None))
        for eid, st, node, task in equip:
            key = (st, node, task)
            if S["equipment"].get(eid) != key:
                S["equipment"][eid] = key
                ex("INSERT INTO equipment_events VALUES (?,?,?,?,?,?)", (rid, t, eid, st, node, task))
        self._observe_erp(t)
        if force or t >= self.next_sample - EPS:
            self.next_sample = t + SAMPLE_PERIOD
            self._safe("telemetry", self._observe_robots, robots, t, force)
            self._safe("arm_telemetry", self._observe_arms, t, force)
            self._safe("sensor_readings", self._observe_sensors, t, force)
            self._safe("grasp_checks", self._observe_grasps)
            self._safe("people_telemetry", self._observe_people, t, force)
            if force or t >= self.next_mes - EPS:
                self.next_mes = t + MES_PERIOD
                self._safe("mes_record", self._observe_mes, t)

    def _safe(self, part, fn, *args):
        """The store only observes: a scene or batch record that changed shape must not stop the run.
        The part that failed is reported once and the rest keeps recording."""
        try:
            fn(*args)
        except Exception as e:
            if part not in self.broken:
                self.broken.add(part)
                print(f"store: {part} not recorded ({type(e).__name__}: {e})", flush=True)

    def _observe_robots(self, robots, t, force):
        """Robot pose, battery and state: every MOVING_PERIOD while it moves, every IDLE_PERIOD while it stands,
        and at once when its state, node or battery changes."""
        S, rows = self.seen["tele"], []
        for r in robots:
            if "x" not in r:
                continue
            key = (r["state"], r["node"], r["battery"])
            last = S.get(r["id"])
            if last is not None and not force:
                lt, lx, ly, lyaw, lkey = last
                moved = math.hypot(r["x"] - lx, r["y"] - ly) >= 0.005 or abs(math.remainder(r["yaw"] - lyaw, math.tau)) >= 0.01
                if key == lkey and t - lt < (MOVING_PERIOD if moved else IDLE_PERIOD) - EPS:
                    continue
            S[r["id"]] = (t, r["x"], r["y"], r["yaw"], key)
            rows.append((self.run_id, t, r["id"], r["x"], r["y"], r["yaw"], r["battery"], r["state"], r["node"]))
        self.db.executemany("INSERT INTO telemetry (run_id, t, robot_id, x, y, yaw, battery, state, node) "
                            "VALUES (?,?,?,?,?,?,?,?,?)", rows)

    def _observe_arms(self, t, force):
        """YuMi arm motion: joint angles (rad) and tool point (m, world), while an arm moves and when it stops."""
        W, S, rows = self.sc.world, self.seen["arms"], []
        for side, arm in (("l", W.arm), ("r", W.arm_r)):
            q = [round(float(x), 4) for x in arm.q()]
            moving = bool(arm.busy)
            last = S.get(side)
            if last is not None and not force:
                lt, lq, lmoving = last
                if moving == lmoving and (max(abs(a - b) for a, b in zip(q, lq)) < 0.005 or t - lt < MOVING_PERIOD - EPS):
                    continue
            S[side] = (t, q, moving)
            p, _ = arm.tcp()
            rows.append((self.run_id, t, MOMA, side, _j(q), round(float(p[0]), 4), round(float(p[1]), 4),
                         round(float(p[2]), 4), int(moving)))
        self.db.executemany("INSERT INTO arm_telemetry VALUES (?,?,?,?,?,?,?,?,?)", rows)

    def _sensors(self):
        """(device, sensor, reading, uom, deadband) of every sensor and encoder in the scene, read now."""
        W = self.sc.world
        out = []
        for side, arm in (("l", W.arm), ("r", W.arm_r)):
            out += [(MOMA, f"grip_force_{side}", arm.grip_force(), "N", 0.5),
                    (MOMA, f"jaw_gap_{side}", arm.jaw_gap() * 1000.0, "mm", 0.5),
                    (MOMA, f"wrist_force_z_{side}", arm.wrist_force_world()[2], "N", 0.5)]
        for rid in W.navs:
            out += [(rid, "power", W.power_w[rid], "W", 5.0), (rid, "energy", W.energy_wh[rid], "Wh", 0.05)]
        for name in W.s_range:
            out.append((RANGE_DEVICE.get(name, name), name, W.range_m(name), "m", 0.005))
        out += [(KARDEX, "lift_z", W.lift.pos, "m", 0.005), (KARDEX, "tray", W.tray.pos, "m", 0.005)]
        out += [(d, "door_pos", ax.pos, "m", 0.005) for d, ax in W.door.items()]
        out += [("MAL-2", "carriage", W.carriage.pos, "m", 0.005), ("MAL-2", "pusher", W.pusher.pos, "m", 0.005)]
        out += [(f"CONV-{k}", "roller_speed", c.v, "m/s", 0.01) for k, c in W.conv.items()]
        return out

    def _observe_sensors(self, t, force):
        """A reading is written when it moves by more than its deadband, when the sensor starts or stops seeing
        something, and at least every SENSOR_HEARTBEAT while it drifts."""
        S, rows = self.seen["sensors"], []
        for dev, name, v, uom, band in self._sensors():
            v = None if v is None else round(float(v), 4)
            last = S.get((dev, name))
            if last is not None and not force:
                lt, lv = last
                if v == lv or (v is not None and lv is not None and abs(v - lv) < band and t - lt < SENSOR_HEARTBEAT - EPS):
                    continue
            S[(dev, name)] = (t, v)
            rows.append((self.run_id, t, dev, name, v, uom))
        self.db.executemany("INSERT INTO sensor_readings VALUES (?,?,?,?,?,?)", rows)

    def _observe_grasps(self):
        """Every grasp the YuMi made (world.picks), with the handling unit and lot of the item it picked. The weight
        is judged as the scenario judges it (payload_checks): measured on the wrist force sensor against EWM's gross
        weight of the handling unit, within WEIGHT_TOL. ok is 1 only if the grasp held and the weight passed."""
        picks = self.sc.world.picks
        n = self.seen["picks"] if self.seen["picks"] <= len(picks) else 0
        if n == len(picks):
            return
        # scenario.ITEMS: (item, handling unit, lot, EWM gross kg) of each thing the YuMi picks
        mod = sys.modules.get(type(self.sc).__module__)
        items = {i[0]: i for i in getattr(mod, "ITEMS", ()) if len(i) >= 3}
        tol = getattr(mod, "WEIGHT_TOL", None)
        rows = []
        for p in picks[n:]:
            it = items.get(p["item"])
            hu, lot = (it[1], it[2]) if it else (None, None)
            expect = it[3] if it and len(it) > 3 else p.get("expectKg")
            ok = bool(p.get("ok"))
            if ok and tol is not None and expect and p.get("kg") is not None:
                ok = abs(p["kg"] - expect) <= tol * expect
            rows.append((self.run_id, p["t"], MOMA, p["item"], hu, lot, p.get("where"), p.get("attempt"), int(ok),
                         p.get("gripN"), p.get("gapMm"), p.get("kg"), expect))
        self.seen["picks"] = len(picks)
        self.db.executemany("INSERT INTO grasp_checks VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", rows)

    def _observe_people(self, t, force):
        """Where each person in the scene is, while they walk or turn, and when they pick up or set down a load."""
        S, rows = self.seen["people"], []
        for name, p in self.sc.world.people.items():
            walking = int(not p.arrived)
            carrying = int(bool(p.carry) and p.m.geom_rgba[p.carry[0]][3] > 0.5)
            last = S.get(name)
            if last is not None and not force:
                lt, lx, ly, lyaw, lflags = last
                moved = math.hypot(p.x - lx, p.y - ly) >= 0.01 or abs(math.remainder(p.yaw - lyaw, math.tau)) >= 0.02
                if (walking, carrying) == lflags and (not moved or t - lt < MOVING_PERIOD - EPS):
                    continue
            S[name] = (t, p.x, p.y, p.yaw, (walking, carrying))
            rows.append((self.run_id, t, name, round(p.x, 3), round(p.y, 3), round(p.yaw, 3), walking, carrying))
        self.db.executemany("INSERT INTO people_telemetry VALUES (?,?,?,?,?,?,?,?)", rows)

    def _observe_mes(self, t):
        """The electronic batch record (ebr.py): each object written again whenever any of its fields changes."""
        b = getattr(self.sc, "ebr", None)
        if b is None:
            return
        objs = [("Procedure", "24-117", b.state, {"state": b.state, "created": b.created})]
        objs += [("Phase", pid, e.get("s"), e) for pid, e in b.ph.items()]
        objs += [("Clock", cid, "stopped" if "stop" in c else ("running" if "start" in c else "idle"), c)
                 for cid, c in b.clocks.items()]
        objs += [("Deviation", e["id"], e.get("status"), e) for e in b.exceptions]
        objs += [("GateCheck", g["id"], g.get("result"), g) for g in b.gate]
        objs.append(("Filler", "FILLER-L2", b.filler.get("state"), b.filler))
        objs += [("FillCheck", str(i + 1), None, c) for i, c in enumerate(b.checks)]
        if b.review:
            objs.append(("Review", "BR", b.review.get("status"), b.review))
        if getattr(b, "disposition", None):         # QA's signature: released or on hold (layers/qms.py)
            objs.append(("Disposition", "QA", b.disposition.get("status"), b.disposition))
        if getattr(b, "certification", None):       # the QP's certification (EU GMP Annex 16)
            objs.append(("Certification", "QP", b.certification.get("status"), b.certification))
        S, rows = self.seen["mes"], []
        for otype, oid, st, d in objs:
            js = _j(d)
            if S.get((otype, oid)) != js:
                S[(otype, oid)] = js
                rows.append((self.run_id, t, otype, oid, st, js))
        self.db.executemany("INSERT INTO mes_record VALUES (?,?,?,?,?,?)", rows)

    def _observe_erp(self, t):
        if self.run_id is None:
            return
        erp, rid, S, ex = self.sc.erp, self.run_id, self.seen, self.db.execute
        conn = self.last_conn
        objs = [("ProcessOrder", erp.processOrder["id"], erp.processOrder["status"], erp.processOrder)]
        if erp.pmr:
            objs.append(("ProductionMaterialRequest", erp.pmr["id"], erp.pmr["status"], erp.pmr))
        objs += [("InspectionLot", l["id"], l["status"], l) for l in erp.inspectionLots]
        objs += [("Batch", b["batch"], b["status"], b) for b in erp.batches]
        p = getattr(erp, "product", None)       # batch 24-117 from Line 2: restricted at M09, its disposition at M16
        if p:
            objs.append(("Batch", p["batch"], p["status"], p))
            if p.get("disposition"):
                objs.append(("BatchDisposition", p["batch"], p["disposition"], p))
        for otype, oid, st, d in objs:
            if S["erp"].get((otype, oid)) != st:
                S["erp"][(otype, oid)] = st
                ex("INSERT INTO erp_status VALUES (?,?,?,?,?,?,?)", (rid, t, conn, otype, oid, st, _j(d)))
        for d in erp.materialDocs:
            if d["id"] not in S["docs"]:
                S["docs"].add(d["id"])
                ex("INSERT OR REPLACE INTO erp_material_docs VALUES (?,?,?,?,?,?)",
                   (rid, d["t"], d["id"], d["mvt"], d["text"], d["conn"]))
        for s in erp.stock:
            key = (s["sloc"], s["type"], s["qty"])
            if S["stock"].get(s["batch"]) != key:
                S["stock"][s["batch"]] = key
                ex("INSERT INTO erp_stock VALUES (?,?,?,?,?,?,?,?,?)",
                   (rid, t, conn, s["material"], s["batch"], s["qty"], s["uom"], s["sloc"], s["type"]))

    # ------------------------------------------------------------ persistence
    def commit(self):
        self.db.commit()
        self._last_commit = time.perf_counter()

    def commit_if_due(self, period=0.5):
        if time.perf_counter() - self._last_commit >= period:
            self.commit()

    def close(self):
        self.commit()
        self.db.close()

    # ------------------------------------------------------------ reading (for the server and history.py)
    def query(self, sql, args=()):
        cur = self.db.execute(sql, args)
        cols = [c[0] for c in cur.description]
        return [dict(zip(cols, row)) for row in cur.fetchall()]

    def runs(self, limit=50):
        return self.query("SELECT * FROM v_runs ORDER BY id DESC LIMIT ?", (limit,))

    def run_record(self, run_id):
        """Everything stored for one run, as plain JSON-able data (payloads parsed)."""
        q = lambda sql: self.query(sql, (run_id,))
        msgs = q("SELECT seq, t, site_time, conn, step, from_layer, to_layer, kind, standard, topic, summary, payload "
                 "FROM messages WHERE run_id = ? ORDER BY seq")
        for m in msgs:
            m["payload"] = json.loads(m["payload"]) if m["payload"] else None
        run = q("SELECT * FROM runs WHERE id = ?")
        return {
            "run": run[0] if run else None,
            "messages": msgs,
            "custody": q("SELECT seq, t, checkpoint, biz_step, disposition, read_point, signed_by, seal FROM custody_events WHERE run_id = ? ORDER BY seq"),
            "actions": q("SELECT t, wall_time, cmd, checkpoint, user, auto, detail FROM actions WHERE run_id = ? ORDER BY id"),
            "phases": q("SELECT t, phase FROM phases WHERE run_id = ? ORDER BY rowid"),
            "checkpoints": q("SELECT t, checkpoint, status FROM checkpoints WHERE run_id = ? ORDER BY rowid"),
            "exceptions": q("SELECT t, exception_id, title, status FROM exceptions WHERE run_id = ? ORDER BY rowid"),
            "transportOrders": q("SELECT t, order_id, leg, carrier, status, priority FROM transport_orders WHERE run_id = ? ORDER BY rowid"),
            "warehouseTasks": q("SELECT t, wt, product, batch, qty, uom, src_bin, dst_bin, warehouse, pmr FROM warehouse_tasks WHERE run_id = ? ORDER BY rowid"),
            "equipment": q("SELECT t, equipment_id, state, node, task FROM equipment_events WHERE run_id = ? ORDER BY rowid"),
            "telemetry": q("SELECT t, robot_id, x, y, yaw, battery, state, node FROM telemetry WHERE run_id = ? ORDER BY rowid"),
            "erp": {
                "materialDocs": q("SELECT t, doc, mvt, text, conn FROM erp_material_docs WHERE run_id = ? ORDER BY t, doc"),
                "stock": q("SELECT t, conn, material, batch, qty, uom, sloc, stock_type FROM erp_stock WHERE run_id = ? ORDER BY rowid"),
                "status": q("SELECT t, conn, object_type, object_id, status FROM erp_status WHERE run_id = ? ORDER BY rowid"),
            },
            "warehouse": whdb.run_record(self.query, run_id),
            **self.motion_record(run_id),
        }

    def motion_record(self, run_id):
        """Robot motion, sensors, grasps, people and the batch record of one run (JSON fields parsed)."""
        q = lambda sql: self.query(sql, (run_id,))
        arms = q("SELECT t, robot_id, arm, q, tcp_x, tcp_y, tcp_z, moving FROM arm_telemetry WHERE run_id = ? ORDER BY rowid")
        for a in arms:
            a["q"] = json.loads(a["q"])
        mes = q("SELECT t, object_type, object_id, status, data FROM mes_record WHERE run_id = ? ORDER BY rowid")
        for m in mes:
            m["data"] = json.loads(m["data"]) if m["data"] else None
        return {
            "travel": q("SELECT robot_id, samples, distance_m, t0, t1, battery_start, battery_end, energy_wh "
                        "FROM v_robot_travel WHERE run_id = ? ORDER BY robot_id"),
            "arms": arms,
            "sensors": q("SELECT t, device, sensor, value, uom FROM sensor_readings WHERE run_id = ? ORDER BY rowid"),
            "grasps": q("SELECT t, robot_id, item, hu, lot, place, attempt, ok, grip_n, gap_mm, kg, expect_kg "
                        "FROM grasp_checks WHERE run_id = ? ORDER BY rowid"),
            "people": q("SELECT t, person, x, y, yaw, walking, carrying FROM people_telemetry WHERE run_id = ? ORDER BY rowid"),
            "mes": mes,
        }

    def lot_trace(self, batch):
        """Every record about one batch across all runs: warehouse task, stock moves, ERP documents, custody."""
        return {
            "batch": batch,
            "warehouseTasks": self.query("SELECT run_id, t, wt, product, qty, uom, src_bin, dst_bin FROM warehouse_tasks WHERE batch = ? ORDER BY run_id, t", (batch,)),
            "stock": self.query("SELECT run_id, t, conn, sloc, stock_type, qty, uom FROM erp_stock WHERE batch = ? ORDER BY run_id, rowid", (batch,)),
            "status": self.query("SELECT run_id, t, conn, status FROM erp_status WHERE object_type = 'Batch' AND object_id = ? ORDER BY run_id, rowid", (batch,)),
            "custody": self.query("SELECT run_id, t, checkpoint, biz_step, disposition, read_point, signed_by FROM custody_events "
                                  "WHERE event LIKE ? ORDER BY run_id, seq", (f"%{batch}%",)),
            "movements": self.query("SELECT run_id, seq, t, kind, qty, uom, from_loc, from_status, to_loc, to_status, unit, task, "
                                    "transport, conn, user, reason FROM v_wh_lot_trail WHERE lot = ?", (batch,)),
            "checks": self.query("SELECT run_id, t, gate, rule, subject, result, detail FROM wh_rule_checks WHERE lot = ? "
                                 "ORDER BY run_id, rowid", (batch,)),
        }

    # ------------------------------------------------------------ administration (Admin page)
    def run_tables(self):
        """Every table that holds records of a run (it has a run_id column), the warehouse tables included."""
        names = [r[0] for r in self.db.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
        return [n for n in names if n not in NOT_RUN_DATA and n != "wh_purge"
                and any(c[1] == "run_id" for c in self.db.execute(f"PRAGMA table_info({n})"))]

    def site_date(self):
        return iso(self.sc.t if self.sc else 0)[:10]

    def admin(self):
        """Users, rights and training as the scenario checks them, the stored runs, refusals and the admin log."""
        acc = getattr(self.sc, "access", None) or Access.from_db(self.db)
        counts = {}
        for t in self.run_tables():
            for rid, n in self.db.execute(f"SELECT run_id, count(*) FROM {t} GROUP BY run_id"):
                counts[rid] = counts.get(rid, 0) + n
        runs = self.query("SELECT id, started_at, ended_at, mode, outcome, round(sim_duration, 1) AS sim_s, injected, "
                          "message_count FROM runs ORDER BY id DESC")
        for r in runs:
            r["records"] = counts.get(r["id"], 0)
            r["recording"] = r["id"] == self.run_id and not self.closed
        size = sum(os.path.getsize(p) for p in (self.path, self.path + "-wal") if self.path != ":memory:" and os.path.exists(p))
        refused = self.query("SELECT a.run_id, a.t, a.wall_time, a.checkpoint, a.user, a.detail FROM actions a "
                             "WHERE a.cmd = 'refused' ORDER BY a.id DESC LIMIT 50")
        for r in refused:
            d = json.loads(r.pop("detail") or "{}")
            r["cmd"], r["reason"] = d.get("command"), d.get("reason")
        log = self.query("SELECT id, wall_time, action, run_ref, user, detail FROM admin_log ORDER BY id DESC LIMIT 50")
        for r in log:
            r["detail"] = json.loads(r["detail"]) if r["detail"] else None
        return {**acc.snapshot(self.site_date()), "runs": runs, "refused": refused, "log": log,
                "db": {"path": os.path.relpath(self.path, HERE) if self.path != ":memory:" else self.path, "bytes": size,
                       "schemaVersion": SCHEMA_VERSION, "runTables": len(self.run_tables())}}

    def export_run(self, run_id):
        """Every stored row of one run, table by table, as it is in the database (payloads stay JSON text)."""
        run = self.query("SELECT * FROM runs WHERE id = ?", (run_id,))
        if not run:
            return None
        self.commit()
        return {"run": run[0], "schemaVersion": SCHEMA_VERSION, "exportedAt": _now(),
                "tables": {t: self.query(f"SELECT * FROM {t} WHERE run_id = ? ORDER BY rowid", (run_id,)) for t in self.run_tables()}}

    def delete_run(self, run_id, user):
        """Delete one run and all its records, after an access check; the deletion is logged in admin_log.
        Returns (None, {table: rows}) or (error, None)."""
        acc = getattr(self.sc, "access", None) or Access.from_db(self.db)
        err = acc.check_admin(user)
        if err:
            return err, None
        if not isinstance(run_id, int):
            return "run id must be a number", None
        run = self.query("SELECT id, started_at, outcome, mode FROM runs WHERE id = ?", (run_id,))
        if not run:
            return f"no run {run_id}", None
        if run_id == self.run_id and not self.closed:
            return f"run {run_id} is recording now, so reset or finish it first", None
        self.commit()       # the live run's pending writes are not part of this transaction
        try:
            counts = whdb.purge_run(self.db, run_id)
            for t in self.run_tables():
                if not t.startswith("wh_"):
                    counts[t] = self.db.execute(f"DELETE FROM {t} WHERE run_id = ?", (run_id,)).rowcount
            self.db.execute("DELETE FROM runs WHERE id = ?", (run_id,))
            counts = {t: n for t, n in counts.items() if n}
            self.db.execute("INSERT INTO admin_log (wall_time, action, run_ref, user, detail) VALUES (?,?,?,?,?)",
                            (_now(), "delete_run", run_id, user,
                             _j({"run": run[0], "rows": sum(counts.values()), "tables": counts})))
            if run_id == self.run_id:
                self.run_id = None
            self.commit()
        except Exception as e:
            self.db.rollback()
            return f"run {run_id} was not deleted ({e})", None
        return None, counts

    def change_access(self, by, action, user, course=None):
        """One access change by the super admin (access.Access.change): written to users or training, logged in
        admin_log, and checked from the next signature on. Returns (None, record) or (error, None)."""
        acc = getattr(self.sc, "access", None) or Access.from_db(self.db)
        err, rec = acc.change(by, action, user, course, on=self.site_date())
        if err:
            return err, None
        self.commit()       # the live run's pending writes are not part of this change
        self._write_change(action, rec)
        self.db.execute("INSERT INTO admin_log (wall_time, action, run_ref, user, detail) VALUES (?,?,?,?,?)",
                        (_now(), action, None, by, _j(rec)))
        self.commit()
        return None, rec

    def _write_change(self, action, rec):
        if action == "train":
            self.db.execute("INSERT OR IGNORE INTO training VALUES (?,?,?,?)",
                            (rec["user"], rec["course"], rec.get("completed"), rec["validUntil"]))
        else:
            self.db.execute("UPDATE users SET active = ? WHERE id = ?", (int(bool(rec.get("active"))), rec["user"]))
