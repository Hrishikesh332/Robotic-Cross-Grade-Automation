"""Low-level physics control: the robots and machines, all driven through MuJoCo actuators.

* DiffDrive: wheel velocity actuators, path following (rotate / drive / rotate, forward or reverse)
* Arm: YuMi damped-least-squares IK on the TCP site (mj_jacSite), joint-space quintic trajectories
       fed to the arm's position actuators; grasp = fingers close + weld latch (adhesion stand-in)
* Axis: rate-limited set-point ramp for a position actuator (Kardex lift / tray, doors, transfer carriage, pusher)
* Latch: switch a weld equality on at the current relative pose (no jump), or off
"""
from __future__ import annotations

import math

import mujoco
import numpy as np

import scene

ARM_HOME = {
    # URDF chain order: joint 1, 2, 7, 3, 4, 5, 6 (YuMi "ready" pose, arms folded in front of the body)
    "l": np.array([-1.20, -1.95, 1.35, 0.55, 0.0, 0.85, 0.0]),
    "r": np.array([1.20, -1.95, -1.35, 0.55, 0.0, 0.85, 0.0]),
}


def wrap(a):
    return (a + math.pi) % (2 * math.pi) - math.pi


def yaw_of(quat):
    w, x, y, z = quat
    return math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))


def quintic(s):
    s = min(max(s, 0.0), 1.0)
    return s * s * s * (10 - 15 * s + 6 * s * s)


# ---------------------------------------------------------------- latches
def latch_on(m, d, eq_name, extra_z=0.0):
    """Activate a weld equality at the bodies' current relative pose."""
    i = m.equality(eq_name).id
    b1, b2 = m.eq_obj1id[i], m.eq_obj2id[i]
    p1, q1 = d.xpos[b1], d.xquat[b1]
    p2, q2 = d.xpos[b2], d.xquat[b2]
    qi = np.zeros(4)
    mujoco.mju_negQuat(qi, q1)
    dp = np.zeros(3)
    mujoco.mju_rotVecQuat(dp, p2 - p1, qi)
    qr = np.zeros(4)
    mujoco.mju_mulQuat(qr, qi, q2)
    dp[2] += extra_z
    m.eq_data[i][0:3] = 0
    m.eq_data[i][3:6] = dp
    m.eq_data[i][6:10] = qr
    m.eq_data[i][10] = 1.0  # torquescale
    d.eq_active[i] = 1


def latch_off(m, d, eq_name):
    d.eq_active[m.equality(eq_name).id] = 0


def latched(m, d, eq_name):
    return bool(d.eq_active[m.equality(eq_name).id])


# ---------------------------------------------------------------- axes (machines)
class Axis:
    """Moves a position actuator's set-point toward a target with a trapezoidal velocity profile."""

    def __init__(self, m, d, act, rate, accel=None):
        self.m, self.d = m, d
        self.a = m.actuator(act).id
        self.j = m.actuator_trnid[self.a][0]
        self.qadr = m.jnt_qposadr[self.j]
        self.rate = rate
        self.accel = accel or 2.0 * rate
        self.v = 0.0
        self.target = None

    def set(self, value, now=False):
        self.target = float(value)
        if now:
            self.v = 0.0
            self.d.ctrl[self.a] = self.target
            self.d.qpos[self.qadr] = self.target

    def update(self, dt):
        if self.target is None:
            return
        c = float(self.d.ctrl[self.a])
        err = self.target - c
        if abs(err) < 1e-9 and abs(self.v) < 1e-9:
            return
        vdes = math.copysign(min(self.rate, math.sqrt(2.0 * self.accel * abs(err))), err)
        dv = self.accel * dt
        self.v += max(-dv, min(dv, vdes - self.v))
        step = self.v * dt
        if abs(step) >= abs(err) or (err * self.v) < 0 and abs(err) < 1e-4:
            self.d.ctrl[self.a] = self.target
            self.v = 0.0
        else:
            self.d.ctrl[self.a] = c + step

    @property
    def pos(self):
        return float(self.d.qpos[self.qadr])

    @property
    def moving(self):
        return self.target is not None and (abs(self.d.ctrl[self.a] - self.target) > 1e-9 or abs(self.v) > 1e-9)

    def done(self, tol=0.01):
        return self.target is None or (abs(self.d.ctrl[self.a] - self.target) < 1e-9 and abs(self.pos - self.target) < tol)


