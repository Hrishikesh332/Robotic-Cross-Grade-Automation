"""The history store keeps robot motion, every sensor, each grasp, people and the batch record (headless).

    .venv/bin/python test_motion_store.py

Also checks that a schema-3 database is upgraded in place to the current version without touching its rows,
so a server still running the older code can keep writing to it.
"""
from __future__ import annotations

import json
import os
import sqlite3
import tempfile

from runs import run
from scenario import Scenario
import store as store_mod
from store import Store


def check(cond, what):
    if not cond:
        raise AssertionError(what)


def test_motion_record():
    path = os.path.join(tempfile.mkdtemp(), "site.db")
    sc = Scenario()
    st = Store(path, source="test").attach(sc)
    run("normal", sc=sc)
    rid = st.run_id
    sc.reset()
    check(not st.broken, f"every part recorded, broken {st.broken}")
    db = st.db
    q = lambda sql: db.execute(sql, (rid,)).fetchall()

    # robots: pose sampled densely while they drive, and a distance that matches the floor plan
    travel = {r[0]: r[1:] for r in q("SELECT robot_id, samples, distance_m, battery_start, battery_end, energy_wh "
                                     "FROM v_robot_travel WHERE run_id = ?")}
    check(set(travel) == {"YUMI-MOMA-1", "STERIMOVE-1", "LD90-1"}, f"three robots travelled {travel}")
    for rid_, (n, dist, b0, b1, wh) in travel.items():
        check(dist > 5 and n > 50 and wh and wh > 1, f"{rid_} track {n} samples, {dist} m, {wh} Wh")
    # while a robot is actually moving (it covered ground since the last sample), samples are 0.2 s apart
    gaps = q("SELECT max(t - pt), count(*) FROM (SELECT t, x, y, lag(t) OVER w AS pt, lag(x) OVER w AS px, lag(y) OVER w AS py "
             "FROM telemetry WHERE run_id = ? WINDOW w AS (PARTITION BY robot_id ORDER BY t, rowid)) "
             "WHERE pt IS NOT NULL AND (x - px) * (x - px) + (y - py) * (y - py) > 0.05 * 0.05")[0]
    check(gaps[1] > 100 and gaps[0] <= 0.21, f"a moving robot is sampled every 0.2 s, largest gap {gaps[0]} over {gaps[1]} steps")

    # the YuMi arm: joint angles while it moves, and the tool point
    arms = q("SELECT arm, q, tcp_z, moving FROM arm_telemetry WHERE run_id = ? AND arm = 'l'")
    check(len(arms) > 50 and sum(a[3] for a in arms) > 30, f"left arm motion {len(arms)} samples")
    check(all(len(json.loads(a[1])) == 7 for a in arms), "seven joint angles per sample")

    # sensors: gripper, wrist force, distance sensors, robot power, machine axes
    sensors = {(d, s): (n, lo, hi) for d, s, n, lo, hi in
               q("SELECT device, sensor, count(*), min(value), max(value) FROM sensor_readings WHERE run_id = ? GROUP BY 1, 2")}
    for key in [("YUMI-MOMA-1", "grip_force_l"), ("YUMI-MOMA-1", "jaw_gap_l"), ("YUMI-MOMA-1", "wrist_force_z_l"),
                ("LD90-1", "ld_rear_eye"), ("HATCH", "hatch_eye"), ("KARDEX-1", "lift_z"), ("KARDEX-1", "tray"),
                ("AL-OUT", "door_pos"), ("AL-IN", "door_pos"), ("MAL-2", "carriage"), ("CONV-LD90", "roller_speed"),
                ("STERIMOVE-1", "power"), ("YUMI-MOMA-1", "energy")]:
        check(key in sensors and sensors[key][0] >= 2, f"sensor {key} recorded {sensors.get(key)}")
    check(sensors[("YUMI-MOMA-1", "grip_force_l")][2] > 5, "grip force seen while holding")
    check(sensors[("AL-OUT", "door_pos")][2] > 1.0, "airlock door seen open")
    check(sensors[("HATCH", "hatch_eye")][1] < 0.05, "hatch distance sensor saw the tote arrive")

    # every grasp, with handling unit, lot and the weight check
    grasps = q("SELECT item, hu, lot, place, ok, kg, expect_kg FROM grasp_checks WHERE run_id = ? ORDER BY t")
    check(len(grasps) == len(sc.world.picks) or len(grasps) >= 4, f"grasps {grasps}")
    check({g[1] for g in grasps} == {"HU-24117-01", "HU-24117-02"} and all(g[2] for g in grasps), f"grasp HUs and lots {grasps}")
    check(all(g[4] == 1 and abs(g[5] - g[6]) <= 0.05 * g[6] for g in grasps), f"each grasp passed its weight check {grasps}")

    # people walk and carry
    people = q("SELECT person, sum(walking), sum(carrying) FROM people_telemetry WHERE run_id = ? GROUP BY person")
    check(any(w > 0 for _, w, _ in people) and any(c > 0 for _, _, c in people), f"people {people}")

    # the batch record: procedure complete, phases with performer and verifier, review signed
    now = {(o, i): (s, d) for o, i, s, d in q("SELECT object_type, object_id, status, data FROM v_mes_now WHERE run_id = ?")}
    check(now[("Procedure", "24-117")][0] == "complete", f"procedure {now.get(('Procedure', '24-117'))}")
    check(now[("Review", "BR")][0] == "signed", f"review {now.get(('Review', 'BR'))}")
    phases = [json.loads(d) for (o, _), (s, d) in now.items() if o == "Phase" and s == "done"]
    check(len(phases) > 20 and any(p.get("by") and p.get("vb") for p in phases), f"{len(phases)} phases done with signatures")
    check(sum(1 for o, _ in now if o == "FillCheck") > 5, "fill-weight checks kept")
    hist = q("SELECT status FROM mes_record WHERE run_id = ? AND object_type = 'Procedure' ORDER BY rowid")
    check([h[0] for h in hist][:2] == ["idle", "running"] and hist[-1][0] == "complete", f"procedure history {hist}")

    # all of it comes back in the run record and the export
    rec = st.run_record(rid)
    for k in ("travel", "arms", "sensors", "grasps", "people", "mes"):
        check(rec[k], f"run_record has {k}")
    check(isinstance(rec["arms"][0]["q"], list) and isinstance(rec["mes"][0]["data"], dict), "JSON fields parsed")
    tables = st.export_run(rid)["tables"]
    check({"arm_telemetry", "sensor_readings", "grasp_checks", "people_telemetry", "mes_record"} <= set(tables), "export has the new tables")
    st.close()
    return {k: len(rec[k]) for k in ("telemetry", "arms", "sensors", "grasps", "people", "mes")}


