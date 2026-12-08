"""Layer modules. Every message between layers goes through the Bus and carries a connection id
from sim/connections.json (the source of truth for from, to, kind, standard and summary)."""
from __future__ import annotations

import datetime as _dt
import json
import os

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONNECTIONS = os.path.join(HERE, "connections.json")

# Wall clock of the demo: process order 24-117, staging kit 2 of 3, on the morning shift
T0 = _dt.datetime(2026, 12, 8, 13, 5, 0, tzinfo=_dt.timezone(_dt.timedelta(hours=1)))
GS1 = "4012345"   # GS1 example company prefix


def iso(t):
    return (T0 + _dt.timedelta(seconds=float(t))).isoformat(timespec="milliseconds")


def clock(t):
    return (T0 + _dt.timedelta(seconds=float(t))).strftime("%H:%M")


def load_connections():
    with open(CONNECTIONS) as fh:
        return json.load(fh)


class Bus:
    """Emits protocol `msg` and `custody` events in order. Listeners (the ERP) see every connection."""

    def __init__(self, now):
        self.spec = load_connections()
        self.conns = {c["id"]: c for c in self.spec["connections"]}
        self.now = now
        self.seq = 0
        self.outbox = []
        self.fired = []
        self.listeners = []
        self.sinks = []         # observers (the history store) see every msg and custody event, after the listeners

    def send(self, sender, conn, payload, topic, summary=None):
        c = self.conns[conn]
        if c["from"] != sender:
            raise ValueError(f"{conn} is sent by {c['from']}, not {sender}")
        self.seq += 1
        t = round(self.now(), 2)
        msg = {"type": "msg", "seq": self.seq, "t": t, "conn": conn, "from": c["from"], "to": c["to"],
               "kind": c["kind"], "standard": c["standard"], "topic": topic,
               "summary": summary or c["summary"], "payload": payload}
        self.outbox.append(msg)
        self.fired.append(conn)
        for fn in self.listeners:
            fn(conn, t)
        for fn in self.sinks:
            fn(msg)
        return msg

    def custody(self, checkpoint, event):
        self.seq += 1
        item = {"type": "custody", "seq": self.seq, "t": round(self.now(), 2), "checkpoint": checkpoint, "event": event}
        self.outbox.append(item)
        for fn in self.sinks:
            fn(item)

    def drain(self):
        out, self.outbox = self.outbox, []
        return out


class Layer:
    name = "?"

    def __init__(self, bus, ctx):
        self.bus = bus
        self.ctx = ctx          # the Scenario: shared view of the run (world, ids, time)

    def send(self, conn, payload, topic, summary=None):
        return self.bus.send(self.name, conn, payload, topic, summary)

    @property
    def t(self):
        return self.ctx.t
