"""WCS (level 2): Kardex control (for example Power Pick). SAP standard connection up, OPC UA down."""
from __future__ import annotations

import math

import scene

from . import Layer, iso
from .backbone import cart_epc, sample_epc

VDA_VERSION = "2.1.0"
AGVS = {"YUMI-MOMA-1": "ABB", "STERIMOVE-1": "Staubli"}


def vda_topic(rid, what):
    return f"uagv/v2/{AGVS[rid]}/{rid}/{what}"

class WCS(Layer):
    """Kardex control (e.g. Power Pick): talks SAP standard connection up, OPC UA down."""
    name = "WCS"

    def c05_present(self):
        self.send("C05", {"server": "opc.tcp://kardex-1:4840", "method": "ns=2;s=KARDEX-1.PresentTray",
                          "inputArguments": {"Tray": 14, "AccessOpening": 1, "Positions": ["A", "B"]}},
                  "opc.tcp://kardex-1:4840/KARDEX-1/PresentTray")

    def c07_ready(self):
        self.send("C07", {"warehouseTasks": ["WT-7781", "WT-7782"], "status": "READY_FOR_PICK", "location": "KDX",
                          "tray": 14}, "site/warehouse/wcs/task-status")
