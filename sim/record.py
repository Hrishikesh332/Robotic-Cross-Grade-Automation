"""Record the use case to H.264 video with a camera director and burned-in captions.

    .venv/bin/python record.py                 # sim/out/warehouse_to_cleanroom.mp4 + sim/out/poster.jpg
    .venv/bin/python record.py --exceptions    # also exception_A.mp4 and exception_B.mp4
    .venv/bin/python record.py --only A        # just one of: normal, A, B

The scenario runs in auto mode (signatures after 3 s) through sim/runs.py, the same driver the
tests use. Time-lapse per phase: driving runs faster, manipulation and the airlock cycle slower.
Needs ffmpeg on PATH (or at /opt/homebrew/bin/ffmpeg).
"""
from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import subprocess
import sys
import time

import numpy as np
from PIL import Image, ImageDraw

from layers import iso
from render import Cameras, font
from runs import run
from scenario import Scenario

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")
W, H, FPS = 1280, 720, 25   # overlay layout units
SCALE = 1.5                # video pixels per layout unit: 1920 x 1080
VW, VH = int(W * SCALE), int(H * SCALE)
SPEC = json.load(open(os.path.join(HERE, "connections.json")))
CONN = {c["id"]: c for c in SPEC["connections"]}
STEPS = {s["step"]: s["title"] for s in SPEC["steps"]}

PHASE_STEP = {"idle": 1, "order_released": 1, "kardex_present": 2, "picking": 2, "await_1a": 2,
              "to_airlock": 3, "airlock_load": 3, "airlock_cycle": 3, "airlock_fault": "B", "clean_transfer": 3,
              "transport_d": 4, "await_1c": 4, "producing": 5, "await_2a": 5, "sample_transport": 6,
              "await_2b": 6, "testing": 7, "await_3": 8, "returning": "R", "closed": "R",
              "diverting": "A", "await_quarantine": "A"}
PHASE_TEXT = {
    "idle": "Ready",
    "order_released": "ERP releases process order 24-117; MES calls off kit 2 of 3; EWM sends the warehouse tasks",
    "kardex_present": "Kardex VLM presents tray 14; the YuMi MoMa docks CART-W-07 and drives to KDX",
    "picking": "The YuMi picks L2410-05 and L2402-11 from the tray onto CART-W-07",
    "await_1a": "Checkpoint 1a: the warehouse operator releases the sealed cart",
    "to_airlock": "TO-004181: the MoMa tows CART-W-07 to the material airlock MAL-2",
    "airlock_load": "Outer door open: the YuMi places both items on the airlock transfer table",
    "airlock_cycle": "Airlock cycle: spray, wipe, outer bag removed",
    "airlock_fault": "Spray-cycle fault: doors locked, items held inside the airlock",
    "clean_transfer": "Inner door open: the transfer table pushes the items onto CART-D-03 (Grade D)",
    "transport_d": "TO-004182: the Sterimove docks under CART-D-03 and carries it to Line 2",
    "await_1c": "Checkpoint 1c: the line operator accepts the delivery",
    "producing": "Line 2 runs; the eBR calls for in-process sample S-24117-012",
    "await_2a": "Checkpoint 2a: the sample box is sealed and released",
    "sample_transport": "TO-004183, priority P1: the Sterimove carries the sample box to the at-line QC lab",
    "await_2b": "Checkpoint 2b: the QC coordinator accepts the sample",
    "testing": "LIMS plans IPC-07; the lab orchestrator runs ASSAY-12 on HPLC-1",
    "await_3": "Checkpoint 3: the QC reviewer approves the result",
    "returning": "Results to MES and ERP; goods issue 261; robots return to their chargers",
    "closed": "Closed",
    "diverting": "L2402-11 on QA hold: the orchestrator diverts the MoMa and its cart to quarantine Q1",
    "await_quarantine": "The warehouse operator accepts the cart into quarantine Q1",
}
# sim seconds per video second
SPEED = {"order_released": 1.2, "kardex_present": 2.0, "picking": 2.0, "await_1a": 2.0, "to_airlock": 4.0,
         "airlock_load": 3.0, "airlock_cycle": 2.0, "airlock_fault": 1.0, "clean_transfer": 2.5, "transport_d": 4.0,
         "await_1c": 2.0, "producing": 2.0, "await_2a": 2.0, "sample_transport": 3.0, "await_2b": 2.0,
         "testing": 2.0, "await_3": 2.0, "returning": 5.0, "closed": 1.0, "diverting": 3.0, "await_quarantine": 2.0}
