"""Who may sign what: the access check, the super admin's access changes, the refusal of a wrong signer in the
scenario, the access and master-data tables in the store, its schema migration, and export and delete of one run
(headless, temporary databases).

    .venv/bin/python test_access.py        # or: .venv/bin/python -m pytest test_access.py
"""
from __future__ import annotations

import copy
import os
import sqlite3
import sys
import tempfile

import store as store_mod
from access import SEED, Access
from scenario import DEFAULT_USERS, Scenario
from store import Store
from wh import db as whdb

TODAY = "2026-12-08"


def check(cond, what):
    if not cond:
        raise AssertionError(what)


def tmpdb(name="site.db"):
    return os.path.join(tempfile.mkdtemp(), name)


def until(sc, phase, limit=900.0):
    while sc.phase != phase:
        check(sc.t < limit and sc.phase != "closed", f"never reached {phase} (at {sc.phase}, t {sc.t:.1f})")
        sc.step(0.1)


# ---------------------------------------------------------------- the rule itself
def test_access_rules():
    a = Access.from_site()
    # one person per signing role (QA officer and Qualified Person included), a flow controller and a super admin
    check(len(a.users) == 9 and len(a.roles) == 9, f"a small crew: {len(a.users)} users, {len(a.roles)} roles")
    for cp, user in DEFAULT_USERS.items():
        check(a.check(user, cp, TODAY) is None, f"default signer {user} may sign {cp}: {a.check(user, cp, TODAY)}")
    cases = {
        ("line-op-022", "1a"): "may not sign 1a, the Warehouse operator signs it",
        ("qc-rev-011", "BR"): "may not sign BR",
        ("flow-ctl-002", "1c"): "may not sign 1c",
        ("admin-001", "3"): "Super admin) administers access and signs no GMP record, the QC reviewer signs 3",
        ("wh-op-017", "1a", "2027-07-01"): "expired on 2027-06-30",
        ("ghost-001", "3"): "not a known user",
        ("", "1c"): "no user",
    }
    for (user, cp, *on), want in cases.items():
        err = a.check(user, cp, on[0] if on else TODAY)
        check(err and want in err, f"{user} at {cp}: want '{want}', got {err}")
    check(a.check("qc-coord-004", "2b", "2026-12-31") is None, "valid on the last day")
    check("expired" in (a.check("qc-coord-004", "2b", "2027-01-01") or ""), "expired the day after")
    rows = {(r["user"], r["course"]): r for r in a.training_rows(TODAY)}
    check(rows[("qc-coord-004", "SOP-QC-009")]["state"] == "expiring", "training due within 30 days is flagged")
    check(rows[("flow-ctl-002", "SOP-AL-012")]["state"] == "expiring", "the airlock reset course is due too")
    check(rows[("wh-op-017", "SOP-WH-021")]["state"] == "valid", "valid training")
    later = {(r["user"], r["course"]): r for r in a.training_rows("2027-07-01")}
    check(later[("wh-op-017", "SOP-WH-021")]["state"] == "expired", "expired training is flagged")

    seed = copy.deepcopy(SEED)          # one course expired, one missing
    seed["training"] = [t for t in seed["training"] if (t["user"], t["course"]) != ("line-op-022", "SOP-QC-008")]
    for t in seed["training"]:
        if (t["user"], t["course"]) == ("wh-op-017", "SOP-WH-021"):
            t["validUntil"] = "2026-11-30"
    b = Access(seed["roles"], seed["users"], seed["rights"], seed["courses"], seed["training"], seed["checkpoints"])
    check("not trained on SOP-QC-008" in (b.check("line-op-022", "2a", TODAY) or ""), "a missing course blocks")
    check("expired on 2026-11-30" in (b.check("wh-op-017", "1a", TODAY) or ""), "an expired course blocks")
    check(b.check("wh-op-017", "Q1", TODAY) is None, "an expired course blocks only the checkpoints that need it")
    snap = {u["id"]: u for u in b.snapshot(TODAY)["users"]}
    check(snap["line-op-022"]["training"] == "missing" and snap["wh-op-017"]["canSign"] == ["Q1"], f"snapshot {snap['wh-op-017']}")

    check(a.check_admin("admin-001") is None and "may not delete" in a.check_admin("qc-rev-011"), "only the super admin deletes runs")
    print("access rules  PASS")


