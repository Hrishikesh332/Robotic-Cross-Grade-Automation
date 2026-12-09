"""MES execution: the control recipe of order 24-117 and its electronic batch record (ISA-88).

MES copies the master recipe (site_data.json `masterRecipe`) into a control recipe for the order and
runs it phase by phase. Each phase records its values against the master-recipe limits, who performed
and who verified it, when, and the connection or custody event that proves it.

What is different here: robot legs and handovers are phases of the recipe (unit procedure UP2 and the
sample phases of UP5). Their evidence is the custody event that the robot, the airlock or the person
published, so review by exception covers logistics like any other step, and the clocks that cross
systems (out-of-storage time, sample to test) start and stop on those events, not on typed times.

The record watches the bus (a sink, like the history store) for the steps other systems carry out,
and the scenario calls it for the steps MES runs itself. It lives in memory; the pilot keeps it in the
MES database with a field-level audit trail.
"""
from __future__ import annotations

import datetime as _dt

from layers import clock
from sitedata import AS_OF, DATA as SITE, date_check

MR = SITE["masterRecipe"]
EQUIP = {e["id"]: e for e in SITE["equipment"]}
PHASES = {p["id"]: (u, o, p) for u in MR["unitProcedures"] for o in u["operations"] for p in o["phases"]}
PARAMS = {pid: {x["name"]: x for x in p["params"]} for pid, (_, _, p) in PHASES.items()}
CLOCKS = {c["id"]: c for c in MR["clocks"]}

LINE, SUP = "line-op-022", "prod-sup-031"
CMP1 = FILL = LINE                  # a small crew: the line operator also compounds and fills
CMP2 = SUP                          # and the supervisor is the second person who verifies
NEEDED = "14:00"                    # kit 2 at the line: start of P3.3.1 in the plan
LEAD_MIN = 55                       # planned lead time of kit 2 (process phases C to E)
FILL_HOURS = 8.1                    # fill duration the filler reports for 88,000 6R vials, about 181 a minute
CHECKS = [5.61, 5.59, 5.62, 5.60, 5.58, 5.61, 5.60, 5.59, 5.61, 5.60, 5.62, 5.59, 5.60, 5.61, 5.60, 5.59]
FILLED, REJECTED, IPC, RETURNED = 87412, 431, 3, 588     # 87,412 + 588 = 88,000 vials issued
GOOD = FILLED - REJECTED - IPC                            # 86,978


def within(p, v):
    """True or False against the parameter's numeric limits; None when there is nothing to compare."""
    if isinstance(v, (list, tuple)):
        oks = [within(p, x) for x in v]
        return None if None in oks else all(oks)
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return None
    lo, hi = p.get("min"), p.get("max")
    if lo is None and hi is None:
        return None
    return (lo is None or v >= lo) and (hi is None or v <= hi)


def _add_months(d, n):
    m = d.month - 1 + n
    y, m = d.year + m // 12, m % 12 + 1
    return d.replace(year=y, month=m, day=min(d.day, 28))


