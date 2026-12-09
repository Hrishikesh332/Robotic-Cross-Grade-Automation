"""The warehouse module (sim/wh) keeps a correct, complete and tamper-evident record.

    .venv/bin/python test_warehouse.py

Part 1 runs the domain alone (no physics, fast): opening balance, rule gates, ledger, reversal,
tamper detection. Part 2 runs the four scenarios through the simulation into a temporary database
and checks the stored record: replayed ledger equals closing stock, hash chain verifies from the
database alone, tables are append-only, and each run ends with the right stock, tasks and orders.
"""
from __future__ import annotations

import os
import sqlite3
import tempfile

from sitedata import DATA
from wh import Warehouse
from wh.db import PURGE_ORDER, install, purge_run, verify_run
from wh.master import LOCATIONS


def check(cond, what):
    if not cond:
        raise AssertionError(what)


def test_domain():
    T = [0.0]
    w = Warehouse(lambda: T[0], {"TO-1": {"requested_by": "WMS", "unit": "CART-W-07", "from_loc": "KDX", "to_loc": "AL-OUT"}})
    # master data: every location resolves to a zone and a storage condition, SGLNs are unique
    stock_locs = [l for l in LOCATIONS.values() if l.type == "bin"]
    check(all(l.zone and l.condition for l in stock_locs), "every bin has a zone and a storage condition")
    check(len({l.sgln for l in LOCATIONS.values()}) == len(LOCATIONS), "SGLNs are unique")
    check({l["location"] for l in DATA["lots"]} <= set(LOCATIONS), "every lot sits at a known location")
    # opening balance equals the site data, lot by lot, including stock inside handling units
    for l in DATA["lots"]:
        check(abs(w.ledger.lot_qty(l["lot"]) - (l["qty"] or 0)) < 1e-9, f"opening {l['lot']}")
    check(w.ledger.units["HU-24117-02"].epc.startswith("urn:epc:id:sscc:4012345.") and len(w.ledger.units["HU-24117-02"].epc.split(".")[-1]) == 10,
          "KC-40 units carry a valid SSCC")
    check(w.ledger.units["CART-W-07"].epc == "urn:epc:id:grai:4012345.00007.CART-W-07", "carts carry a valid GRAI")
    # storage audit of the opening stock: the -20 °C octreotide lots, quarantine included, are in the freezer
    storage_rule = __import__("wh.rules", fromlist=["storage"]).storage
    audit = {l["lot"]: storage_rule("audit", l["lot"], l["lot"], l["location"]).result
             for l in DATA["lots"] if LOCATIONS[l["location"]].type == "bin"}
    check(all(audit[x] == "pass" for x in ("L2402-11", "L2410-05", "L2409-03")) and not any(r == "fail" for r in audit.values()),
          f"storage audit {audit}")
    # bulk API may not sit in the Kardex, but a dispensed, sealed KC-40 may, for its dispensed hold time
    check(storage_rule("audit", "x", "L2410-05", "KDX-T14-A").result == "fail"
          and storage_rule("audit", "x", "L2410-05", "KDX-T14-A", dispensed=True).result == "pass",
          "frozen API: Kardex only as a dispensed container")
    # a lot on hold cannot be kit-picked: the task is created BLOCKED, with the reason
    w.ledger.set_status("L2402-11", "blocked", reason="test hold")
    t = w.create_kit_tasks("2 of 3", ["WT-1", "WT-2"], "YUMI-MOMA-1", "CART-W-07")
    check([x.status for x in t] == ["CREATED", "BLOCKED"], f"blocked lot gives a blocked task {[x.status for x in t]}")
    # reversal: the hold is undone by new movements that point to the old ones; nothing is deleted
    holds = [m for m in w.ledger.movements if m.kind == "STATUS"]
    for m in holds:
        w.ledger.reverse(m.id, reason="hold entered in error")
    check(w.ledger.balance() == w.ledger.opening, "reversal restores the opening balance")
    check(all(m.reverses for m in w.ledger.movements if m.kind == "REVERSAL"), "reversals point to what they undo")
    # tamper evidence: changing any past movement breaks the chain at that movement
    check(w.ledger.verify() == (True, None), "chain verifies")
    w.ledger.movements[0].qty = 0.01
    check(w.ledger.verify() == (False, w.ledger.movements[0].id), "an edited movement is detected")
    # a movement can never take more than is there
    try:
        w.ledger.stage("L2410-05", 99, "KDX-T15", "HU-24117-01")
        raise AssertionError("over-pick allowed")
    except ValueError:
        pass
    print("domain: opening balance, gates, reversal, tamper detection  PASS")


