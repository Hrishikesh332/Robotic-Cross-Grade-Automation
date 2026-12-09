"""When a transport order will arrive, and by when it must be released.

Two estimates, kept apart because they run on different clocks:

    plan       real-world minutes per leg, stage by stage, from site_data.json `transportPlan` (the
               latency budget). With the order's needed-by time it gives the release-by time:
               needed_by - p90 of this leg and of the legs after it - buffer.
    recorded   the transit times (RELEASED to DELIVERED) of the same leg in earlier runs, on the clock
               the runs use. At release the order gets eta = release time + p90 of those runs.

In the plant both share the wall clock, so the plan stands in until a leg has history. The simulation
compresses the airlock to seconds, so there the plan is never used as a live ETA (plan_in_clock=False):
an order without recorded runs of its leg has no live ETA rather than a wrong one.

Allocating tasks against deadlines rather than in arrival order is what Nunes, McIntire and Gini (2017)
and Tappia et al. (2024, part feeding with AMRs) ask for; the transport contract carries the window.
"""
from __future__ import annotations

import datetime as _dt

from sitedata import DATA

PLAN = DATA.get("transportPlan", {})
BUFFER_MIN = float(PLAN.get("bufferMin", 0))
LEGS = {(l["from"], l["to"]): l for l in PLAN.get("legs", [])}
HISTORY_LIMIT = 50          # the most recent recorded transits of a leg that count


def quantile(xs, q):
    """Linear-interpolated quantile (q in 0..1) of a non-empty list."""
    s = sorted(xs)
    if len(s) == 1:
        return s[0]
    k = (len(s) - 1) * q
    lo = int(k)
    hi = min(lo + 1, len(s) - 1)
    return s[lo] + (s[hi] - s[lo]) * (k - lo)


def leg_plan(from_loc, to_loc):
    """Plan minutes of one leg: {p50, p90, stages}, or None when the site has no plan for it."""
    leg = LEGS.get((from_loc, to_loc))
    if not leg:
        return None
    return {"p50": round(sum(s["p50"] for s in leg["stages"]), 2), "p90": round(sum(s["p90"] for s in leg["stages"]), 2),
            "name": leg["name"], "stages": leg["stages"]}


def minus_minutes(iso, minutes):
    return (_dt.datetime.fromisoformat(iso) - _dt.timedelta(minutes=minutes)).isoformat(timespec="seconds")


class Eta:
    def __init__(self, plan_in_clock=True, stamp=None):
        self.plan_in_clock = plan_in_clock      # False in the simulation: its clock is compressed
        self.stamp = stamp                      # run time (s) -> ISO time; None leaves the ISO out
        self.history = None                     # (from_loc, to_loc) -> recorded transit seconds; set by the store

    def recorded(self, from_loc, to_loc):
        xs = list(self.history(from_loc, to_loc)) if self.history else []
        if not xs:
            return None
        return {"n": len(xs), "p50": round(quantile(xs, 0.5), 2), "p90": round(quantile(xs, 0.9), 2)}

    def planned(self, order, chain):
        """Plan fields for a new order. chain: the orders after it, in order (their legs count towards release-by)."""
        own = leg_plan(order.from_loc, order.to_loc)
        if own is None:
            return {}
        out = {"plan_p50_min": own["p50"], "plan_p90_min": own["p90"]}
        after = [leg_plan(o["from_loc"], o["to_loc"]) for o in chain]
        if order.needed_by and all(after):
            out["dispatch_by"] = minus_minutes(order.needed_by, own["p90"] + sum(a["p90"] for a in after) + BUFFER_MIN)
        return out

    def _duration(self, from_loc, to_loc):
        """(p90 seconds, basis, n) of a leg: recorded runs first, then the plan where the clock allows."""
        rec = self.recorded(from_loc, to_loc)
        if rec:
            return rec["p90"], "recorded", rec["n"]
        plan = leg_plan(from_loc, to_loc)
        if self.plan_in_clock and plan:
            return plan["p90"] * 60, "plan", 0
        return None

    def at_release(self, order, now, chain=()):
        """Live ETA for an order released now, and for the end of its chain (the unit's final destination)."""
        own = self._duration(order.from_loc, order.to_loc)
        if own is None:
            return {"eta_t": None, "eta": None, "eta_basis": "no history", "eta_n": 0}
        t = round(now + own[0], 2)
        out = {"eta_t": t, "eta": self._iso(t), "eta_basis": own[1], "eta_n": own[2]}
        after = [self._duration(c["from_loc"], c["to_loc"]) for c in chain]
        if chain and all(after):
            ft = round(t + sum(a[0] for a in after), 2)
            out.update(final_eta_t=ft, final_eta=self._iso(ft))
        return out

    def _iso(self, t):
        return self.stamp(t) if self.stamp else None


__all__ = ["Eta", "LEGS", "BUFFER_MIN", "leg_plan", "quantile"]
