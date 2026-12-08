"""The use case, run through all layers: warehouse to cleanroom manufacturing and back (PROTOCOL.md v3).

A small cooperative scheduler runs generator processes against simulated time. A process yields
a number (wait that many sim seconds) or a callable (wait until it returns True). Commands from the
UI set flags the processes wait on. Every layer message goes through the Bus with its connection id.
"""
from __future__ import annotations

import math

import scene
import warehouse
from control import latch_off, latch_on
from sitedata import DATA as SITE, RECIPE, ZONES, condition_text, date_check, limit_text, param, recipe_param
from layers import Bus
from layers.backbone import Backbone
from layers.building import Building
from layers.erp import ERP
from layers.fleet import Fleet
from layers.lab import Lab
from layers.lims import LIMS
from layers.mes import MES
from layers.orchestrator import Orchestrator
from layers.people import People
from layers.robots import Robots
from layers.wcs import WCS
from layers.wms import WMS
from world import World

MOMA, STERI, KARDEX, HPLC, LD = "YUMI-MOMA-1", "STERIMOVE-1", "KARDEX-1", "HPLC-1", "LD90-1"
CAMERAS = ["focus", "overview", "warehouse", "inventory", "kardex", "moma", "ld90", "airlock", "sterimove", "line", "lab"]
ROBOTS = [
    {"id": MOMA, "model": "ABB YuMi IRB 14000 on mobile base", "vendor": "ABB"},
    {"id": LD, "model": "Omron LD-90 with roller top (warehouse AMR)", "vendor": "Omron"},
    {"id": STERI, "model": "Stäubli Sterimove cleanroom AMR", "vendor": "Stäubli"},
    {"id": KARDEX, "model": "Kardex Remstar vertical lift module", "vendor": "Kardex"},
    {"id": HPLC, "model": "HPLC system (at-line QC lab)", "vendor": "Lab instrument"},
]
DEFAULT_USERS = {"1a": "wh-op-017", "1c": "line-op-022", "2a": "line-op-022", "2b": "qc-coord-004", "3": "qc-rev-011",
                 "Q1": "wh-op-017"}
