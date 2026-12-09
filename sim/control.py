"""Low-level physics control: the robots and machines, all driven through MuJoCo actuators.

* DiffDrive: wheel velocity actuators, path following (rotate / drive / rotate, forward or reverse)
* Arm: YuMi damped-least-squares IK on the TCP site (mj_jacSite), smooth trajectories through joint
       waypoints (a straight Cartesian line for approach and retreat), fed to the arm's position
       actuators. The SmartGripper squeezes with a force-limited servo: items are held by friction,
       read back from the finger touch sensors and the wrist force sensor.
* Axis: rate-limited set-point ramp for a position actuator (Kardex lift / tray, doors, transfer carriage, pusher)
* Conveyor / Transfer: motor-driven rollers, and a closed-loop tote transfer that stops on a distance sensor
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


# ---------------------------------------------------------------- roller conveyors
class Conveyor:
    """A section of motor-driven rollers. Every roller has its own velocity motor; they all get the
    same surface speed, ramped. Stopped, the motors hold the rollers (the tote stays put on a moving robot)."""

    def __init__(self, m, d, names, radius, accel=1.0):
        self.d = d
        self.acts = [m.actuator(n).id for n in names]
        self.r = radius
        self.accel = accel
        self.v = 0.0
        self.target = 0.0

    def set(self, v):
        self.target = float(v)

    def update(self, dt):
        dv = self.accel * dt
        self.v += max(-dv, min(dv, self.target - self.v))
        for a in self.acts:
            self.d.ctrl[a] = self.v / self.r

    @property
    def moving(self):
        return abs(self.v) > 1e-6 or abs(self.target) > 1e-6


class Transfer:
    """Moves a tote across one or more conveyor sections until a distance sensor reads `stop_at`:
    full speed, then a braking ramp on the measured distance, then all rollers stop."""

    def __init__(self, d, legs, sensor_adr, stop_at, vmax, accel=0.8, timeout=12.0):
        self.d, self.legs, self.adr = d, legs, sensor_adr
        self.stop_at, self.vmax, self.accel, self.timeout = stop_at, vmax, accel, timeout
        self.t = 0.0
        self.done = False
        self.reading = None

    def update(self, dt):
        if self.done:
            return
        self.t += dt
        r = float(self.d.sensordata[self.adr])
        self.reading = r
        rem = (r - self.stop_at) if r >= 0 else math.inf
        if rem <= 0.001 or self.t > self.timeout:
            for c, _ in self.legs:
                c.v = 0.0
                c.set(0.0)
            self.done = True
            return
        v = min(self.vmax, math.sqrt(2 * self.accel * rem) + 0.01)
        for c, sgn in self.legs:
            c.set(sgn * v)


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
        self.s_touch = [m.sensor(f"touch_{side}_a").adr[0], m.sensor(f"touch_{side}_b").adr[0]]
        self.s_finger = [m.sensor(f"grip_{side}_a").adr[0], m.sensor(f"grip_{side}_b").adr[0]]
        self.s_wrist = m.sensor(f"wrist_force_{side}").adr[0]
        self.wrist_site = m.site(f"wrist_{side}").id
        self.scratch = mujoco.MjData(m)
        self.traj = []          # queue of (joint waypoints, duration)
        self.cur = None         # [points, cumulative length, t, T]
        self.grip_target = scene.GRIP_STROKE
        self.last_err = 0.0
        self.ik_log = []        # (position error m, orientation error rad) of every solve used for a motion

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

    # ---- gripper (force-limited servo fingers; read back through the sensors)
    def open(self, w=scene.GRIP_STROKE):
        self.grip_target = w

    def close(self):
        """Close on whatever is between the jaws: the finger servos stall on it at their force limit."""
        self.grip_target = 0.0

    def finger_pos(self):
        """Measured jaw travel of both fingers (m from closed)."""
        return [float(self.d.sensordata[a]) for a in self.s_finger]

    def jaw_gap(self):
        return sum(self.finger_pos())

    def grip_force(self):
        """Measured squeeze (N): the smaller of the two finger touch sensors."""
        return min(float(self.d.sensordata[a]) for a in self.s_touch)

    def gripper_done(self, tol=0.001):
        return all(abs(p - self.grip_target) < tol for p in self.finger_pos())

    def holding(self, width, min_force=5.0, tol=0.004):
        """An object of the expected width is between the jaws and both fingers press on it."""
        return self.grip_force() >= min_force and abs(self.jaw_gap() - width) < tol

    def wrist_force_world(self):
        """Wrist force sensor reading turned into the world frame (N): what the arm carries below the wrist."""
        R = self.d.site_xmat[self.wrist_site].reshape(3, 3)
        return R @ self.d.sensordata[self.s_wrist:self.s_wrist + 3]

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

    def solve_grasp(self, pos, finger_dir, start=None):
        """IK for a top-down grasp. A parallel gripper is the same turned 180 degrees about its
        approach axis, so both finger directions are tried and the better one is kept (this keeps
        the wrist away from its joint limits). Returns (q, R, position error, orientation error)."""
        start = self.cmd() if start is None else np.asarray(start, float)
        best = None
        for sgn in (1.0, -1.0):
            R = self.down_frame((sgn * finger_dir[0], sgn * finger_dir[1]))
            q, ep, eo = self.solve(pos, R, start=start)
            score = ep + 0.05 * eo + 0.002 * float(np.linalg.norm(q - start))
            if best is None or score < best[0]:
                best = (score, q, R, ep, eo)
        _, q, R, ep, eo = best
        self.last_err = ep
        self.ik_log.append((ep, eo))
        return q, R, ep, eo

    def line(self, p0, p1, R, q0, step=0.01):
        """Joint waypoints for a straight TCP line from p0 to p1 at orientation R (one IK per cm,
        each seeded with the previous one), so approach and retreat stay on the line."""
        p0, p1 = np.asarray(p0, float), np.asarray(p1, float)
        n = max(2, int(math.ceil(np.linalg.norm(p1 - p0) / step)))
        qs, q = [], np.asarray(q0, float)
        for i in range(1, n + 1):
            q, ep, eo = self.solve(p0 + (p1 - p0) * i / n, R, start=q, iters=60)
            qs.append(q)
        self.ik_log.append((ep, eo))
        return np.array(qs)

    # ---- motion
    def _end(self):
        return self.traj[-1][0][-1] if self.traj else (self.cur[0][-1] if self.cur else self.cmd())

    def tcp_at(self, q):
        """Forward kinematics of the TCP for arm joints q (the rest of the robot where it is now)."""
        s = self.scratch
        s.qpos[:] = self.d.qpos
        s.qpos[self.qadr] = q
        mujoco.mj_kinematics(self.m, s)
        return s.site_xpos[self.site].copy(), s.site_xmat[self.site].reshape(3, 3).copy()

    def clear_path(self, q0, q1, depth=0):
        """Joint waypoints from q0 to q1 whose TCP never dips more than 1 cm below the lower end:
        a straight joint move can swing the hand down through a cart or a tray between two poses
        that are both clear. Where it would, a via pose above the middle is inserted."""
        p0, _ = self.tcp_at(q0)
        p1, R1 = self.tcp_at(q1)
        floor = min(p0[2], p1[2]) - 0.01
        n = max(4, int(np.max(np.abs(q1 - q0)) / 0.05))
        low = min(self.tcp_at(q0 + (q1 - q0) * k / n)[0][2] for k in range(1, n))
        if low >= floor or depth >= 2:
            return [q1]
        mid = 0.5 * (p0 + p1)
        mid[2] = max(p0[2], p1[2]) + 0.04
        qv, _, _ = self.solve(mid, R1, start=0.5 * (q0 + q1))
        return self.clear_path(q0, qv, depth + 1) + self.clear_path(qv, q1, depth + 1)

    def move_to(self, q, duration=None, clear=True):
        q = np.asarray(q, float)
        q0 = self._end()
        qs = self.clear_path(q0, q) if clear else [q]
        if duration is None:
            pts = [q0] + qs
            duration = max(0.5, sum(float(np.max(np.abs(pts[i + 1] - pts[i]))) for i in range(len(qs))) / self.VMAX)
        self.traj.append((np.array(qs), duration))

    def move_path(self, qs, duration):
        """Move through joint waypoints with one smooth (quintic) time scaling along the path."""
        self.traj.append((np.asarray(qs, float), duration))

    def update(self, dt):
        if self.cur is None and self.traj:
            qs, T = self.traj.pop(0)
            pts = np.vstack([self.cmd()[None, :], qs])
            cum = np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
            self.cur = [pts, cum, 0.0, T]
        if self.cur is not None:
            pts, cum, t, T = self.cur
            t += dt
            self.cur[2] = t
            if t >= T or cum[-1] < 1e-12:
                self.d.ctrl[self.acts] = pts[-1]
                self.cur = None
            else:
                s = quintic(t / T) * cum[-1]
                i = min(max(int(np.searchsorted(cum, s, side="right")) - 1, 0), len(pts) - 2)
                L = cum[i + 1] - cum[i]
                u = 0.0 if L < 1e-12 else (s - cum[i]) / L
                self.d.ctrl[self.acts] = pts[i] + (pts[i + 1] - pts[i]) * u
        step = scene.GRIP_SPEED * dt
        for a in self.grip:
            c = self.d.ctrl[a]
            self.d.ctrl[a] = c + max(-step, min(step, self.grip_target - c))

    def settled(self, tol=0.02):
        return not self.busy and float(np.max(np.abs(self.q() - self.cmd()))) < tol