def test_access_changes():
    a = Access.from_site()
    check(a.only_signer("line-op-022") == ["1c", "2a"] and a.only_signer("admin-001") == [], "one person per signing role")
    err, rec = a.change("admin-001", "deactivate", "line-op-022", on=TODAY)
    check(err is None and rec == {"user": "line-op-022", "active": False}, f"deactivate: {err} {rec}")
    check("deactivated" in (a.check("line-op-022", "1c", TODAY) or ""), "a deactivated user cannot sign")
    snap = {u["id"]: u for u in a.snapshot(TODAY)["users"]}
    check(not snap["line-op-022"]["active"] and snap["line-op-022"]["canSign"] == [], f"snapshot shows it: {snap['line-op-022']}")
    check(a.change("admin-001", "activate", "line-op-022", on=TODAY)[0] is None and a.check("line-op-022", "1c", TODAY) is None,
          "reactivated, signs again")
    err, rec = a.change("admin-001", "train", "qc-coord-004", "SOP-QC-009", on=TODAY)
    check(err is None and rec["completed"] == TODAY and rec["validUntil"] == "2027-12-08", f"training recorded: {err} {rec}")
    check(a.check("qc-coord-004", "2b", "2027-06-01") is None, "renewed training counts")
    rows = {(r["user"], r["course"]): r for r in a.training_rows(TODAY)}
    check(rows[("qc-coord-004", "SOP-QC-009")]["state"] == "valid", "no longer expiring")
    refused = {
        ("qc-rev-011", "deactivate", "line-op-022", None): "may not change access, the Super admin does",
        ("admin-001", "deactivate", "admin-001", None): "may not deactivate themselves",
        ("admin-001", "train", "wh-op-017", "SOP-XX-000"): "not a known course",
        ("admin-001", "promote", "wh-op-017", None): "unknown change",
        ("admin-001", "activate", "ghost-001", None): "not a known user",
        ("ghost-001", "activate", "wh-op-017", None): "not a known user",
    }
    for (by, action, user, course), want in refused.items():
        err, rec = a.change(by, action, user, course, on=TODAY)
        check(err and want in err and rec is None, f"{by} {action} {user}: want '{want}', got {err}")
    print("access changes  PASS")


def test_auto_signer_skips_expired():
    sc = Scenario()
    seed = copy.deepcopy(SEED)
    for t in seed["training"]:
        if t["user"] == "qc-rev-011":
            t["validUntil"] = "2026-01-01"
    sc.access = Access(seed["roles"], seed["users"], seed["rights"], seed["courses"], seed["training"], seed["checkpoints"])
    check(sc.auto_signer("3") is None, "the only reviewer's training expired: auto-sign waits for a person")
    seed["users"].append({"id": "qc-rev-015", "name": "Backup", "role": "QC-REV", "active": True})
    seed["training"].append({"user": "qc-rev-015", "course": "SOP-QC-015", "completed": "2026-01-01", "validUntil": "2027-12-31"})
    sc.access = Access(seed["roles"], seed["users"], seed["rights"], seed["courses"], seed["training"], seed["checkpoints"])
    check(sc.auto_signer("3") == "qc-rev-015", f"auto-sign falls back to another trained reviewer, got {sc.auto_signer('3')}")
    check(sc.auto_signer("1a") == "wh-op-017", "auto-sign keeps the default signer when allowed")
    seed["rights"] = [r for r in seed["rights"] if r["checkpoint"] != "BR"]
    sc.access = Access(seed["roles"], seed["users"], seed["rights"], seed["courses"], seed["training"], seed["checkpoints"])
    check(sc.auto_signer("BR") is None, "nobody may sign BR: auto-sign waits for a person")
    print("auto signer  PASS")