STD_COLOR = {"ISA-95 (B2MML)": (96, 165, 250), "VDA 5050": (250, 204, 21), "OPC UA": (74, 222, 128),
             "EPCIS 2.0": (244, 114, 182), "Transport order (JSON)": (251, 146, 60), "Custody app": (167, 139, 250),
             "Internal": (148, 163, 184), "SAP standard connection": (45, 212, 191), "SiLA 2": (129, 140, 248),
             "OPC UA LADS": (110, 231, 183), "AnIML": (253, 186, 116)}


CAM_LABEL = {"focus": "follow-task"}


def ffmpeg_bin():
    return shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"


def director(sc):
    """Pick a camera for the current state of the run."""
    ph, Wd = sc.phase, sc.world
    if ph in ("idle", "order_released", "closed"):
        return "overview"
    if ph in ("kardex_present", "picking", "await_1a"):
        return "moma" if Wd.moma.moving else "kardex"
    if ph in ("to_airlock", "diverting", "await_quarantine"):
        return "moma"
    if ph in ("airlock_load", "airlock_cycle", "airlock_fault", "clean_transfer"):
        return "airlock"
    if ph == "transport_d":
        return "sterimove"
    if ph in ("await_1c", "producing", "await_2a"):
        return "line"
    if ph == "sample_transport":
        return "sterimove" if Wd.steri.moving else "lab"
    if ph in ("await_2b", "testing", "await_3"):
        return "lab"
    if ph == "returning":
        return "overview"
    return "overview"


class Draw:
    """ImageDraw in layout units, rasterised at video resolution so the captions stay sharp."""

    def __init__(self, img):
        self.d = ImageDraw.Draw(img)

    def rectangle(self, box, **kw):
        self.d.rectangle([v * SCALE for v in box], **kw)

    def rounded_rectangle(self, box, radius, width=1, **kw):
        self.d.rounded_rectangle([v * SCALE for v in box], radius * SCALE, width=round(width * SCALE), **kw)

    def text(self, xy, text, **kw):
        self.d.text((xy[0] * SCALE, xy[1] * SCALE), text, **kw)

    def textlength(self, text, font):
        return self.d.textlength(text, font=font) / SCALE


def sized(size):
    return font(round(size * SCALE))


