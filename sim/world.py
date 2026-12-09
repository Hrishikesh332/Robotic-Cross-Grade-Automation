"""The physical world: MuJoCo model + data, controllers and robot skills.

Everything that moves is driven through actuators (wheels, arm joints, grippers, lift, tray, doors,
carriage, pusher, conveyor rollers). The YuMi holds items by friction between its finger pads, and
checks each grasp with its finger touch sensors and the weight with its wrist force sensor. The
LD-90's tote rides on motor-driven rollers from the pick-face stand onto the robot and off into the
booth hatch, stopped by distance sensors. Equality welds act as latches only where a real machine
locks mechanically (cart docks, sample box on the Sterimove).
People are moved kinematically, as they are not simulated: for a hand-over a person walks to the load
at walking pace, lifts it into both hands, carries it and sets it down, then walks back (the line
operator putting the sample box on the Sterimove, the QC coordinator taking it to the receipt
pass-through, the dispensing operator lifting the tote from the hatch onto the bench). Nothing moves
unless a robot, a machine or a person moves it: the airlock's overhead head grips the outer layers,
lifts them and drops them into the waste bin.

Battery charge follows the measured actuator power of each robot (plus its electronics load) against
the energy in its battery pack.

Skills are generators for the scenario scheduler: they yield a float (wait seconds) or a callable
(wait until it returns True).
"""
from __future__ import annotations

import math

import mujoco
import numpy as np

import scene
import warehouse
from control import ARM_HOME, Arm, Axis, Conveyor, DiffDrive, Transfer, latch_off, latch_on, latched, quintic, wrap, yaw_of

CTRL_DT = 0.01
WIPER_V, WIPER_A = 0.8, 2.0     # airlock overhead head: top speed (m/s) and acceleration (m/s²); it never jumps
G = 9.81

# Energy model per robot: battery pack (Wh), always-on electronics (W: controllers, safety scanners,
# PCs, the YuMi controller on the MoMa), drive-train efficiency, and charger power (W).
# Omron LD-90: 72 Ah at 24 V. The other two packs are assumptions of the same class.
POWER = {
    "YUMI-MOMA-1": {"pack_wh": 1500.0, "hotel_w": 140.0, "eff": 0.7, "charger_w": 900.0},
    "STERIMOVE-1": {"pack_wh": 1200.0, "hotel_w": 70.0, "eff": 0.75, "charger_w": 900.0},
    "LD90-1": {"pack_wh": 1730.0, "hotel_w": 55.0, "eff": 0.75, "charger_w": 900.0},
}
# actuator name prefixes that draw from each robot's battery
POWER_ACTS = {"YUMI-MOMA-1": ("moma_", "yumi_joint_", "grip_"), "STERIMOVE-1": ("steri_",), "LD90-1": ("ld_", "ldr_")}


class Person:
    """A person at work, moved kinematically (a mocap body): walks a route at walking pace, turning on the
    spot towards each leg, and carries a load in both hands (the carrying arms show while they do)."""
    WALK, TURN = 0.75, 2.4            # m/s, rad/s

    def __init__(self, m, d, name):
        self.m, self.d, self.name = m, d, name
        b = m.body(name).id
        self.mid = m.body_mocapid[b]
        self.x, self.y = float(m.body_pos[b][0]), float(m.body_pos[b][1])
        self.yaw = yaw_of(m.body_quat[b])
        self.home = (self.x, self.y, self.yaw)
        self.path, self.final_yaw = [], None
        self.rest = [m.geom(f"{name}_{k}").id for k in ("arm_l", "arm_r", "tablet")]
        self.carry = [m.geom(f"{name}_{k}").id for k in ("carry_l", "carry_r")]
        self._write()

    def go(self, points, final_yaw=None):
        self.path = [tuple(map(float, p[:2])) for p in points]
        self.final_yaw = final_yaw

    def go_home(self, via=()):
        self.go([*via, self.home[:2]], self.home[2])

    @property
    def arrived(self):
        return not self.path and self.final_yaw is None

    def carrying(self, on):
        for g in self.rest:
            self.m.geom_rgba[g][3] = 0.0 if on else 1.0
        for g in self.carry:
            self.m.geom_rgba[g][3] = 1.0 if on else 0.0

    def point(self, lx, z, ly=0.0):
        """A point in the person's frame (forward lx, left ly, height z) in world coordinates."""
        c, s = math.cos(self.yaw), math.sin(self.yaw)
        return np.array([self.x + c * lx - s * ly, self.y + s * lx + c * ly, z])

    def update(self, dt):
        if self.path:
            tx, ty = self.path[0]
            dx, dy = tx - self.x, ty - self.y
            dist = math.hypot(dx, dy)
            err = wrap(math.atan2(dy, dx) - self.yaw) if dist > 1e-9 else 0.0
            if dist < 1e-4:
                self.path.pop(0)
            elif dist > 0.05 and abs(err) > 0.02:         # face the leg first; a short step needs no turn
                self.yaw = wrap(self.yaw + max(-self.TURN * dt, min(self.TURN * dt, err)))
            else:
                k = min(1.0, self.WALK * dt / dist)
                self.x += dx * k
                self.y += dy * k
        elif self.final_yaw is not None:
            err = wrap(self.final_yaw - self.yaw)
            if abs(err) < 1e-3:
                self.yaw, self.final_yaw = self.final_yaw, None
            else:
                self.yaw = wrap(self.yaw + max(-self.TURN * dt, min(self.TURN * dt, err)))
        self._write()

    def _write(self):
        self.d.mocap_pos[self.mid] = (self.x, self.y, 0.0)
        self.d.mocap_quat[self.mid] = (math.cos(self.yaw / 2), 0.0, 0.0, math.sin(self.yaw / 2))


