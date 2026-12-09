"""Site orchestrator (level 3): lot-hold diversion and exception routing to the flow board and QMS."""
from __future__ import annotations

from . import Layer
from .erp import ORDER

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

    def d4_exception(self, block):
        self.send("D4", {"exception": "D", "title": "Dispatch blocked at 1a", "cart": "CART-W-07", "units": block["units"],
                         "lots": block["lots"], "rules": block["rules"], "action": "1a refused; cart to quarantine Q1"},
                  "site/flowboard/exceptions")

    def d5_deviation(self, block):
        self.send("D5", {"deviationDraft": {"title": f"Kit 2 of 3 blocked at 1a, {', '.join(block['units'])} failed "
                                                     f"{', '.join(block['rules'])}",
                                            "area": "Warehouse W001, KDX", "order": ORDER,
                                            "findings": [f["detail"] for f in block["failed"]],
                                            "impact": "Nothing left the warehouse; the cart is in quarantine Q1 for investigation",
                                            "evidence": "Robot payload check (VDA 5050 state C10), dispatch gate record"}},
                  "site/qms/deviation-draft")
