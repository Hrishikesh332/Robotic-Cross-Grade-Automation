"""MES (level 3): manufacturing's link to ERP. Order acknowledgement, material call-off, eBR sampling step, acceptance at 1c, confirmations."""
from __future__ import annotations

from . import Layer, iso
from .backbone import cart_epc, sample_epc
from .erp import INSP_LOT, LOTS, ORDER, PMR, items

TO_MOMA, TO_STERI, TO_SAMPLE = "TO-004181", "TO-004182", "TO-004183"
# The transport order MES raises for the in-process sample (sim/wh/transport.py); the hold time is the
# method's limit on time since sampling (site_data.json, step G3).
TRANSPORT = {TO_SAMPLE: {"requested_by": "MES", "request": "S-24117-012", "unit": "BOX-S-24117-012", "from_loc": "L2",
                         "to_loc": "QC-AL", "priority": "P1", "max_transit_min": 60}}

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

    def d6_delayed(self, block):
        self.send("D6", {"ProductionPerformance": {"ID": ORDER, "Kit": "2 of 3", "Status": "Delayed",
                                                    "Reason": f"Kit blocked at 1a, {', '.join(block['units'])} failed {', '.join(block['rules'])}",
                                                    "NewNeededBy": "2026-12-08T16:00:00+01:00"}, "orderStatus": "REL"},
                  "site/mes/line2/confirmation")

    # ------------------------------------------------------------ making the batch (master recipe MR-OCT200-500)
    def m01_job(self):
        """ISA-95 job order to the compounding vessel over OPC UA (OPC 10031-4, Job Control)."""
        self.send("M01", {"server": "opc.tcp://vsl-l2:4840", "objectId": "ns=3;s=VSL-L2.JobOrderReceiver",
                          "method": "StoreAndStart",
                          "inputArguments": {"JobOrder": {
                              "JobOrderID": f"{ORDER}-UP3", "Description": "Compound octreotide 200 µg/mL bulk, 500 L",
                              "WorkMasterID": [{"ID": "MR-OCT200-500", "Version": "3.0", "Description": "Unit procedure UP3, compound"}],
                              "StartTime": iso(self.t), "Priority": 1,
                              "JobOrderParameters": [{"ID": "WFI_L", "Value": 400, "EngineeringUnits": "L"},
                                                     {"ID": "FinalVolume_L", "Value": 500, "EngineeringUnits": "L"},
                                                     {"ID": "pH_Low", "Value": 3.9}, {"ID": "pH_High", "Value": 4.5},
                                                     {"ID": "N2_Overlay", "Value": True}],
                              "EquipmentRequirements": [{"ID": "VSL-L2", "EquipmentUse": "Compounding"}],
                              "MaterialRequirements": [
                                  {"MaterialDefinitionID": "M-10442", "MaterialLotID": "L2311-07", "Quantity": 22.5, "EngineeringUnits": "kg"},
                                  {"MaterialDefinitionID": "M-10471", "MaterialLotID": "L2609-21", "Quantity": 1.7, "EngineeringUnits": "kg"},
                                  {"MaterialDefinitionID": "M-10458", "MaterialLotID": "L2607-14", "Quantity": 2.5, "EngineeringUnits": "kg"},
                                  {"MaterialDefinitionID": "M-20817", "MaterialLotID": "L2402-11", "Quantity": 0.059, "EngineeringUnits": "kg"},
                                  {"MaterialDefinitionID": "M-20817", "MaterialLotID": "L2410-05", "Quantity": 0.058, "EngineeringUnits": "kg"},
                                  {"MaterialDefinitionID": "M-10472", "MaterialLotID": "L2610-08", "Quantity": 1.1, "EngineeringUnits": "kg"}]}}},
                  "opc.tcp://vsl-l2:4840/VSL-L2/JobOrderReceiver/StoreAndStart")

    def m03_bioburden(self):
        self.send("M03", {"QualityTestRequest": {"SampleID": "S-24117-010", "Batch": ORDER, "TestPlan": "BB-01",
                                                 "Test": "Bioburden before filtration", "Spec": "≤ 10 CFU/100 mL",
                                                 "SampledAt": iso(self.t), "Location": "GC-CMP", "ResultExpected": "3 to 5 days"}},
                  "site/mes/line2/sample-login")

    def m05_fill_job(self):
        self.send("M05", {"server": "opc.tcp://filler-l2:4840", "objectId": "ns=3;s=FILLER-L2.JobOrderReceiver",
                          "method": "StoreAndStart",
                          "inputArguments": {"JobOrder": {
                              "JobOrderID": f"{ORDER}-UP5", "Description": "Aseptic fill, 6R vials, 5 mL multi-dose",
                              "WorkMasterID": [{"ID": "MR-OCT200-500", "Version": "3.0", "Description": "Unit procedure UP5, fill"}],
                              "StartTime": iso(self.t), "Priority": 1,
                              "JobOrderParameters": [{"ID": "FillVolume_mL", "Value": 5.6}, {"ID": "FillLow_mL", "Value": 5.5},
                                                     {"ID": "FillHigh_mL", "Value": 5.7}, {"ID": "Units", "Value": 88000},
                                                     {"ID": "WeightCheckEvery_min", "Value": 30}],
                              "EquipmentRequirements": [{"ID": "FILLER-L2", "EquipmentUse": "Filling"}, {"ID": "BAL-L2", "EquipmentUse": "IPC"}]}},
                          "packml": {"UnitMode": "Production", "Command": "Start", "StateRequested": "EXECUTE"}},
                  "opc.tcp://filler-l2:4840/FILLER-L2/JobOrderReceiver/StoreAndStart")

    def m07_await_review(self, checks):
        self.send("M07", {"checkpoint": "BR", "role": "Production supervisor", "order": ORDER,
                          "recipe": "MR-OCT200-500 v3.0", "summary": checks}, "site/custody/BR")

    def m09_performance(self, ebr):
        f = ebr.filler
        y = ebr.ph["P6.1.1"].get("v", {}).get("Yield")
        self.send("M09", {"ProductionPerformance": {
            "ID": ORDER, "Status": "Batch record reviewed", "Time": iso(self.t),
            "ProductionResponse": {"ID": ORDER, "MaterialActual": [
                {"MaterialDefinitionID": "OCT-200-6R", "MaterialLotID": ORDER, "MaterialUse": "Produced",
                 "Quantity": {"QuantityString": str(f["good"]), "UnitOfMeasure": "EA"}},
                {"MaterialDefinitionID": "OCT-200-6R", "MaterialUse": "Rejected",
                 "Quantity": {"QuantityString": str(f["rejected"]), "UnitOfMeasure": "EA"}}],
                "Yield": {"Value": y, "UnitOfMeasure": "% of theoretical"}},
            "BatchRecord": {"Recipe": "MR-OCT200-500 v3.0", "ReviewedBy": (ebr.review or {}).get("by"),
                            "Exceptions": ebr.rbe()["counts"], "Next": "QA disposition, then QP certification"}},
            "sap": {"interface": "Process order confirmation API"}}, "site/mes/line2/confirmation")

    def m11_to_qa(self, ebr):
        """The reviewed batch record to QA (ISA-88 Part 4 batch production record): rules, exceptions, open results."""
        rb, rv = ebr.rbe(), ebr.review or {}
        self.send("M11", {"BatchProductionRecord": {
            "ID": f"EBR-{ORDER}", "BatchID": ORDER, "MaterialDefinitionID": "OCT-200-6R", "Recipe": "MR-OCT200-500 v3.0",
            "Status": "Reviewed by exception", "ReviewedBy": rv.get("by"), "ReviewedAt": iso(rv["t"]) if rv.get("t") is not None else None,
            "Produced": ebr.filler["good"], "Yield": ebr.ph["P6.1.1"].get("v", {}).get("Yield"),
            "ReviewRules": [dict(r) for r in rb["rules"]],
            "Exceptions": [{k: e.get(k) for k in ("id", "phase", "severity", "title", "ref", "status")}
                           for e in ebr.exceptions if e["severity"] != "note"],
            "Notes": rb["counts"]["notes"],
            "OpenResults": [pid for pid, e in ebr.ph.items() if e["s"] == "open"]}},
            f"site/mes/line2/batch-record/{ORDER}")
