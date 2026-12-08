"""Headless end-to-end checks of the physics and the outcome (no rendering).

    .venv/bin/python test_headless.py        # or: .venv/bin/python -m pytest test_headless.py

normal : phase closed, outcome delivered, both items on CART-D-03 at Line 2, sample box on the
         receipt bench in QC-AL, all three robots back on their chargers, doors closed, Kardex stored,
         and the LD-90's tote TOTE-0412 on the dispensing bench in WH-SAMP.
A      : outcome diverted, the MoMa with CART-W-07 and both items inside the Q1 cage, nothing in the
         cleanroom.
B      : the airlock faults, `resolve B` restarts the cycle, outcome delivered.
reject : 1c rejected at the line, outcome rejected, C30 carries the rejection.
Each run also checks the final ERP state (sim/ERP.md, PROTOCOL.md "Changes, version 3").
"""
from __future__ import annotations

import math
import sys
import time

import numpy as np

import scene
import warehouse
from runs import run
from scenario import MOMA, STERI


def near(p, q, tol):
    return math.dist(p[:2], q[:2]) <= tol


def erp_final_ok(sc, kind):
    e = sc.erp.snapshot()
    mvts = [d["mvt"] for d in e["materialDocs"]]
    stock = {s["batch"]: s for s in e["stock"]}
    batches = {b["batch"]: b["status"] for b in e["batches"]}
    lot03 = next(l for l in e["inspectionLots"] if l["type"] == "03")
    if kind in ("normal", "B"):
        assert e["processOrder"]["status"] == "PCNF", e["processOrder"]
        assert lot03["status"] == "UD", lot03
        assert mvts == ["313", "315", "261"], mvts
        assert all(s["type"] == "consumed" and s["sloc"] == "24-117" for s in stock.values()), stock
        assert e["pmr"]["status"] == "Kit 2 of 3 staged", e["pmr"]
    elif kind == "A":
        assert mvts in (["313", "314", "344"], ["344"]), mvts
        assert batches["L2402-11"] == "restricted", batches
        assert stock["L2402-11"]["type"] == "blocked" and stock["L2402-11"]["sloc"] == "1000", stock
        assert stock["L2410-05"]["type"] == "unrestricted" and stock["L2410-05"]["sloc"] == "1000", stock
        assert e["processOrder"]["status"] == "REL", e["processOrder"]
    elif kind == "reject":
        assert "261" not in mvts and e["processOrder"]["status"] != "PCNF", (mvts, e["processOrder"])
    return mvts


def check_normal(r):
    sc, W = r.sc, r.sc.world
    assert sc.phase == "closed" and sc.outcome == "delivered", (sc.phase, sc.outcome)
    assert all(v == "done" for v in sc.checkpoints.values()), sc.checkpoints
    l2 = scene.POSES["L2"]
    for it in ("item_a", "item_b"):
        p = W.body_pos(it)
        assert near(p, l2, 0.45) and 0.9 < p[2] < 1.1, (it, p)
    box = W.body_pos("sample_box")
    assert near(box, scene.RECEIPT_BENCH, 0.35) and box[2] > 0.85, box
    assert near(W.moma.pose(), scene.POSES["CH-W"], 0.05), W.moma.pose()
    assert near(W.steri.pose(), scene.POSES["CH-D"], 0.05), W.steri.pose()
    assert near(W.ld.pose(), scene.POSES["CH-L"], 0.05), W.ld.pose()
    tote = W.body_pos("tote")
    assert near(tote, warehouse.BOOTH_BENCH, 0.15) and tote[2] > 0.95, tote
    assert sc.tote_at == "WH-SAMP" and any(r["location"] == "WH-SAMP" and r["qty"] == 50 for r in sc.stock())
    assert sc.door_state("AL-OUT") == "CLOSED" and sc.door_state("AL-IN") == "CLOSED"
    assert sc.rs["KARDEX-1"]["state"] == "STORED"
    return f"items at L2 {np.round(W.body_pos('item_a')[:2], 2)}, MoMa {np.round(W.moma.pose()[:2], 2)}, Sterimove {np.round(W.steri.pose()[:2], 2)}"


def check_A(r):
    sc, W = r.sc, r.sc.world
    assert sc.phase == "closed" and sc.outcome == "diverted", (sc.phase, sc.outcome)
    q1 = scene.POSES["Q1"]
    assert abs(W.moma.pose()[0] - q1[0]) < 1.2 and abs(W.moma.pose()[1] - q1[1]) < 0.9, W.moma.pose()
    for it in ("item_a", "item_b"):
        p = W.body_pos(it)
        assert p[0] < scene.DOOR_OUT_X, (it, p)     # nothing went into the airlock or the cleanroom
    assert any(e["id"] == "A" and e["status"] == "resolved" for e in sc.exceptions), sc.exceptions
    return f"MoMa in Q1 at {np.round(W.moma.pose()[:2], 2)}, items x {W.body_pos('item_a')[0]:.2f}/{W.body_pos('item_b')[0]:.2f}"


def check_B(r):
    sc = r.sc
    assert any(name == "resolve B" for _, name, _ in r.events), r.events
    assert "airlock_fault" in [p for _, p in r.timeline], r.timeline
    return check_normal(r)


def check_reject(r):
    sc = r.sc
    assert sc.phase == "closed" and sc.outcome == "rejected", (sc.phase, sc.outcome)
    c30 = [m for m in r.msgs if m["type"] == "msg" and m["conn"] == "C30"]
    assert c30 and "reject" in c30[0]["summary"].lower(), c30
    return "C30: " + c30[0]["summary"]


CASES = [
    ("normal", dict(kind="normal"), check_normal),
    ("A (during to_airlock)", dict(kind="A", at=("to_airlock", 6.0)), check_A),
    ("A (during picking)", dict(kind="A", at=("picking", 22.0)), check_A),
    ("B (during airlock_cycle)", dict(kind="B", at=("airlock_cycle", 4.0)), check_B),
    ("reject 1c", dict(kind="reject"), check_reject),
]


def _case(i):
    label, kw, check = CASES[i]
    t0 = time.time()
    r = run(**kw)
    detail = check(r)
    mvts = erp_final_ok(r.sc, kw["kind"])
    return f"PASS {label:26s} sim {r.sc.t:6.1f} s, wall {time.time() - t0:4.1f} s, outcome {r.sc.outcome}; ERP {'/'.join(mvts) or '-'}; {detail}"


def test_normal():
    _case(0)


def test_exception_A_to_airlock():
    _case(1)


def test_exception_A_picking():
    _case(2)


def test_exception_B():
    _case(3)


def test_reject():
    _case(4)


if __name__ == "__main__":
    failed = 0
    for i in range(len(CASES)):
        try:
            print(_case(i), flush=True)
        except AssertionError as e:
            failed += 1
            print(f"FAIL {CASES[i][0]}: {e}", flush=True)
    print("all passed" if not failed else f"{failed} failed")
    sys.exit(1 if failed else 0)
