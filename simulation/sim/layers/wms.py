"""WMS (level 3): SAP EWM, the warehouse's link to ERP. Warehouse tasks, transport orders, custody 1a and Q1, goods movements."""
from __future__ import annotations

from . import Layer, iso
from .backbone import cart_epc, sample_epc
from .erp import INSP_LOT, LOTS, ORDER, PMR, items

TO_MOMA, TO_STERI, TO_SAMPLE = "TO-004181", "TO-004182", "TO-004183"

class WMS(Layer):
    """SAP EWM (embedded/decentral): warehouse tasks, transport orders, custody 1a, goods movements."""
    name = "WMS"

    def c04_task(self):
        self.send("C04", {"warehouseTasks": [
            {"WT": "WT-7781", "product": "M-10442", "batch": "L2311-07", "qty": 25, "uom": "kg", "srcBin": "KDX-T14-A", "dstBin": "CART-W-07"},
            {"WT": "WT-7782", "product": "M-20817", "batch": "L2402-11", "qty": 1.2, "uom": "kg", "srcBin": "KDX-T14-B", "dstBin": "CART-W-07"}],
            "warehouse": "W001", "pmr": PMR, "strategy": "FEFO"}, "site/warehouse/ewm/mfs/warehouse-task")

    def c08_pick(self):
        self.send("C08", {"taskId": "WT-7781/7782", "type": "PICK", "location": "KDX", "items": 2, "cart": "CART-W-07",
                          "priority": "P2"}, "site/warehouse/ewm/transport-order")

    def c12_await(self):
        self.send("C12", {"checkpoint": "1a", "role": "Warehouse operator", "cart": "CART-W-07", "seal": "T-77104",
                          "lots": [l["batch"] for l in LOTS], "lotsScanned": "2 of 2"}, "site/custody/1a")

    def c14_departing(self, backbone, user):
        ev = backbone.object_event("departing", "in_transit", "KDX", epcs=[cart_epc("CART-W-07")],
                                   extra={"site:checkpoint": "1a", "site:signedBy": user, "site:seal": "T-77104",
                                          "site:transportOrder": TO_MOMA})
        self.send("C14", ev, "site/backbone/epcis/events")
        self.bus.custody("1a", ev)

    def c15_goods_movement(self, erp):
        self.send("C15", {**erp.posting("C15"), "from": "1000", "to": "1100", "stockType": "in transfer",
                          "sap": "EWM goods movement posting"}, "site/warehouse/ewm/goods-movement")

    def c16_to(self):
        self.send("C16", {"transportOrder": TO_MOMA, "load": "CART-W-07", "from": "KDX", "to": "AL-OUT", "priority": "P2",
                          "neededBy": "2026-12-08T14:00:00+01:00", "seal": "T-77104"}, "site/warehouse/ewm/transport-order")

    def c25_to(self):
        self.send("C25", {"transportOrder": TO_STERI, "load": "CART-D-03", "from": "AL-IN", "to": "L2", "priority": "P2",
                          "neededBy": "2026-12-08T14:00:00+01:00"}, "site/warehouse/ewm/transport-order")

    def c33_goods_movement(self, erp):
        self.send("C33", {**erp.posting("C33"), "to": "1100", "psa": "PSA-L2", "stockType": "unrestricted",
                          "sap": "EWM goods movement posting"}, "site/warehouse/ewm/goods-movement")

    def c35_return(self):
        self.send("C35", {"transportOrders": [
            {"id": "TO-004184", "load": "CART-W-07 (empty)", "from": "AL-OUT", "to": "CH-W", "priority": "P3"},
            {"id": "TO-004185", "load": None, "from": "QC-AL", "to": "CH-D", "priority": "P3"}]}, "site/warehouse/ewm/transport-order")

    def a8_await(self):
        self.send("A8", {"checkpoint": "Q1", "role": "Warehouse operator", "cart": "CART-W-07", "lot": "L2402-11",
                         "reason": "QA hold"}, "site/custody/Q1")

    def a10_holding(self, backbone, user):
        ev = backbone.object_event("holding", "unavailable", "Q1", epcs=[cart_epc("CART-W-07")],
                                   extra={"site:checkpoint": "Q1", "site:signedBy": user, "site:reason": "QA hold L2402-11"})
        self.send("A10", ev, "site/backbone/epcis/events")
        self.bus.custody("Q1", ev)

    def a11_goods_movement(self, erp):
        self.send("A11", erp.a11_payload(), "site/warehouse/ewm/goods-movement")
