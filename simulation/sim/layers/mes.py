"""MES (level 3): manufacturing's link to ERP. Order acknowledgement, material call-off, eBR sampling step, acceptance at 1c, confirmations."""
from __future__ import annotations

from . import Layer, iso
from .backbone import cart_epc, sample_epc
from .erp import INSP_LOT, LOTS, ORDER, PMR, items

TO_MOMA, TO_STERI, TO_SAMPLE = "TO-004181", "TO-004182", "TO-004183"

class MES(Layer):
    name = "MES"

    def c02_ack(self):
        self.send("C02", {"ProductionScheduleResponse": {"ID": ORDER, "Status": "Scheduled", "Resource": "LINE-2",
                                                          "ScheduledStart": iso(self.t + 3600)},
                          "sap": {"interface": "Status confirmation"}}, "site/mes/line2/order-ack")

    def c03_request(self):
        self.send("C03", {"MaterialRequirement": {"ID": "MR-24117-2", "ProductionMaterialRequest": PMR, "Kit": "2 of 3",
                                                  "NeededBy": "2026-12-08T14:00:00+01:00", "Destination": "PSA-L2",
                                                  "Items": items()}}, "site/mes/line2/material-request")

    def c29_await(self):
        self.send("C29", {"checkpoint": "1c", "role": "Line operator", "place": "L2",
                          "identity": {"seal": "T-77104", "lots": [l["batch"] for l in LOTS], "match": True},
                          "record1b": "complete"}, "site/custody/1c")

    def c31_accepting(self, backbone, user):
        ev = backbone.object_event("accepting", "in_progress", "L2", epcs=[cart_epc("CART-D-03")],
                                   extra={"site:checkpoint": "1c", "site:signedBy": user, "site:seal": "T-77104"})
        self.send("C31", ev, "site/backbone/epcis/events")
        self.bus.custody("1c", ev)

    def c32_accepted(self):
        self.send("C32", {"MaterialActual": {"ProcessOrder": ORDER, "Kit": "2 of 3", "Status": "Accepted",
                                             "Location": "PSA-L2", "Items": items()}}, "site/mes/line2/accepted")

    def c34_confirm(self, erp):
        self.send("C34", {"ProductionPerformance": {"ID": ORDER, "Phase": "STAGING-2-OF-3", "Status": "Partially confirmed",
                                                    "OrderStatus": "PCNF", "Time": iso(self.t)},
                          "sap": {"interface": "Process order confirmation API"}}, "site/mes/line2/confirmation")

    def s01_sampling(self):
        self.send("S01", {"eBR": {"order": ORDER, "step": "IPC sampling", "sample": "S-24117-012", "place": "L2",
                                  "instruction": "Take 3 vials from the filler infeed, put in sample box, seal T-77120"}},
                  "site/custody/2a")

    def s02_login(self):
        self.send("S02", {"QualityTestRequest": {"SampleID": "S-24117-012", "Batch": ORDER, "TestPlan": "IPC-07",
                                                 "InspectionLot": INSP_LOT, "SampledAt": iso(self.t), "Location": "LINE-2"}},
                  "site/mes/line2/sample-login")

    def s05_departing(self, backbone):
        ev = backbone.object_event("departing", "in_transit", "L2", epcs=[sample_epc()], lots=[],
                                   extra={"site:checkpoint": "2a", "site:seal": "T-77120", "site:priority": "P1"})
        self.send("S05", ev, "site/backbone/epcis/events")
        self.bus.custody("2a", ev)

    def s06_to(self):
        self.send("S06", {"transportOrder": TO_SAMPLE, "load": "Sample box S-24117-012 (sealed T-77120)", "from": "L2",
                          "to": "QC-AL", "priority": "P1", "neededBy": iso(self.t + 600)}, "site/mes/line2/transport-order")

    def s22_confirm(self, erp):
        self.send("S22", {"ProductionPerformance": {"ID": ORDER, "Phases": ["DISPENSING", "IPC"], "Status": "Partially confirmed",
                                                    "IPC": "passed"}, **erp.posting("S22")}, "site/mes/line2/confirmation")

    def a7_delayed(self):
        self.send("A7", {"ProductionPerformance": {"ID": ORDER, "Kit": "2 of 3", "Status": "Delayed", "Reason": "Lot L2402-11 on QA hold",
                                                    "NewNeededBy": "2026-12-08T16:00:00+01:00"}, "orderStatus": "REL"},
                  "site/mes/line2/confirmation")
