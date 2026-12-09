"""Inventory ledger, handling units and seals.

Stock is a set of quants: (lot, location, unit, status) → quantity. A quant in a handling unit sits
wherever the unit's outermost parent is. Quants never change in place: every change is a Movement
with a from side and a to side (double entry), appended to the ledger and chained by hash:

    hash = sha256(previous hash + canonical JSON of the movement)

so the stock at any time is the opening balance plus the movements up to then, and any edit of a
past movement breaks the chain (ALCOA+, EU GMP Annex 11 §9). A correction is a new movement that
points to the one it reverses; nothing is deleted.

Movement kinds
  STAGE      dispensed or picked stock into a handling unit          (pick confirmation)
  UNIT_MOVE  a handling unit with its contents moves to a location    (robot or person carries it)
  UNLOAD     a unit is taken out of its parent unit                   (cart unloaded at the airlock)
  LOAD       a unit is put into a parent unit                         (airlock fills the clean-side cart)
  STATUS     same place, new stock status (hold, dispatch, receive, release)
  CONSUME    leaves the books: issued to the process order            (from side only)
  RECEIVE    enters the books: goods receipt                          (to side only)
  REVERSAL   undoes an earlier movement                               (reverses_id set)
"""
from __future__ import annotations

import hashlib
import json
from dataclasses import asdict, dataclass, field

from sitedata import DATA, LOTS

from .master import GS1, grai, loc, sscc, uom_of

GENESIS = "0" * 64
STATUSES = ("released", "quarantine", "blocked", "in_transfer")
EPS = 1e-9


@dataclass
class Movement:
    id: str
    seq: int
    t: float
    kind: str
    lot: str
    material: str
    qty: float
    uom: str
    from_loc: str | None
    from_unit: str | None
    from_status: str | None
    to_loc: str | None
    to_unit: str | None
    to_status: str | None
    task: str | None = None
    transport: str | None = None
    conn: str | None = None
    user: str | None = None
    reason: str | None = None
    reverses: str | None = None
    prev_hash: str = GENESIS
    hash: str = ""

    def body(self):
        d = asdict(self)
        d.pop("hash")
        return d

    def row(self):
        return asdict(self)


def chain_hash(prev, body):
    """Quantities and times are hashed as floats, so a movement read back from SQLite (REAL) hashes the same."""
    norm = {k: float(v) if k in ("t", "qty") and v is not None else v for k, v in body.items()}
    canon = json.dumps({**norm, "prev_hash": prev}, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)
    return hashlib.sha256((prev + canon).encode()).hexdigest()


@dataclass
class Unit:
    id: str
    type: str                   # cart, tote, container
    name: str
    epc: str
    returnable: bool
    location: str | None        # own location; None while inside a parent
    parent: str | None = None
    gross_kg: float | None = None
    max_kg: float | None = None
    clean: str | None = None
    seal: str | None = None     # seal number while sealed
    note: str | None = None
    history: list = field(default_factory=list)

    def row(self):
        d = asdict(self)
        d.pop("history")
        return d


@dataclass
class Seal:
    seal_no: str
    units: list
    applied_t: float
    applied_by: str
    state: str = "intact"       # intact, broken, reported_broken
    broken_t: float | None = None
    broken_by: str | None = None
    reason: str | None = None

    def row(self):
        return asdict(self)


