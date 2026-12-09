"""GMP rule gates of the warehouse. Pure functions: facts in, one Check out. Nothing is changed here.

Every gate run is stored (pass, warn or fail), so the record shows that a rule was applied, not
only when it failed. A gate is the moment a rule is applied:

  task_create   WMS creates a warehouse task (kit pick, replenishment, return)
  pick          the carrier is about to take the stock
  dispatch      custody leaves the warehouse (checkpoint 1a); status is checked again here,
                because a lot can go on hold after picking
  putaway       stock is placed in a location
  hold          a QA hold reaches the warehouse
  issue         QC takes consumables from its lab store for a test (site_data.json `labConsumption`)

Rules and where they come from (research notes in web/lib/content.ts, data model §12):
  STATUS        only released stock is picked, carried by a robot or dispatched (GMP warehouse practice)
  FEFO          first-expiry-first-out across released lots of the same material
  SHELF_LIFE    retest or expiry date not passed; warn under 30 days
  STORAGE       the location keeps the material's storage condition (temperature must fit; humidity
                and light stricter than the location are a warning, the pack may protect them). A
                dispensed, sealed kit container is held to the material's dispensed hold condition
                (`dispensedStorage`), e.g. the -20 °C API once it is weighed into a KC-40
  SEGREGATION   quarantine areas hold only quarantine, blocked or returned stock, and the reverse
  CARRIER       the carrier's limits (gross mass per item, payload) from site_data.json `carriers`
  SEAL          the seal is applied and intact when custody changes hands
  COMPATIBILITY hazardous substances only where they may be stored: the location's storage classes
                (TRGS 510), acids never in a base compartment or next to a base (and the reverse); a
                material outside what the location is for (`holds`) is a warning
  STOCK         enough released stock at the point of use for what the step needs
  PAYLOAD       the robot's own check of each unit it picked: the grasp held (finger touch sensors and
                jaw gap) and the gross weight on the wrist force sensor matches EWM's within the
                tolerance. A unit nobody weighed fails, so a dispatch never rests on an unchecked unit
"""
from __future__ import annotations

import datetime as _dt
from dataclasses import asdict, dataclass

from sitedata import AS_OF, CONDITIONS, DATA, LOTS

from .master import loc, material_of, storage_class

PASS, WARN, FAIL = "pass", "warn", "fail"
SHELF_WARN_DAYS = 30
CARRIERS = {c["id"]: c for c in DATA["carriers"]}


@dataclass
class Check:
    gate: str
    rule: str
    subject: str        # task, unit or lot the rule was applied to
    result: str
    detail: str
    basis: str = ""
    lot: str | None = None

    @property
    def ok(self):
        return self.result != FAIL

    def row(self):
        return asdict(self)


def _date(lot):
    key = "retest" if lot.get("retest") else ("expiry" if lot.get("expiry") else None)
    return (key, _dt.date.fromisoformat(lot[key])) if key else (None, None)


def status(gate, subject, lot_id, status_now):
    ok = status_now == "released"
    return Check(gate, "STATUS", subject, PASS if ok else FAIL,
                 f"{lot_id} is {status_now}" + ("" if ok else "; only released stock may move on"),
                 "GMP · quarantine before release, status checked at pick and at dispatch", lot_id)


def fefo(gate, subject, lot_id, lot_status, free=None):
    """lot_status: callable lot -> current status, so a lot on hold is not offered as the earlier one.
    free: callable lot -> stock not yet dispensed into a unit, so a lot used up by dispensing is not
    offered as the earlier one either (default: the lot quantity in site data)."""
    mat = LOTS[lot_id]["material"]
    _, mine = _date(LOTS[lot_id])
    rivals = [l for l in DATA["lots"] if l["material"] == mat and l["lot"] != lot_id
              and lot_status(l["lot"]) == "released" and ((free(l["lot"]) if free else (l["qty"] or 0)) > 1e-9)]
    earlier = [l["lot"] for l in rivals if mine and _date(l)[1] and _date(l)[1] < mine]
    if earlier:
        return Check(gate, "FEFO", subject, FAIL, f"{', '.join(earlier)} expires before {lot_id}; pick it first "
                     "or record a lead override with a reason", "FEFO at pick", lot_id)
    n = len(rivals) + 1
    spent = [l["lot"] for l in DATA["lots"] if free and l["material"] == mat and l["lot"] != lot_id
             and lot_status(l["lot"]) == "released" and free(l["lot"]) <= 1e-9 and mine and _date(l)[1] and _date(l)[1] < mine]
    if spent:
        return Check(gate, "FEFO", subject, PASS, f"{lot_id} is next by FEFO; {', '.join(spent)} expires first but is all "
                     "dispensed already", "FEFO at pick", lot_id)
    return Check(gate, "FEFO", subject, PASS, f"{lot_id} is the first to expire of {n} released lot{'s' * (n > 1)} of {mat}",
                 "FEFO at pick", lot_id)


