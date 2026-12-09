"""Site master data (site_data.json): conditions, materials, lots, equipment and process parameters.

The simulation reads its parameter values from here, so the payloads, the operator checks and the
web app show the same numbers. web/lib/site_data.json is a copy of the file.
"""
from __future__ import annotations

import datetime as _dt
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
PATH = os.path.join(HERE, "site_data.json")

with open(PATH) as _fh:
    DATA = json.load(_fh)

AS_OF = _dt.date.fromisoformat(DATA["meta"]["asOf"])
MATERIALS = {m["id"]: m for m in DATA["materials"]}
CONDITIONS = {c["id"]: c for c in DATA["storageConditions"]}
ZONES = {z["id"]: z for z in DATA["zones"]}
LOTS = {l["lot"]: l for l in DATA["lots"]}
RECIPE = DATA["airlockRecipe"]


def param(step_id, name):
    """One parameter of a process step, by step id (e.g. 'G3') and name."""
    for phase in DATA["process"]:
        for s in phase["steps"]:
            if s["id"] == step_id:
                return next(p for p in s["params"] if p["name"] == name)
    raise KeyError(step_id)


def recipe_param(step, name):
    s = next(s for s in RECIPE["steps"] if s["step"] == step)
    return next(p for p in s["params"] if p["name"] == name)


def limit_text(p):
    """'15–25 °C', '≥ 10 Pa', '≤ 60 min' or the parameter's text."""
    u = f" {p['uom']}" if p.get("uom") else ""
    if "min" in p and "max" in p:
        return f"{p['min']}–{p['max']}{u}"
    if "max" in p:
        return f"≤ {p['max']}{u}"
    if "min" in p:
        return f"≥ {p['min']}{u}"
    return p.get("text") or str(p.get("target", ""))


def condition_text(cond_id):
    c = CONDITIONS[cond_id]
    t = f"{c['temp']['min']}–{c['temp']['max']} °C"
    return t + (f", ≤ {c['rh']['max']} % RH" if c.get("rh") else "")


def date_check(lot_id):
    """Retest or expiry date of a lot and the days left on the demo date."""
    lot = LOTS[lot_id]
    key = "retest" if lot.get("retest") else "expiry"
    d = _dt.date.fromisoformat(lot[key])
    return key, lot[key], (d - AS_OF).days


def lot_facts(lot_id):
    """Storage and shelf-life facts for a warehouse task line. A dispensed kit line is held to the
    material's dispensed hold condition when it has one (the -20 °C API in a sealed KC-40)."""
    lot = LOTS[lot_id]
    m = MATERIALS[lot["material"]]
    key, date, days = date_check(lot_id)
    cond = m.get("dispensedStorage", m["storage"])
    return {"storageCondition": cond, "storage": condition_text(cond), "pack": m["pack"],
            key: date, "daysLeft": days, "shelfLifeCheck": "warn, under 30 days" if days < 30 else "ok"}