# ---------------------------------------------------------------- mobile bases
class DiffDrive:
    def __init__(self, m, d, body, wl, wr, radius, track, vmax, wmax, accel=0.6, waccel=1.6):
        self.m, self.d = m, d
        self.b = m.body(body).id
        self.al, self.ar = m.actuator(wl).id, m.actuator(wr).id
        self.r, self.track = radius, track
        self.vmax, self.wmax, self.accel, self.waccel = vmax, wmax, accel, waccel
        self.path = []          # list of (x, y, reverse)
        self.final_yaw = None
        self.mode = "idle"
        self.v = self.w = 0.0
        self.odometer = 0.0
        self.creep = False

    # pose
    def pose(self):
        p = self.d.xpos[self.b]
        return float(p[0]), float(p[1]), yaw_of(self.d.xquat[self.b])

    def go(self, waypoints, final_yaw=None, creep=False):
        """waypoints: [(x, y) or (x, y, 'rev')]. final_yaw: rotate in place at the end."""
        self.path = [(w[0], w[1], len(w) > 2 and w[2] == "rev") for w in waypoints]
        self.final_yaw = final_yaw
        self.creep = creep
        self.mode = "drive" if self.path else ("turn" if final_yaw is not None else "idle")

    def stop(self):
        self.path = []
        self.final_yaw = None
        self.mode = "idle"

    @property
    def arrived(self):
        return self.mode == "idle"

    @property
    def moving(self):
        return self.mode != "idle" or abs(self.v) > 0.02

    def _ramp(self, v_cmd, w_cmd, dt):
        dv = self.accel * dt
        dw = self.waccel * dt
        self.v += max(-dv, min(dv, v_cmd - self.v))
        self.w += max(-dw, min(dw, w_cmd - self.w))

    def _corner(self):
        """Heading change needed at the next node (0 if it is the last one)."""
        if len(self.path) < 2:
            return 0.0
        (x0, y0, _), (x1, y1, r1) = self.path[0], self.path[1]
        x, y, yaw = self.pose()
        b0 = math.atan2(y0 - y, x0 - x)
        b1 = math.atan2(y1 - y0, x1 - x0)
        return abs(wrap(b1 - b0 + (math.pi if r1 != self.path[0][2] else 0.0)))

    def update(self, dt):
        x, y, yaw = self.pose()
        v_cmd = w_cmd = 0.0
        vmax = 0.25 if self.creep else self.vmax
        if self.mode == "drive":
            tx, ty, rev = self.path[0]
            dx, dy = tx - x, ty - y
            dist = math.hypot(dx, dy)
            last = len(self.path) == 1
            hdir = yaw + (math.pi if rev else 0.0)
            head = wrap(math.atan2(dy, dx) - hdir)
            along = dist * math.cos(head)
            reached_last = last and (dist < 0.01 or (abs(along) < 0.004 and dist < 0.04))
            if (not last and dist < 0.06) or reached_last:
                self.path.pop(0)
                if not self.path:
                    self.mode = "turn" if self.final_yaw is not None else "idle"
            elif abs(head) > 0.3 and dist > 0.08:
                w_cmd = max(-self.wmax, min(self.wmax, 2.5 * head))
                if abs(w_cmd) < 0.08:
                    w_cmd = math.copysign(0.08, head)
            else:
                sharp = self._corner() > 0.3
                stop_d = abs(along) if (last or sharp) else abs(along) + 1.0
                v = min(vmax, math.sqrt(2 * self.accel * 0.85 * max(stop_d - 0.002, 0.0)) + 0.015)
                v = math.copysign(v, along)
                v_cmd = -v if rev else v
                if dist > 0.08:
                    w_cmd = max(-self.wmax, min(self.wmax, 3.0 * head))
        elif self.mode == "turn":
            err = wrap(self.final_yaw - yaw)
            if abs(err) < 0.004:
                self.mode = "idle"
            else:
                w_cmd = max(-self.wmax, min(self.wmax, 2.5 * err))
                if abs(w_cmd) < 0.05:
                    w_cmd = math.copysign(0.05, err)
        self._ramp(v_cmd, w_cmd, dt)
        if self.mode == "idle":
            self.v = self.w = 0.0
        self.odometer += abs(self.v) * dt
        half = self.track / 2
        self.d.ctrl[self.al] = (self.v - self.w * half) / self.r
        self.d.ctrl[self.ar] = (self.v + self.w * half) / self.r


