"""LIMS (level 3): sample login, test plan, results and review; QC's link to MES and ERP (QM)."""
from __future__ import annotations

from . import Layer, iso
from .backbone import sample_epc
from .erp import INSP_LOT, ORDER

TO_MOMA, TO_STERI, TO_SAMPLE = "TO-004181", "TO-004182", "TO-004183"

class LIMS(Layer):
    name = "LIMS"

    def s03_registered(self):
        self.send("S03", {"SampleID": "S-24117-012", "Status": "Logged in", "TestPlan": "IPC-07", "Destination": "QC-AL",
                          "Priority": "P1", "DueBy": iso(self.t + 3600), "Tests": [{"Test": "ASSAY", "Method": "ASSAY-12",
                                                                                     "Spec": "98.0–102.0 %"}]},
                  "site/lims/sample/S-24117-012")

    def s10_await(self):
        self.send("S10", {"checkpoint": "2b", "role": "QC sample coordinator", "sample": "S-24117-012", "seal": "T-77120"},
                  "site/custody/2b")

    def s12_accepting(self, backbone, user):
        ev = backbone.object_event("accepting", "in_progress", "QC-AL", epcs=[sample_epc()], lots=[],
                                   extra={"site:checkpoint": "2b", "site:signedBy": user, "site:seal": "T-77120"})
        self.send("S12", ev, "site/backbone/epcis/events")
        self.bus.custody("2b", ev)

    def s13_run(self):
        self.send("S13", {"sila": {"feature": "org.silastandard/examples/TestPlanService/v1", "command": "RunTestPlan",
                                   "parameters": {"SampleId": "S-24117-012", "TestPlan": "IPC-07", "Priority": "P1"}}},
                  "sila://lab-orchestrator.qc-al:50052/TestPlanService/RunTestPlan")

    def s17_await(self):
        self.send("S17", {"checkpoint": "3", "role": "QC reviewer", "sample": "S-24117-012",
                          "result": {"ASSAY": 99.1, "unit": "%", "spec": "98.0–102.0 %", "status": "within specification"}},
                  "site/custody/3")

    def s19_result(self, user):
        self.send("S19", {"QualityTestResult": {"SampleID": "S-24117-012", "Batch": ORDER, "Test": "ASSAY", "Value": 99.1,
                                                "Unit": "%", "Spec": "98.0–102.0 %", "Result": "Pass", "ApprovedBy": user}},
                  "site/lims/results/S-24117-012")

    def s20_inspection(self):
        self.send("S20", {"inspectionLot": INSP_LOT, "characteristic": "ASSAY", "value": 99.1, "unit": "%",
                          "valuation": "accepted", "status": "RREC", "usageDecision": "by QA at batch disposition (M16)",
                          "sap": {"interface": "QM-IDI (inspection results from subsystems)"}},
                  "site/lims/erp/qm-idi")

    def m10_bioburden(self, user):
        """The bioburden result MES logged at M03, the last open item of the batch record."""
        self.send("M10", {"QualityTestResult": {"SampleID": "S-24117-010", "Batch": ORDER, "TestPlan": "BB-01",
                                                "Test": "Bioburden before filtration", "Value": 2, "Unit": "CFU/100 mL",
                                                "Spec": "≤ 10 CFU/100 mL", "Result": "Pass", "ApprovedBy": user},
                          "simTime": "In the plant the result comes 3 to 5 days after sampling; the simulation does not wait"},
                  "site/lims/results/S-24117-010")

    def s21_status(self, backbone, user):
        ev = backbone.object_event("inspecting", "conformant", "QC-AL", epcs=[sample_epc()], lots=[],
                                   extra={"site:checkpoint": "3", "site:result": "ASSAY 99.1 % (98.0–102.0)", "site:approvedBy": user})
        self.send("S21", ev, "site/backbone/epcis/events")
        self.bus.custody("3", ev)
