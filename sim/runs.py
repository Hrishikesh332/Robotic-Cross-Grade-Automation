"""Headless runs of the scenario, shared by the tests and the recorder.

    run("normal")                  # auto mode end to end, outcome "delivered"
    run("A", at=("to_airlock", 6)) # inject exception A 6 s into to_airlock, outcome "diverted"
    run("B", at=("airlock_cycle", 4), resolve_after=4)   # airlock fault, resolved, outcome "delivered"
    run("D")                       # HU-24117-02 dispensed short: 1a blocked, cart to Q1, outcome "blocked"
    run("reject")                  # 1c rejected at the line, outcome "rejected"

`on_tick(sc, msgs)` is called after every step with the messages emitted in it (for the recorder).
"""
from __future__ import annotations

from scenario import Scenario

DEFAULT_AT = {"A": ("to_airlock", 6.0), "B": ("airlock_cycle", 4.0), "D": ("picking", 1.0)}


class Run:
    def __init__(self, sc, msgs, timeline, events):
        self.sc, self.msgs, self.timeline, self.events = sc, msgs, timeline, events

    @property
    def fired(self):
        return [m["conn"] for m in self.msgs if m["type"] == "msg"]


def run(kind="normal", at=None, resolve_after=4.0, dt=0.1, limit=900.0, sc=None, on_tick=None):
    sc = sc or Scenario()
    if sc.phase != "idle":
        sc.reset()
    sc.auto = kind != "reject"
    msgs, timeline, events = [], [], []
    err = sc.command({"cmd": "start"})
    assert err is None, err
    inject = None
    if kind in ("A", "B", "D"):
        inject = at or DEFAULT_AT[kind]
    entered, injected, fault_t, last_phase = None, False, None, None
    while sc.phase != "closed" and sc.t < limit:
        sc.step(dt)
        new = sc.bus.drain()
        msgs.extend(new)
        if sc.phase != last_phase:
            timeline.append((round(sc.t, 2), sc.phase))
            last_phase = sc.phase
        if inject and not injected:
            if sc.phase == inject[0] and entered is None:
                entered = sc.t
            if entered is not None and sc.t - entered >= inject[1]:
                e = sc.command({"cmd": "inject", "exception": kind})
                assert e is None, e
                events.append((round(sc.t, 2), f"inject {kind}", sc.phase))
                injected = True
        if kind == "B" and sc.phase == "airlock_fault":
            fault_t = fault_t if fault_t is not None else sc.t
            if sc.t - fault_t >= resolve_after and "B" not in sc.resolved:
                e = sc.command({"cmd": "resolve", "exception": "B"})
                assert e is None, e
                events.append((round(sc.t, 2), "resolve B", sc.phase))
        if kind == "reject" and sc.phase in ("await_1a",) and sc.awaiting and "1a" not in sc.decision:
            sc.command({"cmd": "sign", "checkpoint": "1a"})
        if kind == "reject" and sc.phase == "await_1c" and "1c" not in sc.decision:
            sc.command({"cmd": "reject", "checkpoint": "1c", "reason": "Seal T-77104 broken"})
            events.append((round(sc.t, 2), "reject 1c", sc.phase))
        if on_tick:
            on_tick(sc, new)
    if inject:
        assert injected, f"exception {kind} was never injected (phase {inject[0]} not reached)"
    return Run(sc, msgs, timeline, events)
