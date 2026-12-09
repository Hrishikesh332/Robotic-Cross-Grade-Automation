"""Warehouse master data: the location hierarchy and GS1 identifiers (read-only during a run).

Locations come from site_data.json `locations`: site → area → section → bin, plus points (pick
faces, docks, chargers, hand-over sides) and resources (robots that carry stock). A location
inherits its environment zone, storage condition and GLN reference from its parent unless it sets
its own, so a bin is always linked to the zone it sits in and the condition it keeps.

What a location may hold is inherited the same way (rule COMPATIBILITY in rules.py):
  classes   hazard storage classes allowed (TRGS 510, site_data.json `storageClasses`); a material
            without `storageClass` is class 10-13
  chem      "acid" or "base": a compartment that keeps acids apart from bases
  holds     material types or categories the location is meant for

Identifiers follow GS1:
  SGLN   urn:epc:id:sgln:<company prefix>.<location ref>.<extension>   (prefix + ref = 12 digits)
  GRAI   urn:epc:id:grai:<company prefix>.<asset type>.<serial>        (returnable carts and totes)
  SSCC   urn:epc:id:sscc:<company prefix>.<serial reference>           (one-way kit containers)
  LGTIN  urn:epc:class:lgtin:<company prefix>.<item ref>.<lot>
"""
from __future__ import annotations

from dataclasses import dataclass

from sitedata import CONDITIONS, DATA, LOTS, MATERIALS, ZONES

GS1 = "4012345"                     # GS1 example company prefix (7 digits)
TYPES = ("site", "area", "section", "bin", "point", "handover", "resource")
DEFAULT_CLASS = "10-13"             # TRGS 510 classes 10 to 13: not in classes 1 to 8
STORAGE_CLASSES = {c["id"] for c in DATA.get("storageClasses", [])} | {DEFAULT_CLASS}
STOCK_TYPES = ("bin", "point", "resource", "handover")     # types that may hold stock


@dataclass(frozen=True)
class Location:
    id: str
    name: str
    type: str
    parent: str | None
    area: str | None            # the area (WH, MFG, QC) or hand-over (MAL-2) the location belongs to
    zone: str | None
    condition: str | None
    segregation: str | None     # "quarantine": only quarantine, blocked or returned stock
    sloc: str | None            # ERP storage location of the area
    equipment: str | None
    sgln: str
    path: tuple                 # ids from the site down to this location
    note: str | None = None
    classes: tuple | None = None    # hazard storage classes allowed (TRGS 510)
    chem: str | None = None         # "acid" or "base" compartment
    holds: tuple | None = None      # material types or categories the location is for

    def row(self):
        return {"id": self.id, "name": self.name, "type": self.type, "parent": self.parent, "area": self.area,
                "zone": self.zone, "condition": self.condition, "segregation": self.segregation, "sloc": self.sloc,
                "equipment": self.equipment, "sgln": self.sgln, "path": "/".join(self.path)}


def _build(rows):
    raw = {r["id"]: r for r in rows}
    if len(raw) != len(rows):
        raise ValueError("duplicate location id")
    out = {}

    def resolve(lid):
        if lid in out:
            return out[lid]
        r = raw[lid]
        if r["type"] not in TYPES:
            raise ValueError(f"{lid}: unknown location type {r['type']}")
        p = resolve(r["parent"]) if r.get("parent") else None
        area = lid if r["type"] in ("area", "handover") else (p.area if p else None)
        gln = r.get("gln") or (raw[area].get("gln") if area else None) or "00000"
        ext = r.get("ext") or lid.replace("-", "")
        loc = Location(
            id=lid, name=r["name"], type=r["type"], parent=r.get("parent"), area=area,
            zone=r.get("zone") or (p.zone if p else None),
            condition=r.get("condition") or (p.condition if p else None),
            segregation=r.get("segregation") or (p.segregation if p and p.type != "area" else None),
            sloc=r.get("sloc") or (p.sloc if p else None),
            equipment=r.get("equipment"),
            sgln=f"urn:epc:id:sgln:{GS1}.{gln}.{ext}",
            path=(p.path if p else ()) + (lid,), note=r.get("note"),
            classes=tuple(r["classes"]) if r.get("classes") else (p.classes if p else None),
            chem=r.get("chem") or (p.chem if p else None),
            holds=tuple(r["holds"]) if r.get("holds") else (p.holds if p else None))
        if loc.zone and loc.zone not in ZONES:
            raise ValueError(f"{lid}: unknown zone {loc.zone}")
        if loc.condition and loc.condition not in CONDITIONS:
            raise ValueError(f"{lid}: unknown storage condition {loc.condition}")
        if loc.classes and not set(loc.classes) <= STORAGE_CLASSES:
            raise ValueError(f"{lid}: unknown storage class in {loc.classes}")
        if loc.chem not in (None, "acid", "base"):
            raise ValueError(f"{lid}: chem must be acid or base, not {loc.chem}")
        out[lid] = loc
        return loc

    for lid in raw:
        resolve(lid)
    return out


LOCATIONS: dict[str, Location] = _build(DATA["locations"])


def loc(lid):
    try:
        return LOCATIONS[lid]
    except KeyError:
        raise KeyError(f"unknown location {lid}") from None


def children(lid):
    return [l for l in LOCATIONS.values() if l.parent == lid]


def in_area(lid, area):
    return area in loc(lid).path


# ---------------------------------------------------------------- identifiers
def grai(asset_type, serial):
    """Returnable asset: company prefix + asset type must be 12 digits."""
    if len(GS1) + len(asset_type) != 12 or not asset_type.isdigit():
        raise ValueError(f"GRAI asset type {asset_type!r} must make 12 digits with the company prefix")
    return f"urn:epc:id:grai:{GS1}.{asset_type}.{serial}"


def sscc(serial_ref):
    """Logistic unit: company prefix + serial reference (extension digit first) must be 17 digits."""
    if len(GS1) + len(serial_ref) != 17 or not serial_ref.isdigit():
        raise ValueError(f"SSCC serial reference {serial_ref!r} must make 17 digits with the company prefix")
    return f"urn:epc:id:sscc:{GS1}.{serial_ref}"


def lgtin(lot_id):
    m = LOTS[lot_id]["material"]
    item = "0" + "".join(ch for ch in m if ch.isdigit()).rjust(5, "0")
    return f"urn:epc:class:lgtin:{GS1}.{item}.{lot_id}"


def material_of(lot_id):
    return MATERIALS[LOTS[lot_id]["material"]]


def uom_of(lot_id):
    return material_of(lot_id)["uom"]


def storage_class(material):
    """Hazard storage class of a material record (TRGS 510); class 10-13 when it names none."""
    return material.get("storageClass") or DEFAULT_CLASS