def test_upgrade_keeps_old_writer_working():
    """A schema-3 database (telemetry with its 9 columns) opened by this code: new tables only, rows kept, and the
    INSERT the older server uses still fits."""
    path = os.path.join(tempfile.mkdtemp(), "old.db")
    db = sqlite3.connect(path)
    db.executescript("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT); INSERT INTO meta VALUES ('schema_version', '3');"
                     "CREATE TABLE runs (id INTEGER PRIMARY KEY AUTOINCREMENT, scenario TEXT NOT NULL, source TEXT NOT NULL, "
                     "mode TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT, site_start TEXT, outcome TEXT, sim_duration REAL, "
                     "injected TEXT, message_count INTEGER DEFAULT 0, note TEXT);"
                     "CREATE TABLE telemetry (run_id INTEGER NOT NULL REFERENCES runs(id), t REAL NOT NULL, robot_id TEXT NOT NULL, "
                     "x REAL, y REAL, yaw REAL, battery INTEGER, state TEXT, node TEXT);"
                     "INSERT INTO runs (scenario, source, mode, started_at) VALUES ('w', 'server', 'auto', 'then');"
                     "INSERT INTO telemetry VALUES (1, 0, 'LD90-1', 1, 2, 0, 77, 'IDLE', 'N1');")
    db.commit()
    st = Store(path, source="reader")
    v = st.query("SELECT value FROM meta WHERE key = 'schema_version'")[0]["value"]
    check(v == str(store_mod.SCHEMA_VERSION), f"upgraded to {v}")
    check(st.query("SELECT count(*) AS n FROM telemetry")[0]["n"] == 1, "old rows kept")
    db.execute("INSERT INTO telemetry VALUES (1, 1, 'LD90-1', 1, 2, 0, 77, 'IDLE', 'N1')")    # the older server's insert
    db.commit()
    check(st.query("SELECT samples FROM v_robot_travel WHERE run_id = 1")[0]["samples"] == 2, "travel view over old rows")
    st.close()
    db.close()


