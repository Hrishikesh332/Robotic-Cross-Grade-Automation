"""Physics checks: what the robots do is done by contact, friction and actuators, read back through sensors.

    .venv/bin/python test_physics.py        # or: .venv/bin/python -m pytest test_physics.py

model    : no weld holds a grasped item or the LD-90's tote (only the cart docks, the bag on its
           container and the sample box on the Sterimove are latched); the sensors exist.
normal   : every YuMi grasp holds by friction at the gripper's force limit, the wrist force sensor
           weighs each handling unit within 10 % of EWM's gross weight, IK lands within 3 mm, contacts
           stay within 5 mm penetration, MuJoCo raises no warning, the powered rollers put the tote on
           the LD-90 against its end stop and centre it in the booth hatch, and each robot's energy use
           is in a plausible range.
moved    : container HU-24117-01 rotated by 20 degrees and moved 15 mm on the tray before the run: the
           YuMi still picks it, from where it actually is.
"""
from __future__ import annotations

import math
import sys
import time

import mujoco
import numpy as np

import scene
import warehouse
from runs import run
from scenario import Scenario


def test_model():
    m = mujoco.MjModel.from_xml_string(scene.build_xml())
    welds = {m.equality(i).name for i in range(m.neq)}
    assert welds == {"dock_cart_w", "dock_cart_d", "bag_a", "bag_b", "sample_on_steri"}, welds
    grip = {m.body(f"gripper_{s}").id for s in "lr"} | {m.body(f"finger_{s}_{k}").id for s in "lr" for k in "ab"}
    for i in range(m.neq):
        assert m.eq_obj1id[i] not in grip and m.eq_obj2id[i] not in grip, m.equality(i).name
    sensors = {m.sensor(i).name for i in range(m.nsensor)}
    assert {"touch_l_a", "touch_l_b", "wrist_force_l", "ld_rear_eye", "hatch_eye"} <= sensors, sensors
    pads = [m.geom(f"pad_l_{k}") for k in "ab"]
    assert all(p.conaffinity[0] & 12 for p in pads), "finger pads must collide with items and bags"
    return f"{m.neq} welds (none on the gripper), {m.nsensor} sensors, {m.nu} actuators"


class Probe:
    """Watches a run: deepest contact, MuJoCo warnings, the tote when the LD-90 reports it loaded/delivered."""

    def __init__(self, sc):
        self.sc, self.pen, self.pair, self.tote = sc, 0.0, None, {}

    def __call__(self, sc, msgs):
        m, d = sc.world.m, sc.world.d
        for k in range(d.ncon):
            c = d.contact[k]
            if -c.dist > self.pen:
                self.pen = -c.dist
                self.pair = (m.body(m.geom_bodyid[c.geom1]).name, m.body(m.geom_bodyid[c.geom2]).name, sc.phase)
        for msg in msgs:
            if msg.get("conn") in ("W3", "W4"):
                W = sc.world
                x, y, yaw = W.ld.pose()
                t = W.body_pos("tote")
                c, s = math.cos(yaw), math.sin(yaw)
                self.tote[msg["conn"]] = {"world": t, "ld_local_x": c * (t[0] - x) + s * (t[1] - y)}


def _check_picks(W, where_count):
    assert len([p for p in W.picks if p["ok"]]) == where_count, W.picks
    for p in W.picks:
        if not p["ok"]:
            continue
        assert p["gripN"] >= 0.9 * scene.GRIP_FORCE_N, p
        assert abs(p["kg"] - p["expectKg"]) <= 0.10 * p["expectKg"], p


def test_normal():
    sc = Scenario()
    probe = Probe(sc)
    run("normal", sc=sc, on_tick=probe)
    W, d = sc.world, sc.world.d
    assert sc.outcome == "delivered", sc.outcome
    _check_picks(W, 4)
    assert {p["where"] for p in W.picks} == {"KDX", "AL-OUT"}, W.picks
    ik = max(e for e, _ in W.arm.ik_log)
    assert ik < 0.003, f"IK position error {ik * 1000:.1f} mm"
    assert probe.pen < 0.005, (probe.pen, probe.pair)
    warn = [(mujoco.mjtWarning(i).name, int(d.warning[i].number)) for i in range(len(d.warning)) if d.warning[i].number]
    assert not warn, warn
    # LD-90 roller transfers, stopped by the distance sensors
    stop_x = warehouse.LD_STOP_X + 0.01 + warehouse.TOTE[0] / 2
    assert abs(probe.tote["W3"]["ld_local_x"] - stop_x) < 0.02, probe.tote["W3"]
    hx, hy = warehouse.HATCH
    assert math.dist(probe.tote["W4"]["world"][:2], (hx, hy)) < 0.03, probe.tote["W4"]
    for rid, wh in W.energy_wh.items():
        assert 1.0 < wh < 60.0, (rid, wh)
    kg = ", ".join(f"{p['item'][-1]}@{p['where']} {p['kg']:.3f}/{p['expectKg']:.3f} kg" for p in W.picks)
    return (f"4 friction grasps ({kg}); IK worst {ik * 1000:.1f} mm; deepest contact {probe.pen * 1000:.1f} mm; "
            f"tote on LD-90 at x {probe.tote['W3']['ld_local_x']:.3f}, in hatch {math.dist(probe.tote['W4']['world'][:2], (hx, hy)) * 1000:.0f} mm off centre; "
            f"energy " + ", ".join(f"{k} {v:.1f} Wh" for k, v in W.energy_wh.items()))


def _move_item(W, item, bag, yaw, dx, dy):
    """Turn a bagged container about its own centre and shift it, bag and all (before the run)."""
    m, d = W.m, W.d
    ca, sa = math.cos(yaw), math.sin(yaw)
    q = np.array([math.cos(yaw / 2), 0.0, 0.0, math.sin(yaw / 2)])
    c0 = d.body(item).xpos.copy()
    for b in (item, bag):
        a = m.jnt_qposadr[m.body(b).jntadr[0]]
        p = d.qpos[a:a + 3] - c0
        d.qpos[a:a + 3] = c0 + [ca * p[0] - sa * p[1] + dx, sa * p[0] + ca * p[1] + dy, p[2]]
        out = np.zeros(4)
        mujoco.mju_mulQuat(out, q, d.qpos[a + 3:a + 7].copy())
        d.qpos[a + 3:a + 7] = out
    mujoco.mj_forward(m, d)
    for _ in range(50):
        W.step(0.01)


def test_moved_item():
    sc = Scenario()
    W = sc.world
    _move_item(W, "item_a", "bag_a", math.radians(20), 0.015, -0.01)
    sc.auto = True
    assert sc.command({"cmd": "start"}) is None
    while sc.t < 120 and len([p for p in W.picks if p["where"] == "KDX"]) < 2:
        sc.step(0.1)
    _check_picks(W, 2)
    a = W.picks[0]
    return f"moved container picked on attempt {a['attempt']}, {a['kg']:.3f} kg, grip {a['gripN']:.1f} N"


CASES = [("model", test_model), ("normal", test_normal), ("moved item", test_moved_item)]

if __name__ == "__main__":
    failed = 0
    for label, fn in CASES:
        t0 = time.time()
        try:
            detail = fn()
            print(f"PASS {label:11s} {time.time() - t0:5.1f} s  {detail}", flush=True)
        except AssertionError as e:
            failed += 1
            print(f"FAIL {label}: {e}", flush=True)
    print("all passed" if not failed else f"{failed} failed")
    sys.exit(1 if failed else 0)
