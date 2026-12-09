"""QMS (level 4): deviations, QA batch disposition and QP certification (EU GMP Annex 16).

QMS receives the deviation drafts the orchestrator publishes (B6, D5) and keeps them as open deviations
until QA closes them. After MES hands over the reviewed batch record (M11), QA signs the disposition (M13).
Release needs every review rule to pass and no deviation open on the order: otherwise the disposition
is "on hold" and the batch stays restricted in ERP. A released batch then goes to the Qualified Person,
who certifies it and enters it in the QP register (M15). The usage decision and the batch status go to
ERP from here (M16), not from LIMS, and the status is published on the backbone (M17).
"""
from __future__ import annotations

from . import GS1, Layer
from .erp import INSP_LOT, ORDER

PRODUCT = "OCT-200-6R"
PRODUCT_CLASS = f"urn:epc:class:lgtin:{GS1}.060200.{ORDER}"
QA_POINT = "urn:epc:id:sgln:%s.00001.QA" % GS1
REGISTER = "QPR-2026-0117"     # the entry in the QP register (Annex 16, 1.7.21)


class QMS(Layer):
    name = "QMS"

    def __init__(self, bus, ctx):
        super().__init__(bus, ctx)
        self.reset()
        bus.sinks.append(self.on_bus)

    def reset(self):
        self.deviations = []    # {"id", "source", "title", "area", "order", "impact", "status", "t"}
        self.disposition = None  # what QA signed: {"decision", "by", "t", "reasons"}
        self.certification = None

    def snapshot(self):
        return {"deviations": [dict(d) for d in self.deviations], "disposition": self.disposition,
                "certification": self.certification}

    # ------------------------------------------------------------ incoming
    def on_bus(self, item):
        if item["type"] != "msg" or item["to"] != "QMS":
            return
        pl = item.get("payload") or {}
        draft = pl.get("deviationDraft")
        if draft:
            self.deviations.append({"id": f"DEV-2026-{412 + len(self.deviations):04d}", "source": item["conn"],
                                    "title": draft.get("title"), "area": draft.get("area"), "order": draft.get("order"),
                                    "impact": draft.get("impact"), "status": "open", "t": item["t"]})
        elif item["conn"] == "M13":
            self.disposition = {"decision": pl.get("decision"), "by": pl.get("user"), "t": item["t"],
                                "reasons": list(pl.get("reasons") or [])}
        elif item["conn"] == "M15":
            self.certification = {"status": "certified", "by": pl.get("user"), "t": item["t"], "register": pl.get("register")}

    # ------------------------------------------------------------ the release gate
    def gate(self, ebr):
        """Can QA release batch 24-117 to the QP? Every review rule must pass and no deviation may be open.
        Returns {"release": bool, "reasons": [...], "rules": [...], "deviations": [...]}."""
        rb = ebr.rbe()
        reasons = [f"{r['id']} {r['status']}, {r['text']}" for r in rb["rules"] if r["status"] != "pass"]
        devs = [d for d in self.deviations if d["status"] == "open" and d.get("order") in (ORDER, None)]
        reasons += [f"{d['id']} open, {d['title']}" for d in devs]
        sources = {d["source"] for d in self.deviations}
        # a deviation the batch record raised that never reached QMS counts as open too
        for e in ebr.exceptions:
            if e["severity"] == "deviation" and e.get("ref") not in sources and e["status"] != "closed":
                reasons.append(f"{e['id']} {e['title']}, no deviation closed")
        return {"release": not reasons, "reasons": reasons,
                "rules": [{"id": r["id"], "status": r["status"]} for r in rb["rules"]],
                "deviations": [{"id": d["id"], "title": d["title"], "status": d["status"], "source": d["source"]} for d in devs]}

    def disposition_checks(self, ebr):
        """What QA sees on the disposition card (checkpoint QA)."""
        g, rb = self.gate(ebr), ebr.rbe()
        ok = sum(r["status"] == "pass" for r in rb["rules"])
        bad = [f"{r['id']} {r['status']}" for r in rb["rules"] if r["status"] != "pass"]
        assay = (ebr.ph.get("P5.4.4", {}).get("v") or {}).get("Assay")
        bb = (ebr.ph.get("P3.5.4", {}).get("v") or {}).get("Bioburden before filtration")
        y = (ebr.ph.get("P6.1.1", {}).get("v") or {}).get("Yield")
        devs = [d for d in self.deviations if d["status"] == "open"]
        return [
            {"label": "Batch record", "value": f"Reviewed by exception by {(ebr.review or {}).get('by', '–')}"},
            {"label": "Review rules", "value": f"{ok} of {len(rb['rules'])} pass" + (f", {', '.join(bad)}" if bad else "")},
            {"label": "Deviations", "value": ", ".join(f"{d['id']} open ({d['title']})" for d in devs) or "None open"},
            {"label": "In-process assay", "value": f"{assay} % (98.0–102.0 %), approved in LIMS" if assay is not None else "pending"},
            {"label": "Bioburden S-24117-010", "value": f"{bb} CFU/100 mL (≤ 10)" if isinstance(bb, (int, float)) else "pending"},
            {"label": "Yield", "value": f"{y} % of theoretical, {ebr.filler['good']:,} vials"},
            {"label": "Disposition", "value": "Release to QP certification" if g["release"] else "On hold: " + "; ".join(g["reasons"])},
        ]

    def certification_checks(self, ebr):
        """What the QP sees on the certification card (checkpoint QP)."""
        d = self.disposition or {}
        return [
            {"label": "QA disposition", "value": f"Released for certification by {d.get('by', '–')}"},
            {"label": "Made as approved", "value": "Master recipe MR-OCT200-500 v3.0, the registered process"},
            {"label": "Batch record and results", "value": "Every review rule passes; assay and bioburden within specification"},
            {"label": "Deviations", "value": "None open on 24-117"},
            {"label": "Starting materials", "value": "Octreotide lots L2410-05 and L2402-11, released at incoming inspection"},
            {"label": "QP register", "value": f"Entry {REGISTER} for batch 24-117"},
        ]

    # ------------------------------------------------------------ outgoing
    def m12_await(self, gate):
        self.send("M12", {"checkpoint": "QA", "role": "QA officer", "batch": ORDER, "material": PRODUCT,
                          "releasePossible": gate["release"], "blockedBy": gate["reasons"]}, "site/custody/QA")

    def m14_await(self):
        d = self.disposition or {}
        self.send("M14", {"checkpoint": "QP", "role": "Qualified Person", "batch": ORDER, "material": PRODUCT,
                          "disposition": {"decision": d.get("decision"), "by": d.get("by")}, "register": REGISTER},
                  "site/custody/QP")

    def m16_decision(self, erp):
        d, c = self.disposition or {}, self.certification
        released = d.get("decision") == "released" and c is not None
        self.send("M16", erp.disposition_payload(released, d.get("by"), c and c.get("by"), d.get("reasons")),
                  f"site/qms/erp/batch/{ORDER}",
                  summary=(f"Usage decision A on {INSP_LOT}; batch {ORDER} unrestricted, certified by {c['by']}" if released
                           else f"Usage decision A on {INSP_LOT}; batch {ORDER} stays restricted, on hold"))

    def m17_status(self, backbone):
        d, c = self.disposition or {}, self.certification
        released = d.get("decision") == "released" and c is not None
        ebr = getattr(self.ctx, "ebr", None)
        qty = ebr.filler["good"] if ebr else None
        ev = backbone.object_event(
            "inspecting" if released else "holding", "sellable_not_accessible" if released else "unavailable", QA_POINT,
            lots=[], extra={"quantityList": [{"epcClass": PRODUCT_CLASS, "quantity": qty, "uom": "EA"}],
                            "site:batchStatus": "unrestricted" if released else "restricted",
                            "site:disposition": "released" if released else "on hold",
                            "site:signedBy": c["by"] if released else d.get("by"),
                            "site:source": "QMS batch disposition" + (", QP certification" if released else "")})
        self.send("M17", ev, "site/backbone/epcis/events",
                  summary=f"Batch {ORDER} {'released' if released else 'on hold'}, published for the batch timeline")
        self.bus.custody("QP" if released else "QA", ev)
