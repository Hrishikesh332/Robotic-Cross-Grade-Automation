"""The MES batch record (ebr.py) against the master recipe, for every run.

    .venv/bin/python test_ebr.py

normal : every phase recorded, every value within its limit, two people on every two-person step,
         every handover with its event and signer, the three clocks stopped within their limits,
         bioburden open at BR and closed by its LIMS result (M10) before QA disposition, BR signed and
         the record complete. (QA disposition and QP certification: test_release.py.)
B      : the repeated airlock cycle is an exception on the 1b phase, linked to the deviation draft (B6).
A      : the kit never reaches the line: the record is held, with a deviation linked to A7.
reject : 1c rejected: the record is held, with a deviation on the 1c phase.
"""
from __future__ import annotations

import sys

from ebr import CLOCKS, PHASES
from runs import run

fails = []


def check(ok, what):
    print(("PASS " if ok else "FAIL ") + what)
    if not ok:
        fails.append(what)


def rules(b):
    return {r["id"]: r["status"] for r in b["rbe"]["rules"]}


r = run("normal")
b = r.sc.ebr.snapshot()
ph = b["phases"]
check(b["state"] == "complete" and b["review"]["status"] == "signed", f"normal: record complete and BR signed ({b['state']})")
check(all(ph[p]["s"] in ("done", "open") for p in PHASES), "normal: every phase of the control recipe recorded")
m08 = next(m["payload"] for m in r.msgs if m["type"] == "msg" and m["conn"] == "M08")
check(m08["exceptions"]["open"] == 1, f"normal: at BR only the bioburden result is open ({m08['exceptions']})")
check(not any(ph[p]["s"] == "open" for p in PHASES) and ph["P3.5.4"]["s"] == "done"
      and ph["P3.5.4"]["v"]["Bioburden before filtration"] == 2, "normal: the bioburden result (M10) closed P3.5.4")
check(not any(ok is False for e in ph.values() for ok in (e.get("ok") or {}).values()), "normal: every value within its limit")
two = [p for p, (_, _, d) in PHASES.items() if d["sign"] == "perform-verify" and not d.get("seeded")]
check(all(ph[p].get("by") and ph[p].get("vb") and ph[p]["by"] != ph[p]["vb"] for p in two), f"normal: {len(two)} two-person steps by two people")
check(all(b["clocks"][c].get("stop") is not None for c in CLOCKS), "normal: every clock stopped")
check(rules(b) == {"RB1": "pass", "RB2": "pass", "RB3": "pass", "RB4": "pass", "RB5": "pass", "RB6": "pass", "RB7": "pass"},
      f"normal: review rules {rules(b)}")
check(b["filler"]["state"] == "COMPLETE" and len(b["checks"]) == 16, "normal: filler COMPLETE after 16 fill-weight checks")
check(97.0 <= ph["P6.1.1"]["v"]["Yield"] <= 100.5, f"normal: yield {ph['P6.1.1']['v']['Yield']} %")
check(r.sc.erp.processOrder.get("batchRecord", "").startswith("Reviewed"), "normal: ERP knows the record is reviewed (M09)")

r = run("B")
b = r.sc.ebr.snapshot()
dev = [e for e in b["exceptions"] if e["phase"] == "P2.2.3"]
check(b["phases"]["P2.2.3"]["s"] == "exception" and dev and dev[0]["ref"] == "B6", "B: repeated airlock cycle is an exception linked to B6")
check(b["state"] == "complete" and rules(b)["RB3"] == "attention" and rules(b)["RB6"] == "pass", f"B: reviewed with the exception assessed {rules(b)}")

r = run("A")
b = r.sc.ebr.snapshot()
check(b["state"] == "held" and any(e["ref"] == "A7" and e["severity"] == "deviation" for e in b["exceptions"]), "A: record held, deviation linked to A7")
check(b["phases"]["P3.3.1"]["s"] == "waiting", "A: the API addition waits for a released lot")

r = run("reject")
b = r.sc.ebr.snapshot()
check(b["state"] == "held" and b["phases"]["P2.2.4"]["s"] == "exception", "reject: record held, 1c phase is an exception")

print("all passed" if not fails else f"{len(fails)} failed")
sys.exit(1 if fails else 0)