def plan_due(pl):
    """('ok' | 'warn' | 'block', text) for one maintenance plan on the demo date. Same rule as the web."""
    if pl.get("everyCount") is not None and pl.get("used") is not None:
        left = pl["everyCount"] - pl["used"]
        if left <= 0:
            return ("block" if pl["gate"] == "block" else "warn"), f"{pl['task']}, overdue"
        if pl["used"] / pl["everyCount"] >= 0.9:
            return "warn", f"{pl['task']}, {left:,} {pl['unit']} left"
        return "ok", ""
    if not pl.get("last") or pl.get("every") is None or pl["unit"] not in ("days", "months"):
        return "ok", ""
    last = _dt.date.fromisoformat(pl["last"])
    nxt = last + _dt.timedelta(days=pl["every"]) if pl["unit"] == "days" else _add_months(last, pl["every"])
    days = (nxt - AS_OF).days
    period = pl["every"] if pl["unit"] == "days" else pl["every"] * 30
    if days < 0:
        return ("block" if pl["gate"] == "block" else "warn"), f"{pl['task']}, overdue by {-days} d"
    if days <= min(14, period // 2):
        return "warn", f"{pl['task']}, due {'today' if days == 0 else f'in {days} d'} ({nxt.isoformat()})"
    return "ok", ""


class BatchRecord:
    def __init__(self, sc):
        self.sc = sc
        self.reset()

    # ------------------------------------------------------------ state
    def reset(self):
        self.ph = {}
        for pid, (_, _, p) in PHASES.items():
            self.ph[pid] = ({"s": "done", "seeded": True, "note": p.get("note")} if p.get("seeded") else {"s": "waiting"})
        self.state = "idle"             # ISA-88 procedure state: idle, running, held, complete
        self.created = None
        self.clocks = {k: {} for k in CLOCKS}
        self.exceptions = []
        self.gate = []
        self.filler = {"state": "IDLE", "filled": 0, "good": 0, "rejected": 0, "samples": 0,
                       "target": MR["theoreticalUnits"], "hours": 0.0}
        self.checks = []                # fill-weight checks: {"t", "mean", "min", "max", "h"}
        self.review = None
        self.disposition = None         # QA's signature on the batch disposition (M13): released or on hold
        self.certification = None       # the QP's certification (M15, EU GMP Annex 16), only after a release
        self.seen = {}                  # conn -> t of every message on the bus
        self.transit = None

    @property
    def t(self):
        return round(self.sc.t, 2)

    def begin(self):
        self.state, self.created = "running", self.t

    def start(self, pid, note=None):
        e = self.ph[pid]
        if e["s"] in ("done", "exception"):
            return
        e.update(s="running", t0=self.t)
        if note is not None:
            e["note"] = note

    def wait(self, pid, note):
        self.ph[pid].update(s="waiting", note=note)

    def record(self, pid, values=None, by=None, vb=None, note=None, status="done"):
        """Record a phase: values against the master-recipe limits, who did it, who verified it."""
        e = self.ph[pid]
        _, _, p = PHASES[pid]
        values = values or {}
        oks = {k: within(PARAMS[pid].get(k, {}), v) for k, v in values.items()}
        bad = [k for k, ok in oks.items() if ok is False]
        e.update(s="exception" if bad else status, t=self.t, v=values, ok=oks)
        e.setdefault("t0", self.t)
        if by:
            e["by"] = by
        if vb:
            e["vb"] = vb
        if note is not None:
            e["note"] = note
        for k in bad:
            lim = PARAMS[pid][k]
            self.exception(f"{p['title']}, {k} outside its limit", pid, "exception",
                           f"Recorded {values[k]} {lim.get('uom', '')}".strip() + f" against {_limit(lim)}.")
        for name, c in CLOCKS.items():
            if c.get("startPhase") == pid:
                self.clock_start(name)
            if c.get("stopPhase") == pid:
                self.clock_stop(name)

    def exception(self, title, pid, severity, text, ref=None, status="open"):
        """severity: deviation (needs QA), exception (out of limit), note (for information), open (result pending)."""
        eid = f"EX-{len(self.exceptions) + 1:02d}"
        self.exceptions.append({"id": eid, "phase": pid, "severity": severity, "title": title, "text": text,
                                "ref": ref, "status": status, "t": self.t})
        return eid

    def hold(self):
        if self.state == "running":
            self.state = "held"

    def clock_start(self, cid):
        self.clocks[cid].setdefault("start", self.t)

    def clock_stop(self, cid):
        c = self.clocks[cid]
        if "start" in c and "stop" not in c:
            c["stop"] = self.t

    def elapsed(self, cid):
        c = self.clocks[cid]
        if "start" not in c:
            return None
        return round(c.get("stop", self.t) - c["start"], 1)

    # ------------------------------------------------------------ steps MES runs
    def equipment_gate(self):
        """Read every resource of the order from asset management: qualification, calibration, maintenance."""
        _, _, p = PHASES["P1.2.1"]
        self.gate = []
        for rid in p["resources"]:
            eq = EQUIP[rid]
            notes, worst = [], "ok"
            for pl in eq["plans"]:
                res, text = plan_due(pl)
                if res != "ok":
                    notes.append(text)
                    worst = "block" if "block" in (res, worst) else "warn"
            self.gate.append({"id": rid, "name": eq["name"], "result": worst, "qualification": eq["qualification"],
                              "notes": notes})
        blocked = [g["id"] for g in self.gate if g["result"] == "block"]
        warned = [g for g in self.gate if g["result"] == "warn"]
        self.record("P1.2.1", {"Blocking plans": f"None overdue ({len(self.gate)} resources)" if not blocked else "Overdue on " + ", ".join(blocked),
                               "Qualification": f"{len(self.gate)} of {len(self.gate)} qualified"},
                    status="exception" if blocked else "done",
                    note=f"{len(warned)} warning{'s' if len(warned) != 1 else ''}, none blocking" if warned else None)
        for g in warned:
            for n in g["notes"]:
                task = next((pl["task"] for pl in EQUIP[g["id"]]["plans"] if n.startswith(pl["task"] + ",")), n)
                self.exception(f"{g['id']} · {task}", "P1.2.1", "note", n + ". Not blocking; planned in asset management.")
        for rid in blocked:
            self.exception(f"{rid} is not fit for use", "P1.2.1", "deviation", "A blocking plan is overdue. The step stops until QA releases the equipment.")
            self.hold()
        return not blocked

    def add_api(self):
        """Octreotide, container 1: the last 59.0 g of the older lot L2402-11 (FEFO)."""
        ost = self.elapsed("OST") or 0.0
        _, date, days = date_check("L2402-11")
        self.record("P3.3.1", {"Material and lot": "M-20817, L2402-11, HU-24117-02; match",
                               "Quantity": "0.059 kg (50.0 g octreotide), container emptied", "Out-of-storage time": round(ost / 3600, 3)},
                    by=CMP1, vb=CMP2, note="Started when kit 2 was staged at PSA-L2")
        self.exception("Octreotide lot L2402-11 near its retest date", "P3.3.1", "note",
                       f"Retest {date}, {days} days after this addition. Used within its retest period (FEFO).")

    def add_api_2(self):
        """Octreotide, container 2: 58.0 g of lot L2410-05."""
        self.record("P3.4.1", {"Material and lot": "M-20817, L2410-05, HU-24117-01; match",
                               "Quantity": "0.058 kg (50.0 g octreotide), container emptied"},
                    by=CMP1, vb=CMP2)

    def filler_start(self):
        self.filler["state"] = "EXECUTE"
        self.record("P5.1.1", {"Fill volume set point": "5.6 mL", "Machine state": "EXECUTE"})
        self.start("P5.2.1")
        self.start("P5.3.1")

    def fill_progress(self, share):
        f = self.filler
        f["filled"] = int(round(share * FILLED))
        f["rejected"] = int(round(share * REJECTED))
        f["hours"] = round(share * FILL_HOURS, 2)
        f["good"] = max(0, f["filled"] - f["rejected"] - f["samples"])

    def fill_check(self, i):
        mean = CHECKS[i % len(CHECKS)]
        self.checks.append({"t": self.t, "h": self.filler["hours"], "mean": mean,
                            "min": round(mean - 0.04, 2), "max": round(mean + 0.04, 2), "by": FILL})
        p = PARAMS["P5.2.1"]["Fill volume"]
        if not within(p, mean):
            self.exception("Fill-weight check outside its limit", "P5.2.1", "exception", f"Mean {mean} mL against {_limit(p)}.")

    def filler_complete(self):
        self.fill_progress(1.0)
        self.filler["state"] = "COMPLETE"
        means = [c["mean"] for c in self.checks]
        self.record("P5.2.1", {"Fill volume": [min(means), max(means)], "Frequency": f"{len(means)} checks of 10 vials"}, by=FILL)
        self.record("P5.3.1", {"Particles ≥ 0.5 µm": 412, "Particles ≥ 5 µm": 0, "Settle plate exposure": 3.9},
                    note="Highest values of the fill; continuous counter in the RABS")
        self.record("P5.5.1", {"Fill duration": FILL_HOURS, "Vials filled": f"{FILLED:,}"})

    def reconcile(self):
        y = round(100.0 * GOOD / MR["theoreticalUnits"], 1)
        self.record("P6.1.1", {"Yield": y,
                               "Vials accounted for": f"{FILLED + RETURNED:,} issued = {FILLED:,} filled + {RETURNED} returned; filled = {GOOD:,} good + {REJECTED} rejected + {IPC} IPC",
                               "Kit 2 consumed": "0.059 + 0.058 kg octreotide acetate, goods issue 261"})

    def ready_for_review(self):
        self.review = {"status": "ready", "t": self.t}

    def sign_review(self, user):
        rb = self.rbe()
        self.record("P6.2.1", {"Exceptions": f"{rb['counts']['attention']} to assess, {rb['counts']['notes']} notes, all reviewed",
                               "Signatures": f"{rb['signatures']} of {rb['signatures']} present"}, by=user)
        for e in self.exceptions:
            if e["status"] == "open" and e["severity"] in ("exception", "note"):
                e["status"] = "reviewed"
        self.review = {"status": "signed", "t": self.t, "by": user, "meaning": "Batch record reviewed by exception"}

    def complete(self):
        self.record("P6.2.2", {"Status": "Ready for QA disposition and QP certification"})
        self.state = "complete"

    # ------------------------------------------------------------ steps other systems carry out (bus sink)
    def on_bus(self, item):
        if item["type"] != "msg":
            return
        c, t, pl = item["conn"], item["t"], item.get("payload") or {}
        self.seen[c] = t
        if c == "C03":
            self.record("P2.2.1", {"Needed at the line": NEEDED, "Planned lead time": LEAD_MIN,
                                   "Call-off": f"At {clock(t)}, {LEAD_MIN} min before it is needed"})
        elif c == "C10":
            self.clock_start("OST")
        elif c == "C13":
            self.record("P2.2.2", {"Seal": "T-77104 applied", "Lots scanned": "2 of 2"}, by=pl.get("user"))
            self.ph["P2.2.3"]["s"] = "running"
        elif c == "C22":
            rec = pl.get("site:cycleRecord") or {}
            rep = bool(rec.get("repeated"))
            self.record("P2.2.3", {"Recipe": f"{rec.get('recipe', 'MAL2-MAT-01')} v{rec.get('version', '3')}, {rec.get('result', 'PASS')}",
                                   "Cycle": "Repeated after a spray fault" if rep else "One cycle, not interrupted"},
                        by="MAL-2", status="exception" if rep else "done")
            if rep:
                self.exception("Airlock cycle repeated after a spray fault", "P2.2.3", "deviation",
                               "MAL-2 stopped in SPRAY; the flow controller reset it and the whole cycle ran again. "
                               "Every value of the repeated cycle is within the recipe. Deviation draft sent to QMS.", ref="B6",
                               status="linked")
            self.ph["P2.2.4"]["s"] = "running"
        elif c == "C30":
            ok = (pl.get("meaning") or "").startswith("Accepted")
            mins = _minutes_before(NEEDED, clock(t))
            if ok:
                self.record("P2.2.4", {"Seal": "T-77104 intact", "Identity": "Lots match the request",
                                       "Arrival": f"{clock(t)}, {mins} min before it is needed"}, by=pl.get("user"))
            else:
                self.record("P2.2.4", {"Seal": pl.get("reason") or "Rejected", "Identity": "Not accepted",
                                       "Arrival": f"{clock(t)}"}, by=pl.get("user"), status="exception")
                self.exception(f"Kit 2 rejected at 1c, {pl.get('reason') or 'rejected'}", "P2.2.4", "deviation",
                               "The cart goes back to the warehouse; the stock stays in transfer until it is posted back. "
                               "QA opens a deviation.", ref="C30")
                self.wait("P3.3.1", "Kit 2 was rejected at 1c; waiting for a new kit")
                self.hold()
        elif c == "C34":
            self.record("P2.2.5", {"Posting": "315 into 1100, order partially confirmed"})
        elif c == "A7":
            nb = (pl.get("ProductionPerformance") or {}).get("NewNeededBy", "")
            pid = next((k for k in ("P2.2.2", "P2.2.3", "P2.2.4") if self.ph[k]["s"] != "done"), "P2.2.4")
            self.ph[pid].update(s="held", note="Lot L2402-11 on QA hold, kit diverted to quarantine Q1", t=t)
            self.exception("Lot L2402-11 on QA hold; kit 2 diverted to Q1", pid, "deviation",
                           "ERP restricted the API lot while it was in transit. The MoMa took the cart to quarantine and "
                           "MES moved the need for kit 2" + (f" to {nb[11:16]}" if len(nb) >= 16 else "") + ".",
                           ref="A7", status="linked")
            self.wait("P3.3.1", "Waiting for a released API lot; kit 2 is in quarantine")
            self.hold()
        elif c == "D6":
            nb = (pl.get("ProductionPerformance") or {}).get("NewNeededBy", "")
            why = (pl.get("ProductionPerformance") or {}).get("Reason", "Kit blocked at 1a")
            self.ph["P2.2.2"].update(s="held", note="1a blocked by the dispatch gate, kit in quarantine Q1", t=t)
            self.exception("Kit 2 blocked at 1a; cart in quarantine Q1", "P2.2.2", "deviation",
                           f"{why}. WMS refused the 1a signature, so nothing left the warehouse. The MoMa took the cart to "
                           "quarantine and MES moved the need for kit 2" + (f" to {nb[11:16]}" if len(nb) >= 16 else "") + ".",
                           ref="D6", status="linked")
            self.wait("P3.3.1", "Waiting for a replacement kit 2; the blocked container is in quarantine")
            self.hold()
        elif c == "S01":
            self.clock_start("SAMPLE")
            self.filler["samples"] = IPC
            self.record("P5.4.1", {"Sample": "3 vials, S-24117-012"}, by=LINE)
        elif c == "S04":
            self.record("P5.4.2", {"Seal": "T-77120 locked"}, by=pl.get("user"))
            self.ph["P5.4.3"]["s"] = "running"
        elif c == "S09":
            rep = (pl.get("sensorElementList") or [{}])[0].get("sensorReport") or []
            temp = next((r for r in rep if r.get("type") == "Temperature"), None)
            self.transit = [temp["minValue"], temp["maxValue"]] if temp else [20.8, 21.6]
        elif c == "S11":
            since = round((t - self.seen.get("S01", t)) / 60.0, 1)
            self.record("P5.4.3", {"Time since sampling": since, "Transit temperature": self.transit or [20.8, 21.6]},
                        by=pl.get("user"))
        elif c == "S14":
            self.clock_stop("SAMPLE")
        elif c == "S19":
            r = pl.get("QualityTestResult") or {}
            self.record("P5.4.4", {"Assay": r.get("Value")}, by=r.get("ApprovedBy"))
        elif c == "M10":
            r = pl.get("QualityTestResult") or {}
            self.record("P3.5.4", {"Bioburden before filtration": r.get("Value")},
                        note=f"Result from LIMS, approved by {r.get('ApprovedBy')} (3 to 5 days after sampling in the plant)")
        elif c in ("M13", "M15"):
            # the release section of the record: who signed, when, with what meaning (QA, then the QP)
            sig = {"by": pl.get("user"), "t": t, "meaning": pl.get("meaning"), "signature": pl.get("signature")}
            if c == "M13":
                self.disposition = {"status": pl.get("decision"), **sig, "reasons": list(pl.get("reasons") or []),
                                    "rules": pl.get("rules"), "deviations": pl.get("deviations")}
            else:
                self.certification = {"status": "certified", **sig, "register": pl.get("register")}

    # ------------------------------------------------------------ review by exception
    def rbe(self):
        """Run the review rules over the record. Humans see only what needs them."""
        done = [pid for pid, e in self.ph.items() if e["s"] in ("done", "exception", "open")]
        values = sum(len(e.get("v") or {}) for e in self.ph.values())
        checked = sum(1 for e in self.ph.values() for ok in (e.get("ok") or {}).values() if ok is not None)
        out_of_limit = [(pid, k) for pid, e in self.ph.items() for k, ok in (e.get("ok") or {}).items() if ok is False]
        two = [pid for pid, (_, _, p) in PHASES.items() if p["sign"] == "perform-verify" and self.ph[pid]["s"] in ("done", "exception")
               and not self.ph[pid].get("seeded")]
        two_bad = [pid for pid in two if not self.ph[pid].get("by") or not self.ph[pid].get("vb") or self.ph[pid]["by"] == self.ph[pid]["vb"]]
        signed = [pid for pid, e in self.ph.items() if e.get("by")] + [pid for pid, e in self.ph.items() if e.get("vb")]
        hand = [pid for pid, (_, _, p) in PHASES.items() if p["type"] == "handover" and not p.get("seeded")]
        hand_done = [pid for pid in hand if self.ph[pid]["s"] == "done" and all(c in self.seen for c in PHASES[pid][2].get("conns", []))]
        hand_bad = [pid for pid in hand if self.ph[pid]["s"] in ("exception", "held")]
        clocks_bad = [cid for cid, c in CLOCKS.items() if self.elapsed(cid) is not None
                      and self.elapsed(cid) > c["max"] * (3600 if c["uom"] == "h" else 60)]
        clocks_open = [cid for cid in CLOCKS if "stop" not in self.clocks[cid]]
        warn = [g["id"] for g in self.gate if g["result"] == "warn"]
        block = [g["id"] for g in self.gate if g["result"] == "block"]
        devs = [e for e in self.exceptions if e["severity"] in ("deviation", "exception")]
        unlinked = [e for e in devs if not e.get("ref") and e["status"] == "open"]
        opens = [pid for pid, e in self.ph.items() if e["s"] == "open"]

        def rule(rid, status, text):
            return {"id": rid, "status": status, "text": text}

        rules = [
            rule("RB1", "attention" if out_of_limit else "pass",
                 f"{checked} values checked against their limits" + (f", {len(out_of_limit)} outside" if out_of_limit else ", all within")),
            rule("RB2", "attention" if two_bad else "pass",
                 f"{len(two) - len(two_bad)} of {len(two)} two-person steps signed by two different people"),
            rule("RB3", "attention" if hand_bad else ("pass" if len(hand_done) == len(hand) else "running"),
                 f"{len(hand_done)} of {len(hand)} handovers complete with event, signer and seal" + (f"; {len(hand_bad)} with an exception" if hand_bad else "")),
            rule("RB4", "attention" if clocks_bad else ("pass" if not clocks_open else "running"),
                 f"{len(CLOCKS) - len(clocks_open)} of {len(CLOCKS)} clocks stopped" + (", over the limit " + ", ".join(clocks_bad) if clocks_bad else ", all within")),
            rule("RB5", "attention" if block else "pass",
                 f"{len(self.gate)} resources at the gate" + (f", {len(block)} blocked" if block else "") + (f", {len(warn)} with a warning" if warn else "")),
            rule("RB6", "attention" if unlinked else "pass",
                 f"{len(devs)} exception{'s' if len(devs) != 1 else ''}" + (f", {len(unlinked)} without a deviation" if unlinked else ", each linked or assessed" if devs else "")),
            rule("RB7", "open" if opens else "pass",
                 f"{len(opens)} result{'s' if len(opens) != 1 else ''} pending in another system" if opens else "No result pending"),
        ]
        return {"rules": rules, "values": values, "checked": checked, "signatures": len(signed),
                "phases": {"done": len(done), "total": len(PHASES)},
                "counts": {"attention": len(devs), "notes": sum(1 for e in self.exceptions if e["severity"] == "note"),
                           "open": len(opens)}}

    def review_checks(self):
        rb = self.rbe()
        att = [e for e in self.exceptions if e["severity"] in ("deviation", "exception")]
        return [
            {"label": "Phases complete", "value": f"{rb['phases']['done']} of {rb['phases']['total']}"},
            {"label": "Values checked by MES", "value": f"{rb['checked']}, " + ("all within limits" if not any(r['id'] == 'RB1' and r['status'] == 'attention' for r in rb['rules']) else "some outside")},
            {"label": "Handovers", "value": next(r["text"] for r in rb["rules"] if r["id"] == "RB3")},
            {"label": "Exceptions to assess", "value": (", ".join(f"{e['id']} {e['title']}" for e in att) or "none")},
            {"label": "Notes", "value": f"{rb['counts']['notes']} (gate warnings, lot near retest)"},
            {"label": "Open for QA", "value": "Bioburden S-24117-010 pending in LIMS" if rb["counts"]["open"] else "none"},
            {"label": "Yield", "value": f"{self.ph['P6.1.1'].get('v', {}).get('Yield', '–')} % of theoretical"},
        ]

    # ------------------------------------------------------------ protocol state
    def snapshot(self):
        return {"order": "24-117", "recipe": f"{MR['id']} v{MR['version']}", "state": self.state, "created": self.created,
                "phases": self.ph, "clocks": {k: {**v, "elapsed": self.elapsed(k)} for k, v in self.clocks.items()},
                "exceptions": self.exceptions, "gate": self.gate, "filler": self.filler, "checks": self.checks,
                "review": self.review, "rbe": self.rbe(), "disposition": self.disposition, "certification": self.certification}


def _limit(p):
    u = f" {p['uom']}" if p.get("uom") else ""
    if "min" in p and "max" in p:
        return f"{p['min']}–{p['max']}{u}"
    if "max" in p:
        return f"≤ {p['max']}{u}"
    if "min" in p:
        return f"≥ {p['min']}{u}"
    return p.get("text") or str(p.get("target", ""))


def _minutes_before(needed, at):
    h1, m1 = map(int, needed.split(":"))
    h2, m2 = map(int, at.split(":"))
    return (h1 * 60 + m1) - (h2 * 60 + m2)
