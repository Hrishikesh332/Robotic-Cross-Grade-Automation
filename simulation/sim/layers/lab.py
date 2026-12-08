"""Lab (level 2): lab orchestrator. SiLA 2 up, OPC UA LADS down to the instruments, AnIML results."""
from __future__ import annotations

import math

import scene

from . import Layer, iso
from .backbone import cart_epc, sample_epc

VDA_VERSION = "2.1.0"
AGVS = {"YUMI-MOMA-1": "ABB", "STERIMOVE-1": "Staubli"}


def vda_topic(rid, what):
    return f"uagv/v2/{AGVS[rid]}/{rid}/{what}"

class Lab(Layer):
    name = "Lab"

    def s14_run(self):
        self.send("S14", {"server": "opc.tcp://hplc-1:4840", "ladsFunctionalUnit": "HPLC-1/FunctionalUnitSet/Assay",
                          "method": "Start", "program": "ASSAY-12", "sample": "S-24117-012", "vials": 3},
                  "opc.tcp://hplc-1:4840/LADS/HPLC-1/Assay/Start")

    def s16_results(self):
        self.send("S16", {"AnIML": {"SampleSet": [{"sampleID": "S-24117-012", "name": "IPC 24-117"}],
                                    "ExperimentStepSet": [{"name": "ASSAY-12", "Technique": "HPLC-UV 254 nm",
                                                           "Result": [{"name": "Assay", "value": 99.1, "unit": "%"},
                                                                      {"name": "System suitability", "value": "passed"}]}]}},
                  "site/lab/animl/S-24117-012")
