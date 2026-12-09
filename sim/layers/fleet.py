"""Fleet management (level 3): one queue for three vendors (ABB, Staubli, Omron); VDA 5050 orders, order updates, states."""
from __future__ import annotations

import math

import scene

from . import Layer, iso
from .backbone import cart_epc, sample_epc

VDA_VERSION = "2.1.0"
AGVS = {"YUMI-MOMA-1": "ABB", "STERIMOVE-1": "Staubli", "LD90-1": "Omron"}


def vda_topic(rid, what):
    return f"uagv/v2/{AGVS[rid]}/{rid}/{what}"

class Fleet(Layer):
    """Fleet manager: one queue for ABB, Staubli and Omron robots; VDA 5050 orders and order updates."""
    name = "Fleet"

    def __init__(self, bus, ctx):
        super().__init__(bus, ctx)
        self.header = {k: 0 for k in AGVS}
        self.queue = []

    def _hdr(self, rid):
        self.header[rid] += 1
        return {"headerId": self.header[rid], "timestamp": iso(self.t), "version": VDA_VERSION,
                "manufacturer": AGVS[rid], "serialNumber": rid}

    def order(self, rid, order_id, update_id, nodes, node_actions=None, max_speed=None):
        """nodes: list of node ids (POSES keys or (id, x, y, theta)); node_actions: {node_id: [actions]}"""
        node_actions = node_actions or {}
        ns, es = [], []
        for i, n in enumerate(nodes):
            if isinstance(n, str):
                x, y, th = scene.POSES[n]
            else:
                n, x, y, th = n
            ns.append({"nodeId": n, "sequenceId": 2 * i, "released": True,
                       "nodePosition": {"x": round(x, 3), "y": round(y, 3), "theta": round(th, 4), "mapId": "site-L0"},
                       "actions": node_actions.get(n, [])})
            if i:
                es.append({"edgeId": f"{ns[i - 1]['nodeId']}->{n}", "sequenceId": 2 * i - 1, "released": True,
                           "startNodeId": ns[i - 1]["nodeId"], "endNodeId": n,
                           "maxSpeed": max_speed or {"YUMI-MOMA-1": 0.6, "STERIMOVE-1": 0.75}.get(rid, 1.0), "actions": []})
        return {**self._hdr(rid), "orderId": order_id, "orderUpdateId": update_id, "nodes": ns, "edges": es}

    @staticmethod
    def action(atype, aid, blocking="HARD", **params):
        return {"actionType": atype, "actionId": aid, "blockingType": blocking,
                "actionParameters": [{"key": k, "value": v} for k, v in params.items()]}

    def c09_pick_order(self):
        acts = {"KDX": [self.action("pick", "pick-1", loadId="HU-24117-01", loadType="KC-40", lot="L2410-05", weight=0.133,
                                    source="KDX-T14-A", target="CART-W-07/slot1"),
                        self.action("pick", "pick-2", loadId="HU-24117-02", loadType="KC-40", lot="L2402-11", weight=0.134,
                                    source="KDX-T14-B", target="CART-W-07/slot2")]}
        o = self.order("YUMI-MOMA-1", "WT-7781", 0, [("CH-W",) + scene.POSES["CH-W"], ("KDX",) + scene.POSES["KDX"]], acts)
        o["nodes"][0]["actions"] = [self.action("dockLoad", "dock-1", "SOFT", loadId="CART-W-07")]
        self.send("C09", o, vda_topic("YUMI-MOMA-1", "order"))

    def c11_confirm(self):
        self.send("C11", {"taskId": "WT-7781/7782", "status": "CONFIRMED", "lotsScanned": ["L2410-05", "L2402-11"],
                          "handlingUnits": ["HU-24117-01", "HU-24117-02"],
                          "cart": "CART-W-07"}, "site/fleet/task-status")

    def c17_tow_order(self):
        acts = {"AL-OUT": [self.action("drop", "drop-1", loadId="HU-24117-01", target="MAL-2/table"),
                           self.action("drop", "drop-2", loadId="HU-24117-02", target="MAL-2/table")]}
        o = self.order("YUMI-MOMA-1", "TO-004181", 0, [("KDX",) + scene.POSES["KDX"], ("X-W1", 2.6, 0.0, 0.0),
                                                       ("AL-OUT",) + scene.POSES["AL-OUT"]], acts)
        self.send("C17", o, vda_topic("YUMI-MOMA-1", "order"))

    def c18_airlock_request(self):
        self.send("C18", {"server": "opc.tcp://mal2-plc:4840", "method": "ns=2;s=MAL2.RequestEntry",
                          "inputArguments": {"Side": "OUTER", "Requester": "YUMI-MOMA-1", "TransportOrder": "TO-004181",
                                             "Load": "CART-W-07, 2 items"}}, "opc.tcp://mal2-plc:4840/MAL2/RequestEntry")

    def c21_load_complete(self):
        self.send("C21", {"server": "opc.tcp://mal2-plc:4840", "method": "ns=2;s=MAL2.LoadComplete",
                          "inputArguments": {"Items": 2, "RobotClear": True}}, "opc.tcp://mal2-plc:4840/MAL2/LoadComplete")

    def c24_finished(self):
        self.send("C24", {"transportOrder": "TO-004181", "status": "FINISHED", "handedOver": "MAL-2 → CART-D-03"},
                  "site/fleet/order-status")

    def c26_steri_order(self):
        acts = {"AL-IN": [self.action("pick", "dock-cart", loadId="CART-D-03", loadType="CART")],
                "L2": [self.action("drop", "set-down", loadId="CART-D-03")]}
        o = self.order("STERIMOVE-1", "TO-004182", 0, ["CH-D", ("X-D1", 17.6, 0.0, math.pi), "PRE-D", "AL-IN",
                                                       ("X-D2", 14.9, 1.55, 0.0), "L2"], acts)
        self.send("C26", o, vda_topic("STERIMOVE-1", "order"))

    def c28_arriving(self, backbone):
        x, y, _ = self.ctx.world.steri.pose()
        ev = backbone.object_event("arriving", "in_progress", "L2", epcs=[cart_epc("CART-D-03")],
                                   extra={"site:checkpoint": "1c", "site:carrier": "STERIMOVE-1", "site:transportOrder": "TO-004182"})
        self.send("C28", ev, "site/backbone/epcis/events")
        self.bus.custody("1c", ev)

    def s07_sample_order(self):
        acts = {"L2-S": [self.action("pick", "load-sample", loadId="S-24117-012", loadType="SAMPLE_BOX")],
                "QC-AL": [self.action("drop", "hand-over", loadId="S-24117-012")]}
        o = self.order("STERIMOVE-1", "TO-004183", 0, ["L2-S", ("X-D3", 20.9, 0.3, -math.pi / 2), "QC-AL"], acts)
        o["priority"] = "P1"
        self.send("S07", o, vda_topic("STERIMOVE-1", "order"))

    def s09_arriving(self, backbone):
        ev = backbone.object_event("arriving", "in_progress", "QC-AL", epcs=[sample_epc()], lots=[],
                                   sensor={"sensorMetadata": {"time": iso(self.t)},
                                           "sensorReport": [{"type": "Temperature", "minValue": 20.8, "maxValue": 21.6, "uom": "CEL"},
                                                            {"type": "RelativeHumidity", "minValue": 38, "maxValue": 42, "uom": "P1"}]},
                                   extra={"site:checkpoint": "2b", "site:carrier": "STERIMOVE-1", "site:transitTemp": "20.8–21.6 °C", "site:transitLimit": "15–25 °C, ≤ 60 min"})
        self.send("S09", ev, "site/backbone/epcis/events")
        self.bus.custody("2b", ev)

    def c36_return_orders(self):
        o1 = self.order("YUMI-MOMA-1", "TO-004184", 0, ["AL-OUT", ("X-W1", 2.6, 0.0, math.pi), ("CH-W",) + scene.POSES["CH-W"]],
                        {"CH-W": [self.action("startCharging", "charge-1", "SOFT")]})
        o2 = self.order("STERIMOVE-1", "TO-004185", 0, ["QC-AL", ("X-D4", 17.6, -0.9, math.pi / 2), "CH-D"],
                        {"CH-D": [self.action("startCharging", "charge-2", "SOFT")]})
        self.send("C36", {"orders": [o1, o2]}, "uagv/v2/+/+/order")

    def a5_divert_update(self, from_node):
        o = self.order("YUMI-MOMA-1", "TO-004181", 1, [from_node, ("X-Q", 4.5, -3.15, 0.0), ("Q1",) + scene.POSES["Q1"]],
                       {"Q1": [self.action("drop", "quarantine", loadId="CART-W-07")]})
        self.send("A5", o, vda_topic("YUMI-MOMA-1", "order"))

    def d3_q1_order(self):
        """1a blocked: the MoMa tows the sealed cart from KDX to quarantine Q1 instead of the airlock."""
        o = self.order("YUMI-MOMA-1", "TO-004181", 0, [("KDX",) + scene.POSES["KDX"], ("X-Q", 4.5, -3.15, 0.0), ("Q1",) + scene.POSES["Q1"]],
                       {"Q1": [self.action("drop", "quarantine", loadId="CART-W-07")]})
        self.send("D3", o, vda_topic("YUMI-MOMA-1", "order"))

    # ---------------------------------------------------------------- in the warehouse at the same time: LD-90 restock
    def w2_ld_order(self):
        acts = {"WH-P1": [self.action("pick", "pick-tote", loadId="TOTE-0412", loadType="EURO_TOTE_600x400",
                                      lot="KC40-2609", qty=50, weight=4.6, source="WH-P1/pick-face")],
                "WH-SAMP": [self.action("drop", "drop-tote", loadId="TOTE-0412", target="WH-SAMP/hatch")],
                "CH-L": [self.action("startCharging", "charge-ld", "SOFT")]}
        o = self.order("LD90-1", "WT-7790", 0, ["CH-L", "WH-P1", ("X-L1", -2.1, 2.45, 3.1416), "WH-SAMP",
                                               ("X-L1", -2.1, 2.45, 0.0), "CH-L"], acts)
        self.send("W2", o, vda_topic("LD90-1", "order"))

    def w5_ld_confirm(self):
        self.send("W5", {"taskId": "WT-7790", "status": "CONFIRMED", "handlingUnit": "TOTE-0412", "lot": "KC40-2609",
                         "qty": 50, "uom": "pc", "from": "WH-P1", "to": "WH-SAMP", "resource": "LD90-1",
                         "scan": "TOTE-0412 scanned at the hatch"}, "site/fleet/task-status")
