"""The history store records every run completely and correctly (headless, temporary database).

    .venv/bin/python test_store.py
"""
from __future__ import annotations

import json
import os
import sqlite3
import tempfile

from runs import run
from scenario import Scenario
from store import Store

HERE = os.path.dirname(os.path.abspath(__file__))
# a normal run fires every connection of runs.normal once
NORMAL_MSGS = len(json.load(open(os.path.join(HERE, "connections.json")))["runs"]["normal"])


def check(cond, what):
    if not cond:
        raise AssertionError(what)


def one(db, sql, args=()):
    return db.execute(sql, args).fetchone()


def col(db, sql, args=()):
    return [r[0] for r in db.execute(sql, args).fetchall()]


def test_store():
    tmp = tempfile.mkdtemp()
    path = os.path.join(tmp, "site.db")
    sc = Scenario()
    store = Store(path, source="test").attach(sc)
    results = {}
    for kind in ("normal", "A", "B", "reject"):
        r = run(kind, sc=sc)
        results[kind] = (store.run_id, r)
        sc.reset()
    # an aborted run: start, then reset half way
    sc.auto = True
    sc.command({"cmd": "start"})
    while sc.phase not in ("to_airlock",):
        sc.step(0.1)
    sc.reset()
    store.close()

    db = sqlite3.connect(path)
    runs = db.execute("SELECT id, outcome, message_count, injected, mode, ended_at FROM runs ORDER BY id").fetchall()
    check(len(runs) == 5, f"5 runs stored, got {len(runs)}")
    check([r[1] for r in runs] == ["delivered", "diverted", "delivered", "rejected", "aborted"], f"outcomes {[r[1] for r in runs]}")
    check(all(r[5] for r in runs), "every run has ended_at")
    out = []

    for kind, (rid, r) in results.items():
        stored = col(db, "SELECT conn FROM messages WHERE run_id = ? ORDER BY seq", (rid,))
        check(stored == r.fired, f"{kind}: stored messages equal the messages sent ({len(stored)} vs {len(r.fired)})")
        n = one(db, "SELECT message_count FROM runs WHERE id = ?", (rid,))[0]
        check(n == len(r.fired), f"{kind}: message_count {n}")
        payload = json.loads(one(db, "SELECT payload FROM messages WHERE run_id = ? AND conn = 'C04'", (rid,))[0])
        check(payload["warehouseTasks"][0]["WT"] == "WT-7781", f"{kind}: full payload kept")
        wts = col(db, "SELECT wt || ':' || batch FROM warehouse_tasks WHERE run_id = ? ORDER BY rowid", (rid,))
        check(wts == ["WT-7781:L2410-05", "WT-7782:L2402-11", "WT-7790:KC40-2609"], f"{kind}: warehouse tasks {wts}")
        # the warehouse in depth: the LD-90 restock is in the record like everything else
        wt_conn = one(db, "SELECT conn, src_bin, dst_bin, qty FROM warehouse_tasks WHERE run_id = ? AND wt = 'WT-7790'", (rid,))
        check(wt_conn == ("W1", "WH-P1", "WH-SAMP", 50), f"{kind}: WT-7790 row {wt_conn}")
        to = col(db, "SELECT status FROM transport_orders WHERE run_id = ? AND order_id = 'WT-7790' ORDER BY rowid", (rid,))
        check(to[:3] == ["RELEASED", "IN_TRANSIT", "DELIVERED"], f"{kind}: WT-7790 order history {to}")
        ld = col(db, "SELECT state FROM equipment_events WHERE run_id = ? AND equipment_id = 'LD90-1' ORDER BY rowid", (rid,))
        check({"LOADING", "UNLOADING", "CHARGING"} <= set(ld), f"{kind}: LD90-1 states {ld}")
        ld_tele = one(db, "SELECT count(*) FROM telemetry WHERE run_id = ? AND robot_id = 'LD90-1'", (rid,))[0]
        check(ld_tele > 20, f"{kind}: LD90-1 telemetry {ld_tele}")
        wh = one(db, "SELECT biz_step, read_point, event FROM custody_events WHERE run_id = ? AND checkpoint = 'WH'", (rid,))
        check(wh and wh[0] == "stocking" and wh[1].endswith("WHSAMP") and "KC40-2609" in wh[2] and "TOTE-0412" in wh[2],
              f"{kind}: tote EPCIS event {wh}")
        tele = one(db, "SELECT count(*), count(DISTINCT robot_id) FROM telemetry WHERE run_id = ?", (rid,))
        check(tele[0] > 50 and tele[1] == 3, f"{kind}: telemetry {tele}")
        kdx = col(db, "SELECT state FROM equipment_events WHERE run_id = ? AND equipment_id = 'KARDEX-1' ORDER BY rowid", (rid,))
        check("TRAY_PRESENTED" in kdx, f"{kind}: Kardex states {kdx}")
        phases = col(db, "SELECT phase FROM phases WHERE run_id = ? ORDER BY rowid", (rid,))
        check(phases[-1] == "closed", f"{kind}: last phase {phases[-1:]}")
        mvts = col(db, "SELECT mvt FROM erp_material_docs WHERE run_id = ? ORDER BY t, doc", (rid,))
        stock = {b: (s, ty) for b, s, ty in db.execute(
            "SELECT batch, sloc, stock_type FROM v_stock_now WHERE run_id = ?", (rid,)).fetchall()}
        custody = col(db, "SELECT checkpoint || ':' || coalesce(signed_by, '-') FROM custody_events "
                          "WHERE run_id = ? AND checkpoint <> 'WH' ORDER BY seq", (rid,))   # WH: warehouse-internal move, no hand-over
        acts = col(db, "SELECT cmd || ' ' || coalesce(checkpoint, '') FROM actions WHERE run_id = ? ORDER BY id", (rid,))
        order = col(db, "SELECT status FROM erp_status WHERE run_id = ? AND object_type = 'ProcessOrder' ORDER BY rowid", (rid,))
        if kind in ("normal", "B"):
            check(mvts == ["313", "315", "261"], f"{kind}: movements {mvts}")
            check(stock == {"L2410-05": ("24-117", "consumed"), "L2402-11": ("24-117", "consumed")}, f"{kind}: stock {stock}")
            check(order == ["CRTD", "REL", "PCNF"], f"{kind}: order status history {order}")
            check(custody[0] == "1a:wh-op-017", f"{kind}: custody starts with 1a signed by wh-op-017: {custody[:2]}")
            check({c.split(':')[0] for c in custody} >= {"1a", "1b", "1c", "2a", "2b", "3"}, f"{kind}: custody chain {custody}")
            check(acts[0] == "start " and sum(a.startswith("sign") or a.startswith("accept") or a.startswith("approve") for a in acts) >= 5,
                  f"{kind}: actions {acts}")
            ledger = col(db, "SELECT sloc FROM erp_stock WHERE run_id = ? AND batch = 'L2402-11' ORDER BY rowid", (rid,))
            check(ledger == ["1000", "transfer→1100", "1100", "24-117"], f"{kind}: stock ledger {ledger}")
            lot = col(db, "SELECT status FROM erp_status WHERE run_id = ? AND object_id = '030000004711' ORDER BY rowid", (rid,))
            check(lot == ["REL", "RREC", "UD"], f"{kind}: inspection lot history {lot}")
        if kind == "B":
            check("inject " in acts and "resolve " in acts, f"B: inject and resolve recorded {acts}")
            ex = col(db, "SELECT status FROM exceptions WHERE run_id = ? AND exception_id = 'B' ORDER BY rowid", (rid,))
            check(ex[0] == "open" and ex[-1] == "resolved", f"B: exception history {ex}")
            al = col(db, "SELECT state FROM equipment_events WHERE run_id = ? AND equipment_id = 'MAL-2' ORDER BY rowid", (rid,))
            check(any("FAULT" in s.upper() for s in al), f"B: airlock fault recorded {al}")
        if kind == "A":
            check(mvts == ["313", "314", "344"], f"A: movements {mvts}")
            check(stock == {"L2410-05": ("1000", "unrestricted"), "L2402-11": ("1000", "blocked")}, f"A: stock {stock}")
            batch = col(db, "SELECT status FROM erp_status WHERE run_id = ? AND object_id = 'L2402-11' ORDER BY rowid", (rid,))
            check(batch == ["unrestricted", "restricted"], f"A: batch history {batch}")
            check(any(c.startswith("Q1:") for c in custody), f"A: Q1 custody {custody}")
        if kind == "reject":
            check(any(a.startswith("reject 1c") for a in acts), f"reject: action {acts}")
            reason = one(db, "SELECT detail FROM actions WHERE run_id = ? AND cmd = 'reject'", (rid,))[0]
            check("Seal T-77104 broken" in reason, f"reject: reason {reason}")
        out.append(f"{kind:7} run {rid}: {len(stored)} msgs, {len(custody)} custody, {tele[0]} telemetry, "
                   f"ERP {'/'.join(mvts) or '-'}, actions {len(acts)}  PASS")

    # lot trace across runs
    st = Store(path)
    tr = st.lot_trace("L2402-11")
    check(len(tr["warehouseTasks"]) == 5 and any(s["stock_type"] == "blocked" for s in tr["stock"]), "lot trace")
    kc = st.lot_trace("KC40-2609")
    check(len(kc["warehouseTasks"]) == 5 and all(w["dst_bin"] == "WH-SAMP" for w in kc["warehouseTasks"]), f"KC40 lot trace {kc['warehouseTasks']}")
    rec = st.run_record(results["normal"][0])
    check(rec["run"]["outcome"] == "delivered" and len(rec["messages"]) == NORMAL_MSGS and rec["messages"][0]["payload"], "run_record")
    st.close()
    out.append(f"aborted run: outcome {runs[-1][1]}  PASS")
    out.append(f"lot trace L2402-11: {len(tr['stock'])} stock records over {len({s['run_id'] for s in tr['stock']})} runs  PASS")
    print("\n".join(out))
    print("all passed")


if __name__ == "__main__":
    test_store()
