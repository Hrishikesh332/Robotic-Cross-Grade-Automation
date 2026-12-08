"""The physical world: MuJoCo model + data, controllers and robot skills.

Everything that moves is driven through actuators (wheels, arm joints, grippers, lift, tray, doors,
carriage, pusher). Equality welds act as latches (cart docks, grasp adhesion, sample box on the
Sterimove). Two hand-overs by people are animated kinematically, as people are not simulated:
the line operator putting the sample box on the Sterimove, and the QC coordinator taking it.
The roller transfers of the LD-90's tote (pick face, booth hatch) and the dispensing operator
taking it onto the bench are animated the same way.
The airlock's unpack station removes the outer layers the same way (a machine not modelled in detail).

Skills are generators for the scenario scheduler: they yield a float (wait seconds) or a callable
(wait until it returns True).
"""
from __future__ import annotations

import math

import mujoco
import numpy as np

import scene
import warehouse
from control import ARM_HOME, Arm, Axis, DiffDrive, latch_off, latch_on, latched, quintic, wrap, yaw_of

CTRL_DT = 0.01


class World:
    def __init__(self):
        self.m = mujoco.MjModel.from_xml_string(scene.build_xml())
        self.d = mujoco.MjData(self.m)
        self.substeps = max(1, round(CTRL_DT / self.m.opt.timestep))
        self._eq_data0 = self.m.eq_data.copy()
        self._geom_rgba0 = self.m.geom_rgba.copy()
        self.mist_geoms = [self.m.geom("mist").id] + [self.m.geom(f"mist_{i}").id for i in range(6)]
        self.lamp = {"AL-OUT": self.m.geom("door_out_lamp").id, "AL-IN": self.m.geom("door_in_lamp").id}
        self.hplc_led = self.m.geom("hplc_led").id
        self.wiper = self.m.body("wiper").mocapid[0]
        self.reset()

    # ------------------------------------------------------------ setup
    def reset(self):
        m, d = self.m, self.d
        mujoco.mj_resetData(m, d)
        m.eq_data[:] = self._eq_data0
        m.geom_rgba[:] = self._geom_rgba0
        d.eq_active[:] = m.eq_active0
        self.moma = DiffDrive(m, d, "moma", "moma_wl", "moma_wr", 0.1, 0.44, vmax=0.6, wmax=0.65)
        self.steri = DiffDrive(m, d, "sterimove", "steri_wl", "steri_wr", 0.1, 0.40, vmax=0.75, wmax=0.75)
        self.ld = DiffDrive(m, d, "ld90", "ld_wl", "ld_wr", 0.1, 0.40, vmax=1.0, wmax=0.9)
        self.navs = {"YUMI-MOMA-1": self.moma, "STERIMOVE-1": self.steri, "LD90-1": self.ld}
        self.arm = Arm(m, d, "l")
        self.arm_r = Arm(m, d, "r")
        self.lift = Axis(m, d, "kardex_lift", 0.32)
        self.tray = Axis(m, d, "kardex_tray", 0.22)
        self.door = {"AL-OUT": Axis(m, d, "door_out", 0.45), "AL-IN": Axis(m, d, "door_in", 0.45)}
        self.carriage = Axis(m, d, "carriage", 0.55)
        self.pusher = Axis(m, d, "pusher", 0.22)
        self.arm.set_now(ARM_HOME["l"])
        self.arm_r.set_now(ARM_HOME["r"])
        self.lift.set(scene.TRAY_HIGH_Z, now=True)
        self.tray.set(0.0, now=True)
        for a in self.door.values():
            a.set(0.0, now=True)
        self.carriage.set(0.0, now=True)
        self.pusher.set(0.0, now=True)
        self.anims = []
        self.door_lock = False
        self.mist_on = False
        self.hplc_state = "IDLE"
        self.wiper_pos = np.array([scene.CARRIAGE_MID_X, 0.0, 1.95])
        self.battery = {"YUMI-MOMA-1": 84.0, "STERIMOVE-1": 91.0, "LD90-1": 77.0}
        self.charging = {"YUMI-MOMA-1": True, "STERIMOVE-1": True, "LD90-1": True}
        self.t = 0.0
        mujoco.mj_forward(m, d)
        for _ in range(int(0.8 / CTRL_DT)):     # let everything settle on its wheels and shelves
            self._tick()
        self.t = 0.0

    # ------------------------------------------------------------ stepping
    def step(self, dt):
        n = max(1, int(round(dt / CTRL_DT)))
        for _ in range(n):
            self._tick()

    def _tick(self):
        m, d = self.m, self.d
        for c in (self.moma, self.steri, self.ld, self.arm, self.arm_r, self.lift, self.tray, self.carriage, self.pusher, *self.door.values()):
            c.update(CTRL_DT)
        self._update_anims()
        self._update_visuals()
        self._update_batteries()
        for _ in range(self.substeps):
            mujoco.mj_step(m, d)
            self._hold_anims()
        self.t += CTRL_DT

    def _update_batteries(self):
        for rid, nav in self.navs.items():
            if self.charging[rid] and not nav.moving:
                self.battery[rid] = min(100.0, self.battery[rid] + 0.25 * CTRL_DT)
            else:
                self.battery[rid] = max(5.0, self.battery[rid] - (0.004 + 0.06 * abs(nav.v)) * CTRL_DT)

    def _update_visuals(self):
        m = self.m
        t = self.t
        for g in self.mist_geoms:
            a = 0.0
            if self.mist_on:
                a = 0.42 + 0.12 * math.sin(t * 9.0 + g)
            m.geom_rgba[g][3] = a
        for name, gid in self.lamp.items():
            ax = self.door[name]
            if self.door_lock:
                on = int(t * 2.5) % 2 == 0
                m.geom_rgba[gid] = (1.0, 0.65, 0.1, 1.0) if on else (0.35, 0.2, 0.05, 1.0)
            elif ax.pos > 0.05:
                m.geom_rgba[gid] = (0.2, 0.95, 0.4, 1.0)
            else:
                m.geom_rgba[gid] = (0.95, 0.15, 0.15, 1.0)
        if self.hplc_state == "RUNNING":
            on = int(t * 2) % 2 == 0
            m.geom_rgba[self.hplc_led] = (0.25, 0.55, 1.0, 1.0) if on else (0.1, 0.2, 0.4, 1.0)
        else:
            m.geom_rgba[self.hplc_led] = (0.3, 1.0, 0.55, 1.0)
        self.d.mocap_pos[self.wiper] = self.wiper_pos

    # ------------------------------------------------------------ kinematic hand-overs
    def _free_adr(self, body):
        j = self.m.body(body).jntadr[0]
        return self.m.jnt_qposadr[j], self.m.jnt_dofadr[j]

    def animate_body(self, body, points, duration, release=True):
        """Carry a free body along a polyline (people / unpack station). Holds orientation."""
        qa, da = self._free_adr(body)
        pts = [self.d.qpos[qa:qa + 3].copy()] + [np.asarray(p, float) for p in points]
        seg = np.array([np.linalg.norm(pts[i + 1] - pts[i]) for i in range(len(pts) - 1)])
        a = {"body": body, "qa": qa, "da": da, "pts": pts, "cum": np.concatenate([[0], np.cumsum(seg)]),
             "quat": self.d.qpos[qa + 3:qa + 7].copy(), "t": 0.0, "T": duration, "release": release, "done": False}
        self.anims.append(a)
        return a

    def _anim_point(self, a):
        s = quintic(a["t"] / a["T"]) * a["cum"][-1]
        i = int(np.searchsorted(a["cum"], s, side="right") - 1)
        i = min(max(i, 0), len(a["pts"]) - 2)
        L = a["cum"][i + 1] - a["cum"][i]
        u = 0.0 if L < 1e-9 else (s - a["cum"][i]) / L
        return a["pts"][i] + (a["pts"][i + 1] - a["pts"][i]) * u

    def _update_anims(self):
        for a in self.anims:
            if "eq" in a:
                a["t"] = min(a["t"] + CTRL_DT, a["T"])
                i = a["eq"]
                self.m.eq_data[i][5] = a["z0"] + a["dz"] * quintic(a["t"] / a["T"])
                if a["t"] >= a["T"]:
                    a["done"] = True
                continue
            a["t"] = min(a["t"] + CTRL_DT, a["T"])
            if a["t"] >= a["T"]:
                a["done"] = True
        self.anims = [a for a in self.anims if not a["done"] or (("eq" not in a) and not a["release"] and a.setdefault("hold", True))]

    def _hold_anims(self):
        d = self.d
        for a in self.anims:
            if "eq" in a:
                continue
            p = self._anim_point(a) if not a["done"] else a["pts"][-1]
            d.qpos[a["qa"]:a["qa"] + 3] = p
            d.qpos[a["qa"] + 3:a["qa"] + 7] = a["quat"]
            d.qvel[a["da"]:a["da"] + 6] = 0.0

    def anim_done(self, a):
        return a["done"]

    def ramp_weld_z(self, eq_name, dz, duration):
        i = self.m.equality(eq_name).id
        a = {"eq": i, "z0": float(self.m.eq_data[i][5]), "dz": dz, "t": 0.0, "T": duration, "done": False}
        self.anims.append(a)
        return a

    # ------------------------------------------------------------ geometry helpers
    def body_pos(self, name):
        return self.d.body(name).xpos.copy()

    def pose(self, rid):
        return self.navs[rid].pose()

    def local_to_world(self, nav, lx, ly, z):
        x, y, yaw = nav.pose()
        c, s = math.cos(yaw), math.sin(yaw)
        return np.array([x + c * lx - s * ly, y + s * lx + c * ly, z])

    def local_dir(self, nav, lx, ly):
        _, _, yaw = nav.pose()
        c, s = math.cos(yaw), math.sin(yaw)
        return (c * lx - s * ly, s * lx + c * ly)

    def item_on(self, item, surface_body, tol=0.06):
        """True if the item rests on (is supported by) a geom of the given body."""
        d, m = self.d, self.m
        ib = m.body(item).id
        sb = m.body(surface_body).id
        for k in range(d.ncon):
            c = d.contact[k]
            b1, b2 = m.geom_bodyid[c.geom1], m.geom_bodyid[c.geom2]
            if {b1, b2} == {ib, sb}:
                return True
        return False

    # ------------------------------------------------------------ skills (generators)
    CART_SLOTS = [(-0.03, 0.40), (0.09, 0.40)]      # MoMa-local positions on CART-W-07 shelf
    PLATE_SLOTS = [0.07, -0.07]                       # world y on the airlock transfer plate

    def skill_drive(self, nav, waypoints, final_yaw=None, creep=False):
        nav.go(waypoints, final_yaw, creep)
        yield lambda: nav.arrived

    def skill_pick_place(self, item, grasp_eq, pick_dir, place_pos, place_dir):
        """YuMi left arm: pick an item from where it is (perceived pose) and place it at place_pos."""
        arm = self.arm
        down = Arm.down_frame
        p = self.body_pos(item) + np.array([0, 0, 0.01])
        Rp, Rq = down(pick_dir), down(place_dir)
        q_pre, _, _ = arm.solve(p + [0, 0, 0.13], Rp)
        q_grasp, _, _ = arm.solve(p, Rp, seeds=[q_pre], start=q_pre)
        arm.open()
        arm.move_to(q_pre)
        yield lambda: arm.settled(0.03)
        arm.move_to(q_grasp, 0.9)
        yield lambda: arm.settled(0.01)
        yield 0.15
        arm.close()
        yield 0.45
        latch_on(self.m, self.d, grasp_eq)
        q_lift, _, _ = arm.solve(p + [0, 0, 0.16], Rp, seeds=[q_grasp], start=q_grasp)
        arm.move_to(q_lift, 0.9)
        yield lambda: arm.settled(0.03)
        place = np.asarray(place_pos, float)
        q_pp, _, _ = arm.solve(place + [0, 0, 0.16], Rq, seeds=[q_lift], start=q_lift)
        q_pl, _, _ = arm.solve(place, Rq, seeds=[q_pp], start=q_pp)
        arm.move_to(q_pp)
        yield lambda: arm.settled(0.03)
        arm.move_to(q_pl, 0.9)
        yield lambda: arm.settled(0.01)
        yield 0.1
        latch_off(self.m, self.d, grasp_eq)
        arm.open()
        yield 0.4
        arm.move_to(q_pp, 0.8)
        yield lambda: arm.settled(0.04)

    def skill_arm_home(self):
        self.arm.move_to(ARM_HOME["l"])
        yield lambda: self.arm.settled(0.03)

    def place_height(self, surface_z):
        # TCP target: grasped 10 mm above the item centre; item rests on its outer layer (2 mm lower)
        ih = scene.ITEM[2] / 2
        return surface_z + ih + 0.002 + 0.01 + 0.004

    def cart_slot(self, i):
        lx, ly = self.CART_SLOTS[i]
        return self.local_to_world(self.moma, lx, ly, self.place_height(scene.SURF_Z))

    def plate_slot(self, i):
        x = self.d.body("carriage").xpos[0]
        return np.array([x, self.PLATE_SLOTS[i], self.place_height(scene.SURF_Z)])

    # sample box hand-overs (people)
    def sample_to_steri(self):
        x, y, yaw = self.steri.pose()
        top = scene.STERI[2] + 0.02 + scene.SAMPLE_BOX[2] / 2 + 0.002
        cur = self.body_pos("sample_box")
        a = self.animate_body("sample_box", [cur + [0, 0, 0.12], [x, y, top + 0.15], [x, y, top]], 2.2, release=False)
        yield lambda: a["done"]
        self.anims.remove(a)
        latch_on(self.m, self.d, "sample_on_steri")

    def sample_to_bench(self):
        latch_off(self.m, self.d, "sample_on_steri")
        bx, by = scene.RECEIPT_BENCH
        cur = self.body_pos("sample_box")
        top = 0.902 + scene.SAMPLE_BOX[2] / 2 + 0.003
        a = self.animate_body("sample_box", [cur + [0, 0, 0.18], [bx, by + 0.05, top + 0.12], [bx, by + 0.05, top]], 2.2, release=True)
        yield lambda: a["done"]

    # LD-90 tote transfers: roller top <-> station (machines not modelled in detail), operator to the bench
    def _tote_top(self):
        return warehouse.DECK_Z + warehouse.TOTE[2] / 2 + 0.003

    def tote_onto_ld(self):
        x, y, _ = self.ld.pose()
        a = self.animate_body("tote", [[x, y, self._tote_top()]], 2.4, release=False)
        yield lambda: a["done"]
        self.anims.remove(a)
        latch_on(self.m, self.d, "tote_on_ld90")

    def tote_to_hatch(self):
        latch_off(self.m, self.d, "tote_on_ld90")
        hx, hy = warehouse.HATCH
        a = self.animate_body("tote", [[hx, hy, self._tote_top()]], 2.4, release=True)
        yield lambda: a["done"]

    def tote_to_bench(self):
        bx, by, bz = warehouse.BOOTH_BENCH
        cur = self.body_pos("tote")
        top = bz + warehouse.TOTE[2] / 2 + 0.003
        a = self.animate_body("tote", [cur + [0, 0, 0.25], [bx, by - 0.05, top + 0.25], [bx, by - 0.05, top]], 3.0, release=True)
        yield lambda: a["done"]
