"""WMS (level 3): SAP EWM, the warehouse's link to ERP. Warehouse tasks, transport orders, custody 1a and Q1, goods movements.

The layer speaks for the warehouse; the records behind it live in the warehouse service (sim/wh): the
payloads below are built from its tasks, units and transport-order contracts, not typed in here.
"""
from __future__ import annotations

from . import Layer
from .backbone import GS1, cart_epc, sgln, tote_epc
from .erp import LOTS, PMR
from sitedata import lot_facts

TO_MOMA, TO_STERI, TO_SAMPLE = "TO-004181", "TO-004182", "TO-004183"
KIT, KIT_TASKS, CART, MOMA, LD = "2 of 3", ("WT-7781", "WT-7782"), "CART-W-07", "YUMI-MOMA-1", "LD90-1"
NEEDED_BY = "2026-12-08T14:00:00+01:00"
# The transport orders WMS raises, as contracts (sim/wh/transport.py). Statuses are set as the run goes.
TRANSPORT = {
    TO_MOMA: {"requested_by": "WMS", "request": PMR, "unit": CART, "from_loc": "KDX", "to_loc": "AL-OUT",
              "priority": "P2", "needed_by": NEEDED_BY, "next_order": TO_STERI},
    TO_STERI: {"requested_by": "WMS", "request": PMR, "unit": "CART-D-03", "from_loc": "AL-IN", "to_loc": "L2",
               "priority": "P2", "needed_by": NEEDED_BY},
    "WT-7790": {"requested_by": "WMS", "request": "WT-7790", "unit": "TOTE-0412", "from_loc": "WH-P1", "to_loc": "WH-SAMP",
                "priority": "P2"},
    "TO-004184": {"requested_by": "WMS", "request": None, "unit": CART, "from_loc": "AL-OUT", "to_loc": "CH-W", "priority": "P3"},
    "TO-004185": {"requested_by": "WMS", "request": None, "unit": None, "from_loc": "QC-AL", "to_loc": "CH-D", "priority": "P3"},
}