def test_runs():
    from runs import run
    from scenario import Scenario
    from store import Store

    path = os.path.join(tempfile.mkdtemp(), "site.db")
    sc = Scenario()
    store = Store(path, source="test").attach(sc)
    ids = {}
    for kind in ("normal", "A", "reject"):
        run(kind, sc=sc)
        ids[kind] = store.run_id
        sc.reset()
    store.close()
    db = sqlite3.connect(path)
    q = lambda sql, a=(): db.execute(sql, a).fetchall()

    for kind, rid in ids.items():
        check(q("SELECT verified FROM wh_ledger_heads WHERE run_id = ?", (rid,)) == [(1,)], f"{kind}: ledger verified at close")
        check(verify_run(db, rid) == (True, None), f"{kind}: hash chain verifies from the database alone")
        check(q("SELECT * FROM v_wh_reconcile WHERE run_id = ?", (rid,)) == [], f"{kind}: replayed ledger equals closing stock")
        n = q("SELECT count(*) FROM wh_movements WHERE run_id = ?", (rid,))[0][0]
        checks = dict(q("SELECT result, count(*) FROM wh_rule_checks WHERE run_id = ? GROUP BY result", (rid,)))
        check(checks.get("pass", 0) > 5, f"{kind}: rule gates recorded {checks}")
        tasks = dict(q("SELECT task, status FROM v_wh_task_now WHERE run_id = ?", (rid,)))
        check(tasks.get("WT-7790") == "CONFIRMED", f"{kind}: LD-90 replenishment confirmed {tasks}")
        hist = [r[0] for r in q("SELECT status FROM wh_task_events WHERE run_id = ? AND task = 'WT-7790' ORDER BY rowid", (rid,))]
        check(hist == ["CREATED", "RELEASED", "IN_PROGRESS", "CONFIRMED"], f"{kind}: WT-7790 lifecycle {hist}")
        tote = q("SELECT location FROM wh_closing WHERE run_id = ? AND unit = 'TOTE-0412'", (rid,))
        check(tote == [("WH-SAMP",)], f"{kind}: TOTE-0412 ends at WH-SAMP {tote}")
        to = q("SELECT requested_by, unit, from_loc, to_loc FROM wh_transport_events WHERE run_id = ? AND transport = 'TO-004181' LIMIT 1", (rid,))
        check(to == [("WMS", "CART-W-07", "KDX", "AL-OUT")], f"{kind}: transport-order contract stored {to}")
        closing = {(l, loc, u, s): qty for l, loc, u, s, qty in
                   q("SELECT lot, location, unit, status, qty FROM wh_closing WHERE run_id = ?", (rid,))}
        kit = {k: v for k, v in closing.items() if k[2] in ("HU-24117-01", "HU-24117-02")}
        seal = q("SELECT state, broken_by FROM wh_seals WHERE run_id = ? AND seal_no = 'T-77104'", (rid,))

        if kind == "normal":
            check(kit == {}, f"normal: kit consumed, nothing left on the books {kit}")
            kinds = [r[0] for r in q("SELECT kind FROM wh_movements WHERE run_id = ? AND lot = 'L2402-11' ORDER BY seq", (rid,))]
            check(kinds == ["LOAD", "STATUS", "UNLOAD", "LOAD", "UNIT_MOVE", "UNIT_MOVE", "STATUS", "CONSUME"],
                  f"normal: L2402-11 trail {kinds}")
            check(seal and all(s == ("broken", "line-op-022") for s in seal), f"normal: seal broken at 1c by the receiver {seal}")
            orders = dict(q("SELECT transport, status FROM wh_transport_events WHERE run_id = ? ORDER BY rowid", (rid,)))
            check(set(orders.values()) == {"CLOSED"} and len(orders) == 6, f"normal: all six orders closed {orders}")
        if kind == "A":
            check(closing.get(("L2402-11", "Q1", "HU-24117-02", "blocked")) == 0.059, f"A: held lot blocked at Q1 {kit}")
            check(not any(k[0] == "L2402-11" and k[2] is None for k in closing), "A: nothing of the lot left loose: its last 59 g is in HU-24117-02")
            ret = q("SELECT lot, src, dst, status FROM v_wh_task_now WHERE run_id = ? AND process = 'RETURN'", (rid,))
            check(ret == [("L2410-05", "Q1", "KDX-T14-A", "CREATED")], f"A: released line gets a return task {ret}")
            div = q("SELECT diverted_to FROM wh_transport_events WHERE run_id = ? AND transport = 'TO-004181' AND status = 'DIVERTED'", (rid,))
            check(div == [("Q1",)], f"A: TO-004181 diverted to Q1 {div}")
        if kind == "reject":
            check(set(kit) == {("L2410-05", "PSA-L2", "HU-24117-01", "blocked"), ("L2402-11", "PSA-L2", "HU-24117-02", "blocked")},
                  f"reject: kit blocked where it stands {kit}")
            check(seal and all(s == ("reported_broken", "line-op-022") for s in seal), f"reject: seal reported broken {seal}")
            ret = q("SELECT dst FROM v_wh_task_now WHERE run_id = ? AND process = 'RETURN'", (rid,))
            check(ret == [("WH-Q",), ("WH-Q",)], f"reject: return tasks to quarantine {ret}")
        print(f"{kind:7} run {rid}: {n} movements, checks {checks}, ledger verified and reconciled  PASS")

    # ETA: the first run has no history; later runs get a live ETA from the recorded transits of the same leg
    eta = lambda rid, o: q("SELECT eta_basis, eta_n, eta_t, late, final_eta FROM wh_transport_events WHERE run_id = ? "
                           "AND transport = ? AND status IN ('DELIVERED', 'DIVERTED')", (rid, o))
    check(eta(ids["normal"], "TO-004181") == [("no history", 0, None, None, None)], f"normal: no ETA without history {eta(ids['normal'], 'TO-004181')}")
    b, n, t, late, final = eta(ids["A"], "TO-004181")[0]
    check((b, n, late) == ("recorded", 1, None) and t, f"A: diverted order had a recorded ETA, no lateness {b, n, late}")
    b, n, t, late, final = eta(ids["reject"], "TO-004182")[0]
    check((b, n) == ("recorded", 1) and late in (0, 1), f"reject: Sterimove leg ETA from one recorded run, judged {b, n, late}")
    # with one recorded run, p90 is that run: ETA = release + the normal run's transit, and late means slower than it
    was = dict(q("SELECT transport, transit_s FROM v_wh_transit WHERE run_id = ?", (ids["normal"],)))
    tr = q("SELECT transport, released_t, eta_t, transit_s, late FROM v_wh_transit WHERE run_id = ?", (ids["reject"],))
    check(tr and all(abs(e - r - was[o]) < 0.05 for o, r, e, _, _ in tr), f"reject: ETA = release + recorded transit {tr} {was}")
    check(all(bool(lt) == (ts - was[o] > max(0.5, 0.02 * was[o])) for o, _, _, ts, lt in tr),
          f"reject: late exactly when slower than the record beyond the tolerance {tr}")
    plan = q("SELECT DISTINCT dispatch_by, plan_p90_min FROM wh_transport_events WHERE transport = 'TO-004181'")
    check(plan == [("2026-12-08T13:19:00+01:00", 27.0)], f"TO-004181 release-by 14:00 - 27 - 4 - 10 min {plan}")
    print("eta: plan, release-by, recorded ETA, transit view  PASS")

    # the ledger is append-only in the database too
    for sql in ("UPDATE wh_movements SET qty = 1", "DELETE FROM wh_movements"):
        try:
            db.execute(sql)
            raise AssertionError(f"{sql} allowed")
        except sqlite3.DatabaseError as e:
            check("append-only" in str(e), str(e))
    check(q("SELECT count(*) FROM md_locations")[0][0] == len(LOCATIONS), "location master stored")
    print("append-only triggers, location master  PASS")

    # purge_run: a hard delete of one run, only inside the caller's transaction
    rid = ids["reject"]
    before = q("SELECT count(*) FROM wh_movements WHERE run_id = ?", (rid,))[0][0]
    counts = purge_run(db, rid)
    db.rollback()
    check(counts["wh_movements"] == before > 0, f"purge counts movements {counts}")
    check(q("SELECT count(*) FROM wh_movements WHERE run_id = ?", (rid,))[0][0] == before, "rollback restores the purged run")
    counts = purge_run(db, rid)
    db.commit()
    left = {t: q(f"SELECT count(*) FROM {t} WHERE run_id = ?", (rid,))[0][0] for t in PURGE_ORDER}
    check(not any(left.values()), f"purged run has no warehouse rows {left}")
    check(q("SELECT count(*) FROM wh_purge") == [(0,)], "purge marker removed")
    for kind in ("normal", "A"):
        check(verify_run(db, ids[kind]) == (True, None), f"{kind}: other runs untouched by the purge")
    try:
        db.execute("DELETE FROM wh_movements WHERE run_id = ?", (ids["normal"],))
        raise AssertionError("delete allowed after purge")
    except sqlite3.DatabaseError as e:
        check("append-only" in str(e), str(e))
    # a database made before purge_run gets the guarded trigger on install
    db.execute("DROP TRIGGER wh_movements_append_only_d")
    db.execute("CREATE TRIGGER wh_movements_append_only_d BEFORE DELETE ON wh_movements "
               "BEGIN SELECT RAISE(ABORT, 'wh_movements is append-only: post a reversal instead'); END")
    install(db)
    check(purge_run(db, ids["A"])["wh_movements"] > 0, "install upgrades the old delete trigger")
    db.rollback()
    print("purge_run: one run, transactional, guard restored  PASS")