_, _RT_DATE, _RT_DAYS = date_check("L2402-11")
AWAIT = {
    "1a": ("Warehouse operator", "Release cart to transport",
           [("Cart CART-W-07, seal T-77104", "scanned"), ("Lots scanned", "2 of 2"),
            ("Handling units", "HU-24117-01, HU-24117-02 (KC-40)"),
            ("Gross mass per item", "0.175 / 0.225 kg (YuMi limit 0.45 kg)"),
            ("Lot status L2410-05 / L2402-11", "RELEASED / RELEASED"),
            ("Retest L2402-11", f"{_RT_DATE}: {_RT_DAYS} days left, after planned goods issue"),
            ("Kardex zone WH-AMB", f"20.4 °C, 41 % RH (limit {condition_text('SC-CRT')})"),
            ("Destination", "Line 2 via MAL-2")]),
    "1c": ("Line operator", "Accept delivery at Line 2",
           [("Seal T-77104", "intact"), ("Identity M-10458 / M-20817", "matched"),
            ("Airlock cycle record 1b", f"complete: {RECIPE['id']} v{RECIPE['version']}, all values in range"),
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
           ("System suitability", "RSD 0.6 %, symmetry 1.1, plates 8,400: passed"), ("Audit trail", "reviewed"),
           ("Instrument HPLC-1", "qualified, PQ valid to 2027-04-08")]),
    "Q1": ("Warehouse operator", "Accept cart into quarantine Q1",
           [("Cart CART-W-07", "at Q1"), ("Lot L2402-11", "QA HOLD"), ("Seal T-77104", "intact")]),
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
ITEMS = (("item_a", "grasp_a"), ("item_b", "grasp_b"))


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
        self.store = None       # optional history store (store.py); it only observes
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
        self.fleet.header = {k: 0 for k in self.fleet.header}
        self.t_start = None
        self.procs = []
        self.main = None
        self.phase, self.outcome = "idle", None
        self.checkpoints = {k: "pending" for k in ("1a", "1b", "1c", "2a", "2b", "3")}
        self.awaiting = []
        self.await_since = None
        self.decision = {}
        self.orders = []
        self.exceptions = []
        self.injected = set()
        self.fault_pending = False
        self.resolved = set()
        self.preemptible = False
        self.unpacked = False
        self.al_step, self.al_end = "IDLE", 0.0
        self.tote_at = "WH-P1"        # where EWM has handling unit TOTE-0412: WH-P1, LD90-1, WH-SAMP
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
            self.decision[cp] = {"user": DEFAULT_USERS[cp], "accepted": True}
            self.awaiting, self.await_since = [], None
            if self.store:
                self.store.action({"1c": "accept", "2b": "accept", "3": "approve"}.get(cp, "sign"), cp, DEFAULT_USERS[cp], auto=True)

    # ------------------------------------------------------------ helpers for the flows
    def set_phase(self, ph):
        self.phase = ph
        if self.store:
            self.store.phase(ph)

    def ask(self, cp):
        role, title, checks = AWAIT[cp]
        self.awaiting = [{"checkpoint": cp, "role": role, "title": title,
                          "checks": [{"label": a, "value": b} for a, b in checks]}]
        self.await_since = self.t
        if cp in self.checkpoints:
            self.checkpoints[cp] = "ready"

    def wait_decision(self, cp):
        return lambda: cp in self.decision

    def order(self, oid, leg, carrier, status, priority="P2"):
        for o in self.orders:
            if o["id"] == oid:
                o["status"] = status
                return
        self.orders.append({"id": oid, "leg": leg, "carrier": carrier, "status": status, "priority": priority})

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
        for i, (item, eq) in enumerate(ITEMS):
            self.set_robot(MOMA, "PICKING", task=f"Picking item {i + 1} of 2 onto CART-W-07")
            yield from W.skill_pick_place(item, eq, W.local_dir(W.moma, 0, 1), W.cart_slot(i), W.local_dir(W.moma, 1, 0))
            self.preemptible = True
            yield 0.1
            self.preemptible = False
        yield from W.skill_arm_home()
        self.set_robot(MOMA, "WAITING", task="CART-W-07 loaded, sealed T-77104")
        self.robots.c10_picked()
        self.spawn(self.kardex_store(), "kardex")
        yield 0.4
        self.fleet.c11_confirm()
        yield 0.4
        self.wms.c12_await()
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
        for i, (item, eq) in enumerate(ITEMS):
            self.set_robot(MOMA, "UNLOADING", task=f"Item {i + 1} of 2 onto the airlock table")
            yield from W.skill_pick_place(item, eq, W.local_dir(W.moma, 1, 0), W.plate_slot(i), (0.0, 1.0))
        yield from W.skill_arm_home()
        self.set_robot(MOMA, "WAITING", task="Unloaded at AL-OUT")
        self.robots.c20_unloaded()
        yield 0.5
        self.fleet.c21_load_complete()
        self.checkpoints["1a"] = "done"
        yield from self.airlock_close_outer()
        yield from self.airlock_cycle()
        record = airlock_record(repeated="B" in self.injected)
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
        a = W.ramp_weld_z("dock_cart_d", 0.015, 1.0)
        yield lambda: a["done"]
        yield from self.drive(STERI, [(14.9, 0.0, "rev"), (14.9, 1.55), (17.2, 1.55)], 0.0, node="L2", task="Carrying CART-D-03 to L2")
        a = W.ramp_weld_z("dock_cart_d", -0.015, 1.0)
        yield lambda: a["done"]
        latch_off(W.m, W.d, "dock_cart_d")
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
            self.checkpoints["1c"] = "signed"
            yield 0.5
            yield from self.flow_return("rejected")
            return
        self.people.c30_accept1c(dec["user"])
        self.checkpoints["1c"] = "signed"
        yield 0.4
        self.mes.c31_accepting(self.backbone, dec["user"])
        yield 0.3
        self.mes.c32_accepted()
        yield 0.3
        self.wms.c33_goods_movement(self.erp)
        yield 0.3
        self.mes.c34_confirm(self.erp)
        self.checkpoints["1c"] = "done"
        yield from self.flow_sample()
        yield from self.flow_return("delivered")

    def airlock_cycle(self):
        W = self.world
        self.set_phase("airlock_cycle")
        self.checkpoints["1b"] = "ready"
        steps = [("SPRAY", 6.0), ("WIPE", 6.0), ("UNPACK", 5.0)]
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
        while self.t < t0 + dur:
            if self.fault_pending:
                W.mist_on = False
                W.wiper_pos = park
                return False
            s = (self.t - t0) / dur
            if name == "SPRAY":
                W.mist_on = True
            elif name == "WIPE":
                x0 = scene.CARRIAGE_MID_X
                if s < 0.15:
                    W.wiper_pos = [x0 - 0.3, 0.0, 1.95 - (1.95 - 1.125) * s / 0.15]
                elif s < 0.85:
                    u = (s - 0.15) / 0.7
                    W.wiper_pos = [x0 - 0.3 + 0.6 * (1 - abs(1 - 2 * ((u * 2) % 1))), 0.0, 1.125]
                else:
                    W.wiper_pos = [x0 - 0.3, 0.0, 1.125 + (1.95 - 1.125) * (s - 0.85) / 0.15]
            elif name == "UNPACK" and not self.unpacked and s > 0.05:
                self.unpacked = True
                bx, by = scene.BIN_XY
                for k, (bag, eq) in enumerate((("bag_a", "bag_a"), ("bag_b", "bag_b"))):
                    latch_off(W.m, W.d, eq)
                    p = W.body_pos(bag)
                    W.animate_body(bag, [p + [0, 0, 0.18], [bx - 0.05 + 0.1 * k, by, 1.0], [bx - 0.05 + 0.1 * k, by, 0.6]], 3.2)
            yield 0.05
        W.mist_on = False
        W.wiper_pos = park
        return True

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
        self.set_robot(LD, "LOADING", task="Roller transfer: TOTE-0412 onto the deck")
        yield from W.tote_onto_ld()
        self.tote_at = LD
        self.set_robot(LD, task="TOTE-0412 loaded, 50 KC-40")
        self.robots.w3_ld_loaded()
        yield 0.3
        ax, ay = warehouse.X_AISLE
        yield from self.drive(LD, [(ax, ay, "rev"), P["WH-SAMP"][:2]], P["WH-SAMP"][2], node="WH-SAMP",
                              task="TOTE-0412 to the dispensing booth")
        self.set_robot(LD, "UNLOADING", task="Roller transfer into the WH-SAMP hatch")
        yield from W.tote_to_hatch()
        self.robots.w4_ld_delivered()
        self.order("WT-7790", "WH-P1 → dispensing booth WH-SAMP", LD, "DELIVERED")
        yield 0.3
        self.fleet.w5_ld_confirm()
        self.tote_at = "WH-SAMP"
        yield 0.2
        self.wms.w6_tote_relocated(self.backbone)
        self.spawn(W.tote_to_bench(), "tote-bench")
        cx, cy, cyaw = P["CH-L"]
        yield from self.drive(LD, [(ax, ay), (cx, cy, "rev")], cyaw, node="CH-L", task="Back to its charger")
        W.charging[LD] = True
        self.set_robot(LD, "CHARGING", task="")

    def stock(self):
        """Live stock by location: site_data.json lots, ERP batch status, and where TOTE-0412 is."""
        held = {b["batch"] for b in self.erp.batches if b["status"] == "restricted"}
        out = []
        for lot in SITE["lots"]:
            row = {"location": lot["location"], "lot": lot["lot"], "material": lot["material"], "qty": lot["qty"],
                   "uom": SITE_UOM.get(lot["material"]), "status": "blocked" if lot["lot"] in held else lot["status"]}
            if lot["lot"] == warehouse.TOTE_LOT and self.tote_at != "WH-P1":
                row["qty"] = lot["qty"] - warehouse.TOTE_QTY
                out.append(row)
                out.append({**row, "location": self.tote_at, "qty": warehouse.TOTE_QTY, "hu": warehouse.TOTE_ID})
                continue
            out.append(row)
        return out

    def _update_status_labels(self):
        """Colour each lot's shelf label by its live status (a QA hold turns it red)."""
        held = {b["batch"] for b in self.erp.batches if b["status"] == "restricted"}
        m = self.world.m
        for lot in SITE["lots"]:
            st = "blocked" if lot["lot"] in held else lot["status"]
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
        self.set_phase("testing")
        yield 0.4
        self.lab.s14_run()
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

    # ------------------------------------------------------------ and back
    def flow_return(self, outcome):
        W = self.world
        self.set_phase("returning")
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
        yield lambda: p1 not in self.procs and p2 not in self.procs and restock not in self.procs
        for rid in (MOMA, STERI):
            W.charging[rid] = True
            self.set_robot(rid, "CHARGING", task="")
        for o in self.orders:
            if o["status"] not in ("DIVERTED",):
                o["status"] = "CLOSED"
        self.outcome = outcome
        self.set_phase("closed")

    # ------------------------------------------------------------ exception A: lot on QA hold in transit
    def flow_divert(self):
        W = self.world
        self.exception("A", "Lot L2402-11 on QA hold in transit", "open")
        self.erp.a1_hold_to_wms()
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
        self.order("TO-004181", "Warehouse → airlock", MOMA, "DIVERTED")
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
        self.wms.a10_holding(self.backbone, user)
        yield 0.3
        self.wms.a11_goods_movement(self.erp)
        self.exception("A", "Lot L2402-11 on QA hold in transit", "resolved")
        self.set_robot(MOMA, "IDLE", task="Parked at Q1")
        self.outcome = "diverted"
        self.set_phase("closed")

    # ------------------------------------------------------------ commands (client → server)
    def command(self, c):
        """Returns None on success or an error string. Accepted actions go to the history store."""
        err = self._command(c)
        if err is None and self.store:
            cmd = c.get("cmd")
            if cmd == "start":
                self.store.start_run()
                self.store.action("start", user="planner-003", detail="ERP releases process order 24-117")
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
            want = {"sign": {"1a": "await_1a", "Q1": "await_quarantine", "2a": "await_2a"},
                    "accept": {"1c": "await_1c", "2b": "await_2b"}, "approve": {"3": "await_3"}}[cmd]
            if cp not in want:
                return f"{cmd} does not apply to checkpoint {cp}"
            if self.phase != want[cp]:
                return f"checkpoint {cp} is not awaiting a signature (phase {self.phase})"
            self.decision[cp] = {"user": c.get("user") or DEFAULT_USERS[cp], "accepted": True}
            self.awaiting, self.await_since = [], None
            return None
        if cmd == "reject":
            if str(c.get("checkpoint")) != "1c" or self.phase != "await_1c":
                return "reject applies to checkpoint 1c while it is awaited"
            self.decision["1c"] = {"user": c.get("user") or DEFAULT_USERS["1c"], "accepted": False,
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
                        "battery": int(round(W.battery[rid])), "state": st, "node": r["node"], "task": r["task"]})
        out.append({"id": KARDEX, "kind": "VLM", **self.rs[KARDEX]})
        out.append({"id": HPLC, "kind": "INSTRUMENT", **self.rs[HPLC]})
        return out

    def state(self):
        lots = [{"lot": b["batch"], "material": b["material"],
                 "status": "HOLD" if b["status"] == "restricted" else "RELEASED"} for b in self.erp.batches]
        return {"type": "state", "t": round(self.t, 2), "speed": self.speed, "auto": self.auto, "camera": self.camera,
                "phase": self.phase, "outcome": self.outcome, "orders": [dict(o) for o in self.orders],
                "checkpoints": dict(self.checkpoints), "awaiting": list(self.awaiting), "robots": self.robot_list(),
                "doors": [{"id": d, "state": self.door_state(d)} for d in ("AL-OUT", "AL-IN")],
                "airlock": {"step": self.al_step, "remaining": round(max(0.0, self.al_end - self.t), 1)},
                "lots": lots, "stock": self.stock(), "exceptions": [dict(e) for e in self.exceptions], "erp": self.erp.snapshot()}
