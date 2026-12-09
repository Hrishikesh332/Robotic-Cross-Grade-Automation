"""The transport order: the contract between any requesting system and the fleet.

There is no common standard for it (data model §10, our gap 1): SAP EWM hands warehouse orders to
robot fleets inside its own ecosystem, and VDA 5050 starts below, at the robot order. So we define
one neutral contract that WMS, MES, LIMS or EAM can all raise, and that any fleet manager or a
person can carry. It carries a time window (needed-by, and a hold time for samples), as task
allocation with temporal constraints asks for (Nunes, McIntire and Gini, 2017).

Lifecycle: PLANNED → RELEASED → IN_TRANSIT → DELIVERED → CLOSED, or DIVERTED (exception A).
Every status change is kept with its time.

Timing (eta.py): when an order is created it gets the plan minutes of its leg and, from its needed-by
time, a release-by time (dispatch_by) that also counts the legs after it (next_order). When it is
released it gets a live ETA from the recorded runs of its leg; when it is delivered, whether it was late.
"""
from __future__ import annotations

import datetime as _dt
from dataclasses import asdict, dataclass, field

from .eta import Eta

CONTRACT_VERSION = "site-transport-order/1.0"
FLOW = {"PLANNED": {"RELEASED", "DIVERTED", "CANCELLED"},
        "RELEASED": {"IN_TRANSIT", "DIVERTED", "CANCELLED"},
        "IN_TRANSIT": {"DELIVERED", "DIVERTED"},
        "DELIVERED": {"CLOSED"},
        "DIVERTED": {"CLOSED"},
        "CLOSED": set(), "CANCELLED": set()}


@dataclass
class TransportOrder:
    id: str
    requested_by: str           # WMS, MES, LIMS, EAM
    request: str | None         # material request, sample or maintenance order it serves
    unit: str | None            # handling unit it moves (None: an empty robot run)
    from_loc: str
    to_loc: str
    leg: str
    carrier: str | None
    priority: str = "P2"        # P1 sample, P2 material, P3 empty return
    needed_by: str | None = None
    max_transit_min: float | None = None
    status: str = "PLANNED"
    diverted_to: str | None = None
    version: str = CONTRACT_VERSION
    next_order: str | None = None       # the order that carries the unit on (its leg counts towards dispatch_by)
    plan_p50_min: float | None = None   # plan minutes of this leg (site_data transportPlan)
    plan_p90_min: float | None = None
    dispatch_by: str | None = None      # release by: needed_by - p90 of this leg and the next ones - buffer
    eta_t: float | None = None          # predicted arrival, run time (s), set at release
    eta: str | None = None              # the same as an ISO time
    eta_basis: str | None = None        # recorded | plan | no history
    eta_n: int | None = None            # recorded runs behind the estimate
    final_eta_t: float | None = None    # predicted arrival at the end of the chain (next_order legs added)
    final_eta: str | None = None
    late: bool | None = None            # set at delivery: arrived after the ETA
    history: list = field(default_factory=list)

    def row(self):
        d = asdict(self)
        d.pop("history")
        return d

    def eta_status(self, now):
        if self.status in ("DELIVERED", "CLOSED") and self.late is not None:
            return "late" if self.late else "on time"
        if self.status in ("RELEASED", "IN_TRANSIT") and self.eta_t is not None:
            return "overdue" if now > self.eta_t else "on track"
        return None

    def slack_min(self):
        """Minutes between the predicted arrival at the chain's end and needed-by (positive: early)."""
        end = self.final_eta if self.next_order else self.eta
        if self.status in ("DIVERTED", "CANCELLED") or not (end and self.needed_by):
            return None
        d = _dt.datetime.fromisoformat(self.needed_by) - _dt.datetime.fromisoformat(end)
        return round(d.total_seconds() / 60, 1)

    def view(self, now=None):
        """The shape the cockpit already knows (PROTOCOL.md `orders`), plus the contract and timing fields."""
        return {"id": self.id, "leg": self.leg, "carrier": self.carrier, "status": self.status, "priority": self.priority,
                "requestedBy": self.requested_by, "request": self.request, "unit": self.unit, "from": self.from_loc,
                "to": self.diverted_to or self.to_loc, "neededBy": self.needed_by, "maxTransitMin": self.max_transit_min,
                "nextOrder": self.next_order, "planP50Min": self.plan_p50_min, "planP90Min": self.plan_p90_min,
                "dispatchBy": self.dispatch_by, "eta": self.eta, "etaT": self.eta_t, "etaBasis": self.eta_basis,
                "etaN": self.eta_n, "finalEta": self.final_eta, "late": self.late, "etaStatus": self.eta_status(now) if now is not None else None,
                "slackMin": self.slack_min()}


class Transport:
    def __init__(self, clock, emit, contracts, eta=None):
        self.clock = clock
        self.emit = emit
        self.contracts = contracts      # id -> contract fields, owned by the requesting systems' layers
        self.eta = eta or Eta()
        self.reset()

    def _chain(self, o):
        """The contracts of the orders after o (next_order links), in order."""
        out, seen, nxt = [], {o.id}, o.next_order
        while nxt and nxt not in seen and nxt in self.contracts:
            seen.add(nxt)
            out.append(self.contracts[nxt])
            nxt = self.contracts[nxt].get("next_order")
        return out

    def reset(self):
        self.items: dict[str, TransportOrder] = {}

    def upsert(self, oid, leg, carrier, status, priority="P2", conn=None, **extra):
        o = self.items.get(oid)
        if o is None:
            c = {**self.contracts.get(oid, {}), **extra}
            if "from_loc" not in c or "to_loc" not in c:
                raise ValueError(f"transport order {oid} has no contract (from, to)")
            o = TransportOrder(id=oid, leg=leg, carrier=carrier, priority=c.pop("priority", priority), status=status, **c)
            for k, v in self.eta.planned(o, self._chain(o)).items():
                setattr(o, k, v)
            if status == "RELEASED":
                self._timing(o, status)
            self.items[oid] = o
            self._event(o, conn)
            return o
        if status != o.status:
            if status not in FLOW[o.status]:
                raise ValueError(f"{oid}: {o.status} → {status} is not allowed")
            o.status = status
            self._timing(o, status)
        o.carrier = carrier or o.carrier
        for k, v in extra.items():
            setattr(o, k, v)
        self._event(o, conn)
        return o

    def _timing(self, o, status):
        now = self.clock()
        if status == "RELEASED":
            for k, v in self.eta.at_release(o, now, self._chain(o)).items():
                setattr(o, k, v)
        elif status == "DELIVERED" and o.eta_t is not None:
            released = next((h["t"] for h in o.history if h["status"] == "RELEASED"), None)
            slack = 0.02 * (o.eta_t - released) if released is not None else 0.0
            o.late = now > o.eta_t + max(0.5, slack)

    def _event(self, o, conn):
        ev = {"t": round(self.clock(), 2), "status": o.status, "conn": conn}
        if o.history and o.history[-1]["status"] == o.status:
            return
        o.history.append(ev)
        self.emit("transport", {**ev, **o.row()})

    def close_all(self):
        """End of the run: every order still open is closed. A diverted order keeps its status for the record."""
        for o in self.items.values():
            if o.status not in ("DIVERTED", "CLOSED", "CANCELLED"):
                o.status = "CLOSED"
                self._event(o, None)

    def carrying(self, unit_ids):
        return [o for o in self.items.values() if o.unit in unit_ids and o.status in ("PLANNED", "RELEASED", "IN_TRANSIT")]
