"""Builds the MJCF scene: warehouse (CNC) -> airlock MAL-2 -> Grade D -> Line 2 -> at-line QC lab.

Real equipment from the hackathon deck (slide 59):
  * Kardex Remstar vertical lift module (modelled to typical VLM proportions)
  * ABB YuMi IRB 14000 dual-arm robot (from the open yumi_description URDF, BSD-2)
    on a column on a differential-drive base: the "mobile YuMi"
  * automated airlock with interlocked doors, transfer carriage, spray and wipe
  * Staubli Sterimove cleanroom AMR (published footprint 804 x 701 x 575 mm)
  * Omron LD-90 warehouse AMR with a roller top (published footprint 699 x 500 x 383 mm)

The warehouse hall, its stock (every lot in site_data.json at its location) and the LD-90 are
built in warehouse.py.

Run `python scene.py` to write scene_out.xml for inspection.
"""
from __future__ import annotations

import math
import os
import xml.etree.ElementTree as ET

import numpy as np

import warehouse

HERE = os.path.dirname(os.path.abspath(__file__))
YUMI_DIR = os.path.join(HERE, "assets", "yumi_src", "yumi_description")
YUMI_MESH = os.path.join(YUMI_DIR, "meshes")

# ---------------------------------------------------------------- layout (m)
# x runs with the flow: warehouse (-11..9, storage hall in the west), airlock (9..12), Grade D (12..23)
WH_X = (warehouse.WEST_X, 9.0)
AL_X = (9.0, 12.0)
D_X = (12.0, 23.0)
Y_SPAN = (-4.5, 5.0)

KARDEX = dict(cx=1.6, cy=3.4, sx=2.0, sy=1.4, sz=3.2)   # cabinet centre / size
KARDEX_FRONT = KARDEX["cy"] - KARDEX["sy"] / 2           # 2.7
TRAY_Z = 0.95                                            # tray top at access opening
TRAY_IN_Y = 3.25                                         # tray centre when inside
TRAY_OUT_Y = 2.45                                        # tray centre when presented
TRAY_HIGH_Z = 2.35                                       # tray storage height
TRAY_SIZE = (1.0, 0.6)

SURF_Z = 0.95          # common working height for tray, cart shelf, carriage, clean cart
ITEM = (0.04, 0.10, 0.09)    # KC-40 kit container (gripping width x, length y, height z), inside the 50 mm YuMi stroke
BAG = (0.046, 0.112, 0.098)  # outer bag around the container, removed in the airlock

# named poses: (x, y, yaw)
POSES = {
    "CH-W": (1.0, -1.6, math.pi / 2),
    "KDX": (1.62, 1.92, math.pi / 2),
    "AL-OUT": (8.42, 0.0, 0.0),
    "Q1": (5.6, -3.15, 0.0),
    "CH-D": (17.6, -2.6, math.pi / 2),
    "PRE-D": (14.9, 0.0, math.pi),
    "AL-IN": (12.95, 0.0, math.pi),
    "L2": (17.2, 1.55, 0.0),
    "L2-S": (18.6, 1.85, math.pi / 2),     # sample hand-over point at Line 2
    "QC-AL": (20.9, -0.25, -math.pi / 2),   # at-line QC lab receipt hatch
    **warehouse.POSES,                       # LD-90: charger CH-L, pick face WH-P1, booth hatch WH-SAMP
}
SAMPLE_TABLE = (18.6, 2.6)
BIN_XY = (11.35, -0.9)
RECEIPT_BENCH = (20.9, -1.0)
SAMPLE_BOX = (0.18, 0.13, 0.10)

DOOR_OUT_X = AL_X[0] - 0.1   # doors slide on the outside of the airlock walls
DOOR_IN_X = AL_X[1] + 0.1
# painted AMR lanes (the routes the fleet manager plans along)
LANES = [((1.0, -1.6), (1.0, -0.4)), ((1.0, -0.4), (1.62, 0.3)), ((1.62, 0.3), (1.62, 1.92)),
         ((1.62, 0.5), (2.6, 0.0)), ((2.6, 0.0), (8.42, 0.0)), ((3.5, 0.0), (3.2, -1.5)), ((3.2, -1.5), (3.4, -3.15)), ((3.4, -3.15), (5.6, -3.15)),
         ((12.95, 0.0), (17.6, 0.0)), ((17.6, 0.0), (17.6, -2.6)), ((14.9, 0.0), (14.9, 1.55)),
         ((14.9, 1.55), (18.6, 1.55)), ((18.6, 1.1), (18.6, 1.85)), ((18.6, 1.1), (20.9, 0.3)),
         ((20.9, 0.3), (20.9, -0.25)), ((20.9, 0.2), (17.6, -0.9)),
         ((2.6, 0.0), (1.0, -0.4))] + warehouse.LANES      # last: the MoMa's way back to its charger
CARRIAGE_OUT_X = 8.90    # carriage plate centre when extended through the outer door
CARRIAGE_IN_X = 12.19    # extended through the inner door, flush with the clean cart
CARRIAGE_MID_X = (CARRIAGE_OUT_X + CARRIAGE_IN_X) / 2
CLEAN_CART_X = 12.95     # clean cart centre (its -x top edge meets the carriage plate)

MOMA_BASE = (0.75, 0.55, 0.35)
YUMI_MOUNT = (0.04, 0.0, 0.85)   # yumi_body origin in the MoMa base frame
CART_W_OFF = (-0.08, 0.52, 0.0)   # warehouse cart centre in the MoMa frame (left side)
STERI = (0.804, 0.701, 0.575)


# ---------------------------------------------------------------- helpers
def f(*v):
    return " ".join(f"{x:.6g}" for x in v)


def quat_rpy(r, p, y):
    """URDF rpy (fixed-axis XYZ) -> MuJoCo quaternion (w x y z)."""
    cr, sr = math.cos(r / 2), math.sin(r / 2)
    cp, sp = math.cos(p / 2), math.sin(p / 2)
    cy, sy = math.cos(y / 2), math.sin(y / 2)
    return (cr * cp * cy + sr * sp * sy,
            sr * cp * cy - cr * sp * sy,
            cr * sp * cy + sr * cp * sy,
            cr * cp * sy - sr * sp * cy)


def xyaxes(pos, target, up=(0, 0, 1)):
    pos, target, up = (np.asarray(v, float) for v in (pos, target, up))
    fwd = target - pos
    fwd /= np.linalg.norm(fwd)
    x = np.cross(fwd, up)
    x /= np.linalg.norm(x)
    y = np.cross(x, fwd)
    return f(*x, *y)


# ---------------------------------------------------------------- YuMi (from URDF)
YUMI_LINK_RGBA = {
    "yumi_body": "0.93 0.93 0.94 1",
    "link_1": "0.55 0.58 0.64 1", "link_2": "0.92 0.92 0.93 1",
    "link_3": "0.55 0.58 0.64 1", "link_4": "0.92 0.92 0.93 1",
    "link_5": "0.55 0.58 0.64 1", "link_6": "0.92 0.92 0.93 1",
    "link_7": "0.40 0.42 0.46 1",
}
ARM_JOINTS = ["yumi_joint_1", "yumi_joint_2", "yumi_joint_7", "yumi_joint_3",
              "yumi_joint_4", "yumi_joint_5", "yumi_joint_6"]


LOWPOLY_DIR = os.path.join(HERE, "assets", "yumi_lowpoly")
LOWPOLY_CELL = 0.003   # m; vertex clustering grid for the render meshes (the URDF meshes have ~1.2 M triangles)


def _read_stl(path):
    with open(path, "rb") as fh:
        data = fh.read()
    n = int(np.frombuffer(data, "<u4", 1, 80)[0])
    if 84 + 50 * n == len(data):
        rec = np.frombuffer(data, np.dtype([("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")]), n, 84)
        return rec["v"].astype(np.float64)
    vals = [list(map(float, ln.split()[1:4])) for ln in data.decode("ascii", "ignore").splitlines()
            if ln.strip().startswith("vertex")]
    return np.array(vals).reshape(-1, 3, 3)


def lowpoly(src, dst, cell=LOWPOLY_CELL):
    """Vertex clustering: snap vertices to a grid, merge, drop collapsed and duplicate triangles.
    Visual only (the YuMi meshes have no collision role here). Cached next to the scene."""
    if os.path.exists(dst) and os.path.getmtime(dst) >= os.path.getmtime(src):
        return dst
    tri = _read_stl(src)
    v = tri.reshape(-1, 3)
    key = np.floor(v / cell).astype(np.int64)
    uniq, inv = np.unique(key, axis=0, return_inverse=True)
    inv = inv.reshape(-1)
    sums = np.zeros((len(uniq), 3))
    np.add.at(sums, inv, v)
    cnt = np.bincount(inv, minlength=len(uniq))[:, None]
    verts = sums / cnt
    f = inv.reshape(-1, 3)
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
    _, keep = np.unique(np.sort(f, axis=1), axis=0, return_index=True)
    f = f[np.sort(keep)]
    t = verts[f].astype(np.float32)
    nrm = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-12)
    rec = np.zeros(len(t), np.dtype([("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")]))
    rec["n"], rec["v"] = nrm, t
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(dst, "wb") as fh:
        fh.write(b"lowpoly render mesh".ljust(80, b" "))
        fh.write(np.array([len(t)], "<u4").tobytes())
        fh.write(rec.tobytes())
    return dst


