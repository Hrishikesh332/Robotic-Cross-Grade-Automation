"""Building (level 2): airlock MAL-2 PLC as an OPC UA server: interlock, transfer table, spray, wipe, unpack, faults."""
from __future__ import annotations

import math

import scene

from . import Layer, iso
from .backbone import cart_epc, sample_epc

VDA_VERSION = "2.1.0"
AGVS = {"YUMI-MOMA-1": "ABB", "STERIMOVE-1": "Staubli"}


def vda_topic(rid, what):
    return f"uagv/v2/{AGVS[rid]}/{rid}/{what}"

class Building(Layer):
    """Airlock MAL-2 PLC (OPC UA server): interlock, transfer table, spray, wipe, unpack."""
    name = "Building"
    URL = "opc.tcp://mal2-plc:4840"

    def _dv(self, node, value):
        return {"server": self.URL, "nodeId": f"ns=2;s=MAL2.{node}", "value": value, "statusCode": "Good",
                "sourceTimestamp": iso(self.t)}

    def c19_door_state(self):
        self.send("C19", {**self._dv("Doors", {"AL-OUT": "OPEN", "AL-IN": "CLOSED", "Interlock": "OK"}),
                          "table": "EXTENDED_OUTER"}, f"{self.URL}/MAL2/Doors")

    def c22_record(self, backbone, record):
        ev = backbone.object_event("entering_exiting", "in_progress", "MAL-2", epcs=[cart_epc("CART-D-03")],
                                   extra={"site:checkpoint": "1b", "site:cycleRecord": record})
        self.send("C22", ev, "site/backbone/epcis/events")
        self.bus.custody("1b", ev)

    def c23_clean_ready(self):
        self.send("C23", self._dv("CleanSide", {"Cart": "CART-D-03", "Items": 2, "Location": "AL-IN"}), f"{self.URL}/MAL2/CleanSide")

    def b1_fault_fleet(self, step):
        self.send("B1", self._dv("Fault", {"Code": "SPR-031", "Text": "Spray pressure low", "Step": step,
                                           "SprayPressureBar": 1.2, "Limit": "2.0–3.0 bar, fault below 1.5 bar",
                                           "Doors": "LOCKED", "ItemsInside": 2}), f"{self.URL}/MAL2/Fault")

    def b2_fault_orch(self, step):
        self.send("B2", self._dv("Alarm", {"Code": "SPR-031", "Severity": 700, "Step": step}), f"{self.URL}/MAL2/Alarm")

    def b5_restarted(self):
        self.send("B5", self._dv("Cycle", {"State": "RUNNING", "RestartedFrom": "SPRAY"}), f"{self.URL}/MAL2/Cycle")
