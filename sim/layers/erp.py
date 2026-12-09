"""ERP (level 4): SAP S/4HANA as the example.

Keeps the process order, production material request, inspection lots, batches, stock per storage
location and material documents. It changes them only when a named connection fires (bus listener),
and it sends C01, C02b, A1, A2 and A3 itself.
"""
from __future__ import annotations

import copy

from . import GS1, Layer, iso

ORDER = "24-117"
RESERVATION = "0091872"
INSP_LOT = "030000004711"
PMR = "24117"
PSA = "PSA-L2"
LOTS = [
    {"material": "M-20817", "batch": "L2410-05", "qty": 0.058, "uom": "kg", "desc": "Octreotide acetate", "retest": "2027-10-31"},
    {"material": "M-20817", "batch": "L2402-11", "qty": 0.059, "uom": "kg", "desc": "Octreotide acetate", "retest": "2026-12-20"},
]
DOCS = {
    "C15": ("4900012871", "313", "Stock removal 1000 → 1100 (in transfer)"),
    "C33": ("4900012874", "315", "Placement in storage location 1100"),
    "S22": ("4900012877", "261", "Goods issue to process order 24-117"),
    "A11a": ("4900012875", "314", "Reversal of 313, back to storage location 1000"),
    "A11b": ("4900012876", "344", "L2402-11 unrestricted → blocked"),
    "D10": ("4900012878", "344", "Failed kit container unrestricted → blocked"),
}


def items(batches=None):
    return [{"material": l["material"], "batch": l["batch"], "qty": l["qty"], "uom": l["uom"]}
            for l in LOTS if batches is None or l["batch"] in batches]


