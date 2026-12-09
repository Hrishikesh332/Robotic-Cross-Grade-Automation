"""site_data.json: every reference resolves, every normal-run connection belongs to a process step,
and the web app's copy is identical.

    .venv/bin/python test_site_data.py
"""
from __future__ import annotations

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
D = json.load(open(os.path.join(HERE, "site_data.json")))
CONN = json.load(open(os.path.join(HERE, "connections.json")))
WEB = os.path.join(HERE, "..", "web", "lib", "site_data.json")

fails = []


def check(ok, what):
    print(("PASS " if ok else "FAIL ") + what)
    if not ok:
        fails.append(what)


mats = {m["id"] for m in D["materials"]}
conds = {c["id"] for c in D["storageConditions"]}
zones = {z["id"] for z in D["zones"]}
srcs = {s["id"] for s in D["sources"]}
equip = {e["id"] for e in D["equipment"]}

check(all(m["storage"] in conds for m in D["materials"]), "every material has a known storage condition")
check(all(l["material"] in mats for l in D["lots"]), "every lot points to a material")
check({p["material"] for p in D["stockPolicy"]} == mats, "every material has exactly one stock policy")
check(all(m.get("equipment") in equip for m in D["materials"] if m["category"] == "spare"), "every spare part belongs to equipment")
check(all(e["zone"] in zones for e in D["equipment"]), "every equipment sits in a known zone")

# the warehouse location hierarchy (sim/wh/master.py) and the handling units
locs = {l["id"]: l for l in D["locations"]}
check(len(locs) == len(D["locations"]), "location ids are unique")
check(all(l["parent"] is None or l["parent"] in locs for l in D["locations"]), "every location's parent exists")
check(all(l.get("zone") in zones | {None} and l.get("condition") in conds | {None} for l in D["locations"]),
      "every location names a known zone and storage condition")
check(all(l.get("equipment") in equip | {None} for l in D["locations"]), "location equipment is known")
check({l["location"] for l in D["lots"]} <= set(locs), "every lot sits at a known location")
check(all(u["location"] in locs and all(c["lot"] in {l["lot"] for l in D["lots"]} for c in u.get("contents", []))
          for u in D["handlingUnits"]), "every handling unit sits at a known location and holds known lots")
check(all(ln["bin"] in locs for k in D["bom"]["kits"] for ln in k["lines"] if ln.get("hu")), "every dispensed kit unit sits in a known bin")

bases = []


def walk(o):
    if isinstance(o, dict):
        if isinstance(o.get("basis"), str):
            bases.append(o["basis"])
        for v in o.values():
            walk(v)
    elif isinstance(o, list):
        for v in o:
            walk(v)


walk(D)
check(all(b in srcs for b in bases), f"all {len(bases)} basis references name a source")

steps = [s for ph in D["process"] for s in ph["steps"]]
used = [c for s in steps for c in s.get("conns", [])]
known = {c["id"] for c in CONN["connections"]}
check(all(c in known for c in used), "process steps name only known connections")
check(all(c in used for c in CONN["runs"]["normal"]), "every normal-run connection belongs to a process step")
check(all(s.get("zone") in zones | {None} for s in steps), "every process step zone is known")
kinds = {p["kind"] for s in steps for p in s["params"]}
check(kinds <= {"reg", "guide", "vendor", "method", "site"}, f"parameter kinds are known: {sorted(kinds)}")

# The kit fits its carrier: every line the YuMi carries is a KC-40 within the design limit, and the
# simulation's item masses and ERP quantities are the same numbers.
sys.path.insert(0, HERE)
import re  # noqa: E402

import scene  # noqa: E402
from layers.erp import LOTS as ERP_LOTS  # noqa: E402

yumi = next(c for c in D["carriers"] if c["id"] == "YUMI-MOMA-1")
limit = next(r["max"] for r in yumi["rules"] if r["name"] == "Gross mass per item")
payload = next(p["max"] for e in D["equipment"] if e["id"] == "YUMI-MOMA-1" for p in e["limits"] if p["name"] == "Payload per arm")
grip = next(r["max"] for r in yumi["rules"] if r["name"] == "Grip width")
kit2 = next(k for k in D["bom"]["kits"] if k["kit"] in yumi["kits"])
check(limit < payload, f"design limit {limit} kg below the rated {payload} kg per arm")
check(all(ln.get("container") == "KC-40" and ln["grossKg"] <= limit for ln in kit2["lines"]),
      f"every kit {kit2['kit']} line is a KC-40 of at most {limit} kg gross")
check(all(abs(ln["grossKg"] - (ln["qty"] + 0.060 + 0.005 + 0.010)) < 1e-9 for ln in kit2["lines"]),
      "gross = net + 60 g container + 5 g inner bag + 10 g outer bag")
check(scene.ITEM[0] * 1000 <= grip, f"KC-40 grip width {scene.ITEM[0] * 1000:.0f} mm within the {grip} mm stroke")
masses = [float(m) for m in re.findall(r'<body name="item_[ab]"[^>]*>\s*<freejoint[^>]*/>\s*<inertial pos="0 0 0" mass="([\d.]+)"', scene.items_xml())]
check([round(m + 0.010, 3) for m in masses] == [ln["grossKg"] for ln in kit2["lines"]], f"scene item masses {masses} + outer bag match the kit")
check([(l["batch"], l["qty"]) for l in ERP_LOTS] == [(ln["lot"], ln["qty"]) for ln in kit2["lines"]], "ERP kit lots and quantities match the kit")
heavy = [ln for k in D["bom"]["kits"] if k is not kit2 for ln in k["lines"] if ln["uom"] == "kg" and ln["qty"] > limit]
check(all("YuMi" not in next(k["carrier"] for k in D["bom"]["kits"] if ln in k["lines"]) for ln in heavy), "lines over the limit never go to the YuMi")

check(os.path.exists(WEB) and open(WEB).read() == open(os.path.join(HERE, "site_data.json")).read(),
      "web/lib/site_data.json is an exact copy")

print("all passed" if not fails else f"{len(fails)} failed")
sys.exit(1 if fails else 0)