def yumi_assets():
    out = []
    files = [(f"yumi_{n}", os.path.join(YUMI_MESH, n + ".stl")) for n in ["body"] + [f"link_{i}" for i in range(1, 8)]]
    files += [("yumi_grip_base", os.path.join(YUMI_MESH, "gripper", "base.stl")),
              ("yumi_finger", os.path.join(YUMI_MESH, "gripper", "finger.stl"))]
    for name, src in files:
        cell = LOWPOLY_CELL / 2 if name == "yumi_finger" else LOWPOLY_CELL
        out.append(f'<mesh name="{name}" file="{lowpoly(src, os.path.join(LOWPOLY_DIR, name + ".stl"), cell)}"/>')
    return "\n".join(out)


def yumi_bodies():
    """Nested MJCF bodies for the YuMi, read from the URDF joint tree."""
    tree = ET.parse(os.path.join(YUMI_DIR, "urdf", "yumi.urdf"))
    root = tree.getroot()
    joints = {}
    for j in root.findall("joint"):
        joints[j.find("child").get("link")] = j
    children = {}
    for child, j in joints.items():
        children.setdefault(j.find("parent").get("link"), []).append(child)

    def mesh_of(link):
        el = root.find(f"link[@name='{link}']/visual/geometry/mesh")
        return os.path.splitext(os.path.basename(el.get("filename")))[0] if el is not None else None

    def body(link, depth):
        ind = "  " * depth
        j = joints[link]
        o = j.find("origin")
        xyz = [float(v) for v in o.get("xyz").split()]
        rpy = [float(v) for v in o.get("rpy").split()]
        q = quat_rpy(*rpy)
        s = [f'{ind}<body name="{link}" pos="{f(*xyz)}" quat="{f(*q)}" gravcomp="1">']
        s.append(f'{ind}  <inertial pos="0 0 0.03" mass="1.6" diaginertia="0.006 0.006 0.004"/>')
        if j.get("type") == "revolute":
            lim = j.find("limit")
            big = any(j.get("name").startswith(f"yumi_joint_{k}") for k in (1, 2, 7, 3))
            s.append(f'{ind}  <joint name="{j.get("name")}" axis="0 0 1" range="{lim.get("lower")} {lim.get("upper")}" '
                     f'damping="{12 if big else 4}" armature="{0.08 if big else 0.03}"/>')
        m = mesh_of(link)
        key = m if m else ""
        rgba = YUMI_LINK_RGBA.get(key, "0.9 0.9 0.9 1")
        if m:
            s.append(f'{ind}  <geom type="mesh" mesh="yumi_{m}" rgba="{rgba}" contype="0" conaffinity="0" group="1"/>')
        for c in children.get(link, []):
            if c.startswith("gripper"):
                continue   # the URDF gripper is replaced by gripper() below (actuated fingers + TCP site)
            s.append(body(c, depth + 1))
        if link in ("yumi_link_7_r", "yumi_link_7_l"):
            s.append(gripper(link[-1], depth + 1))
        s.append(f"{ind}</body>")
        return "\n".join(s)

    out = ['<body name="yumi_body" pos="{}">'.format(f(*YUMI_MOUNT)),
           '  <inertial pos="-0.1 0 0.15" mass="12" diaginertia="0.4 0.4 0.3"/>',
           '  <geom type="mesh" mesh="yumi_body" rgba="{}" contype="0" conaffinity="0" group="1"/>'.format(YUMI_LINK_RGBA["yumi_body"])]
    for c in children.get("yumi_body", []):
        out.append(body(c, 1))
    out.append("</body>")
    return "\n".join(out)


GRIP_FORCE_N = 15.0     # squeeze force per jaw (YuMi SmartGripper servo finger: up to 20 N)
GRIP_STROKE = 0.025     # m per finger: jaws 0 to 50 mm apart
GRIP_SPEED = 0.025      # m/s per finger (SmartGripper maximum speed)


def gripper(side, depth):
    """SmartGripper with two servo fingers. Each finger carries a friction pad on its inner face
    (the mesh's inner face is the plane x = 0 of the finger frame, 0 to 50 mm apart over the stroke),
    and a touch sensor over that pad. Pads collide only with items, bags and boxes (contype 4 and 8),
    so the fingers never snag on trays, shelves or the carriage."""
    ind = "  " * depth
    q = quat_rpy(0, 0, math.pi)

    def finger(s, y, quat):
        rot = f' quat="{f(*quat)}"' if quat else ""
        return f"""{ind}  <body name="finger_{side}_{s}" pos="0 {y} 0.0837"{rot} gravcomp="1">
{ind}    <inertial pos="0 0 0.02" mass="0.02" diaginertia="1e-5 1e-5 1e-5"/>
{ind}    <joint name="grip_{side}_{s}" type="slide" axis="-1 0 0" range="0 {GRIP_STROKE}" damping="10" armature="0.02"/>
{ind}    <geom type="mesh" mesh="yumi_finger" rgba="0.18 0.32 0.62 1" contype="0" conaffinity="0" group="1"/>
{ind}    <geom name="pad_{side}_{s}" type="box" pos="-0.0015 0.0065 0.035" size="0.0015 0.009 0.015" rgba="0.1 0.1 0.1 0" group="3"
{ind}          contype="0" conaffinity="12" condim="4" priority="1" friction="1.0 0.02 0.001" solref="0.004 1" solimp="0.95 0.99 0.001"/>
{ind}    <site name="touch_{side}_{s}" type="box" pos="-0.0015 0.0065 0.035" size="0.004 0.011 0.017" rgba="0 0 0 0" group="4"/>
{ind}  </body>"""

    return f"""{ind}<body name="gripper_{side}" pos="0 0 0.007" quat="{f(*q)}" gravcomp="1">
{ind}  <inertial pos="0 0 0.04" mass="0.25" diaginertia="0.0004 0.0004 0.0003"/>
{ind}  <geom type="mesh" mesh="yumi_grip_base" rgba="0.82 0.83 0.85 1" contype="0" conaffinity="0" group="1"/>
{ind}  <site name="tcp_{side}" pos="0 0 0.125" size="0.006" rgba="1 0 0 0" group="4"/>
{ind}  <site name="wrist_{side}" pos="0 0 0" size="0.006" rgba="0 0 0 0" group="4"/>
{finger("a", -0.0065, None)}
{finger("b", 0.0065, q)}
{ind}</body>"""


# ---------------------------------------------------------------- robots
def wheel(name, x, y, r, width, side_axis="0 1 0", rgba="0.12 0.12 0.13 1"):
    return f"""<body name="{name}" pos="{f(x, y, r)}">
      <joint name="{name}" type="hinge" axis="{side_axis}" damping="0.5"/>
      <inertial pos="0 0 0" mass="3" diaginertia="0.02 0.03 0.02"/>
      <geom type="cylinder" size="{f(r, width / 2)}" euler="1.5708 0 0" rgba="{rgba}" contype="0" conaffinity="0"/>
      <geom type="sphere" size="{r:.4f}" rgba="0 0 0 0" group="3" friction="1.4 0.02 0.002" contype="1" conaffinity="1" condim="3"/>
    </body>"""


def moma_xml():
    bx, by, bz = MOMA_BASE
    x, y, yaw = POSES["CH-W"]
    col_h = YUMI_MOUNT[2] - bz
    return f"""
  <body name="moma" pos="{f(x, y, 0.0)}" euler="0 0 {yaw:.5f}">
    <freejoint name="moma_free"/>
    <inertial pos="0 0 0.25" mass="140" diaginertia="9 11 12"/>
    <geom name="moma_shell" type="box" pos="0 0 {(bz + 0.06) / 2 + 0.0:.4f}" size="{f(bx / 2, by / 2, (bz - 0.06) / 2)}"
          material="white_plastic" contype="0" conaffinity="0"/>
    <geom type="box" pos="0 0 0.10" size="{f(bx / 2 + 0.004, by / 2 + 0.004, 0.045)}" rgba="0.12 0.12 0.13 1" contype="0" conaffinity="0"/>
    <geom type="box" pos="{bx / 2 - 0.002:.4f} 0 0.16" size="0.004 0.16 0.04" rgba="0.08 0.08 0.09 1" contype="0" conaffinity="0"/>
    <geom type="box" pos="0 0 {bz + 0.004:.4f}" size="{f(bx / 2 - 0.02, by / 2 - 0.02, 0.006)}" rgba="0.85 0.86 0.88 1" contype="0" conaffinity="0"/>
    <geom type="box" pos="0 0 {bz * 0.8:.4f}" size="{f(bx / 2 + 0.003, by / 2 + 0.003, 0.006)}" material="led_blue" contype="0" conaffinity="0"/>
    <geom type="cylinder" pos="{f(-0.05, 0, bz + col_h / 2)}" size="{f(0.11, col_h / 2)}" material="white_plastic" contype="0" conaffinity="0"/>
    <geom type="cylinder" pos="{f(-0.05, 0, bz + col_h - 0.18)}" size="0.113 0.008" material="led_blue" contype="0" conaffinity="0"/>
    <geom type="cylinder" pos="{f(0.16, 0.16, bz + 0.012)}" size="0.03 0.012" rgba="0.08 0.08 0.08 1" contype="0" conaffinity="0"/>
    <geom type="sphere" pos="0.29 0 0.05" size="0.05" rgba="0.2 0.2 0.2 1" friction="0.001 0.001 0.001" contype="1" conaffinity="1" condim="1"/>
    <geom type="sphere" pos="-0.29 0 0.05" size="0.05" rgba="0.2 0.2 0.2 1" friction="0.001 0.001 0.001" contype="1" conaffinity="1" condim="1"/>
    <camera name="moma_eye" pos="-0.2 0 1.6" xyaxes="0 -1 0 0.5 0 0.86"/>
    {wheel("moma_wl", 0, 0.22, 0.1, 0.05)}
    {wheel("moma_wr", 0, -0.22, 0.1, 0.05)}
    {yumi_bodies()}
  </body>"""