def test_interrupted_runs():
    """A server killed mid-run leaves the run open; the next server to start closes it as interrupted. A run owned by
    a live process is left alone, and a reader (history.py) never changes anything."""
    import subprocess
    import sys
    path = os.path.join(tempfile.mkdtemp(), "crash.db")
    sc = Scenario()
    st = Store(path, source="server").attach(sc)
    sc.auto = True
    sc.command({"cmd": "start"})
    while sc.t < 40:
        sc.step(0.1)
    rid = st.run_id
    msgs = st.db.execute("SELECT count(*) FROM messages WHERE run_id = ?", (rid,)).fetchone()[0]
    st.commit()
    st.db.close()                       # the process dies here: no end_run, no reset
    dead = subprocess.Popen([sys.executable, "-c", "pass"])
    dead.wait()
    live = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
    try:
        db = sqlite3.connect(path)
        owner = db.execute("SELECT pid, source FROM run_owner WHERE run_id = ?", (rid,)).fetchone()
        check(owner == (os.getpid(), "server"), f"the run records its owner {owner}")
        # a second open run, still being recorded by a live process
        db.execute("INSERT INTO runs (scenario, source, mode, started_at) VALUES ('w', 'server', 'auto', 'now')")
        live_rid = db.execute("SELECT max(id) FROM runs").fetchone()[0]
        db.execute("INSERT INTO run_owner VALUES (?, ?, ?, 'server')", (live_rid, live.pid, __import__("socket").gethostname()))
        db.execute("UPDATE run_owner SET pid = ? WHERE run_id = ?", (dead.pid, rid))
        db.commit()
        Store(path, source="reader").close()
        check(db.execute("SELECT outcome FROM runs WHERE id = ?", (rid,)).fetchone()[0] is None, "a reader closes nothing")
        st2 = Store(path, source="server")
        check(st2.interrupted == [rid], f"the next server closes run {rid} only, closed {st2.interrupted}")
        out, ended, sim, n, note = db.execute("SELECT outcome, ended_at, sim_duration, message_count, note FROM runs WHERE id = ?",
                                              (rid,)).fetchone()
        check(out == "interrupted" and ended and sim and sim >= 39 and n == msgs and "Interrupted" in note,
              f"interrupted run closed with what was recorded {out, ended, sim, n, msgs}")
        check(db.execute("SELECT outcome FROM runs WHERE id = ?", (live_rid,)).fetchone()[0] is None, "a live run is left open")
        st2.close()
    finally:
        live.kill()
    db.close()


def test_weight_fail_recorded():
    """Exception D (HU-24117-02 dispensed short): the grasp holds, but the weight on the wrist force sensor is off
    EWM's gross weight, and grasp_checks says so."""
    import runs
    if "D" not in runs.DEFAULT_AT:
        return None
    sc = Scenario()
    st = Store(os.path.join(tempfile.mkdtemp(), "d.db"), source="test").attach(sc)
    run("D", sc=sc)
    rid = st.run_id
    sc.reset()
    rows = st.db.execute("SELECT hu, ok, kg, expect_kg FROM grasp_checks WHERE run_id = ? ORDER BY t", (rid,)).fetchall()
    bad = [r for r in rows if r[0] == "HU-24117-02"]
    check(bad and bad[0][1] == 0 and bad[0][2] < 0.9 * bad[0][3], f"D: short handling unit fails its weight check {rows}")
    check(all(r[1] == 1 for r in rows if r[0] == "HU-24117-01"), f"D: the other unit passes {rows}")
    st.close()
    return bad[0]


if __name__ == "__main__":
    d = test_weight_fail_recorded()
    if d:
        print(f"exception D: {d[0]} weighed {d[2]} kg against {d[3]} kg, stored as failed  PASS")
    test_interrupted_runs()
    print("interrupted run closed by the next server, live run and reader left alone  PASS")
    counts = test_motion_record()
    print("normal run:", ", ".join(f"{k} {n}" for k, n in counts.items()), " PASS")
    test_upgrade_keeps_old_writer_working()
    print("schema 3 database upgraded in place, older writer still fits  PASS")
    print("all passed")