class WMS(Layer):
    """SAP EWM (embedded/decentral): warehouse tasks, transport orders, custody 1a, goods movements."""
    name = "WMS"

    @property
    def wh(self):
        return self.ctx.wh

    def _wt(self, t, slot=None):
        """One warehouse task as EWM sends it, from the warehouse record."""
        u = self.wh.ledger.units[t.unit]
        row = {"WT": t.id, "product": t.material, "batch": t.lot, "qty": t.qty, "uom": t.uom, "hu": t.unit}
        if u.type == "container":
            row |= {"container": "KC-40", "grossKg": self.wh.ledger.gross_kg(t.unit)}
        row |= {"srcBin": t.src, "dstBin": f"{t.dst}/slot{slot}" if slot else t.dst}
        return row

    def c04_task(self):
        tasks = self.wh.create_kit_tasks(KIT, KIT_TASKS, MOMA, CART, conn="C04")
        self.send("C04", {"warehouseTasks": [{**self._wt(t, i + 1), **lot_facts(t.lot)} for i, t in enumerate(tasks)],
                          "warehouse": "W001", "pmr": PMR, "strategy": "FEFO",
                          "carrierRule": "YuMi MoMa for KC-40, gross ≤ 0.45 kg per item"}, "site/warehouse/ewm/mfs/warehouse-task")

    def c08_pick(self):
        self.wh.release(KIT_TASKS, conn="C08", carrier=MOMA)
        self.send("C08", {"taskId": "WT-7781/7782", "type": "PICK", "location": "KDX", "items": 2, "cart": "CART-W-07",
                          "priority": "P2"}, "site/warehouse/ewm/transport-order")

    def dispatch_gate(self):
        """Gate `dispatch` before 1a is offered: tagged C12 when it passes, D1 when it blocks 1a."""
        return self.wh.dispatch_checks(CART, MOMA, conn="C12", conn_fail="D1")

    def c12_await(self, checks=None):
        checks = checks if checks is not None else self.wh.dispatch_checks(CART, MOMA, conn="C12")
        res = [c.result for c in checks]
        self.send("C12", {"checkpoint": "1a", "role": "Warehouse operator", "cart": CART, "seal": "T-77104",
                          "lots": [l["batch"] for l in LOTS], "lotsScanned": "2 of 2",
                          "gmpChecks": {"pass": res.count("pass"), "warn": res.count("warn"), "fail": res.count("fail")}},
                  "site/custody/1a")

    def c14_departing(self, backbone, user):
        ev = backbone.object_event("departing", "in_transit", "KDX", epcs=[cart_epc("CART-W-07")],
                                   extra={"site:checkpoint": "1a", "site:signedBy": user, "site:seal": "T-77104",
                                          "site:transportOrder": TO_MOMA})
        self.wh.dispatch(CART, TO_MOMA, user, conn="C14")
        self.send("C14", ev, "site/backbone/epcis/events")
        self.bus.custody("1a", ev)

    def c15_goods_movement(self, erp):
        self.send("C15", {**erp.posting("C15"), "from": "1000", "to": "1100", "stockType": "in transfer",
                          "sap": "EWM goods movement posting"}, "site/warehouse/ewm/goods-movement")

    def _to(self, oid, **extra):
        """A transport order as WMS sends it, from its contract."""
        o = self.wh.transport.items.get(oid)
        c = o.row() if o else {"id": oid, **TRANSPORT[oid]}
        timing = {k: c.get(f) for k, f in (("nextOrder", "next_order"), ("dispatchBy", "dispatch_by"),
                                           ("planP90Min", "plan_p90_min")) if c.get(f) is not None}
        return {"transportOrder": oid, "load": c["unit"], "from": c["from_loc"], "to": c["to_loc"], "priority": c["priority"],
                "neededBy": c["needed_by"], **timing, **extra, "contract": c.get("version", "site-transport-order/1.0")}

    def c16_to(self):
        self.send("C16", self._to(TO_MOMA, seal="T-77104"), "site/warehouse/ewm/transport-order")

    def c25_to(self):
        self.send("C25", self._to(TO_STERI), "site/warehouse/ewm/transport-order")

    def c33_goods_movement(self, erp):
        self.send("C33", {**erp.posting("C33"), "to": "1100", "psa": "PSA-L2", "stockType": "unrestricted",
                          "sap": "EWM goods movement posting"}, "site/warehouse/ewm/goods-movement")

    def c35_return(self):
        self.ctx.order("TO-004184", "Airlock → CH-W (empty cart)", MOMA, "RELEASED", conn="C35")
        self.ctx.order("TO-004185", "QC-AL → CH-D (empty run)", "STERIMOVE-1", "RELEASED", conn="C35")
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
            "Mvt 344 (no 313 to reverse, hold before 1a) moves L2402-11 to blocked stock; L2410-05 stays in SLoc 1000"
        self.send("A11", p, "site/warehouse/ewm/goods-movement", summary)

    # ---------------------------------------------------------------- exception D: dispatch blocked at 1a
    def d1_blocked(self, block):
        res = block["results"]
        self.send("D1", {"checkpoint": "1a", "status": "BLOCKED", "cart": CART, "seal": "T-77104",
                         "units": block["units"], "lots": block["lots"], "failed": block["failed"],
                         "gmpChecks": {"pass": res.count("pass"), "warn": res.count("warn"), "fail": res.count("fail")},
                         "action": "Release signature refused; cart to quarantine Q1"}, "site/custody/1a",
                  f"1a blocked, {', '.join(block['units'])} failed {', '.join(block['rules'])}; release signature refused")

    def d2_to(self, block):
        self.send("D2", self._to(TO_MOMA, action="DIVERT", divertTo="Q1", seal="T-77104",
                                 reason=f"1a blocked, {', '.join(block['units'])} failed {', '.join(block['rules'])}"),
                  "site/warehouse/ewm/transport-order")

    def d7_await(self, block):
        self.send("D7", {"checkpoint": "Q1", "role": "Warehouse operator", "cart": CART, "units": block["units"],
                         "lots": block["lots"], "reason": "1a blocked by the dispatch gate"}, "site/custody/Q1")

    def d9_holding(self, backbone, user, block):
        ev = backbone.object_event("holding", "unavailable", "Q1", epcs=[cart_epc(CART)],
                                   extra={"site:checkpoint": "Q1", "site:signedBy": user, "site:seal": "T-77104",
                                          "site:reason": f"1a blocked, {', '.join(block['units'])} failed {', '.join(block['rules'])}"})
        self.send("D9", ev, "site/backbone/epcis/events")
        self.bus.custody("Q1", ev)

    def d10_goods_movement(self, erp, block):
        p = erp.d10_payload(block["lots"], block["units"])
        self.send("D10", p, "site/warehouse/ewm/goods-movement",
                  f"Mvt 344 moves {', '.join(block['lots'])} in {', '.join(block['units'])} to blocked stock in SLoc 1000")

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
        t = self.wh.create_replenish_task("WT-7790", "TOTE-0412", "WH-SAMP", LD, conn="W1")
        self.send("W1", {"warehouseTasks": [
            {**self._wt(t), "process": "Replenishment", "stockType": "unrestricted", **lot_facts(t.lot)}],
            "warehouse": "W001", "trigger": "WH-SAMP below its KC-40 minimum for kit 3 of 3 of order 24-117",
            "carrierRule": "Omron LD-90 for totes, gross ≤ 90 kg, warehouse only",
            "posting": "Bin to bin inside storage location 1000, so no ERP posting"}, "site/warehouse/ewm/transport-order")