def cart_w_xml():
    """Warehouse transport cart (CART-W-07): stainless frame, four shelves, glass on three sides."""
    x, y, yaw = POSES["CH-W"]
    c, s = math.cos(yaw), math.sin(yaw)
    ox, oy, _ = CART_W_OFF
    wx, wy = x + c * ox - s * oy, y + s * ox + c * oy
    L, W, H = 0.6, 0.46, 1.15
    shelves = [0.35, 0.65, SURF_Z - 0.012]
    g = []
    for px in (-L / 2 + 0.015, L / 2 - 0.015):
        for py in (-W / 2 + 0.015, W / 2 - 0.015):
            g.append(f'<geom type="box" pos="{f(px, py, H / 2 + 0.06)}" size="0.012 0.012 {H / 2:.3f}" material="steel" contype="0" conaffinity="0"/>')
            g.append(f'<geom type="sphere" pos="{f(px, py, 0.03)}" size="0.03" rgba="0.15 0.15 0.15 1" friction="0.02 0.001 0.001" contype="1" conaffinity="1" condim="1"/>')
            g.append(f'<geom type="cylinder" pos="{f(px, py, 0.045)}" size="0.02 0.015" rgba="0.2 0.4 0.75 1" contype="0" conaffinity="0"/>')
    for z in shelves:
        g.append(f'<geom type="box" pos="{f(0, 0, z)}" size="{f(L / 2 - 0.01, W / 2 - 0.01, 0.012)}" material="shelf_white" contype="2" conaffinity="4" friction="0.9 0.01 0.001"/>')
        g.append(f'<geom type="box" pos="{f(0, W / 2 - 0.01, z + 0.025)}" size="{f(L / 2 - 0.01, 0.006, 0.013)}" material="steel" contype="2" conaffinity="4"/>')
        g.append(f'<geom type="box" pos="{f(0, -W / 2 + 0.01, z + 0.025)}" size="{f(L / 2 - 0.01, 0.006, 0.013)}" material="steel" contype="2" conaffinity="4"/>')
        for sx in (-1, 1):
            g.append(f'<geom type="box" pos="{f(sx * (L / 2 - 0.01), 0, z + 0.025)}" size="{f(0.006, W / 2 - 0.01, 0.013)}" material="steel" contype="2" conaffinity="4"/>')
    g.append(f'<geom type="box" pos="{f(0, W / 2, (0.2 + H) / 2)}" size="{f(L / 2, 0.004, (H - 0.2) / 2)}" material="glass" contype="0" conaffinity="0"/>')
    for sx in (-1, 1):
        g.append(f'<geom type="box" pos="{f(sx * L / 2, 0, (0.2 + H) / 2)}" size="{f(0.004, W / 2, (H - 0.2) / 2)}" material="glass" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(0, -W / 2 + 0.012, H + 0.06)}" size="{f(L / 2, 0.012, 0.012)}" material="steel" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(0, W / 2 - 0.012, H + 0.06)}" size="{f(L / 2, 0.012, 0.012)}" material="steel" contype="0" conaffinity="0"/>')
    return f"""
  <body name="cart_w" pos="{f(wx, wy, 0.0)}" euler="0 0 {yaw:.5f}">
    <freejoint name="cart_w_free"/>
    <inertial pos="0 0 0.6" mass="28" diaginertia="3 3 1.5"/>
    {chr(10).join("    " + x for x in g)}
  </body>"""


def cart_d_xml():
    """Clean-side cart (CART-D-03): open ends so the Sterimove can drive under it."""
    L, W = 1.0, 0.86
    top = SURF_Z
    g = []
    for px in (-L / 2 + 0.02, L / 2 - 0.02):
        for py in (-W / 2 + 0.02, W / 2 - 0.02):
            g.append(f'<geom type="box" pos="{f(px, py, top / 2)}" size="{f(0.018, 0.018, top / 2 - 0.02)}" material="steel" contype="0" conaffinity="0"/>')
            g.append(f'<geom type="sphere" pos="{f(px, py, 0.03)}" size="0.03" rgba="0.15 0.15 0.15 1" friction="0.02 0.001 0.001" contype="1" conaffinity="1" condim="1"/>')
            g.append(f'<geom type="cylinder" pos="{f(px, py, 0.045)}" size="0.02 0.015" rgba="0.2 0.4 0.75 1" contype="0" conaffinity="0"/>')
    for py in (-W / 2 + 0.02, W / 2 - 0.02):
        g.append(f'<geom type="box" pos="{f(0, py, 0.64)}" size="{f(L / 2, 0.016, 0.016)}" material="steel" contype="0" conaffinity="0"/>')
    g.append(f'<geom name="cart_d_top" type="box" pos="{f(0, 0, top - 0.012)}" size="{f(L / 2, W / 2, 0.012)}" material="steel_top" contype="2" conaffinity="4" friction="0.7 0.01 0.001"/>')
    g.append(f'<geom type="box" pos="{f(L / 2 - 0.006, 0, top + 0.02)}" size="{f(0.006, W / 2, 0.02)}" material="steel" contype="2" conaffinity="4"/>')
    for py in (-W / 2 + 0.006, W / 2 - 0.006):
        g.append(f'<geom type="box" pos="{f(0, py, top + 0.02)}" size="{f(L / 2, 0.006, 0.02)}" material="steel" contype="2" conaffinity="4"/>')
    g.append(f'<geom type="box" pos="{f(0, 0, top + 0.0005)}" size="{f(L / 2 - 0.1, 0.012, 0.0006)}" rgba="0.15 0.65 0.4 1" contype="0" conaffinity="0"/>')
    return f"""
  <body name="cart_d" pos="{f(CLEAN_CART_X, 0, 0.0)}">
    <freejoint name="cart_d_free"/>
    <inertial pos="0 0 0.6" mass="22" diaginertia="2.5 2.5 2"/>
    {chr(10).join("    " + x for x in g)}
  </body>"""


def sterimove_xml():
    L, W, H = STERI
    x, y, yaw = POSES["CH-D"]
    r = 0.115
    body_z0 = 0.13
    hb = (H - body_z0) / 2
    shell_hb = hb - 0.006   # ends inside the top plate, so the two faces do not flicker
    wheels_vis = []
    for px in (-L / 2 + 0.14, L / 2 - 0.14):
        for py in (-W / 2 + 0.02, W / 2 - 0.02):
            wheels_vis.append(f'<geom type="cylinder" pos="{f(px, py, r)}" size="{f(r, 0.032)}" euler="1.5708 0 0" rgba="0.13 0.18 0.55 1" contype="0" conaffinity="0"/>')
            wheels_vis.append(f'<geom type="cylinder" pos="{f(px, py + (0.034 if py > 0 else -0.034), r)}" size="{f(r * 0.72, 0.003)}" euler="1.5708 0 0" material="steel_bright" contype="0" conaffinity="0"/>')
            wheels_vis.append(f'<geom type="box" pos="{f(px, py - (0.035 if py > 0 else -0.035), r + 0.06)}" size="0.04 0.012 0.07" material="steel" contype="0" conaffinity="0"/>')
    pins = []
    for px in (-0.22, 0.22):
        for py in (-0.2, 0.2):
            pins.append(f'<geom type="cylinder" pos="{f(px, py, H + 0.008)}" size="0.025 0.012" material="steel_bright" contype="0" conaffinity="0"/>')
    return f"""
  <body name="sterimove" pos="{f(x, y, 0.0)}" euler="0 0 {yaw:.5f}">
    <freejoint name="steri_free"/>
    <inertial pos="0 0 0.2" mass="180" diaginertia="8 10 12"/>
    <geom name="steri_shell" type="box" pos="{f(0, 0, body_z0 + shell_hb)}" size="{f(L / 2 - 0.03, W / 2 - 0.07, shell_hb)}" material="stainless" contype="0" conaffinity="0"/>
    <geom type="box" pos="{f(0, 0, H - 0.012)}" size="{f(L / 2 - 0.01, W / 2 - 0.05, 0.012)}" material="steel_bright" contype="0" conaffinity="0"/>
    <geom type="box" pos="{f(0, 0, body_z0 + hb * 0.9)}" size="{f(L / 2 - 0.028, W / 2 - 0.068, 0.006)}" material="led_green" contype="0" conaffinity="0"/>
    <geom type="box" pos="{f(L / 2 - 0.028, 0, body_z0 + hb * 1.25)}" size="0.004 0.13 0.075" rgba="0.03 0.03 0.04 1" contype="0" conaffinity="0"/>
    <geom type="box" pos="{f(L / 2 - 0.025, 0, body_z0 + hb * 1.25)}" size="0.002 0.115 0.06" material="screen" contype="0" conaffinity="0"/>
    <geom type="cylinder" pos="{f(L / 2 - 0.05, W / 2 - 0.07, body_z0 + hb * 1.6)}" size="0.018 0.02" euler="1.5708 0 0" rgba="0.85 0.1 0.1 1" contype="0" conaffinity="0"/>
    <geom type="cylinder" pos="{f(L / 2 - 0.05, -W / 2 + 0.07, body_z0 + hb * 1.6)}" size="0.018 0.02" euler="1.5708 0 0" rgba="0.85 0.1 0.1 1" contype="0" conaffinity="0"/>
    {chr(10).join("    " + w for w in wheels_vis)}
    {chr(10).join("    " + p for p in pins)}
    <geom type="sphere" pos="{f(L / 2 - 0.12, 0, 0.05)}" size="0.05" rgba="0.2 0.2 0.2 0" friction="0.001 0.001 0.001" contype="1" conaffinity="1" condim="1"/>
    <geom type="sphere" pos="{f(-L / 2 + 0.12, 0, 0.05)}" size="0.05" rgba="0.2 0.2 0.2 0" friction="0.001 0.001 0.001" contype="1" conaffinity="1" condim="1"/>
    {wheel("steri_wl", 0, 0.2, 0.1, 0.05, rgba="0.1 0.1 0.12 1")}
    {wheel("steri_wr", 0, -0.2, 0.1, 0.05, rgba="0.1 0.1 0.12 1")}
  </body>"""