class Ledger:
    """Holds quants, units and seals, and appends movements. Emits every change to `emit`."""

    def __init__(self, clock, emit):
        self.clock = clock
        self.emit = emit
        self.reset()

    # ------------------------------------------------------------ opening balance
    def reset(self):
        self.quants: dict[tuple, float] = {}
        self.movements: list[Movement] = []
        self.units: dict[str, Unit] = {}
        self.seals: dict[str, Seal] = {}
        self.lot_status = {l["lot"]: l["status"] for l in DATA["lots"]}
        self.head = GENESIS
        for u in DATA["handlingUnits"]:
            self.units[u["id"]] = Unit(
                id=u["id"], type=u["type"], name=u["name"], epc=grai(u["assetType"], u["id"]), returnable=True,
                location=u["location"], gross_kg=u.get("grossKg"), max_kg=u.get("maxKg"), clean=u.get("clean"),
                note=u.get("note"))
        # kit containers dispensed before the run: the kit lines of site_data.json `bom` that name a unit
        for k in DATA["bom"]["kits"]:
            for n, ln in enumerate(l for l in k["lines"] if l.get("hu")):
                hu = ln["hu"]
                serial = "0" + "".join(ch for ch in hu if ch.isdigit()).rjust(9, "0")
                self.units[hu] = Unit(id=hu, type="container", name=f"Kit container {ln['container']}", epc=sscc(serial),
                                      returnable=False, location=ln["bin"], gross_kg=ln["grossKg"],
                                      note=f"Dispensed for {DATA['bom']['order']}, kit {k['kit']}")
        in_units = {}
        for u in DATA["handlingUnits"]:
            for c in u.get("contents", []):
                in_units.setdefault(c["lot"], []).append((u["id"], c["qty"]))
        for k in DATA["bom"]["kits"]:
            for ln in k["lines"]:
                if ln.get("hu"):
                    in_units.setdefault(ln["lot"], []).append((ln["hu"], ln["qty"]))
        for l in DATA["lots"]:
            loose = (l["qty"] or 0) - sum(q for _, q in in_units.get(l["lot"], []))
            if loose < -EPS:
                raise ValueError(f"{l['lot']}: units hold more than the lot")
            if loose > EPS or not in_units.get(l["lot"]):
                self.quants[(l["lot"], l["location"], None, l["status"])] = round(loose, 6)
            for uid, q in in_units.get(l["lot"], []):
                self.quants[(l["lot"], None, uid, l["status"])] = q
        self.opening = self.balance()

    # ------------------------------------------------------------ reading
    def where(self, unit_id):
        """Physical location of a unit: its own, or its outermost parent's."""
        u = self.units[unit_id]
        while u.parent:
            u = self.units[u.parent]
        return u.location

    def top(self, unit_id):
        u = self.units[unit_id]
        while u.parent:
            u = self.units[u.parent]
        return u.id

    def nested(self, unit_id):
        """The unit and every unit inside it."""
        out = [unit_id]
        for u in self.units.values():
            if u.parent == unit_id:
                out += self.nested(u.id)
        return out

    def contents(self, unit_id, deep=True):
        ids = set(self.nested(unit_id)) if deep else {unit_id}
        return [(k, q) for k, q in self.quants.items() if k[2] in ids and q > EPS]

    def balance(self):
        """Every quant with its physical location, as plain rows."""
        rows = []
        for (lot, l, unit, st), q in sorted(self.quants.items(), key=lambda kv: (kv[0][0], str(kv[0][1]), str(kv[0][2]))):
            if q <= EPS:
                continue
            rows.append({"lot": lot, "material": LOTS[lot]["material"], "location": self.where(unit) if unit else l,
                         "unit": unit, "status": st, "qty": round(q, 6), "uom": uom_of(lot)})
        return rows

    def lot_qty(self, lot):
        return sum(q for k, q in self.quants.items() if k[0] == lot)

    def gross_kg(self, unit_id):
        u = self.units[unit_id]
        if u.gross_kg is not None and u.type != "cart":
            return u.gross_kg
        return round(sum(self.gross_kg(c.id) for c in self.units.values() if c.parent == unit_id), 4)

    # ------------------------------------------------------------ writing
    def _post(self, kind, lot, qty, frm, to, **ctx):
        """frm and to are (location, unit, status) or None. Moves qty and appends one movement."""
        if qty <= EPS:
            raise ValueError(f"{kind} {lot}: quantity must be positive")
        if frm:
            key = (lot, frm[0] if not frm[1] else None, frm[1], frm[2])
            have = self.quants.get(key, 0.0)
            if have + EPS < qty:
                raise ValueError(f"{kind} {lot}: {qty} wanted, {have} at {frm}")
            self.quants[key] = round(have - qty, 9)
            if self.quants[key] <= EPS:
                del self.quants[key]
        if to:
            if to[2] not in STATUSES:
                raise ValueError(f"unknown stock status {to[2]}")
            key = (lot, to[0] if not to[1] else None, to[1], to[2])
            self.quants[key] = round(self.quants.get(key, 0.0) + qty, 9)
        m = Movement(id=f"WM-{len(self.movements) + 1:06d}", seq=len(self.movements) + 1, t=round(self.clock(), 2),
                     kind=kind, lot=lot, material=LOTS[lot]["material"], qty=round(qty, 6), uom=uom_of(lot),
                     from_loc=self._phys(frm), from_unit=frm[1] if frm else None, from_status=frm[2] if frm else None,
                     to_loc=self._phys(to), to_unit=to[1] if to else None, to_status=to[2] if to else None,
                     prev_hash=self.head, **ctx)
        m.hash = chain_hash(self.head, m.body())
        self.head = m.hash
        self.movements.append(m)
        self.emit("movement", m.row())
        return m

    def _phys(self, side):
        if not side:
            return None
        return self.where(side[1]) if side[1] else side[0]

    def stage(self, lot, qty, src_loc, unit_id, status="released", **ctx):
        """Loose stock from a bin into a unit (a dispensed or picked quantity)."""
        return self._post("STAGE", lot, qty, (src_loc, None, status), (None, unit_id, status), **ctx)

    def move_unit(self, unit_id, to_loc, kind="UNIT_MOVE", **ctx):
        """Move a top-level unit and everything in it. One movement per lot line, so each lot's trail is whole."""
        u = self.units[unit_id]
        if u.parent:
            raise ValueError(f"{unit_id} is inside {u.parent}: unload it first")
        loc(to_loc)
        frm = u.location
        if frm == to_loc:
            return []
        lines = self.contents(unit_id)
        u.location = to_loc
        out = []
        for (lot, _, uid, st), q in lines:
            # quants in units are keyed without a location: the move is in the record, the key stays
            m = Movement(id=f"WM-{len(self.movements) + 1:06d}", seq=len(self.movements) + 1, t=round(self.clock(), 2),
                         kind=kind, lot=lot, material=LOTS[lot]["material"], qty=round(q, 6), uom=uom_of(lot),
                         from_loc=frm, from_unit=uid, from_status=st, to_loc=to_loc, to_unit=uid, to_status=st,
                         prev_hash=self.head, **ctx)
            m.hash = chain_hash(self.head, m.body())
            self.head = m.hash
            self.movements.append(m)
            self.emit("movement", m.row())
            out.append(m)
        if kind == "UNIT_MOVE":
            self._unit_event(unit_id, "moved", f"{frm} → {to_loc}", **ctx)
        return out

    def unload(self, unit_id, to_loc, **ctx):
        """Take a unit out of its parent and set it down at to_loc."""
        u = self.units[unit_id]
        parent, frm = u.parent, self.where(unit_id)
        u.parent, u.location = None, frm
        self.move_unit(unit_id, to_loc, kind="UNLOAD", **ctx)
        self._unit_event(unit_id, "unloaded", f"out of {parent} at {to_loc}", **ctx)

    def load(self, unit_id, parent_id, **ctx):
        """Put a unit into a parent unit. Contents follow the parent from now on."""
        u = self.units[unit_id]
        if u.parent:
            raise ValueError(f"{unit_id} is already in {u.parent}")
        frm, to = self.where(unit_id), self.where(parent_id)
        if frm != to:
            self.move_unit(unit_id, to, kind="LOAD", **ctx)
        u.parent, u.location = parent_id, None
        self._unit_event(unit_id, "loaded", f"into {parent_id} at {to}", **ctx)

    def set_status(self, lot, new, unit_ids=None, kind="STATUS", **ctx):
        """Change the stock status of a lot: every quant, or only those in the given units (and their children)."""
        scope = None
        if unit_ids is not None:
            scope = set()
            for u in unit_ids:
                scope |= set(self.nested(u))
        out = []
        for (l, lc, uid, st), q in list(self.quants.items()):
            if l != lot or st == new or q <= EPS or (scope is not None and uid not in scope):
                continue
            out.append(self._post(kind, lot, q, (lc, uid, st), (lc, uid, new), **ctx))
        if unit_ids is None:
            self.lot_status[lot] = new
        return out

    def consume(self, unit_id, **ctx):
        out = []
        for (lot, lc, uid, st), q in self.contents(unit_id):
            out.append(self._post("CONSUME", lot, q, (lc, uid, st), None, **ctx))
        return out

    def issue(self, lot, qty, loc_id, status="released", **ctx):
        """Loose stock used up where it is stored (QC lab store consumables): a CONSUME with no unit."""
        return self._post("CONSUME", lot, qty, (loc_id, None, status), None, **ctx)

    def reverse(self, movement_id, **ctx):
        m = next(x for x in self.movements if x.id == movement_id)
        if m.kind in ("UNIT_MOVE", "UNLOAD", "LOAD"):
            raise ValueError("reverse a unit move by moving the unit back")
        frm = (m.to_loc if not m.to_unit else None, m.to_unit, m.to_status) if m.to_status else None
        to = (m.from_loc if not m.from_unit else None, m.from_unit, m.from_status) if m.from_status else None
        return self._post("REVERSAL", m.lot, m.qty, frm, to, reverses=m.id, **ctx)

    # ------------------------------------------------------------ seals
    def apply_seal(self, seal_no, unit_ids, by, **ctx):
        s = Seal(seal_no, list(unit_ids), round(self.clock(), 2), by)
        self.seals[seal_no] = s
        for u in unit_ids:
            self.units[u].seal = seal_no
            self._unit_event(u, "sealed", seal_no, user=by, **ctx)
        self.emit("seal", s.row())
        return s

    def break_seal(self, seal_no, by, state="broken", reason=None, **ctx):
        s = self.seals[seal_no]
        s.state, s.broken_t, s.broken_by, s.reason = state, round(self.clock(), 2), by, reason
        for u in s.units:
            self.units[u].seal = None
            self._unit_event(u, "seal " + state.replace("_", " "), reason or seal_no, user=by, **ctx)
        self.emit("seal", s.row())
        return s

    def seal_state(self, unit_id):
        s = next((s for s in self.seals.values() if unit_id in s.units), None)
        return (s.seal_no, s.state) if s else (None, "none")

    def _unit_event(self, unit_id, event, detail, **ctx):
        u = self.units[unit_id]
        ev = {"t": round(self.clock(), 2), "unit": unit_id, "event": event, "detail": detail,
              "location": self.where(unit_id), "parent": u.parent, "seal": u.seal,
              "conn": ctx.get("conn"), "user": ctx.get("user")}
        u.history.append(ev)
        self.emit("unit", ev)

    # ------------------------------------------------------------ integrity
    def verify(self):
        """Recompute the hash chain. Returns (ok, first bad movement id or None)."""
        prev = GENESIS
        for m in self.movements:
            if m.prev_hash != prev or chain_hash(prev, m.body()) != m.hash:
                return False, m.id
            prev = m.hash
        return True, None


__all__ = ["Ledger", "Movement", "Unit", "Seal", "chain_hash", "GENESIS", "STATUSES", "GS1"]
