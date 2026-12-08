"""Robots and equipment (level 1): replies from the Kardex (OPC UA), the AMRs (VDA 5050 state) and HPLC-1 (AnIML)."""
from __future__ import annotations

import math

import scene

from . import Layer, iso
from .backbone import cart_epc, sample_epc

VDA_VERSION = "2.1.0"
AGVS = {"YUMI-MOMA-1": "ABB", "STERIMOVE-1": "Staubli", "LD90-1": "Omron"}


def vda_topic(rid, what):
    return f"uagv/v2/{AGVS[rid]}/{rid}/{what}"

class Robots(Layer):
    """Replies from the equipment itself: Kardex (OPC UA), AMRs (VDA 5050 state), HPLC-1 (AnIML)."""
    name = "Robots"

    def __init__(self, bus, ctx, fleet):
        super().__init__(bus, ctx)
        self.fleet = fleet

    def c06_presented(self):
        self.send("C06", {"server": "opc.tcp://kardex-1:4840", "nodeId": "ns=2;s=KARDEX-1.State",
                          "value": {"State": "TRAY_PRESENTED", "Tray": 14, "AccessOpening": 1}, "statusCode": "Good",
                          "sourceTimestamp": iso(self.t)}, "opc.tcp://kardex-1:4840/KARDEX-1/State")

    def vda_state(self, rid, order_id, last_node, actions, loads):
        x, y, yaw = self.ctx.world.pose(rid)
        return {**self.fleet._hdr(rid), "orderId": order_id, "orderUpdateId": 0, "lastNodeId": last_node,
                "lastNodeSequenceId": 0, "nodeStates": [], "edgeStates": [], "driving": False,
                "agvPosition": {"x": round(x, 3), "y": round(y, 3), "theta": round(yaw, 4), "mapId": "site-L0", "positionInitialized": True},
                "batteryState": {"batteryCharge": round(self.ctx.world.battery[rid], 1), "charging": False},
                "operatingMode": "AUTOMATIC", "actionStates": [{"actionId": a, "actionStatus": "FINISHED"} for a in actions],
                "loads": [{"loadId": l} for l in loads], "errors": [], "safetyState": {"eStop": "NONE", "fieldViolation": False}}

    def c10_picked(self):
        self.send("C10", self.vda_state("YUMI-MOMA-1", "WT-7781", "KDX", ["pick-1", "pick-2"], ["CART-W-07"]),
                  vda_topic("YUMI-MOMA-1", "state"))

    def c20_unloaded(self):
        self.send("C20", self.vda_state("YUMI-MOMA-1", "TO-004181", "AL-OUT", ["drop-1", "drop-2"], ["CART-W-07"]),
                  vda_topic("YUMI-MOMA-1", "state"))

    def c27_arrived(self):
        self.send("C27", self.vda_state("STERIMOVE-1", "TO-004182", "L2", ["dock-cart", "set-down"], []),
                  vda_topic("STERIMOVE-1", "state"))

    def s08_arrived(self):
        self.send("S08", self.vda_state("STERIMOVE-1", "TO-004183", "QC-AL", ["load-sample"], ["S-24117-012"]),
                  vda_topic("STERIMOVE-1", "state"))

    def s15_complete(self):
        self.send("S15", {"AnIML": {"SampleSet": [{"sampleID": "S-24117-012"}],
                                    "ExperimentStepSet": [{"name": "ASSAY-12", "Technique": "HPLC-UV 254 nm", "Instrument": "HPLC-1",
                                                           "Series": "chromatogram (raw data stored)", "RunTime": "8.0 min"}]},
                          "status": "COMPLETE"}, "opc.tcp://hplc-1:4840/LADS/HPLC-1/Assay/State")

    # ---------------------------------------------------------------- in the warehouse at the same time: LD-90 restock
    def w3_ld_loaded(self):
        self.send("W3", self.vda_state("LD90-1", "WT-7790", "WH-P1", ["pick-tote"], ["TOTE-0412"]), vda_topic("LD90-1", "state"))

    def w4_ld_delivered(self):
        self.send("W4", self.vda_state("LD90-1", "WT-7790", "WH-SAMP", ["pick-tote", "drop-tote"], []), vda_topic("LD90-1", "state"))
