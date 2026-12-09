"""Read the site history database (sim/data/site.db) from the command line.

    .venv/bin/python history.py                  # all runs, one line each
    .venv/bin/python history.py run 3            # the full timeline of run 3
    .venv/bin/python history.py lot L2402-11     # everything about one batch, across runs
    .venv/bin/python history.py stock            # where every batch is now, per run
    .venv/bin/python history.py export 3 > run3.json
    .venv/bin/python history.py sql "SELECT conn, count(*) FROM messages GROUP BY conn"

Add --db PATH to read another database. Safe to run while the server is recording.
"""
from __future__ import annotations

import argparse
import json
import sys

from store import DEFAULT_DB, Store


def table(rows, cols=None):
    if not rows:
        print("  (none)")
        return
    cols = cols or list(rows[0].keys())
    w = {c: min(48, max(len(c), *(len(str(r.get(c, "") if r.get(c) is not None else "")) for r in rows))) for c in cols}
    print("  " + "  ".join(c.ljust(w[c]) for c in cols))
    print("  " + "  ".join("-" * w[c] for c in cols))
    for r in rows:
        print("  " + "  ".join(str("" if r.get(c) is None else r.get(c))[:48].ljust(w[c]) for c in cols))


def show_run(st, rid):
    rec = st.run_record(rid)
    r = rec["run"]
    if not r:
        sys.exit(f"no run {rid}")
    print(f"Run {r['id']} · {r['started_at']} · {r['mode']} · outcome {r['outcome']} · {r['sim_duration']} s sim · "
          f"{r['message_count']} messages" + (f" · injected {r['injected']}" if r["injected"] else ""))
    print("\nWho did what")
    table(rec["actions"], ["t", "cmd", "checkpoint", "user", "auto", "detail"])
    print("\nCustody chain (EPCIS 2.0)")
    table(rec["custody"], ["t", "checkpoint", "biz_step", "disposition", "read_point", "signed_by", "seal"])
    print("\nWarehouse tasks (EWM)")
    table(rec["warehouseTasks"], ["t", "wt", "product", "batch", "qty", "uom", "src_bin", "dst_bin"])
    print("\nTransport orders")
    table(rec["transportOrders"], ["t", "order_id", "leg", "carrier", "status", "priority"])
    print("\nERP material documents")
    table(rec["erp"]["materialDocs"], ["t", "doc", "mvt", "text", "conn"])
    print("\nERP stock ledger")
    table(rec["erp"]["stock"], ["t", "conn", "material", "batch", "qty", "uom", "sloc", "stock_type"])
    print("\nERP status history")
    table(rec["erp"]["status"], ["t", "conn", "object_type", "object_id", "status"])
    if rec["exceptions"]:
        print("\nExceptions")
        table(rec["exceptions"])
    print("\nMessages between layers")
    table(rec["messages"], ["seq", "t", "conn", "from_layer", "to_layer", "standard", "summary"])
    tele = rec["telemetry"]
    print(f"\nTelemetry: {len(tele)} samples for {len({x['robot_id'] for x in tele})} robots; "
          f"equipment state changes: {len(rec['equipment'])}")
    print("\nRobot travel")
    table(rec["travel"], ["robot_id", "samples", "distance_m", "battery_start", "battery_end", "energy_wh"])
    print("\nYuMi grasps (wrist force sensor weight check)")
    table(rec["grasps"], ["t", "item", "hu", "lot", "place", "attempt", "ok", "grip_n", "kg", "expect_kg"])
    sens = {}
    for s in rec["sensors"]:
        sens[(s["device"], s["sensor"])] = sens.get((s["device"], s["sensor"]), 0) + 1
    print(f"\nSensors: {len(rec['sensors'])} readings from {len(sens)} sensors; arm motion: {len(rec['arms'])} samples; "
          f"people: {len(rec['people'])} positions; batch record: {len(rec['mes'])} changes")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--db", default=DEFAULT_DB)
    ap.add_argument("what", nargs="?", default="runs", choices=["runs", "run", "lot", "stock", "export", "sql"])
    ap.add_argument("arg", nargs="?")
    a = ap.parse_args()
    st = Store(a.db, source="reader")
    if a.what == "runs":
        table(st.runs(500)[::-1])
    elif a.what == "run":
        show_run(st, int(a.arg or st.runs(1)[0]["id"]))
    elif a.what == "export":
        print(json.dumps(st.run_record(int(a.arg or st.runs(1)[0]["id"])), ensure_ascii=False, indent=1))
    elif a.what == "lot":
        tr = st.lot_trace(a.arg or "L2402-11")
        for k in ("warehouseTasks", "stock", "status", "custody"):
            print(f"\n{k}")
            table(tr[k])
    elif a.what == "stock":
        table(st.query("SELECT run_id, material, batch, qty, uom, sloc, stock_type, conn, t FROM v_stock_now ORDER BY run_id, batch"))
    elif a.what == "sql":
        table(st.query(a.arg))


if __name__ == "__main__":
    main()
