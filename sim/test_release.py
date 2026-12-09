"""QA batch disposition and QP certification (layers/qms.py, EU GMP Annex 16), headless with a temporary store.

    .venv/bin/python test_release.py        # or: .venv/bin/python -m pytest test_release.py

release : the normal run. QA and the QP sign by hand: the super admin, the QC reviewer and the QA officer
          (at QP) are refused by the access check. Every review rule passes and no deviation is open, so QA
          releases, the QP certifies, and ERP gets the usage decision and batch status from QMS (M16), not from
          a timer after S20. The batch record and the store hold both signatures.
hold    : exception B. The repeated airlock cycle fails RB3 and leaves deviation DEV-2026-0412 open in QMS,
          so QA's disposition is "on hold": no QP step (M14, M15), batch 24-117 stays restricted in ERP.
gate    : one open deviation, or one result still open, is enough to block release.
"""
from __future__ import annotations

import json
import os
import sqlite3
import sys
import tempfile

from runs import run
from scenario import Scenario
from store import Store

QA, QP = "qa-off-007", "qp-001"


def check(cond, what):
    if not cond:
        raise AssertionError(what)


def until(sc, phase, limit=900.0):
    while sc.phase != phase:
        check(sc.t < limit and sc.phase != "closed", f"never reached {phase} (at {sc.phase}, t {sc.t:.1f})")
        sc.step(0.1)


def msg(msgs, conn):
    return next((m for m in msgs if m["type"] == "msg" and m["conn"] == conn), None)


def run_release(sc):
    """The normal run, auto-signed up to QA; QA and the QP then sign by hand, after the refusals."""
    sc.auto = True
    check(sc.command({"cmd": "start"}) is None, "start")
    msgs = []
    while sc.phase != "qa_review":
        check(sc.t < 900 and sc.phase != "closed", f"never reached qa_review (at {sc.phase})")
        sc.step(0.1)
        msgs += sc.bus.drain()
    sc.auto = False
    lot = next(l for l in sc.erp.inspectionLots if l["type"] == "03")
    check(lot["status"] == "RREC", f"after S20 and M09 the in-process lot waits for QA: {lot}")
    while sc.phase != "await_qa":
        sc.step(0.1)
        msgs += sc.bus.drain()
    check([a["checkpoint"] for a in sc.awaiting] == ["QA"], f"QA is asked: {sc.awaiting}")
    shown = {c["label"]: c["value"] for c in sc.awaiting[0]["checks"]}
    check(shown["Disposition"] == "Release to QP certification" and shown["Deviations"] == "None open", f"QA card: {shown}")
    refusals = []
    for user, want in (("admin-001", "signs no GMP record"), ("qc-rev-011", "may not sign QA, the QA officer signs it")):
        err = sc.command({"cmd": "sign", "checkpoint": "QA", "user": user})
        check(err and want in err, f"{user} at QA: want '{want}', got {err}")
        refusals.append(("QA", user))
    err = sc.command({"cmd": "approve", "checkpoint": "QA", "user": QA})
    check(err == "approve does not apply to checkpoint QA", f"QA signs, it does not approve: {err}")
    err = sc.command({"cmd": "approve", "checkpoint": "QP", "user": QP})
    check(err and "not awaiting" in err, f"no certification before the disposition: {err}")
    check(sc.command({"cmd": "sign", "checkpoint": "QA", "user": QA}) is None, "QA officer signs the disposition")
    while sc.phase != "await_qp":
        sc.step(0.1)
        msgs += sc.bus.drain()
    err = sc.command({"cmd": "approve", "checkpoint": "QP", "user": QA})
    check(err and "may not sign QP, the Qualified Person signs it" in err, f"QA may not certify too: {err}")
    refusals.append(("QP", QA))
    check(sc.command({"cmd": "approve", "checkpoint": "QP", "user": QP}) is None, "the QP certifies")
    sc.auto = True
    while sc.phase != "closed":
        check(sc.t < 900, "release run never closed")
        sc.step(0.1)
        msgs += sc.bus.drain()
    return msgs, refusals


