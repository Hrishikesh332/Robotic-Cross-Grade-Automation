"""Every connection in sim/connections.json fires, in order within its step, with the right metadata.

    .venv/bin/python test_connections.py     # or: .venv/bin/python -m pytest test_connections.py

Runs normal, exception A, exception B and exception D headless. For each run:
- every id in `runs` for that run fires exactly once (A: the A ids; B: the normal ids plus the B ids, but
  not the QP's M14 and M15, because the open deviation keeps the batch on hold);
- within each brief step, the ids fire in the order `runs` lists them;
- every `msg` has a `conn` whose from, to, kind and standard match connections.json;
- the final ERP state matches PROTOCOL.md "Changes, version 3".
"""
from __future__ import annotations

import json
import os
import sys
from collections import defaultdict

from runs import run
from test_headless import erp_final_ok

HERE = os.path.dirname(os.path.abspath(__file__))
SPEC = json.load(open(os.path.join(HERE, "connections.json")))
CONN = {c["id"]: c for c in SPEC["connections"]}
RUNS = SPEC["runs"]
QP_ONLY = ("M14", "M15")    # QP certification: only when QA releases the batch (not in B, where it stays on hold)


def check(label, r, expected, kind):
    msgs = [m for m in r.msgs if m["type"] == "msg"]
    fired = [m["conn"] for m in msgs]
    problems = []
    for m in msgs:
        c = CONN.get(m.get("conn"))
        if c is None:
            problems.append(f"unknown conn {m.get('conn')}")
            continue
        for k in ("from", "to", "kind", "standard"):
            if m[k] != c[k]:
                problems.append(f"{m['conn']} {k} {m[k]!r} != {c[k]!r}")
    missing = [c for c in expected if c not in fired]
    dupes = sorted({c for c in fired if fired.count(c) > 1})
    if missing:
        problems.append("missing " + " ".join(missing))
    if dupes:
        problems.append("fired more than once " + " ".join(dupes))
    by_step = defaultdict(list)
    for c in expected:
        by_step[CONN[c]["step"]].append(c)
    for step, ids in by_step.items():
        got = [c for c in fired if c in ids]
        if got != [c for c in ids if c in got]:
            problems.append(f"step {step} out of order: {' '.join(got)}")
    try:
        erp_final_ok(r.sc, kind)
    except AssertionError as e:
        problems.append(f"ERP final state: {e}")
    erp = r.sc.erp.snapshot()
    print(f"{label}: {len(msgs)} msgs, {sum(c in fired for c in expected)}/{len(expected)} expected ids fired, "
          f"outcome {r.sc.outcome}, sim {r.sc.t:.1f} s")
    print("   order " + " ".join(fired))
    print(f"   ERP   order {erp['processOrder']['status']}, docs " +
          ", ".join(f"{d['id']}/{d['mvt']}" for d in erp["materialDocs"]) +
          "; stock " + ", ".join(f"{s['batch']} {s['sloc']} {s['type']}" for s in erp["stock"]) +
          "; lot 03 " + next(l["status"] for l in erp["inspectionLots"] if l["type"] == "03"))
    print("   " + ("PASS" if not problems else "FAIL: " + "; ".join(problems)))
    return problems


def run_normal():
    return check("normal", run("normal"), RUNS["normal"], "normal")


def run_A():
    # A injected on the way to the airlock (after the 313 posting): 313, 314, 344
    return check("exception A", run("A", at=("to_airlock", 6.0)), RUNS["exceptionA"], "A")


def run_A_early():
    # A injected while picking (before 1a, so no 313): only 344
    return check("exception A (picking)", run("A", at=("picking", 22.0)), RUNS["exceptionA"], "A")


def run_B():
    # the repeated cycle leaves deviation B6 open in QMS, so QA holds the batch and the QP is never asked
    r = run("B", at=("airlock_cycle", 4.0))
    problems = check("exception B", r, [c for c in RUNS["normal"] if c not in QP_ONLY] + RUNS["exceptionB"], "B")
    return problems + [f"{c} fired, but the batch is on hold" for c in QP_ONLY if c in r.fired]


def run_D():
    # HU-24117-02 dispensed short, injected while the MoMa drives to KDX: 1a blocked, only 344
    return check("exception D", run("D"), RUNS["exceptionD"], "D")


def test_normal():
    assert not run_normal()


def test_exception_A():
    assert not run_A()


def test_exception_A_early():
    assert not run_A_early()


def test_exception_B():
    assert not run_B()


def test_exception_D():
    assert not run_D()


if __name__ == "__main__":
    bad = sum(bool(f()) for f in (run_normal, run_A, run_A_early, run_B, run_D))
    print("all passed" if not bad else f"{bad} run(s) failed")
    sys.exit(1 if bad else 0)
