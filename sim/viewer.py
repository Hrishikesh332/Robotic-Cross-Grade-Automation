"""Interactive MuJoCo viewer for the scenario (no web app needed).

    .venv/bin/mjpython viewer.py            # macOS needs mjpython for the passive viewer
    .venv/bin/mjpython viewer.py --manual   # no auto-signing: press Enter (or type `sign`) at each checkpoint
    .venv/bin/python viewer.py --check      # headless smoke test of the same loop, no window

The run starts immediately in auto mode (checkpoints signed after 3 s). Layer messages print here.
In the viewer window: `[` and `]` cycle the cameras (overview, kardex, airlock, line, lab, moma,
sterimove), Esc goes back to the free camera, Enter signs, accepts or approves whatever is awaited.
Type commands in this terminal (one per line):
    start | reset | sign | reject | inject A | inject B | resolve B | speed 1|2|4 | auto on|off | quit
"""
from __future__ import annotations

import argparse
import queue
import sys
import threading
import time

import mujoco

from scenario import Scenario

KEY_ENTER = 257


def sign_cmd(sc):
    if not sc.awaiting:
        return None
    cp = sc.awaiting[0]["checkpoint"]
    verb = {"1c": "accept", "2b": "accept", "3": "approve"}.get(cp, "sign")
    return {"cmd": verb, "checkpoint": cp}


def parse(line, sc):
    w = line.strip().split()
    if not w:
        return None
    c = w[0].lower()
    if c in ("sign", "accept", "approve"):
        return sign_cmd(sc) or {"cmd": c, "checkpoint": w[1] if len(w) > 1 else "?"}
    if c == "reject":
        return {"cmd": "reject", "checkpoint": "1c", "reason": " ".join(w[1:]) or "Rejected at the line"}
    if c in ("inject", "resolve") and len(w) > 1:
        return {"cmd": c, "exception": w[1].upper()}
    if c == "speed" and len(w) > 1 and w[1].isdigit():
        return {"cmd": "speed", "x": int(w[1])}
    if c == "auto":
        return {"cmd": "auto", "on": len(w) < 2 or w[1].lower() in ("on", "1", "true")}
    return {"cmd": c}


class Driver:
    def __init__(self, auto=True):
        self.sc = Scenario()
        self.sc.auto = auto
        self.cmds = queue.Queue()
        self.acc = 0.0
        self.last = time.perf_counter()
        self.phase = None
        self.quit = False

    def submit(self, c):
        self.cmds.put(c)

    def tick(self):
        sc = self.sc
        while not self.cmds.empty():
            c = self.cmds.get()
            if c is None:
                continue
            if c.get("cmd") == "quit":
                self.quit = True
                continue
            err = sc.command(c)
            print(f"  > {c}" + (f"  error: {err}" if err else ""), flush=True)
            if c.get("cmd") == "reset" and not err:
                sc.command({"cmd": "start"})
        now = time.perf_counter()
        self.acc += min(now - self.last, 0.1) * sc.speed
        self.last = now
        n = int(self.acc / 0.01)
        if n:
            self.acc -= n * 0.01
            sc.step(n * 0.01)
        for m in sc.bus.drain():
            if m["type"] == "msg":
                print(f"{m['t']:7.1f}  {m['conn']:4s} {m['from']:>12s} → {m['to']:<12s} {m['summary']}", flush=True)
        if sc.phase != self.phase:
            self.phase = sc.phase
            line = f"--- phase {sc.phase}"
            if sc.awaiting:
                a = sc.awaiting[0]
                line += f"  (awaiting {a['checkpoint']}: {a['role']}, {a['title']})"
            if sc.outcome:
                line += f"  outcome {sc.outcome}"
            print(line, flush=True)


def stdin_reader(drv):
    for line in sys.stdin:
        drv.submit(parse(line, drv.sc))
        if line.strip().lower() == "quit":
            break


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--manual", action="store_true", help="do not auto-sign checkpoints")
    ap.add_argument("--check", action="store_true", help="run the loop for 3 s wall time without a window")
    a = ap.parse_args()
    drv = Driver(auto=not a.manual)
    sc = drv.sc
    sc.command({"cmd": "start"})
    if a.check:
        sc.speed = 4
        t0 = time.perf_counter()
        while time.perf_counter() - t0 < 3.0:
            drv.tick()
            time.sleep(0.005)
        print(f"check ok: sim t {sc.t:.1f} s, phase {sc.phase}, {sc.bus.seq} messages")
        return 0

    import mujoco.viewer

    def on_key(key):
        if key == KEY_ENTER:
            drv.submit(sign_cmd(sc))

    threading.Thread(target=stdin_reader, args=(drv,), daemon=True).start()
    m, d = sc.world.m, sc.world.d
    with mujoco.viewer.launch_passive(m, d, key_callback=on_key, show_left_ui=False, show_right_ui=False) as v:
        v.cam.type = mujoco.mjtCamera.mjCAMERA_FIXED
        v.cam.fixedcamid = m.camera("overview").id
        while v.is_running() and not drv.quit:
            t = time.perf_counter()
            with v.lock():
                drv.tick()
            v.sync()
            time.sleep(max(0.0, 1 / 60 - (time.perf_counter() - t)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
