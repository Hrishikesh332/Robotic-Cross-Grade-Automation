"""Warehouse tasks: what WMS tells a person or a robot to do, with its full status history.

Lifecycle (EWM warehouse task, extended with the GMP block):

    CREATED ──► RELEASED ──► IN_PROGRESS ──► CONFIRMED
       │            │              │
       └────────────┴──────────────┴──► BLOCKED (a rule gate failed or a QA hold arrived)
                                    └──► CANCELLED

A task is created only after its rule gates ran; a failed gate creates it BLOCKED, with the failed
checks named, so the record shows why the robot was not sent.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, field

FLOW = {"CREATED": {"RELEASED", "BLOCKED", "CANCELLED"},
        "RELEASED": {"IN_PROGRESS", "BLOCKED", "CANCELLED"},
        "IN_PROGRESS": {"CONFIRMED", "BLOCKED", "CANCELLED"},
        "BLOCKED": {"RELEASED", "CANCELLED"},
        "CONFIRMED": set(), "CANCELLED": set()}
OPEN = ("CREATED", "RELEASED", "IN_PROGRESS", "BLOCKED")


@dataclass
class Task:
    id: str
    process: str            # KIT_PICK, REPLENISH, RETURN
    lot: str
    material: str
    qty: float
    uom: str
    src: str
    dst: str
    unit: str | None
    carrier: str | None
    request: str | None     # production material request, or the reason
    order: str | None       # process order
    status: str = "CREATED"
    created_t: float = 0.0
    done_t: float | None = None
    checks: list = field(default_factory=list)
    history: list = field(default_factory=list)

    def row(self):
        d = asdict(self)
        d.pop("history")
        d["checks"] = [c["rule"] + ":" + c["result"] for c in self.checks]
        return d


class Tasks:
    def __init__(self, clock, emit):
        self.clock = clock
        self.emit = emit
        self.reset()

    def reset(self):
        self.items: dict[str, Task] = {}

    def create(self, task: Task, checks, conn=None, user=None):
        if task.id in self.items:
            raise ValueError(f"task {task.id} exists")
        task.created_t = round(self.clock(), 2)
        task.checks = [c.row() for c in checks]
        failed = [c for c in checks if not c.ok]
        self.items[task.id] = task
        self._event(task, "CREATED", conn, user, None)
        if failed:
            self.set(task.id, "BLOCKED", conn=conn, reason="; ".join(f"{c.rule} · {c.detail}" for c in failed))
        return task

    def set(self, tid, status, conn=None, user=None, reason=None, carrier=None):
        t = self.items[tid]
        if status == t.status:
            return t
        if status not in FLOW[t.status]:
            raise ValueError(f"{tid}: {t.status} → {status} is not allowed")
        t.status = status
        if carrier:
            t.carrier = carrier
        if status in ("CONFIRMED", "CANCELLED"):
            t.done_t = round(self.clock(), 2)
        self._event(t, status, conn, user, reason)
        return t

    def _event(self, t, status, conn, user, reason):
        ev = {"t": round(self.clock(), 2), "task": t.id, "status": status, "conn": conn, "user": user, "reason": reason}
        t.history.append(ev)
        self.emit("task", {**ev, "process": t.process, "lot": t.lot, "material": t.material, "qty": t.qty, "uom": t.uom,
                           "src": t.src, "dst": t.dst, "unit": t.unit, "carrier": t.carrier, "request": t.request})

    def open_for_lot(self, lot):
        return [t for t in self.items.values() if t.lot == lot and t.status in OPEN]

    def get(self, tid):
        return self.items[tid]