def test_eta():
    from wh.eta import Eta, LEGS, leg_plan, quantile
    from wh.transport import Transport, TransportOrder
    check(quantile([1, 2, 3, 4, 5], 0.5) == 3 and quantile([10], 0.9) == 10 and abs(quantile([0, 10], 0.9) - 9) < 1e-9, "quantile")
    k = leg_plan("KDX", "AL-OUT")
    check((k["p50"], k["p90"]) == (18.3, 27.0), f"Kardex to airlock plan {k['p50']}/{k['p90']} min")
    # every airlock stage takes at least the recipe's minimum time, and p90 >= p50 everywhere
    mins = {s["step"]: p["min"] for s in DATA["airlockRecipe"]["steps"] for p in s["params"] if p.get("uom") == "min"}
    for leg in LEGS.values():
        for st in leg["stages"]:
            check(st["p90"] >= st["p50"] > 0, f"{st['stage']}: p90 >= p50 > 0")
            check(st["p50"] >= mins.get(st.get("recipeStep"), 0), f"{st['stage']}: below the recipe minimum")
    for o in ("KDX", "AL-OUT", "AL-IN", "L2", "WH-P1", "WH-SAMP", "QC-AL", "CH-W", "CH-D"):
        check(o in LOCATIONS, f"plan location {o} in the master")
    # in the plant (plan_in_clock) an order with no history gets its ETA from the plan
    T = [100.0]
    contracts = {"TO-1": {"requested_by": "WMS", "request": None, "unit": "CART-W-07", "from_loc": "KDX", "to_loc": "AL-OUT",
                          "needed_by": "2026-12-08T14:00:00+01:00", "next_order": "TO-2"},
                 "TO-2": {"requested_by": "WMS", "request": None, "unit": "CART-D-03", "from_loc": "AL-IN", "to_loc": "L2",
                          "needed_by": "2026-12-08T14:00:00+01:00"}}
    tr = Transport(lambda: T[0], lambda *a: None, contracts, Eta(plan_in_clock=True))
    o = tr.upsert("TO-1", "leg", "YUMI-MOMA-1", "PLANNED")
    check(o.dispatch_by == "2026-12-08T13:19:00+01:00", f"release-by {o.dispatch_by}")
    tr.upsert("TO-1", "leg", None, "RELEASED")
    check((o.eta_basis, o.eta_t, o.final_eta_t) == ("plan", 100 + 27 * 60, 100 + 31 * 60), f"plan ETA {o.eta_t} {o.final_eta_t}")
    T[0] = 100 + 27 * 60 + 60
    check(o.view(T[0])["etaStatus"] == "overdue", "overdue while in transit past the ETA")
    tr.upsert("TO-1", "leg", None, "IN_TRANSIT"); tr.upsert("TO-1", "leg", None, "DELIVERED")
    check(o.late is True and o.view(T[0])["etaStatus"] == "late", "late at delivery")
    # in the simulation the plan is never a live ETA, and recorded history wins when there is some
    e = Eta(plan_in_clock=False)
    check(e.at_release(TransportOrder("X", "WMS", None, None, "KDX", "AL-OUT", "leg", None), 0)["eta_basis"] == "no history", "sim: no plan ETA")
    e.history = lambda f, t: [90.0, 100.0, 95.0]
    r = e.at_release(TransportOrder("X", "WMS", None, None, "KDX", "AL-OUT", "leg", None), 10)
    check((r["eta_basis"], r["eta_n"], r["eta_t"]) == ("recorded", 3, 10 + 99.0), f"recorded p90 {r}")
    # a database from before the ETA fields gets the columns on install, nothing else changes
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE runs (id INTEGER PRIMARY KEY)")
    db.execute("CREATE TABLE wh_transport_events (run_id INTEGER, t REAL, transport TEXT, status TEXT, requested_by TEXT, "
               "request TEXT, unit TEXT, from_loc TEXT, to_loc TEXT, diverted_to TEXT, leg TEXT, carrier TEXT, priority TEXT, "
               "needed_by TEXT, max_transit_min REAL, version TEXT, conn TEXT)")
    install(db)
    cols = [r[1] for r in db.execute("PRAGMA table_info(wh_transport_events)")]
    check(cols[-11:] == ["next_order", "plan_p50_min", "plan_p90_min", "dispatch_by", "eta_t", "eta", "eta_basis", "eta_n",
                         "late", "final_eta_t", "final_eta"], f"migration columns {cols}")
    print("eta: plan budget, release-by, plan vs recorded, overdue and late, migration  PASS")


if __name__ == "__main__":
    test_domain()
    test_eta()
    test_runs()
    print("all passed")
