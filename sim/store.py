"""Site history store: every run of the simulation, recorded live in SQLite (sim/data/site.db).

What is kept, per run:
  messages           every connection that fired (id, from, to, kind, standard, topic, summary, full payload)
  custody_events     EPCIS 2.0 events with who signed, where and which checkpoint
  actions            what people did (release, sign, accept, reject, approve, inject, resolve), and auto-signs
  phases, checkpoints, exceptions        the run's progress
  transport_orders   status history of every transport order (who carried what, from where to where)
  warehouse_tasks    EWM warehouse tasks (product, batch, quantity, source and destination bin)
  equipment_events   state changes of the YuMi MoMa, Sterimove, Kardex, HPLC, airlock doors and cycle
  telemetry          robot position, heading, battery and state, sampled every second of sim time
  erp_material_docs  material documents with movement type (313, 315, 261, 314, 344)
  erp_stock          stock ledger: every change of storage location or stock type per batch
  erp_status         status history of the process order, PMR, inspection lots and batches

The store only observes: it never changes the run. Writes are batched and committed about twice a
second (WAL mode), so other programs can read the database while the server runs.

    store = Store("data/site.db"); store.attach(scenario)
"""
from __future__ import annotations

import datetime as _dt
import json
import os
import sqlite3
import time

from layers import iso

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DB = os.path.join(HERE, "data", "site.db")
SCHEMA_VERSION = 1
TELEMETRY_PERIOD = 1.0      # seconds of sim time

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
"""


def _now():
    return _dt.datetime.now().astimezone().isoformat(timespec="seconds")


def _j(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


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
        self.db.executescript(SCHEMA)
        self.db.execute("INSERT OR REPLACE INTO meta VALUES ('schema_version', ?)", (str(SCHEMA_VERSION),))
        self.db.commit()
        self.sc = None
        self.run_id = None
        self.closed = False
        self._last_commit = time.perf_counter()
        self._clear_seen()

    # ------------------------------------------------------------ wiring
    def attach(self, sc):
        """Observe a Scenario: bus messages, commands, phases and the state diffs after every step."""
        self.sc = sc
        sc.store = self
        sc.bus.sinks.append(self._on_bus)
        return self

    def _clear_seen(self):
        self.seen = {"checkpoints": {}, "orders": {}, "exceptions": {}, "equipment": {}, "erp": {}, "docs": set(),
                     "stock": {}}
        self.next_telemetry = 0.0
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
        self.closed = False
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
            n = self.db.execute("SELECT count(*) FROM messages WHERE run_id = ?", (self.run_id,)).fetchone()[0]
            self.db.execute(
                "UPDATE runs SET ended_at = ?, outcome = ?, sim_duration = ?, injected = ?, message_count = ?, mode = ? WHERE id = ?",
                (_now(), sc.outcome or outcome, round(sc.t, 2), ",".join(sorted(sc.injected)) or None, n,
                 "auto" if sc.auto else self._mode(), self.run_id))
            self.closed = True
        if outcome == "aborted" or sc.phase == "idle":
            self.run_id = None
        self.commit()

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
        if force or t >= self.next_telemetry:
            self.next_telemetry = t + TELEMETRY_PERIOD
            for r in robots:
                if "x" in r:
                    ex("INSERT INTO telemetry VALUES (?,?,?,?,?,?,?,?,?)",
                       (rid, t, r["id"], r["x"], r["y"], r["yaw"], r["battery"], r["state"], r["node"]))
        self._observe_erp(t)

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
        }
