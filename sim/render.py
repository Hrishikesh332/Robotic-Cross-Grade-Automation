"""Offscreen rendering for the server and the recorder.

Fixed cameras come from the model. `moma` and `sterimove` are chase cameras that follow the robot
behind its right shoulder, with smoothed heading so in-place turns do not whip the view.

`focus` follows the task: each frame it asks `task_view` where the work is happening (the Kardex tray,
the YuMi gripper, the airlock, a robot on the move, the line, the HPLC) and eases the camera there.
When the work moves across the site it pulls back on the way and zooms in again on arrival.

`warehouse` and `inventory` carry a label for every stock location: its id, what it holds and the
status of its lots, live from the scenario (a QA hold turns a lot red, the LD-90's tote moves).
"""
from __future__ import annotations

import io
import math
import os

import mujoco
import numpy as np
from PIL import Image, ImageDraw, ImageFont

import scene
import warehouse
from control import wrap

CHASE = {
    "moma": {"body": "moma", "z": 0.85, "dist": 3.1, "elev": -27.0, "az": 40.0},
    "sterimove": {"body": "sterimove", "z": 0.45, "dist": 2.9, "elev": -30.0, "az": 40.0},
    # the LD-90 works the narrow aisle between row 1 and the racks: look west down it, whatever its heading
    "ld90": {"body": "ld90", "z": 0.45, "dist": 3.2, "elev": -34.0, "az": 0.0, "fixed_az": 180.0},
}
LABELED = ("warehouse", "inventory")
# fonts with arrows and check marks first (Helvetica has neither)
FONT_PATHS = ["/System/Library/Fonts/SFNS.ttf", "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
              "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/System/Library/Fonts/Helvetica.ttc"]


def font(size):
    for p in FONT_PATHS:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except OSError:
                pass
    return ImageFont.load_default()


FOCUS = "focus"
# (distance m, azimuth deg, elevation deg); azimuth 90 looks along +y. Every view stays on the -y side
# of the walls that are cut away for the cameras, except the QC lab, which is seen from the corridor.
OVERVIEW = ((6.0, 0.3, 0.0), 26.0, 90.0, -42.0)
WAREHOUSE_VIEW = ((-1.0, 1.0, 0.5), 14.5, 90.0, -36.0)


def task_view(sc):
    """Where to look for the scenario's current task: (lookat, distance, azimuth, elevation)."""
    W, ph = sc.world, sc.phase
    m, d = W.m, W.d

    def body(name, dz=0.0):
        return d.xpos[m.body(name).id] + np.array([0.0, 0.0, dz])

    def mix(a, b, k=0.5):
        return np.asarray(a) * (1 - k) + np.asarray(b) * k

    if ph == "order_released":
        return WAREHOUSE_VIEW
    if ph == "kardex_present":
        return body("kardex_tray", 0.1), 3.4, 112.0, -20.0
    if ph in ("picking", "await_1a"):
        if W.moma.moving:
            return body("moma", 0.8), 4.2, 100.0, -28.0
        work = mix(body("kardex_tray"), body("cart_w", 0.95))
        if ph == "picking" and W.arm.busy:
            work = mix(work, body("gripper_l"), 0.6)
        return work, 2.3, 118.0, -30.0
    if ph in ("to_airlock", "diverting", "await_quarantine", "returning") and W.moma.moving:
        return body("moma", 0.8), 4.6, 90.0, -30.0
    if ph == "await_quarantine":
        return body("cart_w", 0.8), 3.6, 95.0, -32.0
    if ph == "airlock_load":
        work = np.array([scene.CARRIAGE_OUT_X, 0.0, scene.SURF_Z])
        if W.arm.busy:
            work = mix(work, body("gripper_l"), 0.6)
        return work, 2.5, 62.0, -30.0
    if ph in ("airlock_cycle", "airlock_fault"):
        return np.array([scene.CARRIAGE_MID_X, 0.0, 1.15]), 3.6, 70.0, -24.0
    if ph == "clean_transfer":
        return np.array([scene.CARRIAGE_IN_X, 0.0, scene.SURF_Z]), 3.0, 72.0, -28.0
    if ph == "transport_d":
        return body("sterimove", 0.5), 4.2, 85.0, -32.0
    if ph in ("await_1c", "producing"):
        return mix(body("cart_d", 0.9), (17.8, 2.2, 0.9), 0.4), 4.2, 68.0, -26.0
    if ph == "await_2a":
        return body("sample_box", 0.05), 2.6, 78.0, -30.0
    if ph == "sample_transport":
        return body("sample_box"), 3.8, 85.0, -38.0
    if ph == "await_2b":
        return body("sample_box", 0.05), 3.0, -80.0, -44.0
    if ph in ("testing", "await_3"):
        return np.array([22.3, -2.2, 1.0]), 3.0 if ph == "testing" else 3.6, -70.0, -42.0
    if ph == "returning" and W.steri.moving:
        return body("sterimove", 0.5), 4.6, 90.0, -30.0
    return OVERVIEW


