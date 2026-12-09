"""Where things are stored: hazard storage classes (TRGS 510), acids apart from bases, what each
location is for, and the QC lab store that ASSAY-12 draws its consumables from.

    .venv/bin/python test_storage.py

Runs the warehouse domain alone (no physics, fast).
"""
from __future__ import annotations

from sitedata import DATA, MATERIALS
from wh import Warehouse, rules
from wh.master import DEFAULT_CLASS, LOCATIONS, STORAGE_CLASSES, in_area, storage_class


def check(cond, what):
    if not cond:
        raise AssertionError(what)
    print("PASS", what)


def test_master():
    check(all(storage_class(m) in STORAGE_CLASSES for m in MATERIALS.values()), "every material has a known storage class")
    check(all(m.get("chem") in (None, "acid", "base") for m in MATERIALS.values()), "chem is acid, base or not set")
    check(all(not l.classes or set(l.classes) <= STORAGE_CLASSES for l in LOCATIONS.values()), "every location names known storage classes")
    flam = [m["id"] for m in MATERIALS.values() if any(h.startswith(("H224", "H225", "H226")) for h in m.get("hazards", []))]
    check(all(storage_class(MATERIALS[m]) == "3" for m in flam), f"flammable liquids {flam} are class 3")
    corr = [m["id"] for m in MATERIALS.values() if "H314" in m.get("hazards", [])]
    check(all(storage_class(MATERIALS[m]) != DEFAULT_CLASS and MATERIALS[m].get("chem") for m in corr),
          f"skin-corrosive materials {corr} have a hazard class and are marked acid or base")


def test_opening_audit():
    """Every lot in the site data already sits where it may be stored: no fail and no warning."""
    w = Warehouse(lambda: 0.0)
    out = {}
    for l in DATA["lots"]:
        if LOCATIONS[l["location"]].type == "bin":
            c = rules.compatibility("audit", l["lot"], l["lot"], l["location"], w.lots_at(l["location"]))
            out[l["lot"]] = (c.result, c.detail)
    bad = {k: v for k, v in out.items() if v[0] != "pass"}
    check(not bad, f"opening stock audit: {len(out)} lots compatible with their location {bad}")
    check(not any(l["location"] == "WH-R2" for l in DATA["lots"]) and "WH-R2" not in LOCATIONS, "the mixed reagent shelf is gone")
    acids = {l["lot"] for l in DATA["lots"] if MATERIALS[l["material"]].get("chem") == "acid"}
    bases = {l["lot"] for l in DATA["lots"] if MATERIALS[l["material"]].get("chem") == "base"}
    where = {l["lot"]: l["location"] for l in DATA["lots"]}
    check(not ({where[a] for a in acids} & {where[b] for b in bases}), "no acid shares a location with a base")
    qc_owned = [l["lot"] for l in DATA["lots"] if MATERIALS[l["material"]].get("type") == "Reference standard"]
    check(all(in_area(where[r], "QC-ST") for r in qc_owned), f"reference standards {qc_owned} are kept by QC")


def test_putaway():
    w = Warehouse(lambda: 0.0)
    c = lambda lot, dst, near=None: rules.compatibility("putaway", "T", lot, dst, w.lots_at(dst) if near is None else near)
    check(c("NaOH-2610-4", "QC-COR").result == "fail", "a base is refused in the QC acid cabinet")
    check(c("NaOH-2610-4", "WH-COR-A").result == "fail", "a base is refused in the acid compartment")
    check(c("HCl-2609-1", "WH-COR-B").result == "fail", "an acid is refused in the base compartment")
    check(c("NaOH-2610-4", "WH-COR-B", {"TFA-2604"}).result == "fail", "a base is refused next to an acid")
    check(c("TFA-2604", "WH-L1").result == "fail", "a corrosive is refused on open shelving")
    check(c("ACN-2610", "WH-C2").result == "fail", "a flammable liquid is refused outside a flammables cabinet")
    check(c("HV2-2607", "WH-C1").result == "warn", "labware on the single-use shelf is a warning")
    check(c("HCl-2609-1", "QC-COR").result == "pass" and c("L2607-14", "WH-COR-A").result == "pass",
          "HCl in the QC acid cabinet and phenol with the acids pass")
    check(c("TFA-2604", "QC-AL").result == "pass", "a hand-over point is not storage")


def test_issue():
    T = [0.0]
    w = Warehouse(lambda: T[0])
    before = {l["lot"]: w.ledger.lot_qty(l["lot"]) for l in DATA["lots"]}
    moves = w.issue_to_lab("H1", "S-1", conn="S13") + w.issue_to_lab("H2", "S-1", conn="S14")
    want = sum(len(u["lines"]) for u in DATA["labConsumption"])
    check(len(moves) == want and all(m.kind == "CONSUME" and in_area(m.from_loc, "QC-ST") for m in moves),
          f"ASSAY-12 takes {want} lines, all from the QC lab store")
    check({m.lot for m in moves} == {"TIP1K-2607", "DW96-2603", "SF45-2605", "HV2-2604", "TFA-2604", "ACN-2607"},
          "each line comes from the QC working-stock lot, not the warehouse back stock")
    check(all(abs(w.ledger.lot_qty(m.lot) - (before[m.lot] - m.qty)) < 1e-9 for m in moves), "stock goes down by what was used")
    check(not [c for c in w.checks if c["result"] != "pass"], "every issue gate passes")
    check(w.ledger.verify() == (True, None), "issues are in the hash chain")
    # use the QC stock of TFA up: the next run has no ampoule left and the line is refused, not issued
    w.ledger.issue("TFA-2604", w.ledger.lot_qty("TFA-2604"), "QC-COR", reason="test: used up")
    n = len(w.ledger.movements)
    w.issue_to_lab("H2", "S-2", conn="S14")
    short = [c for c in w.checks if c["rule"] == "STOCK" and c["result"] == "fail"]
    check(short and "M-50302" in short[0]["detail"], f"no TFA left: STOCK fails ({short[0]['detail'] if short else ''})")
    check([m.lot for m in w.ledger.movements[n:]] == ["ACN-2607"], "only the line that has stock is issued")


if __name__ == "__main__":
    test_master()
    test_opening_audit()
    test_putaway()
    test_issue()
    print("all passed")