class Overlay:
    def __init__(self, total_conns):
        self.f_title = sized(26)
        self.f_sub = sized(19)
        self.f_small = sized(15)
        self.f_mono = sized(16)
        self.f_big = sized(44)
        self.ticker = []           # (video_t, msg)
        self.total = total_conns
        self.fired = set()
        self.signed = []           # (video_t, text)

    def count(self, msgs):
        self.fired.update(m["conn"] for m in msgs if m["type"] == "msg")

    def push(self, vt, msgs):
        self.ticker.extend((vt, m) for m in msgs if m["type"] == "msg")
        self.ticker = self.ticker[-6:]

    @staticmethod
    def _fit(d, text, f, width):
        if d.textlength(text, font=f) <= width:
            return text
        while text and d.textlength(text + "…", font=f) > width:
            text = text[:-1]
        return text + "…"

    def draw(self, frame, sc, vt, cam, speed, inset=None):
        img = Image.fromarray(frame).convert("RGBA")
        ov = Image.new("RGBA", img.size, (0, 0, 0, 0))
        d = Draw(ov)
        # picture in picture: the LD-90 at work in the warehouse while the main camera follows the delivery
        if inset is not None:
            x0, y0 = 16, 140
            iw, ih = inset.size[0] / SCALE, inset.size[1] / SCALE
            img.paste(inset, (int(x0 * SCALE), int(y0 * SCALE)))
            d.rounded_rectangle([x0 - 2, y0 - 30, x0 + iw + 2, y0 + ih + 2], 8, outline=(13, 148, 136, 255), width=2)
            d.rectangle([x0, y0 - 28, x0 + iw, y0], fill=(13, 148, 136, 235))
            ld = next((r for r in sc.robot_list() if r["id"] == "LD90-1"), {})
            d.text((x0 + 10, y0 - 25), self._fit(d, f"Warehouse · Omron LD-90 · {ld.get('task') or 'WT-7790'}", self.f_small, iw - 20),
                   font=self.f_small, fill=(255, 255, 255, 255))
        step = PHASE_STEP.get(sc.phase, 1)
        exc = step in ("A", "B")
        # header
        d.rectangle([0, 0, W, 78], fill=(10, 14, 22, 200))
        badge = f"Step {step}" if isinstance(step, int) else {"R": "Return", "A": "Exception A", "B": "Exception B"}[step]
        bc = (220, 38, 38, 255) if exc else (37, 99, 235, 255)
        bw = d.textlength(badge, font=self.f_sub) + 22
        d.rounded_rectangle([16, 12, 16 + bw, 42], 6, fill=bc)
        d.text((27, 15), badge, font=self.f_sub, fill=(255, 255, 255, 255))
        d.text((28 + bw, 11), self._fit(d, STEPS[step], self.f_title, W - bw - 330), font=self.f_title, fill=(255, 255, 255, 255))
        d.text((18, 50), self._fit(d, PHASE_TEXT.get(sc.phase, sc.phase), self.f_sub, W - 320), font=self.f_sub,
               fill=(203, 213, 225, 255))
        # clock and speed
        right = f"{(iso(sc.t)[11:19])}"
        d.text((W - 18 - d.textlength(right, font=self.f_title), 11), right, font=self.f_title, fill=(255, 255, 255, 255))
        info = f"{CAM_LABEL.get(cam, cam)} camera · ×{speed:.0f}" if speed >= 1.5 else f"{cam} camera · real time"
        d.text((W - 18 - d.textlength(info, font=self.f_small), 52), info, font=self.f_small, fill=(148, 163, 184, 255))
        # checkpoint card
        if sc.awaiting:
            a = sc.awaiting[0]
            lines = [f"Checkpoint {a['checkpoint']} · {a['role']}", a["title"]] + \
                    [f"{c['label']}: {c['value']}" for c in a["checks"]]
            x0, y0, wdt = W - 470, 96, 452
            hgt = 20 + 26 * 2 + 21 * (len(lines) - 2)
            d.rounded_rectangle([x0, y0, x0 + wdt, y0 + hgt], 10, fill=(15, 23, 42, 215), outline=(250, 204, 21, 255), width=2)
            d.text((x0 + 14, y0 + 10), lines[0], font=self.f_small, fill=(250, 204, 21, 255))
            d.text((x0 + 14, y0 + 30), lines[1], font=self.f_sub, fill=(255, 255, 255, 255))
            for i, ln in enumerate(lines[2:]):
                d.text((x0 + 14, y0 + 62 + 21 * i), "✓ " + self._fit(d, ln, self.f_small, wdt - 40), font=self.f_small,
                       fill=(203, 213, 225, 255))
        # exception banner
        open_ex = [e for e in sc.exceptions if e["status"] == "open"]
        if open_ex:
            e = open_ex[0]
            txt = f"EXCEPTION {e['id']} · {e['title']}"
            tw = d.textlength(txt, font=self.f_sub)
            d.rounded_rectangle([16, 92, 16 + tw + 28, 126], 6, fill=(185, 28, 28, 230))
            d.text((30, 97), txt, font=self.f_sub, fill=(255, 255, 255, 255))
        # message ticker
        n = len(self.ticker[-4:])
        if n:
            y = H - 18 - 27 * n
            d.rectangle([0, y - 34, W, H], fill=(10, 14, 22, 190))
            head = f"{len(self.fired)} of {self.total}" if self.total else f"{len(self.fired)}"
            d.text((18, y - 28), f"Layer messages · {head} connections fired", font=self.f_small,
                   fill=(148, 163, 184, 255))
            for i, (t_in, m) in enumerate(self.ticker[-4:]):
                age = vt - t_in
                newest = i == n - 1
                alpha = 255 if newest or age < 1.0 else 190
                col = STD_COLOR.get(m["standard"], (200, 200, 200)) + (alpha,)
                yy = y + 27 * i
                d.text((18, yy), m["conn"], font=self.f_mono, fill=(255, 255, 255, alpha))
                d.text((70, yy), f"{m['from']} → {m['to']}", font=self.f_mono, fill=(226, 232, 240, alpha))
                sx = 70 + 210
                sw = d.textlength(m["standard"], font=self.f_small) + 14
                d.rounded_rectangle([sx, yy - 1, sx + sw, yy + 20], 5, outline=col, width=1)
                d.text((sx + 7, yy + 1), m["standard"], font=self.f_small, fill=col)
                d.text((sx + sw + 12, yy), self._fit(d, m["summary"], self.f_mono, W - sx - sw - 30), font=self.f_mono,
                       fill=(255, 255, 255, alpha) if newest else (203, 213, 225, alpha))
        img.alpha_composite(ov)
        return np.asarray(img.convert("RGB"))

    def caption(self, frame, title, sub):
        """A frame with a plain caption at the bottom left (no step header): for the warehouse establishing shot."""
        img = Image.fromarray(frame).convert("RGBA")
        ov = Image.new("RGBA", img.size, (0, 0, 0, 0))
        d = Draw(ov)
        w = max(d.textlength(title, font=self.f_title), d.textlength(sub, font=self.f_sub)) + 36
        d.rounded_rectangle([16, H - 104, 16 + w, H - 18], 10, fill=(10, 14, 22, 215))
        d.text((34, H - 96), title, font=self.f_title, fill=(255, 255, 255, 255))
        d.text((34, H - 56), sub, font=self.f_sub, fill=(203, 213, 225, 255))
        img.alpha_composite(ov)
        return np.asarray(img.convert("RGB"))

    def card(self, frame, title, lines, dim=0.62):
        img = Image.fromarray((frame * (1 - dim)).astype(np.uint8)).convert("RGBA")
        d = Draw(img)
        y = H // 2 - 40 - 18 * len(lines)
        d.text(((W - d.textlength(title, font=self.f_big)) / 2, y), title, font=self.f_big, fill=(255, 255, 255, 255))
        y += 72
        for ln in lines:
            d.text(((W - d.textlength(ln, font=self.f_sub)) / 2, y), ln, font=self.f_sub, fill=(203, 213, 225, 255))
            y += 34
        return np.asarray(img.convert("RGB"))