def kardex_xml():
    k = KARDEX
    cx, cy, sx, sy, sz = k["cx"], k["cy"], k["sx"], k["sy"], k["sz"]
    front = KARDEX_FRONT
    g = []
    # side columns and back
    for px in (cx - sx / 2 + 0.06, cx + sx / 2 - 0.06):
        g.append(f'<geom type="box" pos="{f(px, cy, sz / 2)}" size="{f(0.06, sy / 2, sz / 2)}" material="kardex_frame" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(cx, cy + sy / 2 - 0.02, sz / 2)}" size="{f(sx / 2, 0.02, sz / 2)}" material="kardex_panel" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(cx, cy, sz + 0.03)}" size="{f(sx / 2, sy / 2, 0.03)}" material="kardex_frame" contype="0" conaffinity="0"/>')
    # front: lower cabinet, access opening counter, upper glass with storage trays visible
    open_lo, open_hi = TRAY_Z - 0.12, TRAY_Z + 0.34
    g.append(f'<geom type="box" pos="{f(cx, front + 0.03, open_lo / 2)}" size="{f(sx / 2 - 0.12, 0.03, open_lo / 2)}" material="kardex_panel" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(cx, front - 0.05, open_lo - 0.02)}" size="{f(sx / 2 - 0.12, 0.08, 0.02)}" material="kardex_frame" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(cx, front + 0.03, (open_hi + 1.45) / 2)}" size="{f(sx / 2 - 0.12, 0.03, (1.45 - open_hi) / 2)}" material="kardex_panel" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(cx, front + 0.01, 1.47)}" size="{f(sx / 2 - 0.12, 0.012, 0.02)}" material="led_blue" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(cx, front + 0.03, (1.5 + sz) / 2)}" size="{f(sx / 2 - 0.12, 0.012, (sz - 1.5) / 2)}" material="glass" contype="0" conaffinity="0"/>')
    for i, z in enumerate(np.arange(1.62, sz - 0.1, 0.16)):
        g.append(f'<geom type="box" pos="{f(cx, cy - 0.05, z)}" size="{f(sx / 2 - 0.16, sy / 2 - 0.2, 0.012)}" rgba="0.36 0.47 0.62 1" contype="0" conaffinity="0"/>')
        for j in range(5):
            bx = cx - sx / 2 + 0.35 + j * 0.33 + (i % 3) * 0.04
            g.append(f'<geom type="box" pos="{f(bx, cy - 0.25, z + 0.05)}" size="0.1 0.12 0.04" rgba="{0.92 - 0.04 * (j % 2):.2f} {0.9 - 0.06 * ((i + j) % 3):.2f} 0.86 1" contype="0" conaffinity="0"/>')
    # lift carriage and tray (prismatic joints, WCS-driven)
    tx, ty = TRAY_SIZE
    return f"""
  <body name="kardex" pos="0 0 0">
    {chr(10).join("    " + x for x in g)}
    <body name="kardex_lift" pos="{f(cx, TRAY_IN_Y, 0)}" gravcomp="1">
      <joint name="kardex_lift" type="slide" axis="0 0 1" range="{TRAY_Z - 0.01:.3f} {TRAY_HIGH_Z + 0.01:.3f}" damping="3000" armature="10"/>
      <inertial pos="0 0 0" mass="30" diaginertia="1 1 1"/>
      <geom type="box" pos="0 0 -0.05" size="{f(tx / 2 + 0.06, ty / 2 + 0.04, 0.02)}" rgba="0.55 0.58 0.62 1" contype="0" conaffinity="0"/>
      <body name="kardex_tray" pos="0 0 0" gravcomp="1">
        <joint name="kardex_tray" type="slide" axis="0 -1 0" range="-0.01 {TRAY_IN_Y - TRAY_OUT_Y + 0.01:.3f}" damping="1000" armature="5"/>
        <inertial pos="0 0 0" mass="8" diaginertia="0.3 0.3 0.3"/>
        <geom name="kardex_tray" type="box" pos="0 0 -0.015" size="{f(tx / 2, ty / 2, 0.015)}" material="tray" contype="2" conaffinity="4" friction="0.9 0.01 0.001"/>
        <geom type="box" pos="{f(0, ty / 2 - 0.01, 0.02)}" size="{f(tx / 2, 0.01, 0.02)}" material="tray" contype="2" conaffinity="4"/>
        <geom type="box" pos="{f(0, -ty / 2 + 0.006, 0.012)}" size="{f(tx / 2, 0.006, 0.012)}" material="tray" contype="2" conaffinity="4"/>
        <geom type="box" pos="{f(-tx / 2 + 0.01, 0, 0.02)}" size="{f(0.01, ty / 2, 0.02)}" material="tray" contype="2" conaffinity="4"/>
        <geom type="box" pos="{f(tx / 2 - 0.01, 0, 0.02)}" size="{f(0.01, ty / 2, 0.02)}" material="tray" contype="2" conaffinity="4"/>
        <geom type="box" pos="0.28 0.1 0.03" size="0.15 0.1 0.03" rgba="0.92 0.9 0.84 1" contype="2" conaffinity="4"/>
        <geom type="box" pos="0.3 -0.05 0.025" size="0.12 0.05 0.025" rgba="0.86 0.9 0.92 1" contype="2" conaffinity="4"/>
      </body>
    </body>
  </body>"""