# ---------------------------------------------------------------- the scenario refuses, the store records
def test_refusal_store_export_delete():
    path = tmpdb()
    sc = Scenario()
    st = Store(path, source="test").attach(sc)
    check(set(sc.access.users) == {u["id"] for u in SEED["users"]}, "the scenario checks against the database tables")

    sc.auto = False
    check(sc.command({"cmd": "start"}) is None, "start")
    rid = st.run_id
    until(sc, "await_1a")
    check(st.change_access("admin-001", "deactivate", "wh-op-017")[0] is None, "the super admin deactivates the warehouse operator")
    refusals = [("line-op-022", "Warehouse operator"), ("admin-001", "signs no GMP record"), ("wh-op-017", "deactivated"),
                ("ghost-001", "not a known user")]
    for user, want in refusals:
        err = sc.command({"cmd": "sign", "checkpoint": "1a", "user": user})
        check(err and err.startswith("Refused") and want in err, f"1a by {user}: {err}")
        check(sc.refusal == {"checkpoint": "1a", "user": user, "cmd": "sign"}, f"refusal recorded on the scenario: {sc.refusal}")
        check(sc.phase == "await_1a" and "1a" not in sc.decision and sc.awaiting, "a refused signature leaves 1a waiting")
    check(st.change_access("admin-001", "activate", "wh-op-017")[0] is None, "and reactivates them")
    err = sc.command({"cmd": "accept", "checkpoint": "1a", "user": "wh-op-017"})
    check(err and not err.startswith("Refused") and sc.refusal is None, f"a wrong command is an error, not a refusal: {err}")
    check(sc.command({"cmd": "sign", "checkpoint": "1a", "user": "wh-op-017"}) is None, "1a by the warehouse operator")
    check(sc.decision["1a"]["user"] == "wh-op-017", "the signer is recorded")
    until(sc, "await_1c")
    err = sc.command({"cmd": "reject", "checkpoint": "1c", "user": "wh-op-017", "reason": "Seal broken"})
    check(err and "may not sign 1c" in err, f"a warehouse operator may not reject at the line: {err}")
    err = sc.command({"cmd": "accept", "checkpoint": "1c", "user": "qc-rev-011"})
    check(err and "may not sign 1c" in err, f"a QC reviewer may not accept at the line: {err}")
    sc.command({"cmd": "auto", "on": True})
    until(sc, "closed")
    check(sc.outcome == "delivered", f"outcome {sc.outcome}")
    st.commit()

    db = st.db
    rows = db.execute("SELECT checkpoint, user, detail FROM actions WHERE run_id = ? AND cmd = 'refused' ORDER BY id", (rid,)).fetchall()
    check([(r[0], r[1]) for r in rows] == [("1a", u) for u, _ in refusals] + [("1c", "wh-op-017"), ("1c", "qc-rev-011")],
          f"refusals stored: {rows}")
    check(all('"reason"' in r[2] and "Refused" in r[2] for r in rows), "each refusal keeps its reason")
    signed = dict(db.execute("SELECT checkpoint, user FROM actions WHERE run_id = ? AND cmd IN ('sign','accept','approve') "
                             "AND checkpoint IS NOT NULL", (rid,)).fetchall())
    check(signed.get("1a") == "wh-op-017" and signed.get("1c") == "line-op-022", f"signatures stored: {signed}")

    adm = st.admin()
    check(len(adm["users"]) == len(SEED["users"]) and len(adm["rights"]) == len(SEED["rights"]), "admin: users and rights")
    check(any(t["user"] == "qc-coord-004" and t["state"] == "expiring" for t in adm["training"]), "admin: training expiring soon")
    check(len(adm["refused"]) == 6 and adm["refused"][0]["user"] == "qc-rev-011", f"admin: refusals {adm['refused'][:1]}")
    run = next(r for r in adm["runs"] if r["id"] == rid)
    check(run["records"] > 100 and run["outcome"] == "delivered" and not run["recording"], f"admin: run {run}")
    check(adm["db"]["schemaVersion"] == store_mod.SCHEMA_VERSION, "admin: schema version")
    check(adm["adminRole"] == "SUPER-ADMIN" and [u["id"] for u in adm["users"] if u["admin"]] == ["admin-001"], "admin: one super admin")

    # ERP master data joins the transactional history
    stock = db.execute("SELECT material_name, retest, expiry, storage FROM v_erp_stock_md WHERE run_id = ? AND batch = 'L2402-11'",
                       (rid,)).fetchall()
    check(stock and all(s[0] and s[1] == "2026-12-20" and s[3] for s in stock), f"stock joined to material and lot: {stock[:1]}")
    api2 = db.execute("SELECT DISTINCT retest FROM v_erp_stock_md WHERE run_id = ? AND batch = 'L2410-05'", (rid,)).fetchall()
    check(api2 == [("2027-10-31",)], f"retest of the second octreotide lot L2410-05: {api2}")
    batch = db.execute("SELECT status, material, retest FROM v_erp_batch_md WHERE run_id = ? AND batch = 'L2402-11'", (rid,)).fetchall()
    check(batch and batch[0][1] == "M-20817", f"batch status joined to the lot: {batch}")
    kit2 = db.execute("SELECT l.material, l.lot, l.hu, m.name, lot.retest FROM md_kit_lines l JOIN md_materials m ON m.id = l.material "
                      "LEFT JOIN md_lots lot ON lot.lot = l.lot WHERE l.kit = '2 of 3' ORDER BY l.line").fetchall()
    check([k[2] for k in kit2] == ["HU-24117-01", "HU-24117-02"] and kit2[1][4] == "2026-12-20", f"BOM kit 2: {kit2}")

    # export: every table of the run
    exp = st.export_run(rid)
    check(exp["run"]["id"] == rid and len(exp["tables"]["messages"]) == exp["run"]["message_count"], "export: messages")
    check(exp["tables"]["wh_movements"] and exp["tables"]["telemetry"], "export: warehouse ledger and telemetry")
    check(st.export_run(9999) is None, "export of a missing run")

    # a second, aborted run that stays
    sc.reset()
    sc.auto = True
    sc.command({"cmd": "start"})
    rid2 = st.run_id
    until(sc, "to_airlock")
    sc.reset()
    kept = db.execute("SELECT count(*) FROM wh_movements WHERE run_id = ?", (rid2,)).fetchone()[0]
    check(kept > 0, "the second run has ledger movements")

    # delete: access, recording run, then the real thing
    err, _ = st.delete_run(rid, "qc-rev-011")
    check(err and "may not delete" in err, f"a QC reviewer may not delete runs: {err}")
    sc.command({"cmd": "start"})
    err, _ = st.delete_run(st.run_id, "admin-001")
    check(err and "recording now" in err, f"the recording run cannot be deleted: {err}")
    rid3 = st.run_id
    sc.reset()
    err, counts = st.delete_run(rid, "admin-001")
    check(err is None, f"delete run {rid}: {err}")
    check(counts.get("messages") and counts.get("wh_movements") and counts.get("telemetry"), f"deleted counts {counts}")
    left = {t: db.execute(f"SELECT count(*) FROM {t} WHERE run_id = ?", (rid,)).fetchone()[0] for t in st.run_tables()}
    check(not any(left.values()), f"nothing left of run {rid}: {[t for t, n in left.items() if n]}")
    check(db.execute("SELECT count(*) FROM runs WHERE id = ?", (rid,)).fetchone()[0] == 0, "runs row gone")
    check(db.execute("SELECT count(*) FROM wh_movements WHERE run_id = ?", (rid2,)).fetchone()[0] == kept, "other runs untouched")
    log = db.execute("SELECT action, run_ref, user, detail FROM admin_log ORDER BY id").fetchall()
    check([l[0] for l in log] == ["deactivate", "activate", "delete_run"], f"admin log actions {[l[0] for l in log]}")
    check(log[2][:3] == ("delete_run", rid, "admin-001") and '"delivered"' in log[2][3], f"admin log {log[2]}")
    check(st.delete_run(rid, "admin-001")[0] == f"no run {rid}", "delete twice")
    try:
        db.execute("DELETE FROM wh_movements WHERE run_id = ?", (rid2,))
        raise AssertionError("the ledger is append-only again after a delete")
    except sqlite3.DatabaseError as e:
        check("append-only" in str(e), str(e))
    db.rollback()
    check(rid3 > rid2, "run ids keep rising")
    st.close()
    print(f"refusals, store, export and delete  PASS  (run {rid}: {sum(counts.values())} rows deleted)")