class Recorder:
    def __init__(self, sc, path, start_phase=None, stop=None, poster=None, speed_over=None, directed=False):
        self.sc, self.path = sc, path
        self.directed = directed   # True: cut between the fixed and chase cameras instead of following the task
        self.cams = Cameras(sc.world, VW, VH)
        self.ov = Overlay(0)
        self.start_phase, self.stop = start_phase, stop
        self.poster = poster       # {name: (phase, delay_in_phase, camera)} captured without overlay
        self.shots = {}
        self.speed_over = speed_over or {}
        self.proc = None
        self.frames = 0
        self.acc = 0.0
        self.speed = 1.0
        self.cam, self.cut_vt, self.cut_phase = "overview", -9.0, None
        self.recording = start_phase is None
        self.phase_t0 = {}
        self.done = False
        self.pending = []

    @property
    def vt(self):
        return self.frames / FPS

    def open(self):
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        self.proc = subprocess.Popen(
            [ffmpeg_bin(), "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{VW}x{VH}",
             "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", "23", "-pix_fmt", "yuv420p",
             "-movflags", "+faststart", self.path], stdin=subprocess.PIPE)

    def write(self, frame):
        self.proc.stdin.write(np.ascontiguousarray(frame).tobytes())
        self.frames += 1

    def close(self):
        if self.proc:
            self.proc.stdin.close()
            self.proc.wait()

    def hold(self, frame, seconds):
        for _ in range(int(seconds * FPS)):
            self.write(frame)

    def on_tick(self, sc, msgs, dt=0.01):
        if self.done:
            return
        self.phase_t0.setdefault(sc.phase, sc.t)
        self.ov.count(msgs)
        self.pending.extend(msgs)
        if not self.recording:
            if sc.phase == self.start_phase:
                self.recording = True
                self.ov.ticker, self.pending = [], []
                self.cams.reset()
            else:
                return
        self.acc += dt
        target = self.speed_over.get(sc.phase, SPEED.get(sc.phase, 2.0))
        need = self.speed / FPS
        if self.acc + 1e-9 < need:
            return
        self.cams.update(self.acc, sc, view_dt=1 / FPS)
        self.acc = 0.0
        self.speed += (target - self.speed) * (1 - math.exp(-(1 / FPS) / 0.5))
        want = director(sc) if self.directed else "focus"
        if want != self.cam and (self.vt - self.cut_vt > 2.0 or sc.phase != self.cut_phase):
            self.cam, self.cut_vt, self.cut_phase = want, self.vt, sc.phase
            self.cams.update(0.0)
        if self.poster:
            for name, (ph, delay, cam) in self.poster.items():
                if name not in self.shots and sc.phase == ph and sc.t - self.phase_t0[ph] >= delay:
                    self.shots[name] = self.cams.render(cam).copy()
        inset = None
        if self.cam == "focus" and sc.phase != "order_released" and sc.rs.get("LD90-1", {}).get("state") != "CHARGING":
            inset = Image.fromarray(self.cams.render("ld90")).resize((int(384 * SCALE), int(216 * SCALE)), Image.BILINEAR)
        frame = self.cams.render(self.cam)
        self.ov.push(self.vt, self.pending)
        self.pending = []
        self.write(self.ov.draw(frame, sc, self.vt, self.cam, self.speed, inset=inset))
        if self.stop and self.stop(sc):
            self.done = True