def airlock_xml():
    x0, x1 = AL_X
    cx = (x0 + x1) / 2
    hw = 1.5
    H = 2.4
    g = []
    # glass side walls with corner posts; low end-wall panels beside the doors (cut away for the cameras)
    for py in (-hw, hw):
        g.append(f'<geom type="box" pos="{f(cx, py, H / 2)}" size="{f((x1 - x0) / 2, 0.015, H / 2)}" material="glass_wall" contype="0" conaffinity="0"/>')
        for px in (x0, x1):
            g.append(f'<geom type="box" pos="{f(px, py, H / 2)}" size="0.05 0.05 {H / 2:.3f}" material="frame_grey" contype="0" conaffinity="0"/>')
    for px in (x0, x1):
        for sgn in (-1, 1):
            g.append(f'<geom type="box" pos="{f(px, sgn * (0.62 + hw) / 2, 0.55)}" size="{f(0.06, (hw - 0.62) / 2, 0.55)}" material="wall_white" contype="0" conaffinity="0"/>')
            g.append(f'<geom type="box" pos="{f(px, sgn * 0.66, H / 2)}" size="{f(0.07, 0.04, H / 2)}" material="frame_grey" contype="0" conaffinity="0"/>')
        g.append(f'<geom type="box" pos="{f(px, 0, H - 0.15)}" size="{f(0.06, 0.7, 0.15)}" material="wall_white" contype="0" conaffinity="0"/>')
        g.append(f'<geom type="box" pos="{f(px, 0, H - 0.31)}" size="{f(0.065, 0.6, 0.012)}" material="led_amber" contype="0" conaffinity="0"/>')
    # transfer rail
    g.append(f'<geom type="box" pos="{f(cx, 0, 0.42)}" size="{f((x1 - x0) / 2 - 0.15, 0.12, 0.42)}" material="steel" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(cx, 0, 0.86)}" size="{f((x1 - x0) / 2 - 0.12, 0.03, 0.012)}" rgba="0.3 0.32 0.35 1" contype="0" conaffinity="0"/>')
    # spray nozzles on a manifold
    for i in range(6):
        px = cx - 0.5 + i * 0.2
        g.append(f'<geom type="cylinder" pos="{f(px, 0, 1.92)}" size="0.018 0.03" material="steel_bright" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(cx, 0, 1.97)}" size="0.62 0.03 0.02" material="steel" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(cx, 0, 2.2)}" size="0.03 0.03 0.22" material="steel" contype="0" conaffinity="0"/>')
    # waste bin for removed outer layers
    bx, by = BIN_XY
    g.append(f'<geom type="box" pos="{f(bx, by, 0.01)}" size="0.22 0.2 0.01" rgba="0.75 0.2 0.2 1" contype="2" conaffinity="4"/>')
    for sx, sy, hx, hy in ((0.22, 0, 0.008, 0.2), (-0.22, 0, 0.008, 0.2), (0, 0.2, 0.22, 0.008), (0, -0.2, 0.22, 0.008)):
        g.append(f'<geom type="box" pos="{f(bx + sx, by + sy, 0.22)}" size="{f(hx, hy, 0.22)}" rgba="0.8 0.22 0.22 1" contype="2" conaffinity="4"/>')
    # spray cones under the nozzles (made visible during SPRAY)
    for i in range(6):
        px = cx - 0.5 + i * 0.2
        g.append(f'<geom name="mist_{i}" type="cylinder" pos="{f(px, 0, 1.55)}" size="0.09 0.33" material="mist" contype="0" conaffinity="0"/>')
    return f"""
  <body name="airlock" pos="0 0 0">
    {chr(10).join("    " + x for x in g)}
    <body name="door_out" pos="{f(DOOR_OUT_X, 0, 0)}">
      <joint name="door_out" type="slide" axis="0 1 0" range="-0.01 1.25" damping="1000" armature="5"/>
      <inertial pos="0 0 1" mass="40" diaginertia="5 5 1"/>
      <geom type="box" pos="0 0 {(H - 0.3) / 2:.3f}" size="{f(0.035, 0.62, (H - 0.3) / 2)}" material="door_steel" contype="0" conaffinity="0"/>
      <geom type="box" pos="-0.04 0 1.35" size="0.004 0.32 0.4" material="glass" contype="0" conaffinity="0"/>
      <geom name="door_out_lamp" type="box" pos="-0.04 0.45 1.95" size="0.006 0.06 0.06" material="lamp_red" contype="0" conaffinity="0"/>
    </body>
    <body name="door_in" pos="{f(DOOR_IN_X, 0, 0)}">
      <joint name="door_in" type="slide" axis="0 1 0" range="-0.01 1.25" damping="1000" armature="5"/>
      <inertial pos="0 0 1" mass="40" diaginertia="5 5 1"/>
      <geom type="box" pos="0 0 {(H - 0.3) / 2:.3f}" size="{f(0.035, 0.62, (H - 0.3) / 2)}" material="door_steel" contype="0" conaffinity="0"/>
      <geom type="box" pos="0.04 0 1.35" size="0.004 0.32 0.4" material="glass" contype="0" conaffinity="0"/>
      <geom name="door_in_lamp" type="box" pos="0.04 0.45 1.95" size="0.006 0.06 0.06" material="lamp_red" contype="0" conaffinity="0"/>
    </body>
    <body name="carriage" pos="{f(CARRIAGE_MID_X, 0, 0)}">
      <joint name="carriage" type="slide" axis="1 0 0" range="{CARRIAGE_OUT_X - CARRIAGE_MID_X - 0.01:.3f} {CARRIAGE_IN_X - CARRIAGE_MID_X + 0.01:.3f}" damping="1500" armature="5"/>
      <inertial pos="0 0 0.9" mass="12" diaginertia="0.5 0.5 0.5"/>
      <geom type="box" pos="0 0 0.89" size="0.08 0.06 0.03" rgba="0.3 0.32 0.35 1" contype="0" conaffinity="0"/>
      <geom name="carriage_plate" type="box" pos="0 0 {SURF_Z - 0.01:.3f}" size="0.26 0.22 0.01" material="steel_top" contype="2" conaffinity="4" friction="0.6 0.01 0.001"/>
      <geom type="box" pos="0 0.215 {SURF_Z + 0.012:.3f}" size="0.26 0.005 0.012" material="steel" contype="2" conaffinity="4"/>
      <geom type="box" pos="0 -0.215 {SURF_Z + 0.012:.3f}" size="0.26 0.005 0.012" material="steel" contype="2" conaffinity="4"/>
      <body name="pusher" pos="-0.245 0 0">
        <joint name="pusher" type="slide" axis="1 0 0" range="-0.01 0.72" damping="200" armature="1"/>
        <inertial pos="0 0 {SURF_Z + 0.03:.3f}" mass="2" diaginertia="0.02 0.02 0.02"/>
        <geom name="pusher" type="box" pos="0 0 {SURF_Z + 0.035:.3f}" size="0.012 0.2 0.03" rgba="0.15 0.55 0.85 1" contype="2" conaffinity="4" friction="0.2 0.01 0.001"/>
      </body>
    </body>
  </body>"""


def line2_xml():
    """Line 2 place of use: filling line with isolator and an infeed table."""
    g = []
    lx0, lx1, ly = 15.4, 22.2, 3.6
    cx = (lx0 + lx1) / 2
    g.append(f'<geom type="box" pos="{f(cx, ly, 0.45)}" size="{f((lx1 - lx0) / 2, 0.55, 0.45)}" material="stainless" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(cx, ly, 0.92)}" size="{f((lx1 - lx0) / 2, 0.55, 0.02)}" material="steel_top" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(cx + 0.6, ly, 1.45)}" size="{f((lx1 - lx0) / 2 - 0.8, 0.5, 0.52)}" material="glass_wall" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(cx + 0.6, ly, 1.99)}" size="{f((lx1 - lx0) / 2 - 0.75, 0.55, 0.04)}" material="wall_white" contype="0" conaffinity="0"/>')
    for i in range(8):
        px = lx0 + 1.4 + i * 0.6
        g.append(f'<geom type="cylinder" pos="{f(px, ly - 0.1, 1.02)}" size="0.06 0.08" rgba="0.75 0.82 0.88 1" contype="0" conaffinity="0"/>')
    for i in range(3):
        px = lx0 + 2.0 + i * 1.6
        g.append(f'<geom type="cylinder" pos="{f(px, ly - 0.51, 1.5)}" size="0.07 0.01" euler="1.5708 0 0" rgba="0.1 0.1 0.12 1" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(lx1 - 0.4, ly - 0.75, 1.2)}" size="0.25 0.05 0.2" rgba="0.08 0.09 0.1 1" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(lx1 - 0.4, ly - 0.8, 1.2)}" size="0.22 0.002 0.17" material="screen" contype="0" conaffinity="0"/>')
    # infeed table at the place of use
    g.append(f'<geom type="box" pos="{f(16.2, 2.55, SURF_Z / 2 - 0.006)}" size="{f(0.5, 0.35, SURF_Z / 2 - 0.006)}" material="stainless" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(16.2, 2.55, SURF_Z - 0.01)}" size="0.5 0.35 0.01" material="steel_top" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(17.2, 1.55, 0.004)}" size="0.6 0.5 0.002" material="zone_mark" contype="0" conaffinity="0"/>')
    # sampling station (in-process sample is handed to the Sterimove here)
    sx, sy = SAMPLE_TABLE
    g.append(f'<geom type="box" pos="{f(sx, sy, SURF_Z / 2 - 0.006)}" size="0.25 0.18 {SURF_Z / 2 - 0.006:.3f}" material="stainless" contype="0" conaffinity="0"/>')
    g.append(f'<geom name="sample_table" type="box" pos="{f(sx, sy, SURF_Z - 0.01)}" size="0.25 0.18 0.01" material="steel_top" contype="2" conaffinity="4"/>')
    g.append(f'<geom type="box" pos="{f(sx + 0.12, sy + 0.12, SURF_Z + 0.004)}" size="0.07 0.04 0.004" material="led_amber" contype="0" conaffinity="0"/>')
    return "\n".join("  " + x for x in g)


