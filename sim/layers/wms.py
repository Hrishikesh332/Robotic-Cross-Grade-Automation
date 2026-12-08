"""WMS (level 3): SAP EWM, the warehouse's link to ERP. Warehouse tasks, transport orders, custody 1a and Q1, goods movements."""
from __future__ import annotations

from . import Layer, iso
from .backbone import GS1, cart_epc, sample_epc, sgln, tote_epc
from .erp import INSP_LOT, LOTS, ORDER, PMR, items
from sitedata import lot_facts

TO_MOMA, TO_STERI, TO_SAMPLE = "TO-004181", "TO-004182", "TO-004183"

class WMS(Layer):
    """SAP EWM (embedded/decentral): warehouse tasks, transport orders, custody 1a, goods movements."""
    name = "WMS"

    def c04_task(self):
        self.send("C04", {"warehouseTasks": [
            {"WT": "WT-7781", "product": "M-10458", "batch": "L2410-05", "qty": 0.1, "uom": "kg", "hu": "HU-24117-01", "container": "KC-40", "grossKg": 0.175,
             "srcBin": "KDX-T14-A", "dstBin": "CART-W-07/slot1", **lot_facts("L2410-05")},
            {"WT": "WT-7782", "product": "M-20817", "batch": "L2402-11", "qty": 0.15, "uom": "kg", "hu": "HU-24117-02", "container": "KC-40", "grossKg": 0.225,
             "srcBin": "KDX-T14-B", "dstBin": "CART-W-07/slot2", **lot_facts("L2402-11")}],
            "warehouse": "W001", "pmr": PMR, "strategy": "FEFO",
            "carrierRule": "KC-40, gross ≤ 0.45 kg per item: YuMi MoMa"}, "site/warehouse/ewm/mfs/warehouse-task")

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
        p = erp.a11_payload()
        summary = None if len(p["postings"]) > 1 else \
            "Mvt 344 (no 313 to reverse, hold before 1a): L2402-11 to blocked stock, L2410-05 stays in SLoc 1000"
        self.send("A11", p, "site/warehouse/ewm/goods-movement", summary)

    # ---------------------------------------------------------------- in the warehouse at the same time: LD-90 restock
    def w6_tote_relocated(self, backbone):
        """EWM confirmed WT-7790: the tote's move goes on the backbone too, so the lot's trail has no gap.
        Not a custody hand-over (nobody signs; it stays in the warehouse's hands), so its checkpoint is WH."""
        ev = backbone.object_event(
            "stocking", "in_progress", "WH-SAMP", lots=[], epcs=[tote_epc("TOTE-0412")],
            extra={"quantityList": [{"epcClass": f"urn:epc:class:lgtin:{GS1}.030210.KC40-2609", "quantity": 50, "uom": "H87"}],
                   "sourceList": [{"type": "location", "source": sgln("WH-P1")}],
                   "destinationList": [{"type": "location", "destination": sgln("WH-SAMP")}],
                   "site:warehouseTask": "WT-7790", "site:resource": "LD90-1", "site:checkpoint": "WH"})
        self.send("W6", ev, "site/backbone/epcis/events")
        self.bus.custody("WH", ev)

    def w1_replenish(self):
        self.send("W1", {"warehouseTasks": [
            {"WT": "WT-7790", "process": "Replenishment", "product": "M-30210", "batch": "KC40-2609", "qty": 50, "uom": "pc",
             "hu": "TOTE-0412", "srcBin": "WH-P1", "dstBin": "WH-SAMP", "stockType": "unrestricted", **lot_facts("KC40-2609")}],
            "warehouse": "W001", "trigger": "WH-SAMP below its KC-40 minimum for kit 3 of 3 of order 24-117",
            "carrierRule": "Tote, gross ≤ 90 kg, warehouse only: Omron LD-90",
            "posting": "Bin to bin inside storage location 1000: no ERP posting"}, "site/warehouse/ewm/transport-order")