def check_release(sc, msgs):
    fired = [m["conn"] for m in msgs if m["type"] == "msg"]
    check(sc.outcome == "delivered", f"outcome {sc.outcome}")
    order = [c for c in fired if c in ("M09", "M10", "M11", "M12", "M13", "M14", "M15", "M16", "M17")]
    check(order == ["M09", "M10", "M11", "M12", "M13", "M14", "M15", "M16", "M17"], f"release order {order}")
    m13 = msg(msgs, "M13")["payload"]
    check(m13["user"] == QA and m13["decision"] == "released" and m13["reasons"] == [], f"M13 {m13}")
    check(all(r["status"] == "pass" for r in m13["rules"]), f"every rule passed when QA signed: {m13['rules']}")
    m15 = msg(msgs, "M15")["payload"]
    check(m15["user"] == QP and m15["register"] == "QPR-2026-0117" and "Annex 16" in m15["meaning"], f"M15 {m15}")
    check("usageDecision" not in msg(msgs, "S20")["payload"] or "M16" in msg(msgs, "S20")["payload"]["usageDecision"],
          "S20 carries results only; the usage decision comes from QA")
    m16 = msg(msgs, "M16")["payload"]
    check(m16["usageDecision"]["by"] == QA and m16["MaterialLot"]["Status"] == "Released" and m16["MaterialLot"]["CertifiedBy"] == QP,
          f"M16 {m16}")
    # the batch record holds both signatures
    d, c = sc.ebr.disposition, sc.ebr.certification
    check(d and d["status"] == "released" and d["by"] == QA and d["signature"]["part11"] is False, f"record disposition {d}")
    check(c and c["status"] == "certified" and c["by"] == QP and c["t"] > d["t"], f"record certification {c}")
    # ERP: usage decision and batch status from M16
    lot = next(l for l in sc.erp.inspectionLots if l["type"] == "03")
    check(lot["status"] == "UD" and lot["usageDecision"] == "A" and lot["decidedBy"] == QA, f"lot 03 {lot}")
    p = sc.erp.product
    check(p["status"] == "unrestricted" and p["disposition"] == "released" and p["certifiedBy"] == QP and p["qty"] == 86978, f"batch {p}")
    ev = msg(msgs, "M17")["payload"]
    check(ev["bizStep"] == "inspecting" and ev["disposition"] == "sellable_not_accessible" and ev["site:signedBy"] == QP, f"M17 {ev}")
    check(any(m["type"] == "custody" and m["checkpoint"] == "QP" for m in msgs), "release published as a custody event")


def check_hold(r):
    sc = r.sc
    check(sc.outcome == "delivered", f"B outcome {sc.outcome}")
    check("M14" not in r.fired and "M15" not in r.fired, f"no QP step on hold: {r.fired[-12:]}")
    check(r.fired.index("M13") < r.fired.index("M16") < r.fired.index("M17"), "M13, M16, M17 in order")
    devs = sc.qms.deviations
    check(len(devs) == 1 and devs[0]["id"] == "DEV-2026-0412" and devs[0]["source"] == "B6" and devs[0]["status"] == "open",
          f"QMS keeps the B6 draft as an open deviation: {devs}")
    d = sc.ebr.disposition
    check(d and d["status"] == "on hold" and d["by"] == QA, f"record disposition {d}")
    check(any(x.startswith("RB3 attention") for x in d["reasons"]) and any(x.startswith("DEV-2026-0412 open") for x in d["reasons"]),
          f"why it is on hold: {d['reasons']}")
    check(sc.ebr.certification is None, "no certification")
    p = sc.erp.product
    check(p["status"] == "restricted" and p["disposition"] == "on hold" and p["certifiedBy"] is None and "DEV-2026-0412" in p["reason"],
          f"batch stays restricted: {p}")
    lot = next(l for l in sc.erp.inspectionLots if l["type"] == "03")
    check(lot["status"] == "UD" and lot["decidedBy"] == QA, f"the in-process result is still accepted: {lot}")
    ev = msg(r.msgs, "M17")["payload"]
    check(ev["bizStep"] == "holding" and ev["disposition"] == "unavailable" and ev["site:batchStatus"] == "restricted", f"M17 {ev}")