def lab_xml():
    """At-line QC lab QC-AL: glass room, receipt pass-through bench, HPLC on a lab bench."""
    g = []
    x0, x1, y0, y1 = 19.8, 22.95, -3.9, -1.0
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    g.append(f'<geom type="box" pos="{f(cx, cy, 0.0025)}" size="{f((x1 - x0) / 2, (y1 - y0) / 2, 0.0015)}" material="floor_lab" contype="0" conaffinity="0"/>')
    rb = RECEIPT_BENCH
    # glass walls (north wall has the pass-through counter)
    for (ax, ay, bx, by) in ((x0, y1, rb[0] - 0.55, y1), (rb[0] + 0.55, y1, x1, y1), (x0, y0, x0, y1), (x1, y0, x1, y1)):
        L = math.hypot(bx - ax, by - ay)
        ang = math.atan2(by - ay, bx - ax)
        g.append(f'<geom type="box" pos="{f((ax + bx) / 2, (ay + by) / 2, 1.1)}" size="{f(L / 2, 0.015, 1.1)}" euler="0 0 {ang:.5f}" material="glass_wall" contype="0" conaffinity="0"/>')
        g.append(f'<geom type="box" pos="{f((ax + bx) / 2, (ay + by) / 2, 2.2)}" size="{f(L / 2 + 0.02, 0.03, 0.03)}" euler="0 0 {ang:.5f}" material="frame_grey" contype="0" conaffinity="0"/>')
    for px, py in ((x0, y1), (x1, y1), (x0, y0), (x1, y0), (rb[0] - 0.55, y1), (rb[0] + 0.55, y1)):
        g.append(f'<geom type="box" pos="{f(px, py, 1.1)}" size="0.035 0.035 1.1" material="frame_grey" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(rb[0], y1, 1.75)}" size="0.55 0.015 0.45" material="glass_wall" contype="0" conaffinity="0"/>')
    # receipt bench (pass-through counter)
    g.append(f'<geom type="box" pos="{f(rb[0], rb[1], 0.44)}" size="0.5 0.25 0.44" material="stainless" contype="0" conaffinity="0"/>')
    g.append(f'<geom name="receipt_bench" type="box" pos="{f(rb[0], rb[1], 0.89)}" size="0.52 0.27 0.012" material="steel_top" contype="2" conaffinity="4"/>')
    g.append(f'<geom type="box" pos="{f(rb[0] - 0.36, rb[1] + 0.2, 0.905)}" size="0.08 0.05 0.004" material="led_green" contype="0" conaffinity="0"/>')
    # lab bench with HPLC-1 (solvent tray, pump, autosampler, column oven, detector)
    bx, by = 22.35, -2.45
    g.append(f'<geom type="box" pos="{f(bx, by, 0.44)}" size="0.35 0.9 0.44" rgba="0.93 0.94 0.95 1" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(bx, by, 0.895)}" size="0.37 0.92 0.015" rgba="0.25 0.27 0.3 1" contype="0" conaffinity="0"/>')
    hx, hy = bx + 0.05, by + 0.35
    z = 0.91
    for name, h, rgba in (("pump", 0.17, "0.86 0.87 0.89 1"), ("sampler", 0.24, "0.9 0.91 0.92 1"),
                          ("oven", 0.15, "0.84 0.85 0.87 1"), ("detector", 0.16, "0.88 0.89 0.9 1")):
        g.append(f'<geom type="box" pos="{f(hx, hy, z + h / 2)}" size="{f(0.22, 0.2, h / 2 - 0.003)}" rgba="{rgba}" contype="0" conaffinity="0"/>')
        g.append(f'<geom type="box" pos="{f(hx - 0.221, hy, z + h / 2)}" size="{f(0.002, 0.17, h / 2 - 0.02)}" rgba="0.72 0.74 0.77 1" contype="0" conaffinity="0"/>')
        z += h
    g.append(f'<geom type="box" pos="{f(hx, hy, z + 0.05)}" size="0.2 0.18 0.05" rgba="0.75 0.8 0.86 0.5" contype="0" conaffinity="0"/>')
    for i in range(4):
        g.append(f'<geom type="cylinder" pos="{f(hx - 0.08 + (i % 2) * 0.14, hy - 0.06 + (i // 2) * 0.12, z + 0.08)}" size="0.035 0.075" rgba="0.65 0.8 0.95 0.75" contype="0" conaffinity="0"/>')
    g.append(f'<geom name="hplc_led" type="box" pos="{f(hx - 0.224, hy + 0.12, 0.91 + 0.12)}" size="0.003 0.03 0.012" material="led_green" contype="0" conaffinity="0"/>')
    # data station
    g.append(f'<geom type="box" pos="{f(bx + 0.1, by - 0.45, 1.15)}" size="0.02 0.26 0.16" rgba="0.08 0.09 0.1 1" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(bx + 0.078, by - 0.45, 1.15)}" size="0.002 0.24 0.14" material="screen" contype="0" conaffinity="0"/>')
    g.append(f'<geom type="box" pos="{f(bx + 0.1, by - 0.45, 0.96)}" size="0.06 0.06 0.05" rgba="0.2 0.2 0.22 1" contype="0" conaffinity="0"/>')
    return "\n".join("  " + x for x in g)


def sample_box_xml():
    sx, sy = SAMPLE_TABLE
    bx, by, bz = SAMPLE_BOX
    return f"""
  <body name="sample_box" pos="{f(sx - 0.05, sy - 0.03, SURF_Z + bz / 2 + 0.003)}">
    <freejoint name="sample_box_free"/>
    <inertial pos="0 0 0" mass="0.8" diaginertia="0.002 0.002 0.002"/>
    <geom name="sample_box" type="box" size="{f(bx / 2, by / 2, bz / 2 - 0.012)}" pos="0 0 -0.012" rgba="0.96 0.96 0.97 1" contype="4" conaffinity="7" friction="0.9 0.01 0.001"/>
    <geom type="box" size="{f(bx / 2 + 0.004, by / 2 + 0.004, 0.012)}" pos="0 0 {bz / 2 - 0.012:.4f}" rgba="0.85 0.18 0.2 1" contype="0" conaffinity="0"/>
    <geom type="box" size="0.018 0.006 0.022" pos="{f(bx / 2 + 0.008, 0, bz / 2 - 0.03)}" rgba="0.95 0.75 0.1 1" contype="0" conaffinity="0"/>
    <geom type="box" size="{f(bx / 2 - 0.03, 0.0006, 0.02)}" pos="{f(0, -by / 2 - 0.0006, -0.01)}" rgba="0.1 0.5 0.85 1" contype="0" conaffinity="0"/>
  </body>"""


# People and where they stand when idle (x, y, heading deg). They are moved kinematically (mocap): they walk
# to a hand-over, carry the load in both hands and walk back (world.Person). The dispensing operator waits
# at the booth balance, the QC coordinator at the receipt pass-through on the corridor side.
PEOPLE = {
    "op_warehouse": (-0.15, 2.15, 0, "0.15 0.35 0.65 1"),
    "op_line": (17.75, 2.75, -90, "0.9 0.92 0.95 1"),
    "op_dispense": (-4.6, 3.72, 90, "0.88 0.9 0.96 1"),
    "qc_coord": (20.15, -0.62, 0, "0.92 0.93 0.97 1"),
    "qc_analyst": (21.6, -2.6, 0, "0.92 0.93 0.97 1"),
}
PERSON_HANDS = (0.34, 0.12, 0.98)     # carrying: hands forward of the body axis, apart from it, above the floor


def person(name, x, y, yaw_deg, shirt):
    """A person: legs, body, head; arms at rest with a tablet, and (hidden until they carry something)
    both arms reaching forward with the hands together under the load."""
    hx, hy, hz = PERSON_HANDS
    return f"""
  <body name="{name}" mocap="true" pos="{f(x, y, 0)}" euler="0 0 {math.radians(yaw_deg):.5f}">
    <geom type="capsule" fromto="0 0.09 0.05 0 0.09 0.85" size="0.06" rgba="0.2 0.22 0.3 1" contype="0" conaffinity="0"/>
    <geom type="capsule" fromto="0 -0.09 0.05 0 -0.09 0.85" size="0.06" rgba="0.2 0.22 0.3 1" contype="0" conaffinity="0"/>
    <geom type="capsule" fromto="0 0 0.95 0 0 1.4" size="0.16" rgba="{shirt}" contype="0" conaffinity="0"/>
    <geom name="{name}_arm_l" type="capsule" fromto="0 0.22 1.42 0.15 0.22 1.05" size="0.045" rgba="{shirt}" contype="0" conaffinity="0"/>
    <geom name="{name}_arm_r" type="capsule" fromto="0 -0.22 1.42 0.2 -0.12 1.15" size="0.045" rgba="{shirt}" contype="0" conaffinity="0"/>
    <geom name="{name}_tablet" type="box" pos="0.24 -0.08 1.17" size="0.012 0.05 0.08" euler="0 -0.5236 0" rgba="0.05 0.05 0.06 1" contype="0" conaffinity="0"/>
    <geom name="{name}_carry_l" type="capsule" fromto="0 0.22 1.42 {hx} {hy} {hz}" size="0.045" rgba="{shirt[:-1]}0" contype="0" conaffinity="0"/>
    <geom name="{name}_carry_r" type="capsule" fromto="0 -0.22 1.42 {hx} {-hy} {hz}" size="0.045" rgba="{shirt[:-1]}0" contype="0" conaffinity="0"/>
    <geom type="sphere" pos="0 0 1.68" size="0.11" rgba="0.93 0.93 0.95 1" contype="0" conaffinity="0"/>
  </body>"""


def items_xml():
    """Two direct-material items on Kardex tray 14, each in an outer layer (removed in the airlock)."""
    out = []
    # KC-40 kit containers (sim/site_data.json): octreotide acetate 58.0 g (lot L2410-05) and 59.0 g (L2402-11),
    # each with a 60 g container and a 5 g inner bag; the 10 g outer bag comes off in the airlock. Well inside
    # 0.5 kg per YuMi arm.
    specs = [("item_a", "bag_a", -0.20, "0.16 0.42 0.78 1", 0.123), ("item_b", "bag_b", -0.04, "0.93 0.55 0.12 1", 0.124)]
    ix, iy, iz = ITEM
    bx, by, bz = BAG
    for item, bag, dx, label, mass in specs:
        x = KARDEX["cx"] + dx
        y = TRAY_IN_Y - 0.22
        z = TRAY_HIGH_Z + iz / 2 + 0.004
        out.append(f"""
  <body name="{item}" pos="{f(x, y, z)}">
    <freejoint name="{item}_free"/>
    <inertial pos="0 0 0" mass="{mass}" diaginertia="0.0002 0.0002 0.0001"/>
    <geom name="{item}" type="box" size="{f(ix / 2, iy / 2, iz / 2)}" rgba="0.96 0.96 0.97 1" contype="4" conaffinity="7" friction="0.9 0.01 0.001" condim="4"/>
    <geom type="box" pos="0 0 {iz / 2 + 0.0006:.4f}" size="{f(ix / 2 - 0.004, iy / 2 - 0.01, 0.0006)}" rgba="{label}" contype="0" conaffinity="0"/>
    <geom type="box" pos="{f(ix / 2 + 0.0006, 0, 0)}" size="{f(0.0006, iy / 2 - 0.01, iz / 2 - 0.02)}" rgba="{label}" contype="0" conaffinity="0"/>
  </body>
  <body name="{bag}" pos="{f(x, y, z + (bz - iz) / 2 - 0.002)}">
    <freejoint name="{bag}_free"/>
    <inertial pos="0 0 0" mass="0.01" diaginertia="7e-6 7e-6 7e-6"/>
    <geom name="{bag}" type="box" size="{f(bx / 2, by / 2, bz / 2)}" material="bag" contype="8" conaffinity="3" friction="0.8 0.01 0.001"/>
  </body>""")
    return "\n".join(out)