class ERP(Layer):
    name = "ERP"

    def __init__(self, bus, ctx):
        super().__init__(bus, ctx)
        self.reset()
        bus.listeners.append(self.on_conn)

    def reset(self):
        self.processOrder = {"id": ORDER, "type": "PI01", "status": "CRTD", "resource": "LINE-2", "reservation": None}
        self.pmr = None
        self.inspectionLots = [
            {"id": "010000003301", "type": "01", "status": "UD", "result": "Incoming L2410-05, accepted"},
            {"id": "010000003305", "type": "01", "status": "UD", "result": "Incoming L2402-11, accepted"},
        ]
        self.batches = [{"material": l["material"], "batch": l["batch"], "status": "unrestricted"} for l in LOTS]
        self.stock = [{"material": l["material"], "batch": l["batch"], "qty": l["qty"], "uom": l["uom"],
                       "sloc": "1000", "type": "unrestricted"} for l in LOTS]
        self.materialDocs = []
        self.d10_batches = []   # exception D: the batches of the units that failed the dispatch gate
        self.pending = []       # (t, fn): postings that follow a connection after a delay (none at present)
        self.product = None     # the batch 24-117 made on Line 2: created at M09, released or held at M16
        self.m16 = None         # what QA and the QP decided, set with the M16 payload (disposition_payload)

    # ------------------------------------------------------------ state
    def snapshot(self):
        return copy.deepcopy({"processOrder": self.processOrder, "pmr": self.pmr, "inspectionLots": self.inspectionLots,
                              "batches": self.batches, "stock": self.stock, "materialDocs": self.materialDocs,
                              "productBatch": self.product})

    def tick(self, t):
        due = [p for p in self.pending if p[0] <= t]
        self.pending = [p for p in self.pending if p[0] > t]
        for _, fn in due:
            fn()

    def _stock(self, batch):
        return next(s for s in self.stock if s["batch"] == batch)

    def _post(self, key, conn, t):
        doc, mvt, text = DOCS[key]
        self.materialDocs.append({"id": doc, "mvt": mvt, "text": text, "t": t, "conn": conn})

    def posting(self, key, batches=None):
        """Payload fragment for the connection that carries this posting (same numbers as the state)."""
        doc, mvt, text = DOCS[key]
        return {"materialDoc": doc, "mvt": mvt, "text": text, "plant": "DE01", "items": items(batches)}

    # ------------------------------------------------------------ the only place the ERP state changes
    def on_conn(self, conn, t):
        if conn == "C01":
            self.processOrder.update(status="REL", reservation=RESERVATION)
            self.inspectionLots.append({"id": INSP_LOT, "type": "03", "status": "REL", "result": None})
        elif conn == "C02b":
            self.pmr = {"id": PMR, "psa": PSA, "status": "created"}
        elif conn == "C03":
            self.pmr["status"] = "Kit 2 of 3 called off"
        elif conn == "C15":
            self._post("C15", conn, t)
            for s in self.stock:
                s.update(sloc="transfer→1100", type="in transfer")
        elif conn == "C33":
            self._post("C33", conn, t)
            for s in self.stock:
                s.update(sloc="1100", type="unrestricted")
            self.pmr["status"] = "Kit 2 of 3 staged"
        elif conn == "C34":
            self.processOrder["status"] = "PCNF"
        elif conn == "S20":
            lot = next(l for l in self.inspectionLots if l["id"] == INSP_LOT)
            lot.update(status="RREC", result="ASSAY 99.1 %")    # the usage decision comes from QA at M16
        elif conn == "S22":
            self._post("S22", conn, t)
            for s in self.stock:
                s.update(sloc=ORDER, type="consumed")
        elif conn == "M09":
            # MES reports quantity and yield once the batch record is reviewed. The order stays PCNF here:
            # final confirmation and goods receipt follow QA disposition.
            self.processOrder["batchRecord"] = "Reviewed by exception, awaiting QA disposition"
            ebr = getattr(self.ctx, "ebr", None)
            self.product = {"material": "OCT-200-6R", "batch": ORDER, "qty": ebr.filler["good"] if ebr else None, "uom": "EA",
                            "status": "restricted", "reason": "Awaiting QA disposition and QP certification",
                            "disposition": None, "certifiedBy": None}
        elif conn == "M16":
            # QA's usage decision on the in-process lot, and the batch status after disposition (and certification)
            d = self.m16 or {}
            lot = next(l for l in self.inspectionLots if l["id"] == INSP_LOT)
            lot.update(status="UD", usageDecision="A", decidedBy=d.get("qa"))
            if self.product:
                self.product.update(status="unrestricted" if d.get("released") else "restricted",
                                    reason=None if d.get("released") else "On hold at QA disposition: " + "; ".join(d.get("reasons") or []),
                                    disposition="released" if d.get("released") else "on hold", certifiedBy=d.get("qp"))
            self.processOrder["disposition"] = ("Released by QA, certified by the QP" if d.get("released")
                                                else "On hold at QA disposition")
        elif conn == "A1":
            next(b for b in self.batches if b["batch"] == "L2402-11")["status"] = "restricted"
        elif conn == "A11":
            if any(d["mvt"] == "313" for d in self.materialDocs):
                self._post("A11a", conn, t)
                for s in self.stock:
                    s.update(sloc="1000", type="unrestricted")
            self._post("A11b", conn, t)
            self._stock("L2402-11").update(sloc="1000", type="blocked")
        elif conn == "D10":
            self._post("D10", conn, t)
            for b in self.d10_batches:
                self._stock(b).update(sloc="1000", type="blocked")

    def a11_payload(self):
        moved = any(d["mvt"] == "313" for d in self.materialDocs)
        postings = ([self.posting("A11a")] if moved else []) + [self.posting("A11b", ["L2402-11"])]
        return {"postings": postings, "batch": "L2402-11", "stockType": "blocked",
                "reason": "QA hold", "returnToKardex": {"batch": "L2410-05", "stockType": "unrestricted", "sloc": "1000"}}

    def d10_payload(self, batches, units):
        self.d10_batches = list(batches)
        return {"postings": [self.posting("D10", batches)], "batches": list(batches), "handlingUnits": list(units),
                "stockType": "blocked", "reason": "Dispatch blocked at 1a (failed check at pick)"}

    def disposition_payload(self, released, qa, qp, reasons):
        """M16 from QMS: QA's usage decision on the in-process lot and the batch status of 24-117 (same values as the state)."""
        self.m16 = {"released": bool(released), "qa": qa, "qp": qp, "reasons": list(reasons or [])}
        return {"usageDecision": {"inspectionLot": INSP_LOT, "code": "A", "text": "Accepted, in-process result within specification",
                                  "by": qa},
                "MaterialLot": {"ID": ORDER, "MaterialDefinitionID": "OCT-200-6R", "Status": "Released" if released else "Restricted",
                                "Disposition": "released" if released else "on hold", "DispositionBy": qa, "CertifiedBy": qp,
                                "Reason": None if released else "; ".join(reasons or [])},
                "batch": {"material": "OCT-200-6R", "batch": ORDER, "plant": "DE01",
                          "status": "unrestricted" if released else "restricted"},
                "sap": {"interface": "BAPI_INSPLOT_SETUSAGEDECISION, then batch status via BAPI_BATCH_CHANGE"}}

    # ------------------------------------------------------------ outgoing
    def c01_release(self):
        comps = [{"MaterialDefinitionID": l["material"], "MaterialLotID": None, "Description": l["desc"],
                  "Quantity": {"QuantityString": str(l["qty"]), "UnitOfMeasure": l["uom"]}, "StagingIndicator": "pick parts"} for l in LOTS]
        self.send("C01", {
            "ProductionSchedule": {
                "ID": ORDER, "PublishedDate": iso(self.t),
                "ProductionRequest": {
                    "ID": ORDER, "OrderType": "PI01", "Status": "REL", "Plant": "DE01", "Resource": "LINE-2",
                    "Reservation": RESERVATION, "InspectionLot": {"ID": INSP_LOT, "Type": "03", "TestPlan": "IPC-07"},
                    "SegmentRequirement": [
                        {"ID": "STAGING-2-OF-3", "EarliestStartTime": iso(self.t), "LatestEndTime": "2026-12-08T14:00:00+01:00",
                         "MaterialRequirement": comps},
                        {"ID": "IPC-SAMPLING", "Description": "In-process sampling, destination MES"}],
                }},
            "sap": {"interface": "LOIPRO (process order download)", "plannedOrder": "43127"}},
            "site/erp/s4/process-order/24-117")

    def c02b_pmr(self):
        self.send("C02b", {
            "ProductionMaterialRequest": {"ID": PMR, "ProcessOrder": ORDER, "PSA": PSA, "Warehouse": "W001",
                                          "Plant": "DE01", "Items": items()},
            "isa95": {"MaterialRequirement": [{"MaterialDefinitionID": l["material"], "Quantity": l["qty"], "UnitOfMeasure": l["uom"]} for l in LOTS]},
            "sap": {"interface": "Advanced production integration (EWM)"}},
            "site/erp/s4/ewm/pmr/24117")

    def a1_hold_to_wms(self):
        self.send("A1", self._batmas(), "site/erp/s4/batch/L2402-11")

    def a2_hold_to_mes(self):
        self.send("A2", {"MaterialLot": {"ID": "L2402-11", "MaterialDefinitionID": "M-20817", "Status": "Restricted",
                                         "Reason": "QA hold, retest result under investigation"}},
                  "site/erp/s4/batch/L2402-11")

    def _batmas(self):
        return {"batch": {"material": "M-20817", "batch": "L2402-11", "plant": "DE01", "status": "restricted",
                          "reason": "QA hold, retest result under investigation"},
                "sap": {"interface": "IDoc BATMAS (batch replication)"}}

    def a3_status_event(self, backbone):
        ev = backbone.object_event(
            biz_step="holding", disposition="unavailable", read_point="urn:epc:id:sgln:%s.00001.QA" % GS1,
            lots=["L2402-11"], extra={"site:lotStatus": "restricted", "site:source": "ERP batch status"})
        self.send("A3", ev, "site/backbone/epcis/events")
        self.bus.custody("hold", ev)