def outro_lines(sc, n_fired):
    e = sc.erp.snapshot()
    docs = " → ".join(f"{d['mvt']}" for d in e["materialDocs"]) or "none"
    return [f"Outcome: {sc.outcome}", f"{n_fired} layer messages, each with its connection id",
            f"ERP: order {e['processOrder']['status']}, material documents {docs}"]


def record_normal():
    sc = Scenario()
    path = os.path.join(OUT, "warehouse_to_cleanroom.mp4")
    poster = {"kardex": ("picking", 21.0, "kardex"), "airlock": ("airlock_cycle", 2.5, "airlock"),
              "line": ("await_1c", 1.0, "line"), "lab": ("testing", 3.0, "lab")}
    rec = Recorder(sc, path, poster=poster)
    rec.open()
    rec.ov.total = len(SPEC["runs"]["normal"])
    first = rec.cams.render("overview")
    rec.hold(rec.ov.card(first, "From warehouse to cleanroom manufacturing and back",
                         ["Process order 24-117 · kit 2 of 3 · Line 2",
                          "Kardex VLM → ABB YuMi on a mobile base → airlock MAL-2 → Stäubli Sterimove → Line 2 → at-line QC",
                          "In the warehouse at the same time, an Omron LD-90 restocks the dispensing booth",
                          "Every layer message carries its connection id"]), 3.5)
    rec.cams.update(0.0, sc)
    wh = Image.fromarray(rec.cams.render("warehouse"))
    rec.cams.annotate(wh, "warehouse", sc.stock())
    rec.hold(rec.ov.caption(np.asarray(wh), "The warehouse: every lot at its location",
                            f"{len(sc.stock())} lots from site master data · status live from ERP · three robots in one fleet"), 4.0)
    inv = Image.fromarray(rec.cams.render("inventory"))
    rec.cams.annotate(inv, "inventory", sc.stock())
    rec.hold(rec.ov.caption(np.asarray(inv), "Storage hall",
                            "Shelving, spare-part bins, cold room 2–8 °C, flammables, dispensing booth WH-SAMP"), 3.5)
    r = run("normal", dt=0.01, on_tick=rec.on_tick, sc=sc)
    last = rec.cams.render("overview")
    rec.hold(rec.ov.draw(last, sc, rec.vt, "overview", 1.0), 1.0)
    rec.hold(rec.ov.card(last, "Delivered, tested, released", outro_lines(sc, len(r.fired))), 4.0)
    rec.close()
    write_poster(rec.shots, os.path.join(OUT, "poster.jpg"))
    return path, r


