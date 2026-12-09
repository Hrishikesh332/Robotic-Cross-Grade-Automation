"""People: the custody app. Operator, coordinator and reviewer e-signatures."""
from __future__ import annotations

from . import Layer, iso

VDA_VERSION = "2.1.0"
AGVS = {"YUMI-MOMA-1": "ABB", "STERIMOVE-1": "Staubli"}


def vda_topic(rid, what):
    return f"uagv/v2/{AGVS[rid]}/{rid}/{what}"

class People(Layer):
    """Custody app: operator, coordinator and reviewer signatures.
    Simulated: nobody is authenticated, so these are not 21 CFR Part 11 e-signatures."""
    name = "People"

    def _sig(self, cp, user, meaning, **kw):
        return {"checkpoint": cp, "user": user, "meaning": meaning, "time": iso(self.t),
                "signature": {"method": "simulated, no authentication", "part11": False}, **kw}

    def c13_sign1a(self, user):
        self.send("C13", self._sig("1a", user, "Released to transport", cart="CART-W-07", seal="T-77104"), "site/custody/1a",
                  summary=f"1a signed by {user}, released to transport")

    def c30_accept1c(self, user, accepted=True, reason=None):
        if accepted:
            self.send("C30", self._sig("1c", user, "Accepted at Line 2", seal="T-77104"), "site/custody/1c",
                      summary=f"1c signed by {user}, accepted")
        else:
            self.send("C30", self._sig("1c", user, "Rejected at Line 2", reason=reason), "site/custody/1c",
                      summary=f"1c rejected by {user}, {reason}")

    def s04_sign2a(self, user):
        self.send("S04", self._sig("2a", user, "Sample released", sample="S-24117-012", seal="T-77120"), "site/custody/2a",
                  summary=f"2a signed by {user}, sample released, seal T-77120")

    def s11_accept2b(self, user):
        self.send("S11", self._sig("2b", user, "Sample accepted", sample="S-24117-012"), "site/custody/2b",
                  summary=f"2b signed by {user}, accepted, lab clock started")

    def s18_approve3(self, user):
        self.send("S18", self._sig("3", user, "Result approved", sample="S-24117-012", result="ASSAY 99.1 %"), "site/custody/3",
                  summary=f"3 approved by {user}")

    def a9_signq1(self, user):
        self.send("A9", self._sig("Q1", user, "Accepted into blocked stock", cart="CART-W-07"), "site/custody/Q1",
                  summary=f"Q1 signed by {user}, accepted into blocked stock")

    def d8_signq1(self, user, block):
        self.send("D8", self._sig("Q1", user, "Accepted into quarantine, failed unit blocked", cart="CART-W-07",
                                  units=block["units"], seal="T-77104"), "site/custody/Q1",
                  summary=f"Q1 signed by {user}, {', '.join(block['units'])} accepted into blocked stock")

    def b4_reset(self, user="flow-ctl-002"):
        self.send("B4", {"server": "opc.tcp://mal2-plc:4840", "method": "ns=2;s=MAL2.Reset",
                         "inputArguments": {"RestartFrom": "SPRAY"}, "user": user, "time": iso(self.t)},
                  "opc.tcp://mal2-plc:4840/MAL2/Reset")

    def m08_sign_review(self, user, exceptions):
        self.send("M08", self._sig("BR", user, "Batch record reviewed by exception", order="24-117", exceptions=exceptions),
                  "site/custody/BR", summary=f"BR signed by {user}, batch record reviewed by exception")

    def m13_sign_disposition(self, user, gate):
        ok = gate["release"]
        self.send("M13", self._sig("QA", user, "Batch disposition, released for QP certification" if ok else "Batch disposition, on hold",
                                   batch="24-117", decision="released" if ok else "on hold", reasons=gate["reasons"],
                                   rules=gate["rules"], deviations=gate["deviations"]),
                  "site/custody/QA", summary=f"QA disposition signed by {user}, batch 24-117 " +
                                             ("released for QP certification" if ok else f"on hold ({len(gate['reasons'])} to resolve)"))

    def m15_certify(self, user, register):
        self.send("M15", self._sig("QP", user, "Batch certified for release (EU GMP Annex 16)", batch="24-117", register=register),
                  "site/custody/QP", summary=f"QP certification signed by {user}, batch 24-117 entered in the QP register")