# ---------------------------------------------------------------- schema migration
def test_migration():
    path = tmpdb()
    old = sqlite3.connect(path)
    old.executescript(store_mod.SCHEMA)
    whdb.install(old)
    old.execute("INSERT OR REPLACE INTO meta VALUES ('schema_version', '2')")
    old.execute("INSERT INTO runs (scenario, source, mode, started_at, outcome) VALUES ('warehouse-to-cleanroom', 'old', 'auto', '2026-12-01T10:00:00+01:00', 'delivered')")
    old.execute("INSERT INTO messages (run_id, seq, t, conn, from_layer, to_layer) VALUES (1, 1, 0.5, 'C01', 'ERP', 'MES')")
    old.commit()
    old.close()
    st = Store(path, source="test")
    meta = dict(st.db.execute("SELECT key, value FROM meta"))
    v = store_mod.SCHEMA_VERSION
    check(meta["schema_version"] == str(v) and meta.get("migrated", "").startswith(f"2 -> {v}"), f"migrated: {meta}")
    check(st.db.execute("SELECT count(*) FROM runs").fetchone()[0] == 1 and st.db.execute("SELECT count(*) FROM messages").fetchone()[0] == 1,
          "old runs kept")
    check(st.db.execute("SELECT count(*) FROM users").fetchone()[0] == len(SEED["users"]), "users seeded")
    check(st.db.execute("SELECT count(*) FROM md_lots").fetchone()[0] > 0, "lots seeded")
    st.close()
    st = Store(path, source="test")     # opening again changes nothing and seeds again without duplicates
    check(st.db.execute("SELECT count(*) FROM training").fetchone()[0] == len(SEED["training"]), "seeding is repeatable")
    st.db.execute("UPDATE meta SET value = '99' WHERE key = 'schema_version'")
    st.db.commit()
    st.close()
    try:
        Store(path, source="test")
        raise AssertionError("a newer database is refused")
    except RuntimeError as e:
        check("newer than this code" in str(e), str(e))
    print(f"migration 2 -> {store_mod.SCHEMA_VERSION}  PASS")