def shelf_life(gate, subject, lot_id, on=None):
    key, d = _date(LOTS[lot_id])
    if not d:
        return Check(gate, "SHELF_LIFE", subject, PASS, f"{lot_id} has no retest or expiry date", "Material master", lot_id)
    days = (d - (on or AS_OF)).days
    res = FAIL if days < 0 else (WARN if days < SHELF_WARN_DAYS else PASS)
    return Check(gate, "SHELF_LIFE", subject, res, f"{key} {d.isoformat()}, {days} days left", "Material master", lot_id)


def storage(gate, subject, lot_id, location_id, dispensed=False):
    """dispensed: the stock is in a sealed kit container, held to the material's dispensed hold condition."""
    L = loc(location_id)
    m = material_of(lot_id)
    cond = m.get("dispensedStorage", m["storage"]) if dispensed else m["storage"]
    need = CONDITIONS[cond]
    if L.type == "resource" or not L.condition:
        return Check(gate, "STORAGE", subject, PASS, f"{location_id} is a carrier, so out-of-storage time is checked at 1c",
                     "Storage condition", lot_id)
    have = CONDITIONS[L.condition]
    if have["temp"]["min"] < need["temp"]["min"] or have["temp"]["max"] > need["temp"]["max"]:
        return Check(gate, "STORAGE", subject, FAIL,
                     f"{location_id} keeps {have['temp']['min']}–{have['temp']['max']} °C, {m['id']} needs "
                     f"{need['temp']['min']}–{need['temp']['max']} °C", need.get("basis", ""), lot_id)
    soft = []
    if need.get("rh") and (not have.get("rh") or have["rh"]["max"] > need["rh"]["max"]):
        soft.append(f"humidity ≤ {need['rh']['max']} % needed, location allows {have['rh']['max'] if have.get('rh') else 'any'} %")
    if need.get("light", "Normal") != "Normal" and have.get("light", "Normal") == "Normal":
        soft.append(f"{need['light'].lower()} needed, location is not dark")
    if soft:
        return Check(gate, "STORAGE", subject, WARN, f"At {location_id}, " + "; ".join(soft) + ". Relies on the pack",
                     need.get("basis", ""), lot_id)
    held = f" (dispensed hold, {m['dispensedHoldH']} h at most)" if cond != m["storage"] and m.get("dispensedHoldH") else ""
    return Check(gate, "STORAGE", subject, PASS, f"{location_id} keeps {L.condition} for {cond}{held}", need.get("basis", ""), lot_id)


def segregation(gate, subject, lot_id, location_id, stock_status):
    q = loc(location_id).segregation == "quarantine"
    if q and stock_status == "released" and gate != "hold":
        return Check(gate, "SEGREGATION", subject, FAIL, f"released {lot_id} must not go into quarantine area {location_id}",
                     "GMP · physical or system segregation", lot_id)
    if not q and stock_status in ("quarantine", "blocked") and loc(location_id).type == "bin":
        return Check(gate, "SEGREGATION", subject, WARN, f"{stock_status} {lot_id} at {location_id}, held by system status only",
                     "GMP · physical or system segregation", lot_id)
    return Check(gate, "SEGREGATION", subject, PASS, f"{stock_status} stock at {location_id}", "GMP · segregation", lot_id)