# ---------------------------------------------------------------- whole scene
def build_xml() -> str:
    tx0, tx1 = WH_X[0], D_X[1]
    floors = f"""
    <geom name="floor" type="plane" size="40 40 0.1" material="floor_base" contype="1" conaffinity="7" condim="3" friction="0.02 0.005 0.0001"/>
    <geom type="box" pos="{f((WH_X[0] + WH_X[1]) / 2, (Y_SPAN[0] + Y_SPAN[1]) / 2, 0.001)}" size="{f((WH_X[1] - WH_X[0]) / 2, (Y_SPAN[1] - Y_SPAN[0]) / 2, 0.001)}" material="floor_cnc" contype="0" conaffinity="0"/>
    <geom type="box" pos="{f((AL_X[0] + AL_X[1]) / 2, 0, 0.001)}" size="{f((AL_X[1] - AL_X[0]) / 2, 1.5, 0.001)}" material="floor_airlock" contype="0" conaffinity="0"/>
    <geom type="box" pos="{f((D_X[0] + D_X[1]) / 2, (Y_SPAN[0] + Y_SPAN[1]) / 2, 0.001)}" size="{f((D_X[1] - D_X[0]) / 2, (Y_SPAN[1] - Y_SPAN[0]) / 2, 0.001)}" material="floor_d" contype="0" conaffinity="0"/>"""
    # AMR lanes (painted lines)
    lanes = []
    for a, b in LANES:
        (x0, y0), (x1, y1) = a[:2], b[:2]
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        L = math.hypot(x1 - x0, y1 - y0)
        ang = math.atan2(y1 - y0, x1 - x0)
        lanes.append(f'<geom type="box" pos="{f(cx, cy, 0.0025)}" size="{f(L / 2 + 0.03, 0.03, 0.0005)}" euler="0 0 {ang:.3f}" material="lane" contype="0" conaffinity="0"/>')
    # low walls between zones, cut away towards the camera
    walls = []
    for x in (AL_X[0], AL_X[1]):
        for y0, y1 in ((1.5, Y_SPAN[1]), (Y_SPAN[0], -1.5)):
            walls.append(f'<geom type="box" pos="{f(x, (y0 + y1) / 2, 0.6)}" size="{f(0.06, (y1 - y0) / 2, 0.6)}" material="wall_white" contype="0" conaffinity="0"/>')
    walls.append(f'<geom type="box" pos="{f((tx0 + tx1) / 2, Y_SPAN[1], 1.3)}" size="{f((tx1 - tx0) / 2, 0.06, 1.3)}" material="wall_back" contype="0" conaffinity="0"/>')
    walls.append(f'<geom type="box" pos="{f(tx0, (Y_SPAN[0] + Y_SPAN[1]) / 2, 1.5)}" size="{f(0.06, (Y_SPAN[1] - Y_SPAN[0]) / 2, 1.5)}" material="wall_white" contype="0" conaffinity="0"/>')
    walls.append(f'<geom type="box" pos="{f(tx1, (Y_SPAN[0] + Y_SPAN[1]) / 2, 0.6)}" size="{f(0.06, (Y_SPAN[1] - Y_SPAN[0]) / 2, 0.6)}" material="wall_white" contype="0" conaffinity="0"/>')
    # warehouse: racks, shelving, cold room, flammables, booth, dock and quarantine, each lot at its location
    dress = warehouse.hall_xml(warehouse.lots_by_location())
    qx0, qx1, qy0, qy1 = warehouse.QCAGE
    dress.append(f'<geom type="box" pos="{f((qx0 + qx1) / 2, (qy0 + qy1) / 2, 0.003)}" size="{f((qx1 - qx0) / 2, (qy1 - qy0) / 2, 0.002)}" material="quarantine" contype="0" conaffinity="0"/>')
    for (px, py, yaw) in (POSES["CH-W"], POSES["CH-D"]):
        dx, dy = -math.cos(yaw) * 0.52, -math.sin(yaw) * 0.52
        dress.append(f'<geom type="box" pos="{f(px + dx, py + dy, 0.18)}" size="0.08 0.2 0.18" euler="0 0 {yaw:.5f}" rgba="0.2 0.22 0.25 1" contype="0" conaffinity="0"/>')
        dress.append(f'<geom type="box" pos="{f(px + dx * 0.97, py + dy * 0.97, 0.3)}" size="0.082 0.06 0.02" euler="0 0 {yaw:.5f}" material="led_green" contype="0" conaffinity="0"/>')
    dress.append(f'<geom type="box" pos="{f(POSES["CH-D"][0], POSES["CH-D"][1], 0.003)}" size="0.5 0.45 0.002" material="zone_mark" contype="0" conaffinity="0"/>')
    # target bodies for fixed cameras
    cams = {
        "overview": ((6.0, -19.5, 18.0), (6.0, 0.6, 0.0)),
        "warehouse": ((-1.0, -12.6, 9.6), (-1.0, 1.2, 0.4)),
        "inventory": ((-6.4, -5.6, 3.9), (-6.4, 2.4, 0.9)),
        "kardex": ((2.9, -0.05, 2.25), (1.55, 2.5, 1.0)),
        "airlock": ((9.15, -3.35, 3.0), (10.65, 0.1, 0.95)),
        "line": ((14.6, -2.6, 2.8), (17.0, 2.0, 0.8)),
        "lab": ((19.0, 1.9, 2.5), (21.3, -1.5, 0.8)),
    }
    cam_xml = "\n".join(f'    <camera name="{n}" pos="{f(*p)}" xyaxes="{xyaxes(p, t)}" fovy="{ {"overview": 44, "warehouse": 52, "inventory": 56, "airlock": 52, "kardex": 50, "line": 50, "lab": 50}.get(n, 55)}"/>'
                        for n, (p, t) in cams.items())
    moma_cam_rel = (-2.3, -2.6, 2.2)
    steri_cam_rel = (-2.2, -2.7, 2.1)
    ld_cam_rel = (-2.0, -2.4, 1.9)

    xml = f"""<mujoco model="warehouse_to_cleanroom">
  <compiler angle="radian" autolimits="true"/>
  <option timestep="0.002" integrator="implicitfast" cone="elliptic" impratio="5">
    <flag multiccd="enable"/>
  </option>
  <size memory="200M"/>
  <statistic center="6 0 1" extent="18"/>
  <visual>
    <global offwidth="1920" offheight="1080" fovy="50" azimuth="-90" elevation="-35"/>
    <quality shadowsize="8192" offsamples="8" numslices="64" numstacks="32" numquads="8"/>
    <headlight ambient="0.48 0.48 0.5" diffuse="0.3 0.3 0.3" specular="0.08 0.08 0.08"/>
    <map znear="0.02" zfar="80" haze="0.2" shadowclip="1.6" shadowscale="0.7"/>
    <rgba haze="0.86 0.9 0.94 1" rangefinder="1 0.3 0.2 0"/>
  </visual>
  <default>
    <geom solref="0.004 1" solimp="0.95 0.99 0.001"/>
  </default>
  <asset>
    <texture name="sky" type="skybox" builtin="gradient" rgb1="0.9 0.93 0.96" rgb2="0.68 0.74 0.82" width="1024" height="1024"/>
    <texture name="grid" type="2d" builtin="checker" rgb1="0.8 0.8 0.8" rgb2="0.76 0.76 0.76" width="512" height="512"/>
    <texture name="tile_cnc" type="2d" builtin="checker" rgb1="0.68 0.67 0.64" rgb2="0.665 0.655 0.625" width="512" height="512"/>
    <texture name="tile_d" type="2d" builtin="checker" rgb1="0.69 0.76 0.74" rgb2="0.675 0.745 0.725" width="512" height="512"/>
    <texture name="hatch" type="2d" builtin="checker" rgb1="0.96 0.8 0.1" rgb2="0.12 0.12 0.12" width="64" height="64"/>
    <material name="floor_base" rgba="0.74 0.77 0.81 1" reflectance="0"/>
    <material name="floor_cnc" texture="tile_cnc" texrepeat="10 10" reflectance="0"/>
    <material name="floor_airlock" rgba="0.74 0.78 0.82 1" reflectance="0"/>
    <material name="floor_d" texture="tile_d" texrepeat="11 10" reflectance="0"/>
    <material name="quarantine" texture="hatch" texrepeat="10 8"/>
    <material name="zone_mark" rgba="0.15 0.6 0.4 0.55"/>
    <material name="floor_lab" rgba="0.72 0.72 0.8 1" reflectance="0"/>
    <material name="lane" rgba="0.92 0.7 0.08 1"/>
    <material name="white_plastic" rgba="0.95 0.95 0.96 1" specular="0.3" shininess="0.4"/>
    <material name="led_blue" rgba="0.35 0.65 1 1" emission="0.8"/>
    <material name="led_green" rgba="0.3 1 0.55 1" emission="0.9"/>
    <material name="led_amber" rgba="1 0.7 0.2 1" emission="0.6"/>
    <material name="lamp_red" rgba="0.95 0.15 0.15 1" emission="0.8"/>
    <material name="screen" rgba="0.12 0.2 0.32 1" emission="0.35"/>
    <material name="steel" rgba="0.7 0.72 0.75 1" specular="0.6" shininess="0.7"/>
    <material name="steel_top" rgba="0.8 0.82 0.85 1" specular="0.5" shininess="0.6"/>
    <material name="steel_bright" rgba="0.86 0.88 0.9 1" specular="0.9" shininess="0.9"/>
    <material name="stainless" rgba="0.82 0.84 0.86 1" specular="0.7" shininess="0.8"/>
    <material name="door_steel" rgba="0.78 0.8 0.83 1" specular="0.5" shininess="0.6"/>
    <material name="shelf_white" rgba="0.93 0.94 0.95 1"/>
    <material name="glass" rgba="0.75 0.85 0.92 0.22" specular="0.9" shininess="0.9"/>
    <material name="glass_wall" rgba="0.7 0.82 0.9 0.16" specular="0.9" shininess="0.9"/>
    <material name="frame_grey" rgba="0.55 0.58 0.62 1"/>
    <material name="wall_white" rgba="0.92 0.93 0.94 1"/>
    <material name="wall_back" rgba="0.86 0.88 0.9 1"/>
    <material name="kardex_frame" rgba="0.62 0.66 0.71 1" specular="0.4"/>
    <material name="kardex_panel" rgba="0.9 0.91 0.93 1" specular="0.3"/>
    <material name="tray" rgba="0.4 0.52 0.68 1"/>
    <material name="bag" rgba="0.97 0.97 0.99 0.55" specular="0.8" shininess="0.9"/>
    <material name="mist" rgba="0.75 0.88 1 0.0"/>
    {yumi_assets()}
  </asset>
  <worldbody>
    <light name="sun" directional="true" pos="0 0 20" dir="0.35 0.45 -1" diffuse="0.42 0.41 0.39" specular="0.18 0.18 0.18" castshadow="true"/>
    <light pos="-6 -1 6" dir="0 0 -1" diffuse="0.15 0.15 0.15" specular="0.08 0.08 0.08" castshadow="false"/>
    <light pos="5 -1 6" dir="0 0 -1" diffuse="0.15 0.15 0.15" specular="0.08 0.08 0.08" castshadow="false"/>
    <light pos="17 -1 6" dir="0 0 -1" diffuse="0.15 0.15 0.15" specular="0.08 0.08 0.08" castshadow="false"/>
{cam_xml}
{floors}
    {chr(10).join("    " + x for x in lanes)}
    {chr(10).join("    " + x for x in walls)}
    {chr(10).join("    " + x for x in dress)}
    <geom name="mist" type="box" pos="{f((AL_X[0] + AL_X[1]) / 2, 0, 1.4)}" size="0.75 0.55 0.5" material="mist" contype="0" conaffinity="0"/>
    <body name="wiper" mocap="true" pos="{f(CARRIAGE_MID_X, 0, 1.75)}">
      <geom type="box" size="0.03 0.3 0.015" rgba="0.15 0.55 0.85 1" contype="0" conaffinity="0"/>
      <geom type="box" pos="0 0 -0.04" size="0.012 0.28 0.03" rgba="0.95 0.95 0.97 1" contype="0" conaffinity="0"/>
    </body>
{line2_xml()}
{kardex_xml()}
{airlock_xml()}
{chr(10).join(person(n, *spec) for n, spec in PEOPLE.items())}
{lab_xml()}
{sample_box_xml()}
{moma_xml()}
{cart_w_xml()}
{cart_d_xml()}
{sterimove_xml()}
{items_xml()}
{warehouse.ld90_xml(wheel)}
{warehouse.stand_rollers_xml()}
{warehouse.tote_xml()}
  </worldbody>
  <contact>
    <exclude body1="item_a" body2="bag_a"/>
    <exclude body1="item_b" body2="bag_b"/>
  </contact>
  <equality>
    <weld name="dock_cart_w" body1="moma" body2="cart_w" active="true" solref="0.01 1"/>
    <weld name="dock_cart_d" body1="sterimove" body2="cart_d" active="false" solref="0.01 1"/>
    <weld name="bag_a" body1="item_a" body2="bag_a" active="true"/>
    <weld name="bag_b" body1="item_b" body2="bag_b" active="true"/>
    <weld name="sample_on_steri" body1="sterimove" body2="sample_box" active="false" solref="0.01 1"/>
  </equality>
  <actuator>
{arm_actuators()}
{gripper_actuators()}
    <velocity name="moma_wl" joint="moma_wl" kv="120" ctrlrange="-12 12" forcerange="-200 200"/>
    <velocity name="moma_wr" joint="moma_wr" kv="120" ctrlrange="-12 12" forcerange="-200 200"/>
    <velocity name="steri_wl" joint="steri_wl" kv="150" ctrlrange="-12 12" forcerange="-260 260"/>
    <velocity name="steri_wr" joint="steri_wr" kv="150" ctrlrange="-12 12" forcerange="-260 260"/>
    <velocity name="ld_wl" joint="ld_wl" kv="120" ctrlrange="-14 14" forcerange="-200 200"/>
    <velocity name="ld_wr" joint="ld_wr" kv="120" ctrlrange="-14 14" forcerange="-200 200"/>
    <position name="kardex_lift" joint="kardex_lift" kp="40000" ctrlrange="{TRAY_Z - 0.01:.3f} {TRAY_HIGH_Z + 0.01:.3f}"/>
    <position name="kardex_tray" joint="kardex_tray" kp="20000" ctrlrange="0 {TRAY_IN_Y - TRAY_OUT_Y:.3f}"/>
    <position name="door_out" joint="door_out" kp="6000" ctrlrange="0 1.24"/>
    <position name="door_in" joint="door_in" kp="6000" ctrlrange="0 1.24"/>
    <position name="carriage" joint="carriage" kp="30000" ctrlrange="{CARRIAGE_OUT_X - CARRIAGE_MID_X:.3f} {CARRIAGE_IN_X - CARRIAGE_MID_X:.3f}"/>
    <position name="pusher" joint="pusher" kp="3000" ctrlrange="0 0.71"/>
{warehouse.roller_actuators()}
  </actuator>
  <sensor>
{sensors_xml()}
  </sensor>
</mujoco>"""
    # tracking cameras: inserted into robot bodies (trackcom keeps a world-fixed orientation)
    mc = f'<camera name="moma" mode="trackcom" pos="{f(*moma_cam_rel)}" xyaxes="{xyaxes(moma_cam_rel, (0, 0, 0.8))}" fovy="55"/>'
    sc = f'<camera name="sterimove" mode="trackcom" pos="{f(*steri_cam_rel)}" xyaxes="{xyaxes(steri_cam_rel, (0, 0, 0.7))}" fovy="55"/>'
    xml = xml.replace('<freejoint name="moma_free"/>', '<freejoint name="moma_free"/>\n    ' + mc, 1)
    xml = xml.replace('<freejoint name="steri_free"/>', '<freejoint name="steri_free"/>\n    ' + sc, 1)
    lc = f'<camera name="ld90" mode="trackcom" pos="{f(*ld_cam_rel)}" xyaxes="{xyaxes(ld_cam_rel, (0, 0, 0.6))}" fovy="55"/>'
    xml = xml.replace('<freejoint name="ld90_free"/>', '<freejoint name="ld90_free"/>\n    ' + lc, 1)
    return xml