# ---------------------------------------------------------------- YuMi arm
class Arm:
    VMAX = 1.1   # rad/s on the joint that moves furthest

    def __init__(self, m, d, side):
        self.m, self.d, self.side = m, d, side
        self.jids = [m.joint(f"{j}_{side}").id for j in scene.ARM_JOINTS]
        self.qadr = np.array([m.jnt_qposadr[j] for j in self.jids])
        self.dadr = np.array([m.jnt_dofadr[j] for j in self.jids])
        self.acts = np.array([m.actuator(f"{j}_{side}").id for j in scene.ARM_JOINTS])
        self.grip = [m.actuator(f"grip_{side}_a").id, m.actuator(f"grip_{side}_b").id]
        self.lo = m.jnt_range[self.jids, 0] + 0.02
        self.hi = m.jnt_range[self.jids, 1] - 0.02
        self.site = m.site(f"tcp_{side}").id
        self.gripper_body = m.body(f"gripper_{side}").id
        self.scratch = mujoco.MjData(m)
        self.traj = []          # queue of (q_goal, duration)
        self.cur = None         # (q0, q1, t, T)
        self.grip_target = 0.0
        self.last_err = 0.0

    # ---- state
    def q(self):
        return self.d.qpos[self.qadr].copy()

    def cmd(self):
        return self.d.ctrl[self.acts].copy()

    def set_now(self, q):
        self.d.qpos[self.qadr] = q
        self.d.ctrl[self.acts] = q
        self.traj, self.cur = [], None

    @property
    def busy(self):
        return self.cur is not None or bool(self.traj)

    def tcp(self):
        return self.d.site_xpos[self.site].copy(), self.d.site_xmat[self.site].reshape(3, 3).copy()

    # ---- gripper
    def open(self, w=0.025):
        self.grip_target = w

    def close(self, w=0.021):
        self.grip_target = w

    def gripper_done(self):
        qa = self.d.qpos[self.m.jnt_qposadr[self.m.actuator_trnid[self.grip[0]][0]]]
        return abs(qa - self.grip_target) < 0.002

    # ---- IK
    @staticmethod
    def down_frame(finger_dir):
        """TCP frame: z (approach) pointing down, x (finger stroke) along finger_dir (horizontal)."""
        x = np.array([finger_dir[0], finger_dir[1], 0.0])
        x /= np.linalg.norm(x)
        z = np.array([0.0, 0.0, -1.0])
        y = np.cross(z, x)
        return np.column_stack([x, y, z])

    def solve(self, pos, R, seeds=None, iters=150, start=None):
        m, s = self.m, self.scratch
        s.qpos[:] = self.d.qpos
        pos = np.asarray(pos, float)
        first = self.cmd() if start is None else np.asarray(start, float)
        cands = [first] + ([np.asarray(x, float) for x in seeds] if seeds else []) + [ARM_HOME[self.side], self.cmd()]
        jacp = np.zeros((3, m.nv))
        jacr = np.zeros((3, m.nv))
        best = None
        for q0 in cands:
            q = np.clip(q0.copy(), self.lo, self.hi)
            lam = 0.05
            for _ in range(iters):
                s.qpos[self.qadr] = q
                mujoco.mj_kinematics(m, s)
                mujoco.mj_comPos(m, s)
                p = s.site_xpos[self.site]
                Rc = s.site_xmat[self.site].reshape(3, 3)
                ep = pos - p
                eo = 0.5 * (np.cross(Rc[:, 0], R[:, 0]) + np.cross(Rc[:, 1], R[:, 1]) + np.cross(Rc[:, 2], R[:, 2]))
                err = np.linalg.norm(ep) + 0.1 * np.linalg.norm(eo)
                if np.linalg.norm(ep) < 5e-4 and np.linalg.norm(eo) < 4e-3:
                    break
                mujoco.mj_jacSite(m, s, jacp, jacr, self.site)
                J = np.vstack([jacp[:, self.dadr], 0.4 * jacr[:, self.dadr]])
                e = np.concatenate([ep, 0.4 * eo])
                # damped least squares + small pull toward the seed (keeps the elbow posture natural)
                JJt = J @ J.T + (lam ** 2) * np.eye(6)
                dq = J.T @ np.linalg.solve(JJt, e)
                null = (np.eye(7) - np.linalg.pinv(J) @ J) @ (0.05 * (q0 - q))
                q = np.clip(q + 0.8 * dq + null, self.lo, self.hi)
            s.qpos[self.qadr] = q
            mujoco.mj_kinematics(m, s)
            p = s.site_xpos[self.site]
            Rc = s.site_xmat[self.site].reshape(3, 3)
            ep = np.linalg.norm(pos - p)
            eo = np.linalg.norm(0.5 * (np.cross(Rc[:, 0], R[:, 0]) + np.cross(Rc[:, 1], R[:, 1]) + np.cross(Rc[:, 2], R[:, 2])))
            score = ep + 0.05 * eo + 0.002 * np.linalg.norm(q - cands[0])
            if best is None or score < best[0]:
                best = (score, q.copy(), ep, eo)
            if ep < 1e-3 and eo < 6e-3:
                break
        self.last_err = best[2]
        return best[1], best[2], best[3]

    # ---- motion
    def move_to(self, q, duration=None):
        start = self.traj[-1][0] if self.traj else (self.cur[1] if self.cur else self.cmd())
        if duration is None:
            duration = max(0.5, float(np.max(np.abs(q - start))) / self.VMAX)
        self.traj.append((np.asarray(q, float), duration))

    def update(self, dt):
        if self.cur is None and self.traj:
            q1, T = self.traj.pop(0)
            self.cur = [self.cmd(), q1, 0.0, T]
        if self.cur is not None:
            q0, q1, t, T = self.cur
            t += dt
            self.cur[2] = t
            self.d.ctrl[self.acts] = q0 + (q1 - q0) * quintic(t / T)
            if t >= T:
                self.d.ctrl[self.acts] = q1
                self.cur = None
        for a in self.grip:
            c = self.d.ctrl[a]
            step = 0.05 * dt
            self.d.ctrl[a] = c + max(-step, min(step, self.grip_target - c))

    def settled(self, tol=0.02):
        return not self.busy and float(np.max(np.abs(self.q() - self.cmd()))) < tol
