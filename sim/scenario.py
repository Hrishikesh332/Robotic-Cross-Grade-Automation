"""The use case, run through all layers: warehouse to cleanroom manufacturing and back (PROTOCOL.md v3).

A small cooperative scheduler runs generator processes against simulated time. A process yields
a number (wait that many sim seconds) or a callable (wait until it returns True). Commands from the
UI set flags the processes wait on. Every layer message goes through the Bus with its connection id.
"""
from __future__ import annotations

import math

import mujoco
import numpy as np

import scene
import warehouse
from control import latch_off, latch_on
from sitedata import DATA as SITE, RECIPE, ZONES, condition_text, date_check, limit_text, param, recipe_param
from ebr import CMP1, FILL, LINE, SUP, BatchRecord
from access import Access
from layers import Bus, iso
from layers.backbone import Backbone
from layers.building import Building
from layers.erp import ERP
from layers.fleet import Fleet
from layers.lab import Lab
from layers.lims import LIMS
from layers.mes import MES
from layers.orchestrator import Orchestrator
from layers.people import People
from layers.qms import QMS, REGISTER
from layers.robots import Robots
from layers.wcs import WCS
from layers.mes import TRANSPORT as MES_TRANSPORT
from layers.wms import KIT_TASKS, TRANSPORT as WMS_TRANSPORT, WMS
from wh import Warehouse
from wh.eta import Eta
from world import World

MOMA, STERI, KARDEX, HPLC, LD = "YUMI-MOMA-1", "STERIMOVE-1", "KARDEX-1", "HPLC-1", "LD90-1"
CAMERAS = ["focus", "overview", "warehouse", "inventory", "kardex", "moma", "ld90", "airlock", "sterimove", "line", "lab"]
ROBOTS = [
    {"id": MOMA, "model": "ABB YuMi IRB 14000 on mobile base", "vendor": "ABB"},
    {"id": LD, "model": "Omron LD-90 with roller top (warehouse AMR)", "vendor": "Omron"},
    {"id": STERI, "model": "Stäubli Sterimove cleanroom AMR", "vendor": "Stäubli"},
    {"id": KARDEX, "model": "Kardex Remstar vertical lift module", "vendor": "Kardex"},
    {"id": HPLC, "model": "HPLC system (at-line QC lab)", "vendor": "Lab instrument"},
    {"id": "FILLER-L2", "model": "Line 2 aseptic vial filler in RABS (PackML)", "vendor": "Line 2"},
]
DEFAULT_USERS = {"1a": "wh-op-017", "1c": "line-op-022", "2a": "line-op-022", "2b": "qc-coord-004", "3": "qc-rev-011",
                 "Q1": "wh-op-017", "BR": SUP, "QA": "qa-off-007", "QP": "qp-001"}
FILL_S = 40.0        # sim seconds for the whole fill; the filler reports 8.1 h
FILL_CHECKS = 16     # one fill-weight check per 30 min of fill time
_, _RT_DATE, _RT_DAYS = date_check("L2402-11")
AWAIT = {
    "1a": ("Warehouse operator", "Release cart to transport",
           [("Cart CART-W-07, seal T-77104", "scanned"), ("Lots scanned", "2 of 2"),
            ("Handling units", "HU-24117-01, HU-24117-02 (KC-40)"),
            ("Gross mass per item", "0.133 / 0.134 kg (YuMi limit 0.45 kg)"),
            ("Lot status L2410-05 / L2402-11", "RELEASED / RELEASED"),
            ("Retest L2402-11", f"{_RT_DATE}, {_RT_DAYS} days left after planned goods issue"),
            ("Kardex zone WH-AMB", f"20.4 °C, 41 % RH (limit {condition_text('SC-CRT')})"),
            ("Destination", "Line 2 via MAL-2")]),
    "1c": ("Line operator", "Accept delivery at Line 2",
           [("Seal T-77104", "intact"), ("Identity M-20817, lots L2410-05 and L2402-11", "matched"),
            ("Airlock cycle record 1b", f"{RECIPE['id']} v{RECIPE['version']} complete, all values in range"),
            ("Out-of-storage time", f"0 h 41 min (limit {limit_text(param('E2', 'Out-of-storage time'))})"),
            ("Order", "24-117, kit 2 of 3")]),
    "2a": ("Line operator", "Release sample to transport",
           [("Sample S-24117-012", "labelled, 3 vials"), ("Box seal T-77120", "locked"), ("Test plan", "IPC-07"),
            ("Temperature logger", f"running, interval {limit_text(param('G2', 'Logger interval'))}"),
            ("Priority", "P1 to QC-AL")]),
    "2b": ("QC sample coordinator", "Accept sample at QC-AL",
           [("Seal T-77120", "intact"),
            ("Transit temperature", f"20.8–21.6 °C (limit {limit_text(param('G3', 'Transit temperature'))})"),
            ("Sample ID matches LIMS", "yes"),
            ("Time since sampling", f"under 10 min (limit {limit_text(param('G3', 'Time since sampling'))})")]),
    "3": ("QC reviewer", "Review and approve result",
          [("Assay (ASSAY-12)", f"99.1 % (spec {limit_text(param('H3', 'Assay'))})"),
           ("System suitability", "RSD 0.6 %, symmetry 1.1, plates 8,400; passed"), ("Audit trail", "reviewed"),
           ("Instrument HPLC-1", "qualified, PQ valid to 2027-04-08")]),
    "Q1": ("Warehouse operator", "Accept cart into quarantine Q1",
           [("Cart CART-W-07", "at Q1"), ("Lot L2402-11", "QA HOLD"), ("Seal T-77104", "intact")]),
    # checks come from the batch record when MES asks (BatchRecord.review_checks)
    "BR": ("Production supervisor", "Review the batch record by exception", []),
    # checks come from QMS when it asks (QMS.disposition_checks, QMS.certification_checks)
    "QA": ("QA officer", "Sign the batch disposition", []),
    "QP": ("Qualified Person", "Certify the batch for release", []),
}


def airlock_record(repeated):
    """1b cycle record: the validated recipe and the value measured for each parameter."""
    m = RECIPE["measured"]
    return {"airlock": "MAL-2", "recipe": RECIPE["id"], "version": RECIPE["version"],
            "agent": RECIPE["agent"], "wipe": RECIPE["wipe"], "repeated": repeated, "result": "PASS",
            "steps": [
                {"step": "PRECHECK", "dpVsWarehousePa": m["dpOuter"], "limit": limit_text(recipe_param("PRECHECK", "Pressure MAL-2 vs warehouse")), "result": "PASS"},
                {"step": "SPRAY", "pressureBar": m["sprayBar"], "limit": limit_text(recipe_param("SPRAY", "Spray pressure")), "result": "PASS"},
                {"step": "CONTACT", "minutes": m["contactMin"], "limit": limit_text(recipe_param("CONTACT", "Contact time")), "result": "PASS"},
                {"step": "WIPE", "result": "PASS"},
                {"step": "UNPACK", "outerLayer": "removed to CNC waste", "result": "PASS"},
                {"step": "PURGE", "minutes": m["purgeMin"], "particles05PerM3": m["particles05"], "particles5PerM3": m["particles5"],
                 "limit": limit_text(recipe_param("PURGE", "Particles ≥ 0.5 µm")), "dpGradeDvsMal2Pa": m["dpInner"], "result": "PASS"},
                {"step": "TRANSFER", "cart": "CART-D-03", "result": "PASS"}],
            "room": {"tempC": m["tempC"], "rh": m["rh"], "zone": ZONES["MAL-2"]["grade"]},
            "simTime": RECIPE["simNote"]}