def arm_actuators():
    out = []
    for side in ("l", "r"):
        for i, j in enumerate(ARM_JOINTS):
            kp = 400 if i < 4 else 150
            fr = 80 if i < 4 else 30
            out.append(f'    <position name="{j}_{side}" joint="{j}_{side}" kp="{kp}" forcerange="-{fr} {fr}" ctrlrange="-6.3 6.3"/>')
    return "\n".join(out)


def gripper_actuators():
    """Servo fingers: a stiff position loop whose force limit is the grip force. Commanding the
    fingers shut squeezes whatever is between them with GRIP_FORCE_N, as the SmartGripper's
    force-controlled Grip_In does."""
    return "\n".join(f'    <position name="grip_{side}_{s}" joint="grip_{side}_{s}" kp="1500" ctrlrange="0 {GRIP_STROKE}" '
                     f'forcerange="-{GRIP_FORCE_N} {GRIP_FORCE_N}"/>' for side in ("l", "r") for s in ("a", "b"))


def sensors_xml():
    """What the robots measure. The controllers read these, not the true state, where it matters:
    finger touch (grip force), wrist force (payload weight check), and the photo-eyes and
    distance sensors of the roller conveyors."""
    s = []
    for side in ("l", "r"):
        s += [f'    <touch name="touch_{side}_a" site="touch_{side}_a"/>', f'    <touch name="touch_{side}_b" site="touch_{side}_b"/>',
              f'    <force name="wrist_force_{side}" site="wrist_{side}"/>',
              f'    <jointpos name="grip_{side}_a" joint="grip_{side}_a"/>', f'    <jointpos name="grip_{side}_b" joint="grip_{side}_b"/>']
    s += [f'    <rangefinder name="{n}" site="{n}"/>' for n in warehouse.RANGE_SENSORS]
    return "\n".join(s)


if __name__ == "__main__":
    import mujoco
    xml = build_xml()
    with open(os.path.join(HERE, "scene_out.xml"), "w") as fh:
        fh.write(xml)
    m = mujoco.MjModel.from_xml_string(xml)
    print("bodies", m.nbody, "geoms", m.ngeom, "nq", m.nq, "nu", m.nu, "neq", m.neq,
          "cams", [m.camera(i).name for i in range(m.ncam)])