def carrier(gate, subject, carrier_id, gross_kg, statuses):
    """Carrier limits from site data: per-item gross mass (YuMi) or payload (LD-90), and released stock only."""
    c = CARRIERS.get(carrier_id)
    if not c:
        return Check(gate, "CARRIER", subject, FAIL, f"{carrier_id} is not a known carrier", "Carrier rule")
    limits = {r["name"]: r for r in c["rules"]}
    lim = limits.get("Gross mass per item") or limits.get("Payload") or limits.get("Cart load")
    if any(s != "released" for s in statuses):
        return Check(gate, "CARRIER", subject, FAIL, f"{carrier_id} carries released stock only", DATA["carrierRule"][:80])
    if lim and gross_kg is not None and gross_kg > lim["max"]:
        return Check(gate, "CARRIER", subject, FAIL, f"{gross_kg:g} kg over the {lim['name'].lower()} of {lim['max']} kg on {carrier_id}",
                     lim.get("note") or lim.get("basis", ""))
    txt = f"{gross_kg:g} kg within {lim['name'].lower()} {lim['max']} kg on {carrier_id}" if lim and gross_kg is not None \
        else f"{carrier_id} accepts it"
    return Check(gate, "CARRIER", subject, PASS, txt, (lim or {}).get("note") or (lim or {}).get("basis", ""))


def seal(gate, subject, seal_no, state):
    ok = state == "intact"
    return Check(gate, "SEAL", subject, PASS if ok else FAIL, f"seal {seal_no or 'none'} {state}",
                 "Custody · sealed kit between 1a and 1c")


def compatibility(gate, subject, lot_id, location_id, neighbours=()):
    """Hazard storage at a bin. neighbours: lot ids already stored at that location."""
    L = loc(location_id)
    m = material_of(lot_id)
    basis = "TRGS 510 · storage classes and storing them together"
    if L.type != "bin":
        return Check(gate, "COMPATIBILITY", subject, PASS, f"{location_id} is a {L.type}, not a storage bin", basis, lot_id)
    cls, chem = storage_class(m), m.get("chem")
    if L.classes and cls not in L.classes:
        return Check(gate, "COMPATIBILITY", subject, FAIL, f"{m['id']} is storage class {cls}; {location_id} takes class "
                     f"{', '.join(L.classes)} only", basis, lot_id)
    if L.chem and chem != L.chem:
        return Check(gate, "COMPATIBILITY", subject, FAIL, f"{location_id} is the {L.chem} compartment; {m['id']} is "
                     f"{'a ' + chem if chem else 'neither acid nor base'}", basis, lot_id)
    clash = sorted({n for n in neighbours if n != lot_id and chem and material_of(n).get("chem") not in (None, chem)})
    if clash:
        return Check(gate, "COMPATIBILITY", subject, FAIL, f"{m['id']} is a {chem}; {', '.join(clash)} at {location_id} "
                     f"{'is a' if len(clash) == 1 else 'are'} {material_of(clash[0])['chem']}; acids and bases are kept apart",
                     basis, lot_id)
    if L.holds and m.get("type") not in L.holds and m["category"] not in L.holds:
        return Check(gate, "COMPATIBILITY", subject, WARN, f"{location_id} is for {', '.join(L.holds)}, not {m.get('type') or m['category']}",
                     "Site storage plan", lot_id)
    return Check(gate, "COMPATIBILITY", subject, PASS, f"class {cls}{f', {chem}' if chem else ''} fits {location_id}", basis, lot_id)


def stock(gate, subject, material, need, uom, where, lot_id=None, have=0.0):
    """Enough released stock of a material at the point of use: the lot chosen and what it holds."""
    ok = lot_id is not None and have + 1e-9 >= need
    detail = (f"{lot_id} has {have:g} {uom} at {where}, {need:g} needed" if lot_id else
              f"no released lot of {material} at {where} holds {need:g} {uom}; refill from the warehouse")
    return Check(gate, "STOCK", subject, PASS if ok else FAIL, detail, "Point-of-use stock", lot_id)


def payload(gate, subject, lot_id, weighing, tol):
    """The robot's grasp and weight check of one unit (wrist force sensor against EWM's gross weight)."""
    if not weighing:
        return Check(gate, "PAYLOAD", subject, FAIL, f"{subject} has no weight check from the robot",
                     "Robot payload check at pick", lot_id)
    kg, exp = weighing["measuredKg"], weighing["expectedKg"]
    dev = (kg - exp) / exp * 100 if exp else 0.0
    grip = weighing.get("grasp", True)
    ok = grip and abs(kg - exp) <= tol * exp + 1e-9
    detail = (f"{subject} weighs {kg:.3f} kg on the wrist force sensor, EWM expects {exp:.3f} kg "
              f"({dev:+.0f} %, limit ±{tol * 100:.0f} %)" + ("" if grip else "; the grasp did not hold"))
    return Check(gate, "PAYLOAD", subject, PASS if ok else FAIL, detail, "Robot payload check at pick (VDA 5050 state)", lot_id)