class Cameras:
    def __init__(self, world, width=1920, height=1080):
        self.world = world
        self.w, self.h = width, height
        self.r = mujoco.Renderer(world.m, height, width)
        self.state = {}
        self.cam = mujoco.MjvCamera()
        self.cam.type = mujoco.mjtCamera.mjCAMERA_FREE
        self.reset()

    def reset(self):
        self.state = {}
        self.focus = None
        self.update(0.0)

    def _target(self, name):
        c = CHASE[name]
        d = self.world.d
        b = self.world.m.body(c["body"]).id
        p = d.xpos[b].copy()
        w, x, y, z = d.xquat[b]
        yaw = math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))
        return p, yaw

    sc = None

    def update(self, dt, sc=None, view_dt=None):
        """Smooth the chase cameras (call once per rendered frame with the sim time elapsed).

        With the scenario, also eases the focus camera towards its task. view_dt is the viewer's
        time (wall or video seconds); it defaults to dt, so the zoom keeps its pace at any sim speed.
        """
        if sc is not None:
            self.sc = sc
            self._update_focus(sc, dt if view_dt is None else view_dt)
        for name in CHASE:
            p, yaw = self._target(name)
            s = self.state.get(name)
            if s is None or dt <= 0:
                self.state[name] = {"p": p, "yaw": yaw}
                continue
            a_p = 1 - math.exp(-dt / 0.35)
            a_y = 1 - math.exp(-dt / 1.4)
            s["p"] = s["p"] + (p - s["p"]) * a_p
            s["yaw"] = s["yaw"] + wrap(yaw - s["yaw"]) * a_y

    def _update_focus(self, sc, dt):
        look, dist, az, el = task_view(sc)
        look = np.asarray(look, dtype=float)
        f = self.focus
        if f is None or dt <= 0:
            self.focus = {"look": look.copy(), "dist": dist, "az": az, "el": el}
            return
        gap = float(np.linalg.norm(look - f["look"]))
        # crossing the site: pull back in proportion to the remaining distance, then zoom in on arrival
        dist = dist + 0.55 * gap
        a = lambda tau: 1 - math.exp(-dt / tau)
        f["look"] = f["look"] + (look - f["look"]) * a(0.55)
        f["dist"] += (dist - f["dist"]) * a(0.7)
        f["az"] += math.degrees(wrap(math.radians(az - f["az"]))) * a(0.9)
        f["el"] += (el - f["el"]) * a(0.9)

    def render(self, name):
        if name == FOCUS:
            f = self.focus
            if f is None:
                (self.cam.lookat[:], self.cam.distance, self.cam.azimuth, self.cam.elevation) = OVERVIEW
            else:
                self.cam.lookat[:] = f["look"]
                self.cam.distance, self.cam.azimuth, self.cam.elevation = f["dist"], f["az"], f["el"]
            self.r.update_scene(self.world.d, self.cam)
            return self.r.render()
        if name in CHASE:
            c, s = CHASE[name], self.state[name]
            self.cam.lookat[:] = s["p"] + np.array([0, 0, c["z"]])
            self.cam.distance = c["dist"]
            self.cam.elevation = c["elev"]
            self.cam.azimuth = c["fixed_az"] if "fixed_az" in c else math.degrees(s["yaw"]) + c["az"]
            self.r.update_scene(self.world.d, self.cam)
        else:
            self.r.update_scene(self.world.d, camera=name)
        return self.r.render()

    def jpeg(self, name, quality=88):
        buf = io.BytesIO()
        img = Image.fromarray(self.render(name))
        if name in LABELED and self.sc is not None:
            self.annotate(img, name, self.sc.stock())
        img.save(buf, format="JPEG", quality=quality)
        return buf.getvalue()

    # ------------------------------------------------------------ stock labels
    def project(self, cam, p):
        """World point -> pixel (u, v) for a fixed camera, or None if behind it."""
        m, d = self.world.m, self.world.d
        cid = m.camera(cam).id
        R = d.cam_xmat[cid].reshape(3, 3)
        c = R.T @ (np.asarray(p, float) - d.cam_xpos[cid])
        if c[2] > -0.1:
            return None
        fy = (self.h / 2) / math.tan(math.radians(m.cam_fovy[cid]) / 2)
        return self.w / 2 + fy * c[0] / -c[2], self.h / 2 - fy * c[1] / -c[2], -c[2]

    def annotate(self, img, cam, stock):
        """Draw a tag per stock location: id and title, then its lots (or a count), with a status dot.
        The wide `warehouse` view gets compact tags (id and dot) and one tag for the spare-part bins."""
        compact = cam == "warehouse"
        by = {}
        for row in stock:
            loc = row["location"]
            key = (("MRO" if compact else loc[:5]) if loc.startswith("MRO-") else ("KDX" if loc.startswith("KDX") else loc))
            by.setdefault(key, []).append(row)
        anchors = warehouse.label_anchors()
        if compact:
            anchors = [a for a in anchors if not a[0].startswith("MRO-")] + [("MRO", (-7.15, warehouse.MRO_Y - 0.25, 1.55))]
        if "LD90-1" in by:
            x, y, _ = self.world.ld.pose()
            anchors.append(("LD90-1", (x, y, 1.15)))
        sc = self.w / 1920
        f1, f2 = font(round(19 * sc)), font(round(16 * sc))
        dr = ImageDraw.Draw(img)
        tags = []
        for key, p in anchors:
            uv = self.project(cam, p)
            if uv is None:
                continue
            u, v, depth = uv
            if not (-50 < u < self.w + 50 and 0 < v < self.h):
                continue
            rows = by.get(key, [])
            title = warehouse.LOC_TITLE.get(key, "Spare parts" if key.startswith("MRO") else "")
            head = f"{key}  {title}".strip()
            if not rows:
                body = "empty" if key not in ("WH-SAMP",) else "dispensing, kit 3 of 3"
            elif len(rows) <= 2:
                body = " · ".join(r["lot"] + (f" {r['qty']:g} {r['uom']}" if r.get("uom") else "") for r in rows)
            else:
                body = f"{len(rows)} lots"
            worst = "blocked" if any(r["status"] == "blocked" for r in rows) else (
                "quarantine" if any(r["status"] == "quarantine" for r in rows) else ("released" if rows else None))
            if compact:
                head, body = (f"{key}  {title}" if key in ("WH-Q", "WH-COLD", "LD90-1") else key), ""
            tags.append((depth, u, v, head, body, worst))
        for depth, u, v, head, body, worst in sorted(tags, key=lambda t: -t[0]):
            w = max(dr.textlength(head, font=f1), dr.textlength(body, font=f2) if body else 0) + 30 * sc
            h = (50 if body else 30) * sc
            x0, y0 = min(max(u - w / 2, 6 * sc), self.w - w - 6 * sc), v - h
            dr.rounded_rectangle([x0, y0, x0 + w, y0 + h], radius=7 * sc, fill=(255, 255, 255), outline=(205, 210, 218))
            if worst:
                col = tuple(int(255 * c) for c in warehouse.STATUS_RGBA[worst][:3])
                dr.ellipse([x0 + 9 * sc, y0 + 11 * sc, x0 + 19 * sc, y0 + 21 * sc], fill=col)
            dr.text((x0 + 24 * sc, y0 + 5 * sc), head, font=f1, fill=(20, 24, 31))
            if body:
                dr.text((x0 + 24 * sc, y0 + 27 * sc), body, font=f2, fill=(90, 98, 110))