TRAY_OUT = scene.TRAY_IN_Y - scene.TRAY_OUT_Y
SITE_UOM = {m["id"]: m["uom"] for m in SITE["materials"]}
# the two kit containers on Kardex tray 14: body, handling unit, lot and the gross weight EWM expects (C04)
ITEMS = (("item_a", "HU-24117-01", "L2410-05", 0.133), ("item_b", "HU-24117-02", "L2402-11", 0.134))
KIT_UNITS = ("HU-24117-01", "HU-24117-02")     # the KC-40 handling units of kit 2 (sim/wh)
WEIGHT_TOL = 0.10      # payload check: measured gross weight within 10 % of the EWM gross weight
SHORT_KG = 0.030       # exception D: HU-24117-02 was dispensed 30 g short, so the wrist sensor weighs it light


class Proc:
    def __init__(self, gen, name):
        self.gen, self.name = gen, name
        self.wake = 0.0
        self.cond = None


class Scenario:
    def __init__(self):
        self.world = World()
        self.seq_base = 0
        self.bus = Bus(lambda: self.t)
        self.backbone = Backbone(self)
        self.erp = ERP(self.bus, self)
        self.mes, self.wms, self.lims = MES(self.bus, self), WMS(self.bus, self), LIMS(self.bus, self)
        self.orch = Orchestrator(self.bus, self)
        self.wcs, self.fleet = WCS(self.bus, self), Fleet(self.bus, self)
        self.building, self.lab = Building(self.bus, self), Lab(self.bus, self)
        self.robots, self.people = Robots(self.bus, self, self.fleet), People(self.bus, self)
        self.speed, self.auto, self.camera = 1, False, "focus"
        # the warehouse in depth: stock ledger, units, tasks, transport orders and rule gates (sim/wh)
        # live ETAs come from recorded runs only: the sim clock compresses the airlock, so the plan minutes don't apply
        self.wh = Warehouse(lambda: self.t, contracts={**WMS_TRANSPORT, **MES_TRANSPORT}, eta=Eta(plan_in_clock=False, stamp=iso))
        # MES control recipe and electronic batch record (ebr.py); it reads every bus message
        self.ebr = BatchRecord(self)
        self.bus.sinks.append(self.ebr.on_bus)
        # QMS: deviations from the orchestrator, QA disposition and QP certification (layers/qms.py); a bus sink too
        self.qms = QMS(self.bus, self)
        self.store = None       # optional history store (store.py); it only observes
        self.access = Access.from_site()    # who may sign what; the store swaps in its database tables (access.py)
        self.refusal = None     # the last signature refused by the access check
        m = self.world.m
        self._item_mass0 = {it: (float(m.body(it).mass[0]), m.body(it).inertia.copy()) for it, *_ in ITEMS}
        self.reset(initial=True)

    # ------------------------------------------------------------ lifecycle
    def reset(self, initial=False):
        if self.store:
            self.store.on_reset()
        if not initial:
            self.world.reset()
        self.bus.fired = []
        self.bus.outbox = []
        self.backbone.record = []
        self.erp.reset()
        self.wh.reset()
        self.ebr.reset()
        self.qms.reset()
        self.fleet.header = {k: 0 for k in self.fleet.header}
        self.t_start = None
        self.procs = []
        self.main = None
        self.phase, self.outcome = "idle", None
        self.checkpoints = {k: "pending" for k in ("1a", "1b", "1c", "2a", "2b", "3")}
        self.awaiting = []
        self.await_since = None
        self.decision = {}
        self.exceptions = []
        self.blocked = None     # exception D: the dispatch gate's failures that block 1a
        for it, (kg, inertia) in self._item_mass0.items():
            self._set_mass(it, kg, inertia)
        self.injected = set()
        self.fault_pending = False
        self.resolved = set()
        self.preemptible = False
        self.unpacked = False
        self.al_step, self.al_end = "IDLE", 0.0
        self._strip_status = {}
        self.rs = {MOMA: {"state": "CHARGING", "node": "CH-W", "task": ""},
                   LD: {"state": "CHARGING", "node": "CH-L", "task": ""},
                   STERI: {"state": "CHARGING", "node": "CH-D", "task": ""},
                   KARDEX: {"state": "STORED", "task": "Tray 14 in storage"},
                   HPLC: {"state": "IDLE", "task": ""}}

    @property
    def t(self):
        return 0.0 if self.t_start is None else self.world.t - self.t_start

    def spawn(self, gen, name=""):
        p = Proc(gen, name)
        p.wake = self.t
        self.procs.append(p)
        return p

    def cancel(self, p):
        if p in self.procs:
            self.procs.remove(p)
            p.gen.close()

    def step(self, dt):
        """Advance the simulation by dt seconds of sim time (control ticks of 10 ms)."""
        n = max(1, int(round(dt / 0.01)))
        for _ in range(n):
            self.world.step(0.01)
            self._schedule()
            self.erp.tick(self.t)
            self._auto()
        self._update_status_labels()
        if self.store:
            self.store.observe()

    def _schedule(self):
        for p in list(self.procs):
            for _ in range(64):
                if p not in self.procs:
                    break
                if p.cond is not None:
                    if not p.cond():
                        break
                elif self.t + 1e-9 < p.wake:
                    break
                try:
                    y = next(p.gen)
                except StopIteration:
                    self.procs.remove(p)
                    break
                if callable(y):
                    p.cond, p.wake = y, 0.0
                else:
                    p.cond, p.wake = None, self.t + float(y or 0.0)
                    if y:
                        break

    def _auto(self):
        if not (self.auto and self.awaiting and self.await_since is not None):
            return
        if self.t - self.await_since >= 3.0:
            cp = self.awaiting[0]["checkpoint"]
            user = self.auto_signer(cp)
            if user is None:        # nobody may sign it now: it waits for a person
                return
            self.decision[cp] = {"user": user, "accepted": True}
            self.awaiting, self.await_since = [], None
            if self.store:
                self.store.action({"1c": "accept", "2b": "accept", "3": "approve", "BR": "approve", "QP": "approve"}.get(cp, "sign"),
                                  cp, user, auto=True)

    def authorise(self, cp, user):
        """None if the user's role and training allow checkpoint cp today (site time), else the reason."""
        return self.access.check(user, cp, iso(self.t)[:10])

    def auto_signer(self, cp):
        """Who auto-signs: the default user if still allowed, else the first allowed user, else nobody."""
        if self.authorise(cp, DEFAULT_USERS[cp]) is None:
            return DEFAULT_USERS[cp]
        return next((u for u in self.access.users if self.authorise(cp, u) is None), None)

    # ------------------------------------------------------------ helpers for the flows
    def set_phase(self, ph):
        self.phase = ph
        if self.store:
            self.store.phase(ph)

    def ask(self, cp):
        role, title, checks = AWAIT[cp]
        checks = [{"label": a, "value": b} for a, b in checks]
        if cp == "1c":      # the out-of-storage clock runs in the batch record, from the pick at the Kardex
            ost = self.ebr.elapsed("OST") or 0.0
            lim = limit_text(param("E2", "Out-of-storage time"))
            for c in checks:
                if c["label"] == "Out-of-storage time":
                    c["value"] = f"{int(ost // 3600)} h {int(ost % 3600 // 60):02d} min (limit {lim})"
        elif cp == "BR":
            checks = self.ebr.review_checks()
        elif cp == "QA":
            checks = self.qms.disposition_checks(self.ebr)
        elif cp == "QP":
            checks = self.qms.certification_checks(self.ebr)
        elif cp == "Q1" and self.blocked:
            checks = ([{"label": "Cart CART-W-07", "value": "at Q1"}, {"label": "Checkpoint 1a", "value": "blocked by the dispatch gate"}]
                      + [{"label": f["subject"], "value": f"{f['rule']} failed, {f['detail']}"} for f in self.blocked["failed"]]
                      + [{"label": "Seal T-77104", "value": "intact"}])
        self.awaiting = [{"checkpoint": cp, "role": role, "title": title, "checks": checks}]
        self.await_since = self.t
        if cp in self.checkpoints:
            self.checkpoints[cp] = "ready"

    def wait_decision(self, cp):
        return lambda: cp in self.decision

    def _set_mass(self, item, kg, inertia=None):
        """Set a kit container's mass in the physics model (the wrist force sensor then weighs it)."""
        m = self.world.m
        b = m.body(item).id
        old = float(m.body_mass[b])
        if abs(kg - old) < 1e-12:
            return
        m.body_mass[b] = kg
        m.body_inertia[b] = inertia if inertia is not None else m.body_inertia[b] * (kg / old)
        # MuJoCo derives the constraint weights (body_invweight0 and others) from the masses at compile time;
        # stale ones make the squeezed bag unstable. Recompute them on scratch data; keep the live weld latches.
        eq = m.eq_data.copy()
        mujoco.mj_setConst(m, mujoco.MjData(m))
        m.eq_data[:] = eq

    def order(self, oid, leg, carrier, status, priority="P2", conn=None, **extra):
        """Set a transport order's status. The order itself (contract and history) lives in the warehouse service."""
        self.wh.transport.upsert(oid, leg, carrier, status, priority, conn=conn, **extra)

    @property
    def orders(self):
        return [o.view(self.t) for o in self.wh.transport.items.values()]

    def set_robot(self, rid, state=None, node=None, task=None):
        r = self.rs[rid]
        if state is not None:
            r["state"] = state
        if node is not None:
            r["node"] = node
        if task is not None:
            r["task"] = task

    def exception(self, eid, title, status):
        for e in self.exceptions:
            if e["id"] == eid:
                e["status"] = status
                return
        self.exceptions.append({"id": eid, "title": title, "status": status})

    # ------------------------------------------------------------ physical sub-sequences
    def kardex_present(self):
        W = self.world
        self.set_robot(KARDEX, "PRESENTING", task="Tray 14 to access opening")
        W.lift.set(scene.TRAY_Z)
        yield lambda: W.lift.done(0.004)
        W.tray.set(TRAY_OUT)
        yield lambda: W.tray.done(0.004)
        self.set_robot(KARDEX, "TRAY_PRESENTED", task="Tray 14 at access opening")

    def kardex_store(self):
        W = self.world
        self.set_robot(KARDEX, "STORING", task="Tray 14 back to storage")
        W.tray.set(0.0)
        yield lambda: W.tray.done(0.004)
        W.lift.set(scene.TRAY_HIGH_Z)
        yield lambda: W.lift.done(0.004)
        self.set_robot(KARDEX, "STORED", task="Tray 14 in storage")

    def airlock_close_outer(self):
        W = self.world
        W.carriage.set(0.0)
        yield lambda: W.carriage.done(0.01)
        W.door["AL-OUT"].set(0.0)
        yield lambda: W.door["AL-OUT"].done(0.01)

    def airlock_open_outer(self):
        W = self.world
        W.door["AL-OUT"].set(1.24)
        yield lambda: W.door["AL-OUT"].done(0.02)
        W.carriage.set(scene.CARRIAGE_OUT_X - scene.CARRIAGE_MID_X)
        yield lambda: W.carriage.done(0.01)
        self.building.c19_door_state()
        self.outer_ready = True

    def drive(self, rid, waypoints, final_yaw=None, creep=False, node=None, task=None):
        W = self.world
        nav = W.navs[rid]
        W.charging[rid] = False
        self.set_robot(rid, "DRIVING", node=node, task=task)
        nav.go(waypoints, final_yaw, creep)
        yield lambda: nav.arrived

    # ------------------------------------------------------------ normal flow
    def flow_main(self):
        W = self.world
        # Step 1: manufacturing needs materials
        self.set_phase("order_released")
        self.erp.c01_release()
        yield 0.8
        self.mes.c02_ack()
        self.spawn(self.flow_line(), "line")       # MES prepares Line 2 while the warehouse works
        yield 0.5
        self.erp.c02b_pmr()
        yield 0.6
        self.mes.c03_request()
        self.order("TO-004181", "Warehouse → airlock", MOMA, "PLANNED")
        self.order("TO-004182", "Airlock → Line 2", STERI, "PLANNED")
        yield 0.8
        # Step 2: the warehouse prepares the items and asks a robot
        self.wms.c04_task()
        self.spawn(self.flow_restock(), "restock")
        yield 0.5
        self.set_phase("kardex_present")
        self.wcs.c05_present()
        yield from self.kardex_present()
        self.robots.c06_presented()
        yield 0.4
        self.wcs.c07_ready()
        yield 0.4
        self.wms.c08_pick()
        yield 0.4
        self.fleet.c09_pick_order()
        self.set_phase("picking")
        self.preemptible = True
        yield from self.drive(MOMA, [(1.0, -0.4), (1.62, 0.3), (1.62, 1.92)], math.pi / 2, node="KDX", task="To KDX with CART-W-07")
        self.preemptible = False
        for i, (item, hu, _, _) in enumerate(ITEMS):
            self.set_robot(MOMA, "PICKING", task=f"Picking item {i + 1} of 2 onto CART-W-07")
            self.wh.start_pick(KIT_TASKS[i], conn="C09")
            yield from W.skill_pick_place(item, W.cart_slot(i), W.local_dir(W.moma, 1, 0), where="KDX")
            self.wh.confirm_pick(KIT_TASKS[i], user=MOMA)
            self.preemptible = True
            yield 0.1
            self.preemptible = False
        yield from W.skill_arm_home()
        self.set_robot(MOMA, "WAITING", task="CART-W-07 loaded, sealed T-77104")
        self.wh.seal("T-77104", KIT_UNITS, MOMA, conn="C10")
        weighed = self.payload_checks("KDX")
        for c in weighed:       # the robot's grasp and weight check of each unit goes to the dispatch gate
            self.wh.record_payload(c["loadId"], c["lot"], c, WEIGHT_TOL, conn="C10")
        self.robots.c10_picked(weighed)
        self.spawn(self.kardex_store(), "kardex")
        yield 0.4
        self.fleet.c11_confirm()
        yield 0.4
        gate = self.wms.dispatch_gate()
        if not all(c.ok for c in gate):
            self.preemptible = True
            if "A" in self.injected:        # a QA hold is already diverting the cart (exception A)
                yield lambda: False
            yield from self.flow_blocked(gate)
            return
        self.wms.c12_await(gate)
        self.set_phase("await_1a")
        self.ask("1a")
        self.preemptible = True
        yield self.wait_decision("1a")
        self.preemptible = False
        user = self.decision["1a"]["user"]
        self.people.c13_sign1a(user)
        self.checkpoints["1a"] = "signed"
        yield 0.4
        self.wms.c14_departing(self.backbone, user)
        yield 0.3
        self.wms.c15_goods_movement(self.erp)
        yield 0.3
        self.wms.c16_to()
        self.order("TO-004181", "Warehouse → airlock", MOMA, "RELEASED")
        yield 0.4
        # Step 3: through the airlock into the cleanroom
        self.fleet.c17_tow_order()
        self.order("TO-004181", "Warehouse → airlock", MOMA, "IN_TRANSIT")
        self.set_phase("to_airlock")
        self.outer_ready = False
        self.preemptible = True
        W.charging[MOMA] = False
        self.set_robot(MOMA, "DRIVING", node="AL-OUT", task="Towing CART-W-07")
        W.moma.go([(1.62, 0.5, "rev"), (2.6, 0.0), (scene.POSES["AL-OUT"][0], 0.0)], 0.0)
        yield lambda: W.moma.pose()[0] > 5.6
        self.fleet.c18_airlock_request()
        self.spawn(self.airlock_open_outer(), "outer")
        yield lambda: W.moma.arrived and self.outer_ready
        self.preemptible = False
        self.set_phase("airlock_load")
        self.al_step, self.al_end = "LOADING", self.t
        for i, (item, hu, _, _) in enumerate(ITEMS):
            self.set_robot(MOMA, "UNLOADING", task=f"Item {i + 1} of 2 onto the airlock table")
            yield from W.skill_pick_place(item, W.plate_slot(i), (0.0, 1.0), where="AL-OUT")
        yield from W.skill_arm_home()
        self.set_robot(MOMA, "WAITING", task="Unloaded at AL-OUT")
        self.wh.unload(KIT_UNITS, "AL-OUT", conn="C20", transport="TO-004181", user=MOMA)
        self.robots.c20_unloaded(self.payload_checks("AL-OUT"))
        yield 0.5
        self.fleet.c21_load_complete()
        self.checkpoints["1a"] = "done"
        yield from self.airlock_close_outer()
        yield from self.airlock_cycle()
        record = airlock_record(repeated="B" in self.injected)
        self.wh.load(KIT_UNITS, "CART-D-03", conn="C22", user="MAL-2")
        self.building.c22_record(self.backbone, record)
        self.checkpoints["1b"] = "done"
        yield 0.4
        self.building.c23_clean_ready()
        yield 0.4
        self.fleet.c24_finished()
        self.order("TO-004181", "Warehouse → airlock", MOMA, "DELIVERED")
        yield 0.4
        # Step 4: delivery to the production line
        self.wms.c25_to()
        self.order("TO-004182", "Airlock → Line 2", STERI, "RELEASED")
        yield 0.4
        self.fleet.c26_steri_order()
        self.order("TO-004182", "Airlock → Line 2", STERI, "IN_TRANSIT")
        self.set_phase("transport_d")
        yield from self.drive(STERI, [(17.6, 0.0), (14.2, 0.0)], math.pi, node="AL-IN", task="To CART-D-03 at AL-IN")
        self.set_robot(STERI, "DOCKING", task="Docking under CART-D-03")
        yield from self.drive(STERI, [(scene.POSES["AL-IN"][0], 0.0)], math.pi, creep=True, node="AL-IN", task="Docking under CART-D-03")
        latch_on(W.m, W.d, "dock_cart_d")
        self.wh.move("CART-D-03", STERI, conn="C26", transport="TO-004182", user=STERI)
        a = W.ramp_weld_z("dock_cart_d", 0.015, 1.0)
        yield lambda: a["done"]
        yield from self.drive(STERI, [(14.9, 0.0, "rev"), (14.9, 1.55), (17.2, 1.55)], 0.0, node="L2", task="Carrying CART-D-03 to L2")
        a = W.ramp_weld_z("dock_cart_d", -0.015, 1.0)
        yield lambda: a["done"]
        latch_off(W.m, W.d, "dock_cart_d")
        self.wh.move("CART-D-03", "PSA-L2", conn="C27", transport="TO-004182", user=STERI)
        self.robots.c27_arrived()
        self.order("TO-004182", "Airlock → Line 2", STERI, "DELIVERED")
        yield 0.3
        self.fleet.c28_arriving(self.backbone)
        self.spawn(self.drive(STERI, [(18.6, 1.55), (18.6, 1.85)], math.pi / 2, node="L2-S", task="Clear of CART-D-03"), "steri-clear")
        yield 0.6
        self.mes.c29_await()
        self.set_phase("await_1c")
        self.ask("1c")
        yield self.wait_decision("1c")
        dec = self.decision["1c"]
        if not dec.get("accepted", True):
            self.people.c30_accept1c(dec["user"], accepted=False, reason=dec.get("reason"))
            self.wh.reject("CART-D-03", dec["user"], dec.get("reason") or "not given", conn="C30")
            self.checkpoints["1c"] = "signed"
            yield 0.5
            yield from self.flow_return("rejected")
            return
        self.people.c30_accept1c(dec["user"])
        self.checkpoints["1c"] = "signed"
        yield 0.4
        self.mes.c31_accepting(self.backbone, dec["user"])
        self.wh.receive("CART-D-03", dec["user"], conn="C31", transport="TO-004182")
        yield 0.3
        self.mes.c32_accepted()
        yield 0.3
        self.wms.c33_goods_movement(self.erp)
        yield 0.3
        self.mes.c34_confirm(self.erp)
        self.wh.consume("CART-D-03", "24-117", conn="C34")
        self.checkpoints["1c"] = "done"
        yield from self.flow_make()
        yield from self.flow_sample()
        home = self.spawn(self.robots_home(), "home")     # robots go home while MES closes the batch
        yield from self.flow_close()
        yield from self.flow_release()
        yield lambda: home not in self.procs
        self.finish("delivered")

    def airlock_cycle(self):
        W = self.world
        self.set_phase("airlock_cycle")
        self.checkpoints["1b"] = "ready"
        steps = [("SPRAY", 6.0), ("WIPE", 6.0), ("UNPACK", 9.0)]
        i = 0
        while i < len(steps):
            if self.fault_pending:
                yield from self.airlock_fault(steps[i][0])
                i = 0
                continue
            ok = yield from self.airlock_step(*steps[i])
            if ok:
                i += 1
        self.set_phase("clean_transfer")
        self.al_step, self.al_end = "TRANSFER", self.t + 9.0
        W.door["AL-IN"].set(1.24)
        yield lambda: W.door["AL-IN"].done(0.02)
        W.carriage.set(scene.CARRIAGE_IN_X - scene.CARRIAGE_MID_X)
        yield lambda: W.carriage.done(0.01)
        W.pusher.set(0.71)
        yield lambda: W.pusher.done(0.01)
        W.pusher.set(0.0)
        yield lambda: W.pusher.done(0.01)
        W.carriage.set(0.0)
        yield lambda: W.carriage.done(0.01)
        W.door["AL-IN"].set(0.0)
        yield lambda: W.door["AL-IN"].done(0.01)
        self.al_step, self.al_end = "IDLE", self.t

    def airlock_step(self, name, dur):
        W = self.world
        self.al_step, self.al_end = name, self.t + dur
        t0 = self.t
        park = [scene.CARRIAGE_MID_X, 0.0, 1.95]
        plan = self.unpack_plan(park) if name == "UNPACK" else None
        holds = []
        while self.t < t0 + dur or (plan and plan["i"] < len(plan["path"])):
            if self.fault_pending and not holds:      # a fault waits until the head has let go of what it holds
                W.mist_on = False
                W.wiper_pos = park
                return False
            s = (self.t - t0) / dur
            if name == "SPRAY":
                W.mist_on = True
            elif name == "WIPE":
                x0 = scene.CARRIAGE_MID_X
                if s < 0.15:
                    W.wiper_pos = [x0 - 0.3 * s / 0.15, 0.0, 1.95 - (1.95 - 1.125) * s / 0.15]
                elif s < 0.85:
                    u = (s - 0.15) / 0.7
                    W.wiper_pos = [x0 - 0.3 + 0.6 * (1 - abs(1 - 2 * ((u * 2) % 1))), 0.0, 1.125]
                else:
                    W.wiper_pos = [x0 - 0.3 + 0.3 * (s - 0.85) / 0.15, 0.0, 1.125 + (1.95 - 1.125) * (s - 0.85) / 0.15]
            elif plan and plan["i"] < len(plan["path"]):
                # the head drives to each point in turn and acts only once it is there
                point, action = plan["path"][plan["i"]]
                W.wiper_pos = point.tolist()
                if np.linalg.norm(W.d.mocap_pos[W.wiper] - point) < 0.003:
                    if plan["until"] is None:
                        plan["until"] = self.t + (0.3 if action else 0.0)
                        if action == "grip":          # down on both outer layers: they come off and hang under it
                            self.unpacked = True
                            head = W.d.mocap_pos[W.wiper].copy()
                            for bag in ("bag_a", "bag_b"):
                                latch_off(W.m, W.d, bag)
                                off, q = W.body_pos(bag) - head, W.d.body(bag).xquat.copy()
                                holds.append(W.hold_body(bag, lambda off=off, q=q: (W.d.mocap_pos[W.wiper] + off, q)))
                        elif action == "release":     # just over the bin's rim: let go, they drop in
                            for h in holds:
                                W.release_body(h)
                            holds = []
                    if self.t >= plan["until"]:
                        plan["i"], plan["until"] = plan["i"] + 1, None
            yield 0.05
        for h in holds:
            W.release_body(h)
        W.mist_on = False
        W.wiper_pos = park
        return True

    def unpack_plan(self, park):
        """Points the airlock's overhead head drives through for UNPACK, each with what it does there: down
        onto both outer layers, grip, lift, across to the waste bin, down to its rim, let go, back to park.
        After a fault restart the layers are already in the bin: the head only returns to park."""
        W = self.world
        P = np.array(park, float)
        if self.unpacked:
            return {"path": [(P, None)], "i": 0, "until": None}
        xb = (W.body_pos("bag_a")[0] + W.body_pos("bag_b")[0]) / 2
        top = max(W.body_pos(b)[2] for b in ("bag_a", "bag_b")) + scene.BAG[2] / 2
        pad = 0.07                                   # head origin above the underside of its pad
        travel = top + 0.25                          # layers clear of the containers on the way across
        bx, by = scene.BIN_XY
        rim = 0.46 + scene.BAG[2] + pad              # layers' undersides just over the bin's rim (0.44 m)
        path = [(np.array([xb, 0.0, travel]), None), (np.array([xb, 0.0, top + pad]), "grip"),
                (np.array([xb, 0.0, travel]), None), (np.array([bx, by, travel]), None),
                (np.array([bx, by, rim]), "release"), (np.array([bx, by, travel]), None), (P, None)]
        return {"path": path, "i": 0, "until": None}

    def airlock_fault(self, step):
        W = self.world
        self.fault_pending = False
        self.set_phase("airlock_fault")
        self.al_step, self.al_end = "FAULT", self.t
        W.door_lock, W.mist_on = True, False
        self.exception("B", "Airlock spray-cycle fault", "open")
        self.building.b1_fault_fleet(step)
        yield 0.3
        self.building.b2_fault_orch(step)
        yield 0.3
        self.orch.b3_exception()
        yield lambda: "B" in self.resolved
        self.people.b4_reset()
        yield 0.8
        W.door_lock = False
        self.building.b5_restarted()
        yield 0.3
        self.orch.b6_deviation()
        self.exception("B", "Airlock spray-cycle fault", "resolved")
        self.set_phase("airlock_cycle")

    # ------------------------------------------------------------ in the warehouse at the same time: LD-90 restock
    def flow_restock(self):
        """EWM restocks the dispensing booth for kit 3 of 3; the Omron LD-90 carries the tote (W1 to W5)."""
        W, P = self.world, warehouse.POSES
        yield 0.6
        self.wms.w1_replenish()
        self.order("WT-7790", "WH-P1 → dispensing booth WH-SAMP", LD, "RELEASED")
        yield 0.4
        self.fleet.w2_ld_order()
        self.order("WT-7790", "WH-P1 → dispensing booth WH-SAMP", LD, "IN_TRANSIT")
        yield from self.drive(LD, [P["WH-P1"][:2]], P["WH-P1"][2], node="WH-P1", task="To the WH-P1 pick face for TOTE-0412")
        self.set_robot(LD, "LOADING", task="Roller transfer of TOTE-0412 onto the deck")
        yield from W.tote_onto_ld()
        self.wh.pick_up("WT-7790", conn="W3")
        self.set_robot(LD, task="TOTE-0412 loaded, 50 KC-40")
        self.robots.w3_ld_loaded()
        yield 0.3
        ax, ay = warehouse.X_AISLE
        yield from self.drive(LD, [(ax, ay, "rev"), P["WH-SAMP"][:2]], P["WH-SAMP"][2], node="WH-SAMP",
                              task="TOTE-0412 to the dispensing booth")
        self.set_robot(LD, "UNLOADING", task="Roller transfer into the WH-SAMP hatch")
        yield from W.tote_to_hatch()
        self.robots.w4_ld_delivered()
        self.wh.drop_off("WT-7790", conn="W4")
        self.order("WT-7790", "WH-P1 → dispensing booth WH-SAMP", LD, "DELIVERED")
        yield 0.3
        self.fleet.w5_ld_confirm()
        yield 0.2
        self.wms.w6_tote_relocated(self.backbone)
        self.spawn(W.tote_to_bench(), "tote-bench")
        cx, cy, cyaw = P["CH-L"]
        yield from self.drive(LD, [(ax, ay), (cx, cy, "rev")], cyaw, node="CH-L", task="Back to its charger")
        W.charging[LD] = True
        self.set_robot(LD, "CHARGING", task="")

    def stock(self):
        """Live stock by location, from the warehouse ledger (every quant, in or out of a handling unit)."""
        return self.wh.stock_rows()

    def _update_status_labels(self):
        """Colour each lot's shelf label by its live status (a QA hold turns it red)."""
        m = self.world.m
        for lot in SITE["lots"]:
            st = self.wh.status_of(lot["lot"])
            if self._strip_status.get(lot["lot"]) == st:
                continue
            self._strip_status[lot["lot"]] = st
            try:
                gid = m.geom(f"st_{lot['lot']}").id
            except KeyError:
                continue            # lots in the Kardex have no shelf label
            m.geom_rgba[gid] = warehouse.STATUS_RGBA[st]

    # ------------------------------------------------------------ steps 5 to 8: sample to the at-line QC lab
    def flow_sample(self):
        W = self.world
        self.set_phase("producing")
        self.set_robot(STERI, task="Parked at L2-S")
        yield 4.0
        self.mes.s01_sampling()
        yield 0.6
        self.mes.s02_login()
        yield 0.6
        self.lims.s03_registered()
        yield 0.4
        self.set_phase("await_2a")
        self.ask("2a")
        yield self.wait_decision("2a")
        user = self.decision["2a"]["user"]
        self.people.s04_sign2a(user)
        self.checkpoints["2a"] = "signed"
        yield lambda: W.steri.arrived
        self.set_robot(STERI, "LOADING", task="Sample box onto the Sterimove")
        yield from W.sample_to_steri()
        self.mes.s05_departing(self.backbone)
        yield 0.4
        self.mes.s06_to()
        self.order("TO-004183", "Line 2 → QC-AL (sample)", STERI, "RELEASED", "P1")
        yield 0.4
        self.fleet.s07_sample_order()
        self.order("TO-004183", "Line 2 → QC-AL (sample)", STERI, "IN_TRANSIT", "P1")
        self.set_phase("sample_transport")
        yield from self.drive(STERI, [(18.6, 1.1, "rev"), (20.9, 0.3), (20.9, scene.POSES["QC-AL"][1])], -math.pi / 2,
                              node="QC-AL", task="Sample S-24117-012 to QC-AL (P1)")
        self.set_robot(STERI, "WAITING", task="At QC-AL with sample box")
        self.robots.s08_arrived()
        self.order("TO-004183", "Line 2 → QC-AL (sample)", STERI, "DELIVERED", "P1")
        self.checkpoints["2a"] = "done"
        yield 0.3
        self.fleet.s09_arriving(self.backbone)
        yield 0.3
        self.lims.s10_await()
        self.set_phase("await_2b")
        self.ask("2b")
        yield self.wait_decision("2b")
        user = self.decision["2b"]["user"]
        self.people.s11_accept2b(user)
        self.checkpoints["2b"] = "signed"
        yield from W.sample_to_bench()
        self.set_robot(STERI, "WAITING", task="Sample handed over at QC-AL")
        self.lims.s12_accepting(self.backbone, user)
        yield 0.4
        self.lims.s13_run()
        self.wh.issue_to_lab("H1", "S-24117-012", conn="S13", user="ANDREW-1")     # tips, plate, filters, vials
        self.set_phase("testing")
        yield 0.4
        self.lab.s14_run()
        self.wh.issue_to_lab("H2", "S-24117-012", conn="S14", user=HPLC)           # mobile phase A and B
        W.hplc_state = "RUNNING"
        self.set_robot(HPLC, "RUNNING", task="ASSAY-12 on S-24117-012")
        yield 8.0
        W.hplc_state = "COMPLETE"
        self.set_robot(HPLC, "COMPLETE", task="ASSAY-12 done, raw data stored")
        self.robots.s15_complete()
        yield 0.5
        self.lab.s16_results()
        self.checkpoints["2b"] = "done"
        yield 0.5
        self.lims.s17_await()
        self.set_phase("await_3")
        self.ask("3")
        yield self.wait_decision("3")
        user = self.decision["3"]["user"]
        self.people.s18_approve3(user)
        self.checkpoints["3"] = "signed"
        yield 0.4
        self.lims.s19_result(user)
        yield 0.3
        self.lims.s20_inspection()
        yield 0.3
        self.lims.s21_status(self.backbone, user)
        yield 0.3
        self.mes.s22_confirm(self.erp)
        self.checkpoints["3"] = "done"
        self.set_robot(HPLC, "IDLE", task="")
        yield 0.5

    # ------------------------------------------------------------ MES: prepare the line, make the batch, close it (ebr.py)
    def flow_line(self):
        """UP1 and the kit-1 part of UP3: line clearance, rooms, equipment gate, WFI and mannitol."""
        B = self.ebr
        B.begin()
        yield 1.2
        B.start("P1.1.1")
        yield 1.0
        B.record("P1.1.1", {"Previous batch": "None found", "Cleaning status": "Clean, 22 h of 72 h clean hold"}, by=LINE, vb=SUP)
        B.start("P1.1.2")
        yield 0.6
        B.record("P1.1.2", {"Grade A particles ≥ 0.5 µm": 118, "Pressure GB-FILL over GC-CMP": 14.6, "Room temperature": 20.3})
        B.start("P1.1.3")
        yield 0.8
        B.record("P1.1.3", {"Glove test": "Pass, 8 of 8 ports"}, by=FILL)
        B.start("P1.2.1")
        yield 0.6
        if not B.equipment_gate():
            return
        yield 0.4
        self.mes.m01_job()
        B.start("P3.1.1")
        yield 1.4
        B.record("P3.1.1", {"WFI temperature at addition": 22.4, "WFI charged": 400.2})
        B.start("P3.2.1")
        yield 1.2
        B.record("P3.2.1", {"Material and lot": "M-10442 L2311-07, M-10471 L2609-21, M-10458 L2607-14; match",
                            "Mannitol": 22.50, "Lactic acid": 1.70, "Phenol": 2.50}, by=CMP1, vb=SUP)
        B.start("P3.2.2")
        yield 1.4
        B.record("P3.2.2", {"Mixing": 18, "Appearance": "Clear"})
        if B.ph["P3.3.1"]["s"] == "waiting" and "note" not in B.ph["P3.3.1"]:
            B.wait("P3.3.1", "Waiting for kit 2 of 3 at PSA-L2")

    def flow_make(self):
        """After 1c: kit 2 goes into the vessel, then pH, volume, checks, filtration and the filler start."""
        B = self.ebr
        self.set_phase("compounding")
        yield lambda: B.ph["P3.2.2"]["s"] == "done" or B.state == "held"
        if B.state == "held":
            return
        B.start("P3.3.1")
        yield 1.0
        B.add_api()
        B.start("P3.3.2")
        yield 1.0
        B.record("P3.3.2", {"Mixing after container 1": 12})
        B.start("P3.4.1")
        yield 0.8
        B.add_api_2()
        B.start("P3.4.2")
        yield 0.8
        B.record("P3.4.2", {"Mixing after octreotide": 32, "Foam": "None"})
        B.start("P3.5.1")
        yield 0.8
        B.record("P3.5.1", {"pH": 4.21}, by=CMP1, note="Adjusted from 2.64 with 1.09 kg sodium hydrogen carbonate, in portions")
        B.start("P3.5.2")
        yield 0.6
        B.record("P3.5.2", {"Final volume": 500.1})
        self.robots.m02_compound_response(B)
        B.start("P3.5.3")
        yield 0.5
        B.record("P3.5.3", {"Osmolality": 331, "Appearance": "Clear, colourless"}, by=CMP1)
        B.start("P3.5.4")
        yield 0.4
        self.mes.m03_bioburden()
        B.record("P3.5.4", {"Bioburden before filtration": "Pending in LIMS, sample S-24117-010"}, by=CMP1, status="open",
                 note="Result in 3 to 5 days; needed before QA disposition, not before filling")
        B.start("P4.1.1")
        yield 1.0
        B.record("P4.1.1", {"Bubble point": 3.62}, by=CMP1)
        self.robots.m04_integrity(B)
        B.start("P4.2.1")
        yield 1.2
        B.record("P4.2.1", {"Filtration pressure": 1.1, "Bulk hold before filtration": round((B.elapsed("BULK") or 0) / 3600, 3)})
        B.start("P4.3.1")
        yield 0.8
        B.record("P4.3.1", {"Bubble point": 3.58}, by=CMP1)
        B.start("P5.1.1")
        self.mes.m05_fill_job()
        yield 0.4
        B.filler_start()
        self.spawn(self.flow_fill(), "fill")

    def flow_fill(self):
        """The filler runs while the sample goes to QC: fill-weight checks, counts, then COMPLETE (PackML)."""
        B = self.ebr
        for i in range(FILL_CHECKS):
            yield FILL_S / FILL_CHECKS
            B.fill_progress((i + 1) / FILL_CHECKS)
            B.fill_check(i)
        B.filler_complete()
        self.robots.m06_fill_response(B)

    def flow_close(self):
        """Reconcile, then review by exception at BR, then report quantity and yield to ERP."""
        B = self.ebr
        fill = next((p for p in self.procs if p.name == "fill"), None)
        if fill is not None:
            self.set_phase("filling")
            yield lambda: fill not in self.procs
        self.set_phase("closing")
        B.start("P6.1.1")
        yield 1.0
        B.reconcile()
        yield 0.4
        B.ready_for_review()
        B.start("P6.2.1")
        self.mes.m07_await_review(B.review_checks())
        self.set_phase("await_br")
        self.ask("BR")
        yield self.wait_decision("BR")
        user = self.decision["BR"]["user"]
        self.people.m08_sign_review(user, B.rbe()["counts"])
        B.sign_review(user)
        yield 0.4
        self.mes.m09_performance(B)
        B.complete()
        yield 0.3

    # ------------------------------------------------------------ QA disposition and QP certification (layers/qms.py)
    def flow_release(self):
        """The last open result comes in, MES hands the reviewed record to QA, QA signs the disposition. Release
        needs every review rule to pass and no deviation open; then the QP certifies (EU GMP Annex 16). Otherwise
        the batch stays on hold. Either way the usage decision and the batch status go to ERP from QMS."""
        B, Q = self.ebr, self.qms
        self.set_phase("qa_review")
        yield 1.0
        self.lims.m10_bioburden(self.decision.get("3", {}).get("user") or DEFAULT_USERS["3"])
        yield 0.5
        self.mes.m11_to_qa(B)
        yield 0.4
        Q.m12_await(Q.gate(B))
        self.set_phase("await_qa")
        self.ask("QA")
        yield self.wait_decision("QA")
        gate = Q.gate(B)            # as it stands when QA signs
        self.people.m13_sign_disposition(self.decision["QA"]["user"], gate)
        yield 0.4
        if gate["release"]:
            Q.m14_await()
            self.set_phase("await_qp")
            self.ask("QP")
            yield self.wait_decision("QP")
            self.people.m15_certify(self.decision["QP"]["user"], REGISTER)
            yield 0.4
        Q.m16_decision(self.erp)
        yield 0.3
        Q.m17_status(self.backbone)
        yield 0.3

    # ------------------------------------------------------------ and back
    def finish(self, outcome):
        self.wh.transport.close_all()
        self.outcome = outcome
        self.set_phase("closed")

    def flow_return(self, outcome):
        self.set_phase("returning")
        yield from self.robots_home()
        self.finish(outcome)

    def robots_home(self):
        """C35 and C36: empty carts back, robots to their chargers (orders TO-004184 and TO-004185)."""
        W = self.world
        self.wms.c35_return()
        yield 0.4
        self.fleet.c36_return_orders()
        mx, my, _ = W.moma.pose()
        sx, sy, _ = W.steri.pose()
        m_route = [(mx - 1.0, my, "rev")] if mx > 6 else []
        m_route += [(2.6, 0.0), (1.0, -0.4), (1.0, -1.6, "rev")]
        s_route = [(20.9, 0.25, "rev")] if sx > 20 else ([(18.6, 1.1, "rev")] if sy > 1.0 else [])
        s_route += [(17.6, -0.9), (17.6, -2.6, "rev")]
        restock = next((p for p in self.procs if p.name == "restock"), None)
        p1 = self.spawn(self.drive(MOMA, m_route, math.pi / 2, node="CH-W", task="Empty CART-W-07 back, to charger"), "ret-m")
        p2 = self.spawn(self.drive(STERI, s_route, math.pi / 2, node="CH-D", task="To charger"), "ret-s")
        self.order("TO-004184", "Airlock → CH-W (empty cart)", MOMA, "IN_TRANSIT", conn="C36")
        self.order("TO-004185", "QC-AL → CH-D (empty run)", STERI, "IN_TRANSIT", conn="C36")
        yield lambda: p1 not in self.procs and p2 not in self.procs and restock not in self.procs
        self.order("TO-004184", "Airlock → CH-W (empty cart)", MOMA, "DELIVERED")
        self.order("TO-004185", "QC-AL → CH-D (empty run)", STERI, "DELIVERED")
        for rid in (MOMA, STERI):
            W.charging[rid] = True
            self.set_robot(rid, "CHARGING", task="")

    # ------------------------------------------------------------ exception A: lot on QA hold in transit
    def flow_divert(self):
        W = self.world
        self.exception("A", "Lot L2402-11 on QA hold in transit", "open")
        self.erp.a1_hold_to_wms()
        self.wh.qa_hold("L2402-11", "QA hold, ERP batch status restricted", conn="A1")
        yield 0.3
        self.erp.a2_hold_to_mes()
        yield 0.3
        self.erp.a3_status_event(self.backbone)
        yield 0.3
        yield lambda: self.preemptible
        self.cancel(self.main)
        self.awaiting, self.await_since = [], None
        self.orch.a4_divert()
        yield 0.3
        mx, my, myaw = W.moma.pose()
        self.fleet.a5_divert_update("KDX" if my > 1.0 else ("X-HERE", mx, my, myaw))
        self.set_phase("diverting")
        self.order("TO-004181", "Warehouse → airlock", MOMA, "DIVERTED", conn="A5", diverted_to="Q1")
        yield 0.3
        self.orch.a6_exception()
        yield 0.3
        self.mes.a7_delayed()
        if W.door["AL-OUT"].target and W.door["AL-OUT"].target > 0:
            self.spawn(self.airlock_close_outer(), "close-outer")
        if self.rs[KARDEX]["state"] in ("TRAY_PRESENTED", "PRESENTING"):
            self.spawn(self.kardex_store(), "kardex")
        yield from W.skill_arm_home()
        route = [(1.62, 0.5, "rev")] if my > 1.0 else []
        route += [(3.2, -1.5), (3.4, -3.15), (scene.POSES["Q1"][0], scene.POSES["Q1"][1])]
        yield from self.drive(MOMA, route, 0.0, node="Q1", task="CART-W-07 to quarantine Q1")
        self.set_robot(MOMA, "WAITING", task="At Q1 with CART-W-07")
        self.wms.a8_await()
        self.set_phase("await_quarantine")
        self.ask("Q1")
        yield self.wait_decision("Q1")
        user = self.decision["Q1"]["user"]
        self.people.a9_signq1(user)
        yield 0.3
        self.wh.quarantine("CART-W-07", "Q1", user, conn="A10", transport="TO-004181")
        self.wms.a10_holding(self.backbone, user)
        yield 0.3
        self.wms.a11_goods_movement(self.erp)
        self.exception("A", "Lot L2402-11 on QA hold in transit", "resolved")
        self.set_robot(MOMA, "IDLE", task="Parked at Q1")
        self.outcome = "diverted"
        self.set_phase("closed")

    # ------------------------------------------------------------ exception D: dispatch blocked at 1a
    def flow_blocked(self, gate):
        """The dispatch gate failed before 1a: a unit's weight or grasp check from the robot's sensors, or any
        other dispatch rule. WMS refuses the 1a signature, the failed units are blocked where they are, and the
        MoMa tows the sealed cart to quarantine Q1. The units that passed go back to their bins from there."""
        fails = [c for c in gate if not c.ok]
        self.blocked = {"checkpoint": "1a", "units": sorted({c.subject for c in fails}),
                        "lots": sorted({c.lot for c in fails if c.lot}), "rules": sorted({c.rule for c in fails}),
                        "failed": [{"subject": c.subject, "rule": c.rule, "lot": c.lot, "detail": c.detail} for c in fails],
                        "results": [c.result for c in gate]}
        b = self.blocked
        self.checkpoints["1a"] = "blocked"
        self.exception("D", "Dispatch blocked at 1a", "open")
        self.wms.d1_blocked(b)
        self.wh.block_units("CART-W-07", b["units"], "WMS", "; ".join(f["detail"] for f in b["failed"]), conn="D1")
        yield 0.3
        self.wms.d2_to(b)
        self.order("TO-004181", "Warehouse → airlock", MOMA, "DIVERTED", conn="D2", diverted_to="Q1")
        yield 0.3
        self.fleet.d3_q1_order()
        self.set_phase("diverting")
        yield 0.3
        self.orch.d4_exception(b)
        yield 0.3
        self.orch.d5_deviation(b)
        yield 0.3
        self.mes.d6_delayed(b)
        route = [(1.62, 0.5, "rev"), (3.2, -1.5), (3.4, -3.15), (scene.POSES["Q1"][0], scene.POSES["Q1"][1])]
        yield from self.drive(MOMA, route, 0.0, node="Q1", task="CART-W-07 to quarantine Q1, 1a blocked")
        self.set_robot(MOMA, "WAITING", task="At Q1 with CART-W-07")
        self.wms.d7_await(b)
        self.set_phase("await_quarantine")
        self.ask("Q1")
        yield self.wait_decision("Q1")
        user = self.decision["Q1"]["user"]
        self.people.d8_signq1(user, b)
        yield 0.3
        self.wh.quarantine("CART-W-07", "Q1", user, conn="D9", transport="TO-004181")
        self.wms.d9_holding(self.backbone, user, b)
        yield 0.3
        self.wms.d10_goods_movement(self.erp, b)
        self.exception("D", "Dispatch blocked at 1a", "resolved")
        self.set_robot(MOMA, "IDLE", task="Parked at Q1")
        self.outcome = "blocked"
        self.set_phase("closed")

    # ------------------------------------------------------------ commands (client → server)
    def command(self, c):
        """Returns None on success or an error string. Accepted actions go to the history store, and so do
        signatures the access check refused."""
        self.refusal = None
        err = self._command(c)
        if err and self.refusal and self.store:
            r = self.refusal
            self.store.action("refused", r["checkpoint"], r["user"], command=r["cmd"], reason=err)
        if err is None and self.store:
            cmd = c.get("cmd")
            if cmd == "start":
                self.store.start_run()
                self.store.action("start", user=SUP, detail="ERP releases process order 24-117")
            elif cmd in ("sign", "accept", "approve", "reject"):
                cp = str(c.get("checkpoint"))
                extra = {"reason": c["reason"]} if c.get("reason") else {}
                self.store.action(cmd, cp, self.decision.get(cp, {}).get("user"), **extra)
            elif cmd in ("inject", "resolve"):
                self.store.action(cmd, exception=c.get("exception"), phase=self.phase)
            elif cmd in ("auto", "speed"):
                self.store.action(cmd, value=c.get("on") if cmd == "auto" else c.get("x"))
        return err

    def _command(self, c):
        cmd = c.get("cmd")
        if cmd == "start":
            if self.phase != "idle":
                return "start is only possible from idle"
            self.t_start = self.world.t
            self.main = self.spawn(self.flow_main(), "main")
            return None
        if cmd == "reset":
            self.reset()
            return None
        if cmd in ("sign", "accept", "approve"):
            cp = str(c.get("checkpoint"))
            want = {"sign": {"1a": "await_1a", "Q1": "await_quarantine", "2a": "await_2a", "QA": "await_qa"},
                    "accept": {"1c": "await_1c", "2b": "await_2b"},
                    "approve": {"3": "await_3", "BR": "await_br", "QP": "await_qp"}}[cmd]
            if cp not in want:
                return f"{cmd} does not apply to checkpoint {cp}"
            if cp == "1a" and self.blocked:
                self.refusal = {"checkpoint": "1a", "user": c.get("user") or DEFAULT_USERS["1a"], "cmd": cmd}
                return "Refused, 1a is blocked by the dispatch gate (" + "; ".join(f["detail"] for f in self.blocked["failed"]) + ")"
            if self.phase != want[cp]:
                return f"checkpoint {cp} is not awaiting a signature (phase {self.phase})"
            user = c.get("user") or DEFAULT_USERS[cp]
            err = self.authorise(cp, user)
            if err:
                self.refusal = {"checkpoint": cp, "user": user, "cmd": cmd}
                return f"Refused, {err}"
            self.decision[cp] = {"user": user, "accepted": True}
            self.awaiting, self.await_since = [], None
            return None
        if cmd == "reject":
            if str(c.get("checkpoint")) != "1c" or self.phase != "await_1c":
                return "reject applies to checkpoint 1c while it is awaited"
            user = c.get("user") or DEFAULT_USERS["1c"]
            err = self.authorise("1c", user)
            if err:
                self.refusal = {"checkpoint": "1c", "user": user, "cmd": "reject"}
                return f"Refused, {err}"
            self.decision["1c"] = {"user": user, "accepted": False,
                                   "reason": c.get("reason") or "Rejected"}
            self.awaiting, self.await_since = [], None
            return None
        if cmd == "inject":
            ex = c.get("exception")
            if ex == "A":
                if "A" in self.injected or self.phase not in ("picking", "await_1a", "to_airlock"):
                    return "exception A can be injected during picking, await_1a or to_airlock"
                self.injected.add("A")
                self.spawn(self.flow_divert(), "divert")
                return None
            if ex == "B":
                if "B" in self.injected or self.phase not in ("airlock_load", "airlock_cycle"):
                    return "exception B can be injected during airlock_load or airlock_cycle"
                self.injected.add("B")
                self.fault_pending = True
                self.exception("B", "Airlock spray-cycle fault", "open")
                return None
            if ex == "D":
                if ("D" in self.injected or self.phase not in ("order_released", "kardex_present", "picking")
                        or any(p["item"] == "item_b" for p in self.world.picks)):
                    return "exception D can be injected until the YuMi picks HU-24117-02 (order_released, kardex_present or picking)"
                self.injected.add("D")
                kg, _ = self._item_mass0["item_b"]
                self._set_mass("item_b", kg - SHORT_KG)     # dispensed 30 g short: only the wrist sensor can tell
                return None
            return f"unknown exception {ex}"
        if cmd == "resolve":
            if c.get("exception") != "B" or self.phase != "airlock_fault":
                return "resolve B applies while the airlock is in fault"
            self.resolved.add("B")
            return None
        if cmd == "camera":
            if c.get("name") not in CAMERAS:
                return f"unknown camera {c.get('name')}"
            self.camera = c["name"]
            return None
        if cmd == "auto":
            self.auto = bool(c.get("on"))
            if self.auto and self.awaiting:
                self.await_since = min(self.await_since or self.t, self.t)
            return None
        if cmd == "speed":
            x = c.get("x")
            if x not in (1, 2, 4):
                return "speed must be 1, 2 or 4"
            self.speed = x
            return None
        return f"unknown command {cmd}"

    # ------------------------------------------------------------ protocol state
    def hello(self):
        return {"type": "hello", "version": 3, "scenario": "warehouse-to-cleanroom", "cameras": CAMERAS, "robots": ROBOTS}

    def payload_checks(self, where):
        """The YuMi's grasp and weight check of each handling unit at one place, from its sensors:
        the latest successful grasp of each item there, measured gross weight against EWM's (C04)."""
        out = []
        for item, hu, lot, gross in ITEMS:
            recs = [p for p in self.world.picks if p["item"] == item and p["where"] == where]
            if not recs:
                continue
            r = recs[-1]
            ok = r["ok"] and abs(r["kg"] - gross) <= WEIGHT_TOL * gross
            out.append({"loadId": hu, "lot": lot, "measuredKg": r["kg"], "expectedKg": gross, "gripN": r["gripN"],
                        "attempts": r["attempt"], "grasp": bool(r["ok"]), "result": "PASS" if ok else "FAIL"})
        return out

    def door_state(self, name):
        W = self.world
        ax = W.door[name]
        if W.door_lock:
            return "LOCKED"
        if ax.moving:
            return "OPENING" if (ax.target or 0) > 0.5 else "CLOSING"
        return "OPEN" if ax.pos > 1.0 else "CLOSED"

    def robot_list(self):
        W = self.world
        out = []
        for rid, kind, nav in ((MOMA, "MOMA", W.moma), (LD, "AMR", W.ld), (STERI, "AMR", W.steri)):
            x, y, yaw = nav.pose()
            r = self.rs[rid]
            st = r["state"]
            if nav.moving and st not in ("DOCKING",):
                st = "DRIVING"
            elif W.charging[rid] and not nav.moving:
                st = "CHARGING"
            out.append({"id": rid, "kind": kind, "x": round(x, 3), "y": round(y, 3), "yaw": round(yaw, 3),
                        "battery": int(round(W.battery[rid])), "state": st, "node": r["node"], "task": r["task"],
                        "powerW": int(round(W.power_w[rid])), "energyWh": round(W.energy_wh[rid], 2)})
            if rid == MOMA:
                out[-1]["gripper"] = {"forceN": round(W.arm.grip_force(), 1), "gapMm": round(W.arm.jaw_gap() * 1000, 1),
                                      "lastCheck": W.picks[-1] if W.picks else None}
        out.append({"id": KARDEX, "kind": "VLM", **self.rs[KARDEX]})
        out.append({"id": HPLC, "kind": "INSTRUMENT", **self.rs[HPLC]})
        f = self.ebr.filler      # PackML state of the Line 2 filler, from the batch record
        out.append({"id": "FILLER-L2", "kind": "FILLER", "state": f["state"],
                    "task": f"24-117, {f['filled']:,} of {f['target']:,} vials" if f["state"] != "IDLE" else ""})
        return out

    def state(self):
        lots = [{"lot": b["batch"], "material": b["material"],
                 "status": "HOLD" if b["status"] == "restricted" else "RELEASED"} for b in self.erp.batches]
        return {"type": "state", "t": round(self.t, 2), "speed": self.speed, "auto": self.auto, "camera": self.camera,
                "phase": self.phase, "outcome": self.outcome, "orders": [dict(o) for o in self.orders],
                "checkpoints": dict(self.checkpoints), "awaiting": list(self.awaiting), "robots": self.robot_list(),
                "doors": [{"id": d, "state": self.door_state(d)} for d in ("AL-OUT", "AL-IN")],
                "airlock": {"step": self.al_step, "remaining": round(max(0.0, self.al_end - self.t), 1)},
                "lots": lots, "stock": self.stock(), "exceptions": [dict(e) for e in self.exceptions], "erp": self.erp.snapshot(),
                "injected": sorted(self.injected), "dispatchBlock": self.blocked,
                "warehouse": self.wh.snapshot(), "mes": self.ebr.snapshot(), "qms": self.qms.snapshot()}