def test_access_changes_persist():
    path = tmpdb()
    st = Store(path, source="test").attach(Scenario())
    check(st.change_access("admin-001", "deactivate", "flow-ctl-002")[0] is None, "deactivate")
    err, rec = st.change_access("admin-001", "train", "qc-coord-004", "SOP-QC-009")
    check(err is None and rec["validUntil"] == "2027-12-08", f"train: {err} {rec}")
    err, _ = st.change_access("wh-op-017", "deactivate", "line-op-022")
    check(err and "may not change access" in err, f"only the super admin: {err}")
    adm = {u["id"]: u for u in st.admin()["users"]}
    check(not adm["flow-ctl-002"]["active"] and adm["qc-coord-004"]["training"] == "valid", "the admin page sees the changes")
    st.close()
    st = Store(path, source="test").attach(Scenario())     # the seed is reloaded, the logged changes stay on top
    check(not st.sc.access.users["flow-ctl-002"]["active"], "still deactivated after a restart")
    check(st.sc.access.check("qc-coord-004", "2b", "2027-06-01") is None, "renewed training kept after a restart")
    log = st.db.execute("SELECT action, user FROM admin_log ORDER BY id").fetchall()
    check(log == [("deactivate", "admin-001"), ("train", "admin-001")], f"admin log {log}")
    st.close()
    print("access changes persist  PASS")


if __name__ == "__main__":
    failed = 0
    for fn in (test_access_rules, test_access_changes, test_auto_signer_skips_expired, test_migration,
               test_access_changes_persist, test_refusal_store_export_delete):
        try:
            fn()
        except AssertionError as e:
            failed += 1
            print(f"FAIL {fn.__name__}: {e}", flush=True)
    print("all passed" if not failed else f"{failed} failed")
    sys.exit(1 if failed else 0)
