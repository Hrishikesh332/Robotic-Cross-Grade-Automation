"""Site orchestrator (level 3): lot-hold diversion and exception routing to the flow board and QMS."""
from __future__ import annotations

from . import Layer, iso
from .backbone import cart_epc, sample_epc
from .erp import INSP_LOT, LOTS, ORDER, PMR, items

TO_MOMA, TO_STERI, TO_SAMPLE = "TO-004181", "TO-004182", "TO-004183"

class Orchestrator(Layer):
    name = "Orchestrator"

    def a4_divert(self):
        self.send("A4", {"transportOrder": TO_MOMA, "action": "DIVERT", "to": "Q1", "reason": "Lot L2402-11 on QA hold",
                         "openOrderFound": True}, "site/orchestrator/divert")

    def a6_exception(self):
        self.send("A6", {"exception": "A", "title": "Lot on QA hold in transit", "lot": "L2402-11", "cart": "CART-W-07",
                         "action": "Diverted to Q1"}, "site/flowboard/exceptions")

    def b3_exception(self):
        self.send("B3", {"exception": "B", "title": "Airlock spray-cycle fault", "airlock": "MAL-2",
                         "action": "Reset by flow controller"}, "site/flowboard/exceptions")

    def b6_deviation(self):
        self.send("B6", {"deviationDraft": {"title": "Airlock MAL-2 cycle repeated after spray fault", "area": "MAL-2",
                                            "order": ORDER, "impact": "Delay only; items stayed inside the locked airlock",
                                            "cycleRecord": "1b (repeated)"}}, "site/qms/deviation-draft")
