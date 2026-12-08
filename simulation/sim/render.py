"""Offscreen rendering for the server and the recorder.

Fixed cameras come from the model. `moma` and `sterimove` are chase cameras that follow the robot
behind its right shoulder, with smoothed heading so in-place turns do not whip the view.
"""
from __future__ import annotations

import io
import math
import os

import mujoco
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from control import wrap

CHASE = {
    "moma": {"body": "moma", "z": 0.85, "dist": 3.1, "elev": -27.0, "az": 40.0},
    "sterimove": {"body": "sterimove", "z": 0.45, "dist": 2.9, "elev": -30.0, "az": 40.0},
}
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


class Cameras:
    def __init__(self, world, width=960, height=540):
        self.world = world
        self.w, self.h = width, height
        self.r = mujoco.Renderer(world.m, height, width)
        self.state = {}
        self.cam = mujoco.MjvCamera()
        self.cam.type = mujoco.mjtCamera.mjCAMERA_FREE
        self.reset()

    def reset(self):
        self.state = {}
        self.update(0.0)

    def _target(self, name):
        c = CHASE[name]
        d = self.world.d
        b = self.world.m.body(c["body"]).id
        p = d.xpos[b].copy()
        w, x, y, z = d.xquat[b]
        yaw = math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))
        return p, yaw

    def update(self, dt):
        """Smooth the chase cameras (call once per rendered frame with the sim time elapsed)."""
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

    def render(self, name):
        if name in CHASE:
            c, s = CHASE[name], self.state[name]
            self.cam.lookat[:] = s["p"] + np.array([0, 0, c["z"]])
            self.cam.distance = c["dist"]
            self.cam.elevation = c["elev"]
            self.cam.azimuth = math.degrees(s["yaw"]) + c["az"]
            self.r.update_scene(self.world.d, self.cam)
        else:
            self.r.update_scene(self.world.d, camera=name)
        return self.r.render()

    def jpeg(self, name, quality=80):
        buf = io.BytesIO()
        Image.fromarray(self.render(name)).save(buf, format="JPEG", quality=quality)
        return buf.getvalue()
