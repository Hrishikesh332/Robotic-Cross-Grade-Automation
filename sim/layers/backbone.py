"""Backbone (shared): event backbone and custody record as EPCIS 2.0 ObjectEvents (JSON-LD).
It builds the events the custody-owning layer publishes and keeps the custody record."""
from __future__ import annotations

import uuid

from . import GS1, iso
from .erp import LOTS

CONTEXT = ["https://ref.gs1.org/standards/epcis/2.0.0/epcis-context.jsonld",
           {"site": "https://example.org/site-ext/"}]

LOCS = {"KDX": "00001.KDX", "AL-OUT": "00002.MAL2-OUT", "AL-IN": "00002.MAL2-IN", "MAL-2": "00002.MAL2",
        "L2": "00003.LINE2", "QC-AL": "00004.QCAL", "Q1": "00001.Q1",
        "WH-P1": "00001.WHP1", "WH-SAMP": "00001.WHSAMP"}


def sgln(loc):
    return f"urn:epc:id:sgln:{GS1}.{LOCS.get(loc, loc)}"


def lgtin(batch):
    lot = next(l for l in LOTS if l["batch"] == batch)
    return f"urn:epc:class:lgtin:{GS1}.0{lot['material'][2:]}.{batch}"


class Backbone:
    def __init__(self, ctx):
        self.ctx = ctx
        self.record = []

    def object_event(self, biz_step, disposition, read_point, lots=None, epcs=None, transactions=None,
                     sensor=None, extra=None):
        lots = [l["batch"] for l in LOTS] if lots is None else lots
        ev = {
            "@context": CONTEXT,
            "type": "ObjectEvent",
            "eventID": f"urn:uuid:{uuid.UUID(int=(hash((biz_step, read_point, round(self.ctx.t, 1))) & ((1 << 128) - 1)))}",
            "eventTime": iso(self.ctx.t),
            "eventTimeZoneOffset": "+01:00",
            "action": "OBSERVE",
            "bizStep": biz_step,
            "disposition": disposition,
            "readPoint": {"id": read_point if read_point.startswith("urn:") else sgln(read_point)},
            "bizLocation": {"id": read_point if read_point.startswith("urn:") else sgln(read_point)},
        }
        if epcs:
            ev["epcList"] = epcs
        if lots:
            ev["quantityList"] = [{"epcClass": lgtin(b), "quantity": next(l["qty"] for l in LOTS if l["batch"] == b),
                                   "uom": "KGM"} for b in lots]
        ev["bizTransactionList"] = transactions or [{"type": "prodorder", "bizTransaction": "urn:epcglobal:cbv:bt:%s:24-117" % GS1}]
        if sensor:
            ev["sensorElementList"] = [sensor]
        if extra:
            ev.update(extra)
        self.record.append(ev)
        return ev


def cart_epc(cart):
    return f"urn:epc:id:grai:{GS1}.00{'7' if cart == 'CART-W-07' else '3'}.{cart}"


def tote_epc(tote):
    """Returnable tote: GRAI, like the carts."""
    return f"urn:epc:id:grai:{GS1}.004.{tote}"


def sample_epc():
    return f"urn:epc:id:giai:{GS1}.S-24117-012"