def record_A():
    sc = Scenario()
    path = os.path.join(OUT, "exception_A.mp4")
    rec = Recorder(sc, path, start_phase="await_1a", speed_over={"to_airlock": 2.0})
    rec.ov.total = 0
    rec.open()
    r = run("A", at=("to_airlock", 6.0), dt=0.01, on_tick=rec.on_tick, sc=sc)
    last = rec.cams.render(rec.cam)
    rec.hold(rec.ov.card(last, "Exception A: lot on QA hold in transit",
                         ["L2402-11 restricted in ERP while CART-W-07 was on its way to the airlock",
                          "Diverted to quarantine Q1 · nothing entered the cleanroom"] + outro_lines(sc, len(r.fired))[2:]), 4.0)
    rec.close()
    return path, r


def record_B():
    sc = Scenario()
    path = os.path.join(OUT, "exception_B.mp4")
    rec = Recorder(sc, path, start_phase="airlock_load", speed_over={"airlock_cycle": 1.5, "clean_transfer": 2.0},
                   stop=lambda s: s.phase == "transport_d" and s.t - rec.phase_t0["transport_d"] > 6.0)
    rec.ov.total = len(SPEC["runs"]["normal"]) + len(SPEC["runs"]["exceptionB"])
    rec.open()
    r = run("B", at=("airlock_cycle", 4.0), resolve_after=4.0, dt=0.01, on_tick=rec.on_tick, sc=sc)
    last = rec.cams.render("airlock")
    rec.hold(rec.ov.card(last, "Exception B: airlock spray-cycle fault",
                         ["Doors stayed locked, items held · operator reset · cycle restarted from spraying",
                          "Deviation draft to QMS (B6) · no ERP posting · delivery completed"]), 4.0)
    rec.close()
    return path, r


def write_poster(shots, path):
    names = [("kardex", "Kardex tray 14 → YuMi MoMa"), ("airlock", "Airlock MAL-2 cycle"),
             ("line", "Sterimove delivers CART-D-03 to Line 2"), ("lab", "At-line QC lab, HPLC-1")]
    canvas = Image.new("RGB", (VW, VH), (10, 14, 22))
    d = Draw(canvas)
    f = sized(20)
    g = 4
    cw, ch = (W - g) // 2, (H - g) // 2
    for i, (k, label) in enumerate(names):
        if k not in shots:
            continue
        im = Image.fromarray(shots[k]).resize((int(cw * SCALE), int(ch * SCALE)), Image.LANCZOS)
        x, y = (i % 2) * (cw + g), (i // 2) * (ch + g)
        canvas.paste(im, (int(x * SCALE), int(y * SCALE)))
        tw = d.textlength(label, font=f)
        d.rounded_rectangle([x + 12, y + ch - 44, x + 12 + tw + 20, y + ch - 12], 6, fill=(10, 14, 22))
        d.text((x + 22, y + ch - 41), label, font=f, fill=(255, 255, 255))
    canvas.save(path, quality=90)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--exceptions", action="store_true", help="also record exception_A.mp4 and exception_B.mp4")
    ap.add_argument("--only", choices=["normal", "A", "B"])
    a = ap.parse_args()
    jobs = [a.only] if a.only else (["normal", "A", "B"] if a.exceptions else ["normal"])
    for j in jobs:
        t0 = time.time()
        path, r = {"normal": record_normal, "A": record_A, "B": record_B}[j]()
        print(f"{path}: outcome {r.sc.outcome}, {len(r.fired)} msgs, wall {time.time() - t0:.0f} s", flush=True)


if __name__ == "__main__":
    sys.exit(main())