def _quat_yaw(q, dyaw):
    """q turned about the vertical by dyaw."""
    out = np.zeros(4)
    mujoco.mju_mulQuat(out, np.array([math.cos(dyaw / 2), 0.0, 0.0, math.sin(dyaw / 2)]), np.asarray(q, float))
    return out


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
        names = [self.m.actuator(i).name for i in range(self.m.nu)]
        self.power_acts = {rid: np.array([i for i, n in enumerate(names) if n.startswith(pre)])
                           for rid, pre in POWER_ACTS.items()}
        self.s_range = {n: self.m.sensor(n).adr[0] for n in warehouse.RANGE_SENSORS}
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
        R = warehouse.ROLLER_R
        self.conv = {"LD90": Conveyor(m, d, [f"ldr_{k}" for k in range(warehouse.LD_ROLLERS)], R),
                     "P1": Conveyor(m, d, [f"p1r_{k}" for k in range(warehouse.STAND_ROLLERS)], R),
                     "HATCH": Conveyor(m, d, [f"hr_{k}" for k in range(warehouse.STAND_ROLLERS)], R)}
        self.transfers = []
        self.anims = []
        self.people = {n: Person(m, d, n) for n in scene.PEOPLE}
        self.door_lock = False
        self.mist_on = False
        self.hplc_state = "IDLE"
        self.wiper_pos = np.array([scene.CARRIAGE_MID_X, 0.0, 1.95])
        self.wiper_v = 0.0
        self.battery = {"YUMI-MOMA-1": 84.0, "STERIMOVE-1": 91.0, "LD90-1": 77.0}
        self.charging = {"YUMI-MOMA-1": True, "STERIMOVE-1": True, "LD90-1": True}
        self.power_w = {rid: 0.0 for rid in POWER}       # electrical power drawn now (W)
        self.energy_wh = {rid: 0.0 for rid in POWER}     # drawn since the run started (Wh)
        self.picks = []          # one record per grasp: item, where, grip force, measured and expected weight
        self.t = 0.0
        mujoco.mj_forward(m, d)
        for _ in range(int(0.8 / CTRL_DT)):     # let everything settle on its wheels and shelves
            self._tick()
        self.t = 0.0
        self.energy_wh = {rid: 0.0 for rid in POWER}

    # ------------------------------------------------------------ stepping
    def step(self, dt):
        n = max(1, int(round(dt / CTRL_DT)))
        for _ in range(n):
            self._tick()

    def _tick(self):
        m, d = self.m, self.d
        for tr in self.transfers:
            tr.update(CTRL_DT)
        self.transfers = [tr for tr in self.transfers if not tr.done]
        for c in (self.moma, self.steri, self.ld, self.arm, self.arm_r, self.lift, self.tray, self.carriage, self.pusher,
                  *self.door.values(), *self.conv.values(), *self.people.values()):
            c.update(CTRL_DT)
        self._update_anims()
        self._update_visuals()
        mech = {rid: 0.0 for rid in POWER}
        for _ in range(self.substeps):
            mujoco.mj_step(m, d)
            self._hold_anims()
            for rid, acts in self.power_acts.items():
                mech[rid] += float(np.sum(np.abs(d.actuator_force[acts] * d.actuator_velocity[acts]))) / self.substeps
        self._update_batteries(mech)
        self.t += CTRL_DT

    def _update_batteries(self, mech):
        """Battery from measured power: motor power (|force x velocity| of every actuator the robot
        drives) through the drive-train efficiency, plus the electronics load, against the pack energy.
        On its charger and standing still, the charger puts energy back."""
        for rid, nav in self.navs.items():
            p = POWER[rid]
            draw = mech[rid] / p["eff"] + p["hotel_w"]
            self.power_w[rid] = draw
            self.energy_wh[rid] += draw * CTRL_DT / 3600.0
            net = (p["charger_w"] - draw) if (self.charging[rid] and not nav.moving) else -draw
            self.battery[rid] = min(100.0, max(5.0, self.battery[rid] + 100.0 * net * CTRL_DT / 3600.0 / p["pack_wh"]))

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
        # the head drives towards where the airlock sequence wants it: speeds up, cruises, slows to a stop there
        cur = self.d.mocap_pos[self.wiper]
        gap = np.asarray(self.wiper_pos, float) - cur
        dist = float(np.linalg.norm(gap))
        if dist < 1e-6:
            self.wiper_v = 0.0
        else:
            self.wiper_v = min(WIPER_V, self.wiper_v + WIPER_A * CTRL_DT, math.sqrt(2 * WIPER_A * dist))
            cur += gap * min(1.0, self.wiper_v * CTRL_DT / dist)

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

    def hold_body(self, body, where):
        """Keep a free body where `where()` says, (position, quaternion), until the hold is dropped
        (release_body): a load in a person's hands or under the airlock head."""
        qa, da = self._free_adr(body)
        a = {"body": body, "qa": qa, "da": da, "follow": where, "done": False}
        self.anims.append(a)
        return a

    def release_body(self, a):
        if a in self.anims:
            self.anims.remove(a)

    def _update_anims(self):
        for a in self.anims:
            if "follow" in a:
                continue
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
            if "follow" in a:
                p, q = a["follow"]()
                d.qpos[a["qa"]:a["qa"] + 3] = p
                d.qpos[a["qa"] + 3:a["qa"] + 7] = q
                d.qvel[a["da"]:a["da"] + 6] = 0.0
                continue
            p = self._anim_point(a) if not a["done"] else a["pts"][-1]
            d.qpos[a["qa"]:a["qa"] + 3] = p
            d.qpos[a["qa"] + 3:a["qa"] + 7] = a["quat"]
            d.qvel[a["da"]:a["da"] + 6] = 0.0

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

    # ------------------------------------------------------------ skills (generators)
    CART_SLOTS = [(-0.03, 0.40), (0.09, 0.40)]      # MoMa-local positions on CART-W-07 shelf
    PLATE_SLOTS = [0.07, -0.07]                       # world y on the airlock transfer plate

    APPROACH = 0.13      # m: pre-grasp height above the grasp point; straight down from there
    RETREAT = 0.16       # m: straight lift after the grasp and before the place
    GRASP_DZ = 0.01      # m: grasp point above the item centre

    def grip_width(self, item):
        """Width across the jaws of what the gripper takes hold of: the bagged container until the
        airlock removes the outer bag, the bare container after."""
        bag = "bag_" + item[-1]
        bagged = latched(self.m, self.d, bag)
        return scene.BAG[0] if bagged else scene.ITEM[0]

    def gross_kg(self, item):
        """Expected weight in the hand: container with contents, plus the outer bag while it is on."""
        bag = "bag_" + item[-1]
        kg = float(self.m.body(item).mass[0])
        if latched(self.m, self.d, bag):
            kg += float(self.m.body(bag).mass[0])
        return kg

    def item_axis(self, item):
        """The item's gripping axis (its local x) in the world, as the arm's camera would see it."""
        x = self.d.body(item).xmat.reshape(3, 3)[:, 0]
        return (float(x[0]), float(x[1]))

    def _wrist_z(self, n=10):
        """Wrist force sensor, vertical component, averaged over n control ticks (call when settled)."""
        acc = []
        for _ in range(n):
            acc.append(float(self.arm.wrist_force_world()[2]))
            yield CTRL_DT
        self._wrist_last = float(np.mean(acc))

    def skill_pick_place(self, item, place_pos, place_dir, where="", tries=2):
        """YuMi left arm, friction grasp. Perceive the item, open, descend on a straight line, squeeze
        with the gripper's force limit, check the grasp on the touch sensors and the jaw gap, lift on a
        straight line and weigh the load on the wrist force sensor (against a tare taken just before),
        then place it and let go. A failed grasp is retried once from a fresh look at the item."""
        arm = self.arm
        width = self.grip_width(item)
        expect = self.gross_kg(item)
        for attempt in range(tries):
            p = self.body_pos(item) + np.array([0.0, 0.0, self.GRASP_DZ])
            q_pre, Rp, _, _ = arm.solve_grasp(p + [0, 0, self.APPROACH], self.item_axis(item))
            down = arm.line(p + [0, 0, self.APPROACH], p, Rp, q_pre)
            arm.open()
            arm.move_to(q_pre)
            yield self.until(lambda: arm.settled(0.03) and arm.gripper_done(), 8.0)
            yield 0.1
            yield from self._wrist_z()
            tare = self._wrist_last
            arm.move_path(down, 1.0)
            yield self.until(lambda: arm.settled(0.006), 3.0)
            yield 0.1
            arm.close()
            t0 = self.t
            yield lambda: (arm.grip_force() >= 0.9 * scene.GRIP_FORCE_N or arm.jaw_gap() < width - 0.01
                           or self.t - t0 > 2.0)
            yield 0.15
            up = arm.line(p, p + [0, 0, self.RETREAT], Rp, down[-1])
            arm.move_path(up, 0.9)
            yield self.until(lambda: arm.settled(0.03), 3.0)
            yield 0.2
            yield from self._wrist_z()
            kg = (self._wrist_last - tare) / G
            ok = arm.holding(width) and self.body_pos(item)[2] > p[2] - self.GRASP_DZ + 0.5 * self.RETREAT
            rec = {"t": round(self.t, 2), "item": item, "where": where, "attempt": attempt + 1, "ok": bool(ok),
                   "gripN": round(arm.grip_force(), 1), "gapMm": round(arm.jaw_gap() * 1000, 1),
                   "kg": round(kg, 3), "expectKg": round(expect, 3)}
            self.picks.append(rec)
            if ok:
                break
            arm.open()       # missed or slipped: let go, back off and look again
            arm.move_path(up[::-1][1:].tolist() + [q_pre], 0.9)
            yield self.until(lambda: arm.settled(0.03) and arm.gripper_done(), 5.0)
        place = np.asarray(place_pos, float)
        # place: keep the measured hold (TCP height above the item centre), so the item lands softly
        hold = float(arm.tcp()[0][2] - self.body_pos(item)[2])
        place = place + [0.0, 0.0, hold - self.GRASP_DZ]
        q_pp, Rq, _, _ = arm.solve_grasp(place + [0, 0, self.RETREAT], place_dir, start=up[-1])
        down = arm.line(place + [0, 0, self.RETREAT], place, Rq, q_pp)
        arm.move_to(q_pp)
        yield self.until(lambda: arm.settled(0.03), 8.0)
        arm.move_path(down, 0.9)
        yield self.until(lambda: arm.settled(0.006), 3.0)
        yield 0.1
        arm.open()
        yield self.until(lambda: arm.gripper_done(), 2.0)
        yield 0.1
        arm.move_path(down[::-1][1:].tolist() + [q_pp], 0.8)
        yield self.until(lambda: arm.settled(0.04), 3.0)

    def until(self, cond, timeout):
        """Wait condition with a time limit, so a blocked motion ends in a check instead of a hang."""
        t0 = self.t
        return lambda: cond() or self.t - t0 > timeout

    def skill_arm_home(self):
        self.arm.move_to(ARM_HOME["l"])
        yield self.until(lambda: self.arm.settled(0.03), 8.0)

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

    # ------------------------------------------------------------ hand-overs by people
    def person_carry(self, who, body, pick, drop, place, depth, height, settle=True, on_lift=None):
        """`who` walks to `pick` (x, y, heading towards the load), lifts `body` into both hands, carries it to
        `drop` (x, y, heading), sets it down with its centre at `place` and walks back. `depth` is the load's
        extent along the person's arms, `height` its height. With settle=False the load is held where it was
        set down (the caller latches it); otherwise it is let go and rests on the surface. `on_lift` runs as
        the hands take the load (to undo a latch that held it in place)."""
        p = self.people[who]
        hx, _, hz = scene.PERSON_HANDS
        lx, lz = 0.16 + 0.03 + depth / 2, hz + 0.045 + height / 2      # load clear of the body, resting on the hands
        p.go([pick[:2]], pick[2])
        yield lambda: p.arrived
        p.carrying(True)
        if on_lift:
            on_lift()
        cur = self.body_pos(body)
        a = self.animate_body(body, [cur + [0, 0, 0.03], p.point(lx, lz)], 0.9, release=False)
        yield lambda: a["done"]
        self.anims.remove(a)
        q0, yaw0 = self.d.body(body).xquat.copy(), p.yaw
        hold = self.hold_body(body, lambda: (p.point(lx, lz), _quat_yaw(q0, p.yaw - yaw0)))
        p.go([drop[:2]], drop[2])
        yield lambda: p.arrived
        self.release_body(hold)
        place = np.asarray(place, float)
        a = self.animate_body(body, [place + [0, 0, 0.04], place], 0.9, release=settle)
        yield lambda: a["done"]
        p.carrying(False)
        p.go_home()
        return a

    def sample_to_steri(self):
        """The line operator takes the sample box from the sampling table and sets it on the Sterimove."""
        x, y, _ = self.steri.pose()
        top = scene.STERI[2] + 0.02 + scene.SAMPLE_BOX[2] / 2 + 0.002
        a = yield from self.person_carry("op_line", "sample_box", (scene.SAMPLE_TABLE[0] - 0.6, scene.SAMPLE_TABLE[1], 0.0),
                                         (x - 0.56, y, 0.0), (x, y, top), scene.SAMPLE_BOX[0], scene.SAMPLE_BOX[2], settle=False)
        self.anims.remove(a)
        latch_on(self.m, self.d, "sample_on_steri")

    def sample_to_bench(self):
        """The QC coordinator lifts the sample box off the Sterimove and sets it in the receipt pass-through."""
        x, y, _ = self.steri.pose()
        top = 0.902 + scene.SAMPLE_BOX[2] / 2 + 0.003
        # stands between the Sterimove's side and the counter, turned towards the counter, and pushes the box
        # 0.2 m beyond the hands into the pass-through
        by = scene.RECEIPT_BENCH[1]
        yaw = -1.0
        drop = np.array([x - 0.54, by + 0.42])
        fwd = np.array([math.cos(yaw), math.sin(yaw)])
        place = np.array([*(drop + (0.16 + 0.03 + scene.SAMPLE_BOX[0] / 2 + 0.2) * fwd), top])
        yield from self.person_carry("qc_coord", "sample_box", (x - 0.62, y, 0.0), (*drop, yaw), place,
                                     scene.SAMPLE_BOX[0], scene.SAMPLE_BOX[2],
                                     on_lift=lambda: latch_off(self.m, self.d, "sample_on_steri"))

    # LD-90 tote transfers on powered rollers, stopped by distance sensors; the operator lifts it to the bench
    def range_m(self, sensor):
        """Distance sensor reading (m), or None when the beam hits nothing."""
        r = float(self.d.sensordata[self.s_range[sensor]])
        return None if r < 0 else r

    def skill_transfer(self, legs, sensor, stop_at):
        tr = Transfer(self.d, legs, self.s_range[sensor], stop_at, warehouse.ROLLER_V)
        self.transfers.append(tr)
        yield lambda: tr.done
        yield lambda: not any(c.moving for c, _ in legs)
        yield 0.3
        return tr

    def tote_onto_ld(self):
        """Pick-face stand rollers push the tote back onto the LD-90's roller top, which pulls it in
        until its distance sensor reads 10 mm to the end stop."""
        c = self.conv
        tr = yield from self.skill_transfer([(c["P1"], 1.0), (c["LD90"], -1.0)], "ld_rear_eye", 0.01)
        return tr

    def tote_to_hatch(self):
        """LD-90 rollers push the tote forward into the booth hatch, whose rollers take it in until the
        hatch's distance sensor shows it centred on the stand."""
        c = self.conv
        tr = yield from self.skill_transfer([(c["LD90"], 1.0), (c["HATCH"], -1.0)], "hatch_eye", 0.03)
        return tr

    def tote_to_bench(self):
        """The dispensing operator lifts the tote off the hatch stand, turns and sets it on the bench."""
        bx, by, bz = warehouse.BOOTH_BENCH
        hx, hy = warehouse.HATCH
        top = bz + warehouse.TOTE[2] / 2 + 0.003
        tx, _, tz = warehouse.TOTE                       # its long side lies along y, along the operator's arms
        yield from self.person_carry("op_dispense", "tote", (hx, hy + 0.58, -math.pi / 2), (bx, hy + 0.6, math.pi / 2),
                                     (bx, by - 0.05, top), tx, tz)