def check_gate(sc):
    """One open deviation, or one open result, blocks release on an otherwise clean record."""
    g = sc.qms.gate(sc.ebr)
    check(g["release"], f"the released record passes the gate: {g['reasons']}")
    sc.qms.deviations.append({"id": "DEV-X", "source": "X1", "title": "Test", "order": "24-117", "status": "open"})
    g = sc.qms.gate(sc.ebr)
    check(not g["release"] and g["reasons"] == ["DEV-X open, Test"], f"open deviation blocks: {g['reasons']}")
    sc.qms.deviations.pop()
    sc.ebr.ph["P3.5.4"]["s"] = "open"
    g = sc.qms.gate(sc.ebr)
    check(not g["release"] and g["reasons"][0].startswith("RB7 open"), f"an open result blocks: {g['reasons']}")
    sc.ebr.ph["P3.5.4"]["s"] = "done"


def check_store(path, rid_rel, rid_hold, refusals):
    db = sqlite3.connect(path)
    col = lambda sql, *a: [r[0] for r in db.execute(sql, a).fetchall()]
    mes = lambda rid, ot: col("SELECT status FROM mes_record WHERE run_id = ? AND object_type = ? ORDER BY rowid", rid, ot)
    erp = lambda rid, ot, oid: db.execute("SELECT status, conn FROM erp_status WHERE run_id = ? AND object_type = ? AND object_id = ? "
                                          "ORDER BY rowid", (rid, ot, oid)).fetchall()
    check(mes(rid_rel, "Disposition") == ["released"] and mes(rid_rel, "Certification") == ["certified"], "store: release signatures")
    data = json.loads(db.execute("SELECT data FROM mes_record WHERE run_id = ? AND object_type = 'Certification'", (rid_rel,)).fetchone()[0])
    check(data["by"] == QP and data["register"] == "QPR-2026-0117", f"store: certification {data}")
    check(erp(rid_rel, "Batch", "24-117") == [("restricted", "M09"), ("unrestricted", "M16")], f"store: batch {erp(rid_rel, 'Batch', '24-117')}")
    check(erp(rid_rel, "InspectionLot", "030000004711") == [("REL", "C01"), ("RREC", "S20"), ("UD", "M16")],
          f"store: the usage decision comes with M16 {erp(rid_rel, 'InspectionLot', '030000004711')}")
    acts = db.execute("SELECT cmd, checkpoint, user FROM actions WHERE run_id = ? AND checkpoint IN ('QA', 'QP') ORDER BY id",
                      (rid_rel,)).fetchall()
    check([(cp, u) for c, cp, u in acts if c == "refused"] == refusals, f"store: refusals {acts}")
    check([a for a in acts if a[0] != "refused"] == [("sign", "QA", QA), ("approve", "QP", QP)], f"store: signatures {acts}")
    check(mes(rid_hold, "Disposition") == ["on hold"] and mes(rid_hold, "Certification") == [], "store: hold, no certification")
    check(erp(rid_hold, "Batch", "24-117") == [("restricted", "M09")] and erp(rid_hold, "BatchDisposition", "24-117") == [("on hold", "M16")],
          f"store: held batch {erp(rid_hold, 'Batch', '24-117')}")
    auto = db.execute("SELECT cmd, user, auto FROM actions WHERE run_id = ? AND checkpoint = 'QA'", (rid_hold,)).fetchall()
    check(auto == [("sign", QA, 1)], f"store: auto-signed disposition {auto}")
    db.close()


def test_release_and_hold():
    path = os.path.join(tempfile.mkdtemp(), "site.db")
    sc = Scenario()
    store = Store(path, source="test").attach(sc)
    msgs, refusals = run_release(sc)
    rid_rel = store.run_id
    check_release(sc, msgs)
    check_gate(sc)
    print(f"PASS release: QA {sc.ebr.disposition['by']} released, QP {sc.ebr.certification['by']} certified, "
          f"batch 24-117 {sc.erp.product['status']}; {len(refusals)} signatures refused")
    r = run("B", sc=sc)
    rid_hold = store.run_id
    check_hold(r)
    print(f"PASS hold: {sc.ebr.disposition['status']}, batch 24-117 {sc.erp.product['status']}, "
          f"because {'; '.join(sc.ebr.disposition['reasons'])}")
    store.close()
    check_store(path, rid_rel, rid_hold, refusals)
    print("PASS store: both signatures, the batch status history and the refusals are recorded")


if __name__ == "__main__":
    try:
        test_release_and_hold()
    except AssertionError as e:
        print(f"FAIL {e}")
        sys.exit(1)
    print("all passed")
