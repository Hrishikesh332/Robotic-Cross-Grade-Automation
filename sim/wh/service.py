"""The warehouse as one service: the only entry point the WMS layer and the scenario use.

It wires the parts together and runs the rule gates before each change:

    master     location hierarchy, zones, conditions, GS1 identifiers        (read-only)
    rules      GMP gates: status, FEFO, shelf life, storage, segregation, compatibility, stock, carrier, seal
    ledger     quants, handling units, seals, hash-chained double-entry movements
    tasks      warehouse tasks and their status history
    transport  the transport-order contract and its status history

Every change is emitted as (kind, row) to the listeners: the history store (store.py) writes them
to SQLite as they happen, and nothing here knows about the database.
"""
from __future__ import annotations

import datetime as _dt

from sitedata import DATA, LOTS

from . import rules
from .ledger import EPS, Ledger
from .master import LOCATIONS, in_area, loc, uom_of
from .tasks import OPEN, Task, Tasks
from .transport import Transport

KITS = {k["kit"]: k for k in DATA["bom"]["kits"]}
LAB_USE = {c["step"]: c for c in DATA.get("labConsumption", [])}


class Warehouse:
    def __init__(self, clock, contracts=None, eta=None):
        self.clock = clock
        self.listeners = []
        self.ledger = Ledger(clock, self._emit)
        self.tasks = Tasks(clock, self._emit)
        self.transport = Transport(clock, self._emit, contracts or {}, eta)
        self.reset()

    def reset(self):
        self.ledger.reset()
        self.tasks.reset()
        self.transport.reset()
        self.checks = []
        self.marks = {}         # named times: dispatched, received (for the measures)
        self._ret = 0
        self.weighings = {}     # unit -> the robot's grasp and weight check at pick, with its tolerance

    def _emit(self, kind, row):
        for fn in self.listeners:
            fn(kind, row)

    def _gate(self, checks, conn=None, task=None):
        t = round(self.clock(), 2)
        for c in checks:
            row = {"t": t, **c.row(), "conn": conn, "task": task}
            self.checks.append(row)
            self._emit("check", row)
        return checks

    def status_of(self, lot):
        return self.ledger.lot_status.get(lot, LOTS[lot]["status"])

    def free_qty(self, lot):
        """Stock of the lot not yet dispensed or packed into a unit."""
        return sum(q for k, q in self.ledger.quants.items() if k[0] == lot and k[2] is None and q > 0)

    def dispensed(self, unit):
        """True for a sealed kit container dispensed for the order (not a cart, tote or returnable unit)."""
        u = self.ledger.units.get(unit) if unit else None
        return bool(u and u.type == "container" and not u.returnable)

    # ------------------------------------------------------------ kit picking (handover 1, step 2)
    def create_kit_tasks(self, kit, task_ids, carrier, cart, conn=None):
        """One task per kit line that names a dispensed unit. Gates: status, FEFO, shelf life, carrier."""
        k = KITS[kit]
        lines = [ln for ln in k["lines"] if ln.get("hu")]
        out = []
        for tid, ln in zip(task_ids, lines):
            lot = ln["lot"]
            checks = self._gate([
                rules.status("task_create", tid, lot, self.status_of(lot)),
                rules.fefo("task_create", tid, lot, self.status_of, free=self.free_qty),
                rules.shelf_life("task_create", tid, lot),
                rules.storage("task_create", tid, lot, ln["bin"], dispensed=True),
                rules.carrier("task_create", tid, carrier, self.ledger.gross_kg(ln["hu"]), [self.status_of(lot)]),
            ], conn, tid)
            out.append(self.tasks.create(Task(
                id=tid, process="KIT_PICK", lot=lot, material=ln["material"], qty=ln["qty"], uom=ln["uom"], src=ln["bin"],
                dst=cart, unit=ln["hu"], carrier=carrier, request=None, order=DATA["bom"]["order"]), checks, conn))
        return out

    def release(self, task_ids, conn=None, carrier=None):
        for tid in task_ids:
            if self.tasks.get(tid).status == "CREATED":
                self.tasks.set(tid, "RELEASED", conn=conn, carrier=carrier)

    def start_pick(self, tid, conn=None):
        """Gate `pick`: status and shelf life again, right before the robot takes the unit."""
        t = self.tasks.get(tid)
        checks = self._gate([rules.status("pick", tid, t.lot, self.status_of(t.lot)),
                             rules.shelf_life("pick", tid, t.lot)], conn, tid)
        if not all(c.ok for c in checks):
            self.tasks.set(tid, "BLOCKED", conn=conn, reason="; ".join(c.detail for c in checks if not c.ok))
            return False
        self.tasks.set(tid, "IN_PROGRESS", conn=conn)
        return True

    def confirm_pick(self, tid, conn=None, user=None):
        t = self.tasks.get(tid)
        if t.status != "IN_PROGRESS":
            return False
        self.ledger.load(t.unit, t.dst, task=tid, conn=conn, user=user or t.carrier)
        self.tasks.set(tid, "CONFIRMED", conn=conn, user=user or t.carrier)
        return True

    def seal(self, seal_no, unit_ids, by, conn=None):
        return self.ledger.apply_seal(seal_no, unit_ids, by, conn=conn)

    def record_payload(self, unit, lot, weighing, tol, conn=None):
        """Gate `pick`, PAYLOAD: the robot reports its grasp and weight check of a unit it picked
        (wrist force sensor against EWM's gross weight). Kept for the dispatch gate at 1a."""
        self.weighings[unit] = {**weighing, "tol": tol}
        return self._gate([rules.payload("pick", unit, lot, weighing, tol)], conn)[0]

    # ------------------------------------------------------------ dispatch (checkpoint 1a)
    def dispatch_checks(self, cart, carrier, conn=None, conn_fail=None):
        """Gate `dispatch`: every lot on the cart released and in date, seal intact, carrier limits, and
        the robot's weight check of every dispensed unit passed. A fail blocks checkpoint 1a."""
        checks = []
        for (lot, _, uid, st), _q in self.ledger.contents(cart):
            checks.append(rules.status("dispatch", uid, lot, self.status_of(lot) if st == "released" else st))
            checks.append(rules.shelf_life("dispatch", uid, lot))
            checks.append(rules.seal("dispatch", uid, *self.ledger.seal_state(uid)))
            checks.append(rules.carrier("dispatch", uid, carrier, self.ledger.gross_kg(uid), [st]))
            if self.dispensed(uid):
                w = self.weighings.get(uid)
                checks.append(rules.payload("dispatch", uid, lot, w, (w or {}).get("tol", 0.10)))
        return self._gate(checks, conn_fail if conn_fail and not all(c.ok for c in checks) else conn)

    def block_units(self, cart, unit_ids, user, reason, conn=None):
        """1a is blocked: the units that failed the dispatch gate are blocked where they are. The other
        units stay released and go back to their bins once the cart is in quarantine."""
        for (lot, _, uid, st), _q in self.ledger.contents(cart):
            if uid in unit_ids and st != "blocked":
                self.ledger.set_status(lot, "blocked", unit_ids=[uid], conn=conn, user=user, reason=f"Blocked at 1a, {reason}")

    def dispatch(self, cart, transport_id, user, conn=None):
        """Custody leaves the warehouse: stock on the cart becomes stock in transfer (ERP 313)."""
        self.marks["dispatched"] = round(self.clock(), 2)
        for (lot, _, uid, st), _q in self.ledger.contents(cart):
            if st == "released":
                self.ledger.set_status(lot, "in_transfer", unit_ids=[uid], transport=transport_id, conn=conn, user=user,
                                       reason="Released at 1a; stock in transfer")

    # ------------------------------------------------------------ carrying
    def move(self, unit_id, to_loc, conn=None, transport=None, task=None, user=None):
        return self.ledger.move_unit(unit_id, to_loc, conn=conn, transport=transport, task=task, user=user)

    def unload(self, unit_ids, to_loc, conn=None, transport=None, user=None):
        for u in unit_ids:
            self.ledger.unload(u, to_loc, conn=conn, transport=transport, user=user)

    def load(self, unit_ids, parent, conn=None, transport=None, user=None):
        for u in unit_ids:
            self.ledger.load(u, parent, conn=conn, transport=transport, user=user)

    # ------------------------------------------------------------ at the line (checkpoint 1c)
    def receive(self, cart, user, conn=None, transport=None):
        """Accepted at 1c: the seal is broken by the receiver and the stock is released at the line (ERP 315)."""
        self.marks["received"] = round(self.clock(), 2)
        for s in list(self.ledger.seals.values()):
            if s.state == "intact" and set(s.units) & set(self.ledger.nested(cart)):
                self.ledger.break_seal(s.seal_no, user, reason="Opened at line-side after acceptance", conn=conn)
        for (lot, _, uid, st), _q in self.ledger.contents(cart):
            if st == "in_transfer":
                self.ledger.set_status(lot, "released", unit_ids=[uid], conn=conn, user=user, transport=transport,
                                       reason="Accepted at 1c; stock at the production supply area")

    def consume(self, cart, order, conn=None):
        for uid in self.ledger.nested(cart):
            if self.ledger.units[uid].type == "container":
                self.ledger.consume(uid, conn=conn, reason=f"Issued to process order {order}")

    def reject(self, cart, user, reason, conn=None):
        """Rejected at 1c: stock is blocked where it is and a return task to quarantine is raised (gap 7)."""
        for s in list(self.ledger.seals.values()):
            if s.state == "intact" and set(s.units) & set(self.ledger.nested(cart)):
                self.ledger.break_seal(s.seal_no, user, state="reported_broken" if "seal" in (reason or "").lower() else "broken",
                                       reason=reason, conn=conn)
        made = []
        for (lot, _, uid, st), q in self.ledger.contents(cart):
            if st != "blocked":
                self.ledger.set_status(lot, "blocked", unit_ids=[uid], conn=conn, user=user, reason=f"Rejected at 1c, {reason}")
            made.append(self._return_task(lot, q, uid, "WH-Q", f"Rejected at 1c, {reason}", conn))
        return made

    # ------------------------------------------------------------ QA hold (exception A)
    def qa_hold(self, lot, reason, conn=None):
        """A hold reaches the warehouse: all stock of the lot blocked, open tasks blocked, affected orders named."""
        hit_units = {k[2] for k, q in self.ledger.quants.items() if k[0] == lot and k[2]}
        tops = {self.ledger.top(u) for u in hit_units}
        self.ledger.set_status(lot, "blocked", conn=conn, reason=reason)
        for t in self.tasks.open_for_lot(lot):
            self.tasks.set(t.id, "BLOCKED", conn=conn, reason=reason)
        orders = self.transport.carrying(tops)
        self._gate([rules.status("hold", o.id, lot, "blocked") for o in orders] or
                   [rules.status("hold", lot, lot, "blocked")], conn)
        return {"units": sorted(tops), "orders": [o.id for o in orders]}

    def quarantine(self, cart, to_loc, user, conn=None, transport=None):
        """The cart reaches quarantine: blocked lines stay, released lines are returned to their bins."""
        self.move(cart, to_loc, conn=conn, transport=transport, user=user)
        made = []
        for (lot, _, uid, st), q in self.ledger.contents(cart):
            if st == "blocked":
                self._gate([rules.segregation("hold", uid, lot, to_loc, st)], conn)
                continue
            if st == "in_transfer":
                self.ledger.set_status(lot, "released", unit_ids=[uid], conn=conn, user=user,
                                       reason="Transfer reversed, back in warehouse stock")
            home = next((t.src for t in self.tasks.items.values() if t.unit == uid), LOTS[lot]["location"])
            self._gate([rules.segregation("hold", uid, lot, to_loc, "released")], conn)
            made.append(self._return_task(lot, q, uid, home, "Released line from a diverted kit", conn))
        return made

    def _return_task(self, lot, qty, unit, dst, reason, conn):
        self._ret += 1
        tid = f"WT-R{self._ret:03d}"
        src = self.ledger.where(unit)
        checks = self._gate([rules.storage("task_create", tid, lot, dst, dispensed=self.dispensed(unit)),
                             rules.segregation("task_create", tid, lot, dst, self.ledger_status(unit, lot)),
                             rules.compatibility("task_create", tid, lot, dst, self.lots_at(dst))], conn, tid)
        return self.tasks.create(Task(id=tid, process="RETURN", lot=lot, material=LOTS[lot]["material"], qty=qty,
                                      uom=uom_of(lot), src=src, dst=dst, unit=unit, carrier=None, request=reason,
                                      order=DATA["bom"]["order"]), checks, conn)

    def ledger_status(self, unit, lot):
        return next((k[3] for k, q in self.ledger.quants.items() if k[2] == unit and k[0] == lot), "released")

    # ------------------------------------------------------------ replenishment (LD-90)
    def create_replenish_task(self, tid, unit, dst, carrier, conn=None):
        (lot, _, _, st), q = self.ledger.contents(unit)[0]
        src = self.ledger.where(unit)
        checks = self._gate([
            rules.status("task_create", tid, lot, self.status_of(lot)),
            rules.storage("task_create", tid, lot, dst),
            rules.segregation("task_create", tid, lot, dst, st),
            rules.compatibility("task_create", tid, lot, dst, self.lots_at(dst)),
            rules.carrier("task_create", tid, carrier, self.ledger.gross_kg(unit), [st]),
        ], conn, tid)
        return self.tasks.create(Task(id=tid, process="REPLENISH", lot=lot, material=LOTS[lot]["material"], qty=q,
                                      uom=uom_of(lot), src=src, dst=dst, unit=unit, carrier=carrier,
                                      request=f"{dst} below minimum for kit 3 of 3", order=DATA["bom"]["order"]), checks, conn)

    def pick_up(self, tid, conn=None):
        t = self.tasks.get(tid)
        if t.status == "CREATED":
            self.tasks.set(tid, "RELEASED", conn=conn)
        if self.start_pick(tid, conn):
            self.move(t.unit, t.carrier, conn=conn, task=tid, transport=tid, user=t.carrier)

    def drop_off(self, tid, conn=None):
        t = self.tasks.get(tid)
        self.move(t.unit, t.dst, conn=conn, task=tid, transport=tid, user=t.carrier)
        self._gate([rules.storage("putaway", tid, t.lot, t.dst, dispensed=self.dispensed(t.unit)),
                    rules.compatibility("putaway", tid, t.lot, t.dst, self.lots_at(t.dst))], conn, tid)
        self.tasks.set(tid, "CONFIRMED", conn=conn, user=t.carrier)

    # ------------------------------------------------------------ QC lab store (point of use)
    def lots_at(self, location_id):
        """Lots with stock at a physical location, loose or in a unit standing there."""
        return {r["lot"] for r in self.ledger.balance() if r["location"] == location_id}

    def issue_to_lab(self, step, subject, conn=None, user=None):
        """QC uses up consumables from its lab store for one step of a test (site_data.json `labConsumption`).
        Each line takes the loose, released lot in the store that expires first and still holds enough.
        Gates `issue`: stock, status, FEFO, shelf life; a line whose gates fail is not issued."""
        use = LAB_USE[step]
        out = []
        for ln in use["lines"]:
            cands = [(lot, l, q) for (lot, l, uid, st), q in self.ledger.quants.items()
                     if uid is None and st == "released" and q + EPS >= ln["qty"] and l in LOCATIONS
                     and in_area(l, use["store"]) and LOTS[lot]["material"] == ln["material"]]
            cands.sort(key=lambda c: (rules._date(LOTS[c[0]])[1] or _dt.date.max, c[0]))
            lot, where, have = cands[0] if cands else (None, use["store"], 0.0)
            checks = [rules.stock("issue", subject, ln["material"], ln["qty"], ln["uom"], where, lot, have)]
            if lot:
                checks += [rules.status("issue", subject, lot, self.status_of(lot)),
                           rules.fefo("issue", subject, lot, self.status_of, free=self.free_qty),
                           rules.shelf_life("issue", subject, lot)]
            self._gate(checks, conn)
            if all(c.ok for c in checks):
                out.append(self.ledger.issue(lot, ln["qty"], where, conn=conn, user=user,
                                             reason=f"{use['method']} {step} for {subject}, {ln['use']}"))
        return out

    # ------------------------------------------------------------ reading
    def stock_rows(self):
        """Stock by location, the shape PROTOCOL.md `stock` has always had."""
        return [{"location": r["location"], "lot": r["lot"], "material": r["material"], "qty": r["qty"], "uom": r["uom"],
                 "status": r["status"], **({"hu": r["unit"]} if r["unit"] else {})} for r in self.ledger.balance()]

    def measures(self):
        """The warehouse measures (framework page): pick accuracy, dock-to-line time, gates, open tasks."""
        picks = [t for t in self.tasks.items.values() if t.process in ("KIT_PICK", "REPLENISH") and t.status == "CONFIRMED"]
        clean = [t for t in picks if all(not c.endswith(":fail") for c in t.row()["checks"])]
        d, r = self.marks.get("dispatched"), self.marks.get("received")
        res = [c["result"] for c in self.checks]
        timed = [o for o in self.transport.items.values() if o.late is not None]
        return {"picksConfirmed": len(picks), "pickAccuracy": round(100 * len(clean) / len(picks)) if picks else None,
                "dockToLineS": round(r - d, 1) if d is not None and r is not None else None,
                "openTasks": sum(t.status in OPEN for t in self.tasks.items.values()),
                "blockedTasks": sum(t.status == "BLOCKED" for t in self.tasks.items.values()),
                "etaOnTime": round(100 * sum(not o.late for o in timed) / len(timed)) if timed else None,
                "etaTimed": len(timed),
                "checks": {"pass": res.count("pass"), "warn": res.count("warn"), "fail": res.count("fail")}}

    def snapshot(self):
        ok, bad = self.ledger.verify()
        L = self.ledger
        return {
            "ledger": {"movements": len(L.movements), "head": L.head[:16], "verified": ok, "brokenAt": bad},
            "measures": self.measures(),
            "units": [{**u.row(), "where": L.where(u.id), "grossKg": L.gross_kg(u.id),
                       "sealState": L.seal_state(u.id)[1],
                       "contents": [{"lot": k[0], "qty": round(q, 6), "uom": uom_of(k[0]), "status": k[3], "in": k[2]}
                                    for k, q in L.contents(u.id)]} for u in L.units.values()],
            "tasks": [{**t.row(), "history": [{"t": h["t"], "status": h["status"], "reason": h["reason"]} for h in t.history]}
                      for t in self.tasks.items.values()],
            "movements": [{k: v for k, v in m.row().items() if k != "prev_hash"} | {"hash": m.hash[:12]} for m in L.movements[-120:]],
            "checks": self.checks[-200:],
            "transport": [{**o.view(self.clock()), "history": o.history} for o in self.transport.items.values()],
            "seals": [s.row() for s in L.seals.values()],
        }


__all__ = ["Warehouse", "LOCATIONS", "loc"]
