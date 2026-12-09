"""The warehouse in depth: storage hall, real stock from site_data.json, and the Omron LD-90.

The warehouse runs from x = -11 to 9 m. The east part (Kardex, pallet racks, quarantine cage Q1) is
where the delivery to the cleanroom starts. The west hall adds the rest of a pharma warehouse:
shelving for lab and cleanroom consumables, a corrosives cabinet with an acid and a base
compartment, spare-part bins, a 2–8 °C cold room, a flammables cabinet, the sampling and
dispensing booth WH-SAMP, a pallet bay WH-P1 and a goods-receipt dock. The QC lab store (shelf,
solvent cabinet, acid cabinet, reference-standard fridge) stands along the south side of the lab.

Every lot in site_data.json with a storage location outside the Kardex is drawn at that location,
sized from its pack and quantity, with a status label that the simulation colours live (green
released, yellow quarantine, red blocked). Nothing is decoration: an empty bin is an empty bin.

The Omron LD-90 (published footprint 699 x 500 x 383 mm, payload 90 kg) carries totes on a roller
top. In the run it restocks the dispensing booth with KC-40 kit containers for kit 3 of 3, in the
west aisle, sharing the fleet manager with the YuMi MoMa and the Sterimove.
"""
from __future__ import annotations

import math

from sitedata import DATA, MATERIALS

# ---------------------------------------------------------------- layout (m)
WEST_X = -11.0                     # west wall of the warehouse
DECK_Z = 0.70                      # LD-90 roller deck, P1 pick-face station and booth hatch
LD = (0.699, 0.500, 0.383)         # Omron LD-90 base, published footprint
TOTE = (0.60, 0.40, 0.22)          # Euro container
TOTE_ID, TOTE_LOT, TOTE_QTY = "TOTE-0412", "KC40-2609", 50

POSES = {
    "CH-L": (-2.1, -2.3, math.pi / 2),       # LD-90 charger
    "WH-P1": (-2.1, 2.95, math.pi / 2),      # pick face of pallet bay WH-P1
    "WH-SAMP": (-5.2, 2.45, math.pi / 2),    # pass-through hatch of the dispensing booth
}
ROLLER_R = 0.016                   # conveyor roller radius; roller tops are at DECK_Z
ROLLER_PITCH = 0.08
ROLLER_V = 0.3                     # m/s conveying speed
LD_ROLLERS, STAND_ROLLERS = 8, 7
LD_STOP_X = -LD[0] / 2 + 0.07      # inner face of the LD-90's rear end stop (robot frame)
LD_ROLLER_X0 = LD_STOP_X + 0.025   # first roller centre behind the end stop
RANGE_SENSORS = ("ld_rear_eye", "hatch_eye")
X_AISLE = (-2.1, 2.45)                       # crossing into the back aisle
P1_STATION = (-2.1, 3.55)                    # tote stand at the WH-P1 pick face
HATCH = (-5.2, 3.12)                         # tote stand at the booth hatch
BOOTH_BENCH = (-5.2, 4.35, 0.92)             # dispensing bench inside WH-SAMP (top surface)
LANES = [((-2.1, -2.3), (-2.1, 2.95)), ((-2.1, 2.45), (-5.2, 2.45))]

COLD = (-10.85, -8.55, 2.7, 4.95)            # cold room x0, x1, y0, y1
FLAM = (-8.2, -7.0, 4.3, 4.95)               # flammables cabinet
BOOTH = (-6.6, -3.8, 3.0, 4.95)              # dispensing booth
ROW1_Y, ROW1_BAYS = 1.6, (("WH-L1", -9.5), ("WH-C1", -5.9), ("WH-C2", -4.1))
COR = (-8.3, -7.1, 1.3, 1.9)                 # corrosives cabinet WH-COR in row 1: acids above, bases below
QC_Y = (-3.88, -3.43)                        # QC lab store along the lab's south wall, facing north
QC_STORE = {"QC-SH1": (19.95, 20.85), "QC-FLAM": (20.95, 21.45), "QC-COR": (21.55, 22.05), "QC-REF": (22.15, 22.75)}
MRO_Y, MRO_COLS = -1.5, (("A", -9.75), ("B", -8.45), ("C", -7.15), ("D", -5.85), ("E", -4.55))
DOCK = (-3.6, -1.6)                          # dock door span in y on the west wall
GR_ZONE = (-10.6, -8.6, -4.3, -2.3)
RACK_Y = 4.35
EAST_BAYS = (3.4, 5.2, 7.0)
WEST_BAY = -2.1
QCAGE = (4.4, 7.9, -4.1, -2.2)               # quarantine cage WH-Q around Q1

STATUS_RGBA = {"released": (0.18, 0.68, 0.36, 1.0), "quarantine": (0.98, 0.76, 0.08, 1.0),
               "blocked": (0.86, 0.18, 0.18, 1.0)}

LOC_TITLE = {
    "WH-L1": "Lab consumables", "WH-C1": "Single-use", "WH-C2": "Cleanroom consumables",
    "WH-COR": "Corrosives, acids above, bases below", "QC-SH1": "QC store shelf", "QC-FLAM": "QC solvents",
    "QC-COR": "QC acids", "QC-REF": "Reference standards 2–8 °C",
    "WH-COLD": "Cold room 2–8 °C", "WH-FLAM": "Flammables cabinet", "WH-P1": "Packaging",
    "WH-P2": "Closures", "WH-PAL-03": "Excipient", "WH-PAL-04": "Excipient", "WH-Q": "Quarantine",
    "WH-SAMP": "Dispensing booth", "KDX": "Kardex VLM", "LD90-1": "Omron LD-90",
}


def f(*v):
    return " ".join(f"{x:.6g}" for x in v)


def box(pos, size, rgba=None, material=None, name=None, collide=False, euler=None):
    a = f' name="{name}"' if name else ""
    look = f' material="{material}"' if material else f' rgba="{f(*rgba)}"'
    c = ' contype="2" conaffinity="4" friction="0.9 0.01 0.001"' if collide else ' contype="0" conaffinity="0"'
    e = f' euler="{f(*euler)}"' if euler else ""
    return f'<geom{a} type="box" pos="{f(*pos)}" size="{f(*size)}"{e}{look}{c}/>'


def cyl(pos, r, hh, rgba, euler=None):
    e = f' euler="{f(*euler)}"' if euler else ""
    return f'<geom type="cylinder" pos="{f(*pos)}" size="{f(r, hh)}"{e} rgba="{f(*rgba)}" contype="0" conaffinity="0"/>'


# ---------------------------------------------------------------- stock
def lots_by_location():
    out = {}
    for lot in DATA["lots"]:
        out.setdefault(lot["location"], []).append(lot)
    return out


CARDBOARD = (0.74, 0.6, 0.43, 1)
WHITE = (0.94, 0.94, 0.93, 1)


def look(lot):
    """(shape, unit size x y z, rgba, count) for a lot on a shelf; pallets are drawn by pallet_load."""
    m = MATERIALS[lot["material"]]
    q, mid, typ = lot["qty"] or 0, m["id"], m.get("type", "")
    if mid == "M-20817":
        return "cyl", (0.28, 0.28, 0.4), (0.95, 0.95, 0.96, 1), 1
    if typ == "pH adjustment":
        return "cyl", (0.09, 0.09, 0.22), (0.96, 0.96, 0.96, 1), min(6, max(2, round(q / 4)))
    if mid == "M-50301":
        return "cyl", (0.13, 0.13, 0.3), (0.45, 0.22, 0.06, 1), min(6, max(2, round(q / 6)))
    if mid == "M-40204":
        return "box", (0.3, 0.22, 0.26), (0.9, 0.92, 0.95, 1), min(4, max(2, round(q / 60)))
    if mid == "M-40205":
        return "box", (0.19, 0.13, 0.3), (0.97, 0.97, 0.97, 1), max(1, round(q))
    if typ == "EM media":
        return "box", (0.2, 0.2, 0.12), (0.97, 0.9, 0.62, 1), min(4, max(2, round(q / 100)))
    if typ in ("Reference standard",) or mid in ("M-50302", "M-50309"):
        return "box", (0.12, 0.08, 0.06), (0.96, 0.96, 0.97, 1), 1
    if mid == "M-40201":
        return "box", (0.6, 0.42, 0.34), CARDBOARD, 2
    if typ == "Cleanroom":
        rgba = (0.55, 0.7, 0.92, 1) if mid == "M-40207" else (0.97, 0.97, 0.99, 1)
        return "box", (0.36, 0.26, 0.24), rgba, 2 if q < 3500 else 3
    if m["category"] == "consumable":
        return "box", (0.32, 0.24, 0.2), (0.93, 0.93, 0.95, 1), min(3, max(1, round(q / 5)))
    if m["category"] == "lab":
        return "box", (0.3, 0.22, 0.16), WHITE, min(3, max(1, round(math.log10(max(q, 1)))))
    if m["category"] == "spare":
        dark = "bag" in m["pack"].lower() or "UN 3480" in m["pack"]
        rgba = (0.32, 0.33, 0.36, 1) if dark else CARDBOARD
        if lot["qty"] == 0:
            return "none", (0, 0, 0), rgba, 0
        size = (0.62, 0.62, 0.12) if "HEPA" in m["name"] else (0.3, 0.22, 0.14)
        return "box", size, rgba, min(3, max(1, round(q)))
    if m.get("chem"):                              # acids and bases in bottles: amber glass or white HDPE
        rgba = (0.45, 0.22, 0.06, 1) if "amber" in m["pack"].lower() else (0.96, 0.96, 0.96, 1)
        return "cyl", (0.13, 0.13, 0.28), rgba, min(4, max(1, round(q / 2.5)))
    return "box", (0.3, 0.22, 0.2), CARDBOARD, 1


def shelf_units(lot, cx, cy, z, w, d, hmax, face=-1):
    """Geoms for one lot on a shelf slot centred at (cx, cy), resting on z. Returns geoms."""
    shape, (ux, uy, uz), rgba, n = look(lot)
    g = []
    if n:
        per_row = max(1, int(w // (ux + 0.03)))
        rows = max(1, int(d // (uy + 0.03)))
        layers = max(1, int(hmax // uz))
        n = min(n, per_row * rows * layers)
        for k in range(n):
            lyr, rest = divmod(k, per_row * rows)
            r, c = divmod(rest, per_row)
            used = min(n - lyr * per_row * rows, per_row)
            x = cx + (c - (used - 1) / 2) * (ux + 0.03)
            y = cy + face * (d / 2 - uy / 2 - 0.02) - face * r * (uy + 0.03)
            zz = z + uz / 2 + lyr * uz
            if shape == "cyl":
                g.append(cyl((x, y, zz), ux / 2, uz / 2, rgba))
                cap = (0.15, 0.35, 0.75, 1) if lot["material"] != "M-50301" else (0.1, 0.1, 0.1, 1)
                g.append(cyl((x, y, zz + uz / 2 + 0.01), ux / 2 * 0.55, 0.01, cap))
            else:
                g.append(box((x, y, zz), (ux / 2 - 0.004, uy / 2 - 0.004, uz / 2 - 0.002), rgba))
    g.append(status_strip(lot, cx, cy + face * (d / 2 + 0.006), z + 0.03, min(0.22, w * 0.4)))
    return g


def status_strip(lot, x, y, z, half_w):
    rgba = STATUS_RGBA.get(lot["status"], STATUS_RGBA["released"])
    return box((x, y, z), (half_w, 0.004, 0.018), rgba, name=f"st_{lot['lot']}")


def pallet(x, y, z, sx=0.76, sy=0.96):
    g = [box((x, y, z + 0.07), (sx / 2, sy / 2, 0.012), (0.72, 0.58, 0.38, 1))]
    for dy in (-sy / 2 + 0.05, 0, sy / 2 - 0.05):
        g.append(box((x, y + dy, z + 0.03), (sx / 2, 0.045, 0.03), (0.64, 0.5, 0.32, 1)))
    return g


def pallet_load(lot, x, y, z, sx=0.76, sy=0.96, face=-1):
    """A pallet with its load: fibre drums, tubs and cartons, or KC-40 totes."""
    m = MATERIALS[lot["material"]]
    g = pallet(x, y, z, sx, sy)
    top = z + 0.082
    q = lot["qty"] or 0
    if m["id"] == "M-10442":                       # 25 kg fibre drums, 6 per layer
        n = min(12, math.ceil(q / 25))
        r, h = 0.17, 0.5
        for k in range(n):
            lyr, i = divmod(k, 6)
            c, rr = divmod(i, 2)
            px = x + (c - 1) * (sx / 3)
            py = y + (rr - 0.5) * (sy / 2)
            pz = top + h / 2 + lyr * (h + 0.01)
            g.append(cyl((px, py, pz), min(r, sx / 6 - 0.01), h / 2, (0.6, 0.47, 0.33, 1)))
            g.append(cyl((px, py, pz + h / 2 + 0.006), min(r, sx / 6 - 0.01) * 0.98, 0.006, (0.12, 0.12, 0.13, 1)))
    elif m["id"] == "M-30210":                     # KC-40 bags in blue totes
        n = min(4, math.ceil(q / 100))
        for k in range(n):
            lyr, i = divmod(k, 2)
            py = y + (i - 0.5) * 0.44
            pz = top + 0.11 + lyr * 0.225
            g.append(box((x, py, pz), (TOTE[1] / 2 - 0.005, TOTE[0] / 2 * 0.72, 0.108), (0.15, 0.36, 0.7, 1)))
    else:                                          # tubs and cartons, wrapped
        h = min(1.1, 0.35 + 0.2 * math.log10(max(q, 10) / 1000))
        layers = max(1, round(h / 0.28))
        for lyr in range(layers):
            shade = 0.03 * (lyr % 2)
            g.append(box((x, y, top + (lyr + 0.5) * h / layers), (sx / 2 - 0.02, sy / 2 - 0.02, h / layers / 2 - 0.004),
                         (CARDBOARD[0] - shade, CARDBOARD[1] - shade, CARDBOARD[2] - shade, 1)))
        g.append(box((x, y, top + h / 2), (sx / 2 - 0.012, sy / 2 - 0.012, h / 2 + 0.004), (0.85, 0.9, 0.95, 0.28)))
    g.append(status_strip(lot, x, y + face * (sy / 2 + 0.006), z + 0.05, 0.16))
    return g


# ---------------------------------------------------------------- structures
UPRIGHT = (0.12, 0.3, 0.62, 1)
BEAM = (0.95, 0.5, 0.12, 1)
SHELF = (0.8, 0.82, 0.85, 1)


def rack_bay(cx, cy=RACK_Y, levels=(0.0, 1.0, 2.0)):
    g = []
    for z in levels:
        g.append(box((cx, cy, z + 0.05), (0.85, 0.5, 0.04), BEAM))
    for px in (cx - 0.85, cx + 0.85):
        g.append(box((px, cy, 1.4), (0.04, 0.5, 1.4), UPRIGHT))
    return g


def shelving_bay(cx, cy, w, d, levels, height, face=-1):
    g = []
    for z in levels:
        g.append(box((cx, cy, z - 0.012), (w / 2, d / 2, 0.012), SHELF))
        g.append(box((cx, cy + face * (d / 2 - 0.01), z - 0.03), (w / 2, 0.012, 0.03), (0.2, 0.36, 0.66, 1)))
    for px in (cx - w / 2, cx + w / 2):
        for py in (cy - d / 2 + 0.02, cy + d / 2 - 0.02):
            g.append(box((px, py, height / 2), (0.02, 0.02, height / 2), UPRIGHT))
    return g


def cabinet(x0, x1, y0, y1, H, rgba, face=-1, shelves=(), doors=True, label=None):
    """A safety cabinet open towards `face` (-1 south, +1 north): sides, back, top, plinth, shelves and,
    if `doors`, its two doors swung open with a hazard diamond (label colour) on each."""
    cx, cy, hw, hd, t = (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, 0.02
    front = cy + face * hd
    g = [box((px, cy, H / 2), (t, hd, H / 2), rgba) for px in (x0 + t, x1 - t)]
    g.append(box((cx, cy - face * (hd - t), H / 2), (hw, t, H / 2), rgba))
    g.append(box((cx, cy, H - t), (hw, hd, t), rgba))
    g.append(box((cx, cy, 0.05), (hw, hd, 0.05), rgba))
    for z in shelves:
        g.append(box((cx, cy, z - 0.01), (hw - 2 * t, hd - 2 * t, 0.01), (0.86, 0.87, 0.89, 1)))
    if doors:
        dl = hw / 2 - 0.01
        for px, s in ((x0, -1), (x1, 1)):
            g.append(box((px + s * 0.012, front + face * dl, H / 2), (0.012, dl, H / 2 - 0.02), rgba))
            if label:
                g.append(box((px + s * 0.026, front + face * dl, H * 0.72), (0.002, 0.06, 0.06), label, euler=(0.785, 0, 0)))
                g.append(box((px + s * 0.028, front + face * dl, H * 0.72), (0.002, 0.045, 0.045), WHITE, euler=(0.785, 0, 0)))
    return g


def sump(cx, cy, z, hw, hd):
    """A white polypropylene sump tray; returns its geom and the height stock stands on."""
    return box((cx, cy, z + 0.03), (hw, hd, 0.03), (0.97, 0.97, 0.97, 1)), z + 0.06


ROW1_LEVELS = (0.15, 0.6, 1.05, 1.5)
MRO_LEVELS = {1: 0.1, 2: 0.55, 3: 1.0}


def hall_xml(stock):
    """Static geoms of the west hall and the east racks, with every lot at its location."""
    g = []
    # pallet racking: three east bays, one west bay (WH-P1) at the LD-90 pick face
    for cx in EAST_BAYS + (WEST_BAY,):
        g += rack_bay(cx)
    pal_pos = {"WH-PAL-03": (EAST_BAYS[0] - 0.4, 0.09), "WH-PAL-04": (EAST_BAYS[0] + 0.4, 0.09),
               "WH-P2": [(EAST_BAYS[1] - 0.4, 1.09), (EAST_BAYS[1] + 0.4, 1.09)],
               "WH-P1": [(WEST_BAY - 0.4, 0.09), (WEST_BAY + 0.4, 0.09)]}
    for loc, pos in pal_pos.items():
        pos = pos if isinstance(pos, list) else [pos]
        for lot, (x, z) in zip(stock.get(loc, []), pos):
            g += pallet_load(lot, x, RACK_Y, z)
    # pick-face tote stand at WH-P1 and the hatch stand of the booth (their powered rollers: stand_rollers_xml)
    for (sx, sy) in (P1_STATION, HATCH):
        g.append(box((sx, sy, DECK_Z / 2 - 0.02), (0.2, 0.28, DECK_Z / 2 - 0.032), (0.55, 0.58, 0.62, 1)))
        g.append(box((sx, sy, DECK_Z - 0.032), (0.22, 0.31, 0.006), (0.76, 0.78, 0.8, 1)))
        for px in (-0.215, 0.215):
            g.append(box((sx + px, sy, DECK_Z - 0.006), (0.007, 0.31, 0.026), (0.2, 0.36, 0.66, 1)))
    for (x, y) in (POSES["WH-P1"][:2], POSES["WH-SAMP"][:2], POSES["CH-L"][:2]):
        g.append(box((x, y, 0.003), (0.42, 0.32, 0.002), None, material="zone_mark"))

    # row 1: four shelving bays facing the camera (south)
    for loc, cx in ROW1_BAYS:
        g += shelving_bay(cx, ROW1_Y, 1.8, 0.6, ROW1_LEVELS, 2.0)
        for k, lot in enumerate(stock.get(loc, [])):
            lvl, side = divmod(k, 2)
            g += shelf_units(lot, cx + (side - 0.5) * 0.88, ROW1_Y, ROW1_LEVELS[min(lvl, 3)], 0.84, 0.6, 0.42)

    # corrosives cabinet WH-COR: grey, ventilated, acid compartment above (WH-COR-A), bases below (WH-COR-B),
    # each over its own sump, so an acid never shares a tray with a base
    x0, x1, y0, y1 = COR
    cx, cy, H = (x0 + x1) / 2, (y0 + y1) / 2, 1.95
    g += cabinet(x0, x1, y0, y1, H, (0.78, 0.8, 0.83, 1), face=-1, shelves=(1.0,), label=(0.86, 0.12, 0.1, 1))
    g.append(cyl((cx, cy, H + 0.06), 0.05, 0.06, (0.6, 0.62, 0.66, 1)))                    # extraction duct
    for compartment, z in (("WH-COR-A", 1.0), ("WH-COR-B", 0.1)):
        tray, top = sump(cx, cy, z, (x1 - x0) / 2 - 0.06, (y1 - y0) / 2 - 0.06)
        g.append(tray)
        lots = stock.get(compartment, [])
        for k, lot in enumerate(lots):
            w = (x1 - x0 - 0.16) / max(1, len(lots))
            g += shelf_units(lot, x0 + 0.08 + (k + 0.5) * w, cy, top, w - 0.02, 0.5, 0.75)

    # spare-part bins (MRO): five columns, three levels, facing south
    for col, cx in MRO_COLS:
        g += shelving_bay(cx, MRO_Y, 1.3, 0.5, tuple(MRO_LEVELS.values()), 1.45)
    for loc, lots in stock.items():
        if not loc.startswith("MRO-"):
            continue
        col, lvl = loc[4], int(loc[5])
        cx = dict(MRO_COLS)[col]
        z = MRO_LEVELS[lvl]
        g.append(box((cx, MRO_Y, z + 0.06), (0.6, 0.23, 0.06), (0.16, 0.4, 0.78, 0.55)))
        for k, lot in enumerate(lots):
            g += shelf_units(lot, cx + (k - (len(lots) - 1) / 2) * 0.6, MRO_Y, z + 0.012, 0.56, 0.46, 0.38)

    # cold room WH-COLD: insulated panels, glass front, condensing unit, shelf with three lots
    x0, x1, y0, y1 = COLD
    cx, cy, H = (x0 + x1) / 2, (y0 + y1) / 2, 2.6
    for px in (x0, x1):
        g.append(box((px, cy, H / 2), (0.05, (y1 - y0) / 2, H / 2), (0.93, 0.95, 0.97, 1)))
    g.append(box((cx, y1 - 0.05, H / 2), ((x1 - x0) / 2, 0.05, H / 2), (0.93, 0.95, 0.97, 1)))
    g.append(box((cx, cy, H + 0.05), ((x1 - x0) / 2 + 0.05, (y1 - y0) / 2, 0.05), (0.9, 0.92, 0.94, 1)))
    g.append(box((cx, y0, H / 2 + 0.3), ((x1 - x0) / 2, 0.02, H / 2 - 0.3), None, material="glass"))
    g.append(box((cx, y0, 0.15), ((x1 - x0) / 2, 0.04, 0.15), (0.75, 0.78, 0.82, 1)))
    g.append(box((cx + 0.6, cy, H + 0.3), (0.45, 0.35, 0.2), (0.7, 0.73, 0.77, 1)))
    g.append(cyl((cx + 0.6, cy - 0.36, H + 0.3), 0.15, 0.01, (0.2, 0.2, 0.22, 1), euler=(1.5708, 0, 0)))
    g.append(box((x0 + 0.25, y0 - 0.03, 1.6), (0.12, 0.01, 0.07), None, material="screen"))
    sy = y1 - 0.45
    for z in (0.5, 1.1):
        g.append(box((cx, sy, z - 0.012), ((x1 - x0) / 2 - 0.15, 0.35, 0.012), (0.82, 0.84, 0.87, 1)))
    for k, lot in enumerate(stock.get("WH-COLD", [])):
        z = 0.5 if k < 2 else 1.1
        x = cx + ((k % 2) - 0.5) * 1.0 if k < 2 else cx
        g += shelf_units(lot, x, sy, z, 0.9, 0.7, 0.5)

    # flammables cabinet WH-FLAM: yellow, doors open, two shelves
    x0, x1, y0, y1 = FLAM
    cx, cy, H = (x0 + x1) / 2, (y0 + y1) / 2, 1.95
    yel = (0.98, 0.8, 0.1, 1)
    for px in (x0, x1):
        g.append(box((px, cy, H / 2), (0.025, (y1 - y0) / 2, H / 2), yel))
    g.append(box((cx, y1 - 0.025, H / 2), ((x1 - x0) / 2, 0.025, H / 2), yel))
    g.append(box((cx, cy, H - 0.025), ((x1 - x0) / 2, (y1 - y0) / 2, 0.025), yel))
    g.append(box((cx, cy, 0.05), ((x1 - x0) / 2, (y1 - y0) / 2, 0.05), yel))
    for px, s in ((x0, -1), (x1, 1)):
        g.append(box((px + s * 0.012, y0 - 0.29, H / 2), (0.012, 0.29, H / 2 - 0.02), yel))
        g.append(box((px + s * 0.026, y0 - 0.29, 1.45), (0.002, 0.07, 0.07), (0.85, 0.12, 0.1, 1), euler=(0.785, 0, 0)))
    for k, lot in enumerate(stock.get("WH-FLAM", [])):
        z = 0.1 if k == 0 else 1.0
        if k:
            g.append(box((cx, cy, z - 0.012), ((x1 - x0) / 2 - 0.03, (y1 - y0) / 2 - 0.03, 0.012), (0.9, 0.75, 0.1, 1)))
        g += shelf_units(lot, cx, cy, z, 1.1, 0.55, 0.8)

    # sampling and dispensing booth WH-SAMP: downflow hood, glass sides, stainless bench, balance
    x0, x1, y0, y1 = BOOTH
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    for px in (x0, x1):
        g.append(box((px, cy, 1.25), (0.02, (y1 - y0) / 2, 1.25), None, material="glass_wall"))
        for py in (y0, y1):
            g.append(box((px, py, 1.3), (0.04, 0.04, 1.3), (0.55, 0.58, 0.62, 1)))
    g.append(box((cx, y1 - 0.03, 1.3), ((x1 - x0) / 2, 0.03, 1.3), (0.92, 0.93, 0.94, 1)))
    g.append(box((cx, cy, 2.55), ((x1 - x0) / 2 + 0.04, (y1 - y0) / 2, 0.15), (0.9, 0.91, 0.93, 1)))
    g.append(box((cx, cy, 2.395), ((x1 - x0) / 2 - 0.15, (y1 - y0) / 2 - 0.15, 0.004), (0.97, 0.98, 1.0, 1)))
    g.append(box((cx, y0, 2.3), ((x1 - x0) / 2, 0.03, 0.1), (0.25, 0.6, 0.9, 1)))
    bx, by, bz = BOOTH_BENCH
    g.append(box((cx, by, bz / 2), ((x1 - x0) / 2 - 0.2, 0.32, bz / 2 - 0.012), (0.8, 0.82, 0.85, 1)))
    g.append(box((cx, by, bz - 0.01), ((x1 - x0) / 2 - 0.18, 0.34, 0.01), None, material="steel_top", collide=True))
    g.append(box((cx + 0.7, by + 0.05, bz + 0.05), (0.16, 0.14, 0.05), (0.9, 0.9, 0.92, 1)))
    g.append(box((cx + 0.7, by + 0.05, bz + 0.105), (0.12, 0.1, 0.004), (0.8, 0.82, 0.85, 1)))
    g.append(box((cx + 0.7, by - 0.12, bz + 0.07), (0.07, 0.004, 0.03), None, material="screen"))
    g.append(box((cx - 0.8, by + 0.15, bz + 0.2), (0.15, 0.15, 0.2), (0.95, 0.95, 0.96, 1)))

    # goods-receipt dock on the west wall: roller shutter, bumpers, painted staging zone
    dy0, dy1 = DOCK
    g.append(box((WEST_X + 0.08, (dy0 + dy1) / 2, 1.4), (0.03, (dy1 - dy0) / 2, 1.4), (0.62, 0.65, 0.7, 1)))
    for k in range(9):
        g.append(box((WEST_X + 0.115, (dy0 + dy1) / 2, 0.15 + k * 0.3), (0.004, (dy1 - dy0) / 2, 0.006), (0.5, 0.53, 0.58, 1)))
    for py in (dy0, dy1):
        g.append(box((WEST_X + 0.12, py, 1.4), (0.05, 0.06, 1.4), (0.95, 0.8, 0.1, 1)))
    gx0, gx1, gy0, gy1 = GR_ZONE
    for (ax, ay, bx2, by2) in ((gx0, gy0, gx1, gy0), (gx0, gy1, gx1, gy1), (gx0, gy0, gx0, gy1), (gx1, gy0, gx1, gy1)):
        L = math.hypot(bx2 - ax, by2 - ay)
        g.append(box(((ax + bx2) / 2, (ay + by2) / 2, 0.0025), (L / 2 + 0.03, 0.03, 0.0005), (0.15, 0.6, 0.4, 1),
                     euler=(0, 0, math.atan2(by2 - ay, bx2 - ax))))

    # quarantine cage WH-Q around Q1: rails on three sides, the lots on pallets in the east half
    qx0, qx1, qy0, qy1 = QCAGE
    for (ax, ay, bx2, by2) in ((qx0, qy0, qx1, qy0), (qx0, qy1, qx1, qy1), (qx1, qy0, qx1, qy1)):
        L = math.hypot(bx2 - ax, by2 - ay)
        for z in (0.5, 1.0):
            g.append(box(((ax + bx2) / 2, (ay + by2) / 2, z), (L / 2, 0.015, 0.015), (0.95, 0.8, 0.1, 1),
                         euler=(0, 0, math.atan2(by2 - ay, bx2 - ax))))
    for px in (qx0, qx1):
        for py in (qy0, qy1):
            g.append(cyl((px, py, 0.55), 0.03, 0.55, (0.95, 0.8, 0.1, 1)))
    q = stock.get("WH-Q", [])
    pallets = [l for l in q if MATERIALS[l["material"]]["id"] != "M-20817"]
    small = [l for l in q if MATERIALS[l["material"]]["id"] == "M-20817"]
    for lot, py in zip(pallets, (-3.62, -2.72)):
        g += pallet_load(lot, 7.3, py, 0.0, sx=0.96, sy=0.76, face=-1)
    for lot in small:
        g.append(box((6.45, -3.85, 0.2), (0.2, 0.2, 0.2), (0.5, 0.53, 0.58, 1)))
        g += shelf_units(lot, 6.45, -3.85, 0.4, 0.38, 0.38, 0.5)

    g += qc_store_xml(stock)

    # LD-90 charger
    x, y, yaw = POSES["CH-L"]
    dx, dy = -math.cos(yaw) * 0.47, -math.sin(yaw) * 0.47
    g.append(box((x + dx, y + dy, 0.16), (0.08, 0.18, 0.16), (0.2, 0.22, 0.25, 1), euler=(0, 0, yaw)))
    g.append(box((x + dx * 0.97, y + dy * 0.97, 0.26), (0.082, 0.05, 0.02), None, material="led_green", euler=(0, 0, yaw)))
    return g


def qc_store_xml(stock):
    """QC lab store QC-ST along the lab's south wall, facing north: shelf, solvent cabinet, acid cabinet
    and the locked reference-standard fridge, each with the lots it holds."""
    g = []
    y0, y1 = QC_Y
    cy = (y0 + y1) / 2
    x0, x1 = QC_STORE["QC-SH1"]
    cx, w, d = (x0 + x1) / 2, x1 - x0, y1 - y0
    levels = (0.15, 0.6, 1.05, 1.5)
    g += shelving_bay(cx, cy, w, d, levels, 1.9, face=1)
    for k, lot in enumerate(stock.get("QC-SH1", [])):
        lvl, side = divmod(k, 2)
        g += shelf_units(lot, cx + (side - 0.5) * w / 2, cy, levels[min(lvl, 3)], w / 2 - 0.03, d, 0.4, face=1)
    for loc, rgba, label in (("QC-FLAM", (0.98, 0.8, 0.1, 1), (0.86, 0.12, 0.1, 1)),
                             ("QC-COR", (0.78, 0.8, 0.83, 1), (0.86, 0.12, 0.1, 1))):
        x0, x1 = QC_STORE[loc]
        cx = (x0 + x1) / 2
        g += cabinet(x0, x1, y0, y1, 1.1, rgba, face=1, label=label)
        top = 0.1
        if loc == "QC-COR":
            tray, top = sump(cx, cy, 0.1, (x1 - x0) / 2 - 0.05, d / 2 - 0.05)
            g.append(tray)
        for lot in stock.get(loc, []):
            g += shelf_units(lot, cx, cy, top, x1 - x0 - 0.08, d - 0.06, 0.8, face=1)
    x0, x1 = QC_STORE["QC-REF"]
    cx, H = (x0 + x1) / 2, 0.85
    g += cabinet(x0, x1, y0, y1, H, (0.95, 0.96, 0.97, 1), face=1, shelves=(0.45,), doors=False)
    g.append(box((cx, y1, H / 2 + 0.05), ((x1 - x0) / 2 - 0.02, 0.008, H / 2 - 0.08), None, material="glass"))
    g.append(box((cx + 0.15, y1 + 0.01, H - 0.08), (0.06, 0.002, 0.025), None, material="screen"))
    for k, lot in enumerate(stock.get("QC-REF", [])):
        g += shelf_units(lot, cx, cy, 0.45 if k == 0 else 0.12, x1 - x0 - 0.1, d - 0.08, 0.3, face=1)
    return g


# ---------------------------------------------------------------- the LD-90 and its tote
def ld90_xml(wheel):
    L, W, H = LD
    x, y, yaw = POSES["CH-L"]
    g = []
    g.append(box((0, 0, 0.21), (L / 2 - 0.02, W / 2 - 0.02, 0.17), (0.18, 0.19, 0.21, 1)))
    g.append(box((0, 0, H - 0.01), (L / 2 - 0.03, W / 2 - 0.03, 0.012), (0.72, 0.74, 0.77, 1)))
    g.append(box((0, 0, 0.16), (L / 2 - 0.015, W / 2 - 0.015, 0.008), None, material="led_blue"))
    g.append(box((L / 2 - 0.02, 0, 0.17), (0.006, 0.16, 0.035), (0.05, 0.05, 0.06, 1)))      # safety scanner window
    g.append(box((-L / 2 + 0.02, 0, 0.17), (0.006, 0.12, 0.03), (0.05, 0.05, 0.06, 1)))
    for py in (-W / 2 + 0.06, W / 2 - 0.06):
        g.append(cyl((L / 2 - 0.08, py, H + 0.02), 0.012, 0.02, (0.9, 0.1, 0.1, 1)))       # e-stops
    # roller top module: eight motor-driven rollers (roller_body), side guides and a rear end stop that
    # the tote really runs against; a distance sensor at the end stop measures where the tote is
    g.append(box((0, 0, (H + DECK_Z) / 2 - 0.03), (L / 2 - 0.05, W / 2 - 0.05, (DECK_Z - H) / 2 - 0.03), (0.82, 0.84, 0.87, 1)))
    g.append(box((0, 0, DECK_Z - 0.036), (L / 2 - 0.03, W / 2 - 0.02, 0.006), (0.76, 0.78, 0.8, 1), name="ld_deck"))
    for py in (-W / 2 + 0.015, W / 2 - 0.015):
        g.append(box((0, py, DECK_Z + 0.02), (L / 2 - 0.03, 0.008, 0.04), (0.2, 0.36, 0.66, 1), collide=True))
    g.append(box((LD_STOP_X - 0.01, 0, DECK_Z + 0.02), (0.01, W / 2 - 0.03, 0.04), (0.2, 0.36, 0.66, 1), collide=True))
    rollers = "\n    ".join(roller_body(f"ldr_{k}", (LD_ROLLER_X0 + k * ROLLER_PITCH, 0, DECK_Z - ROLLER_R), "0 1 0", 0.2)
                             for k in range(LD_ROLLERS))
    body = "\n      ".join(g)
    return f"""
  <body name="ld90" pos="{f(x, y, 0.0)}" euler="0 0 {yaw:.5f}">
    <freejoint name="ld90_free"/>
    <inertial pos="0 0 0.25" mass="82" diaginertia="3 4 5"/>
      {body}
    <site name="ld_rear_eye" pos="{f(LD_STOP_X, 0, DECK_Z + 0.1)}" zaxis="1 0 0" size="0.008" rgba="0.9 0.2 0.2 1" group="4"/>
    {rollers}
    <geom type="sphere" pos="{L / 2 - 0.1:.3f} 0 0.05" size="0.05" rgba="0.2 0.2 0.2 0" friction="0.001 0.001 0.001" contype="1" conaffinity="1" condim="1"/>
    <geom type="sphere" pos="{-L / 2 + 0.1:.3f} 0 0.05" size="0.05" rgba="0.2 0.2 0.2 0" friction="0.001 0.001 0.001" contype="1" conaffinity="1" condim="1"/>
    {wheel("ld_wl", 0, 0.2, 0.1, 0.05)}
    {wheel("ld_wr", 0, -0.2, 0.1, 0.05)}
  </body>"""


# ---------------------------------------------------------------- powered roller conveyors
def roller_body(name, pos, axis, half_len):
    """One motor-driven roller (24 V MDR): a capsule on a hinge, driven by its own velocity motor.
    The tote rides on the rollers by friction only. A dark stripe shows the roller turning."""
    ax = [float(v) for v in axis.split()]
    a = [v * half_len for v in ax]
    stripe = (0.0018, half_len - 0.01, 0.0008) if ax[1] else (half_len - 0.01, 0.0018, 0.0008)
    return (f'<body name="{name}" pos="{f(*pos)}">'
            f'<joint name="{name}" type="hinge" axis="{axis}" damping="0.002" armature="0.0005"/>'
            f'<geom type="capsule" fromto="{f(-a[0], -a[1], -a[2], *a)}" size="{ROLLER_R}" density="400" rgba="0.68 0.7 0.73 1"'
            f' contype="2" conaffinity="4" condim="3" friction="1.0 0.02 0.001"/>'
            f'<geom type="box" pos="0 0 {ROLLER_R - 0.0004:.4f}" size="{f(*stripe)}" rgba="0.3 0.32 0.36 1" contype="0" conaffinity="0"/>'
            f'</body>')


def stand_rollers_xml():
    """Rollers of the WH-P1 pick-face stand and the booth hatch stand (world-fixed conveyors along y),
    and the distance sensor at the far end of the hatch stand that stops the tote centred on it."""
    out = []
    for prefix, (sx, sy) in (("p1r", P1_STATION), ("hr", HATCH)):
        for k in range(STAND_ROLLERS):
            out.append("  " + roller_body(f"{prefix}_{k}", (sx, sy - 0.27 + k * 0.09, DECK_Z - ROLLER_R), "1 0 0", 0.19))
    hx, hy = HATCH
    out.append(f'  <site name="hatch_eye" pos="{f(hx, hy + 0.33, DECK_Z + 0.1)}" zaxis="0 -1 0" size="0.008" rgba="0.9 0.2 0.2 1" group="4"/>')
    return "\n".join(out)


def roller_actuators():
    rollers = [f"ldr_{k}" for k in range(LD_ROLLERS)] + [f"{p}_{k}" for p in ("p1r", "hr") for k in range(STAND_ROLLERS)]
    return "\n".join(f'    <velocity name="{r}" joint="{r}" kv="0.5" ctrlrange="-40 40" forcerange="-1.5 1.5"/>' for r in rollers)


def tote_xml():
    tx, ty, tz = TOTE
    x, y = P1_STATION
    z = DECK_Z + tz / 2 + 0.002
    # the tote stands across the station: its long side along y, the LD-90's travel direction
    return f"""
  <body name="tote" pos="{f(x, y, z)}">
    <freejoint name="tote_free"/>
    <inertial pos="0 0 0" mass="4.6" diaginertia="0.08 0.05 0.1"/>
    <geom name="tote" type="box" size="{f(ty / 2, tx / 2, tz / 2)}" rgba="0.15 0.36 0.7 1" contype="4" conaffinity="7" friction="0.9 0.01 0.001"/>
    <geom type="box" pos="0 0 {tz / 2 + 0.0006:.4f}" size="{f(ty / 2 - 0.02, tx / 2 - 0.02, 0.0006)}" rgba="0.1 0.22 0.45 1" contype="0" conaffinity="0"/>
    <geom type="box" pos="{f(0, 0, tz / 2 - 0.03)}" size="{f(ty / 2 - 0.05, tx / 2 - 0.06, 0.03)}" rgba="0.55 0.3 0.08 0.9" contype="0" conaffinity="0"/>
    <geom type="box" pos="{f(-ty / 2 - 0.0006, 0, 0.02)}" size="{f(0.0006, 0.09, 0.04)}" rgba="0.97 0.97 0.97 1" contype="0" conaffinity="0"/>
    <geom type="box" pos="{f(ty / 2 + 0.0006, 0, 0.02)}" size="{f(0.0006, 0.09, 0.04)}" rgba="0.97 0.97 0.97 1" contype="0" conaffinity="0"/>
  </body>"""


# ---------------------------------------------------------------- label anchors for the camera overlay
def label_anchors():
    """(location id, world point above it) for every stock location and the booth."""
    a = []
    for loc, cx in ROW1_BAYS:
        a.append((loc, (cx, ROW1_Y - 0.3, 2.1)))
    a.append(("WH-COR", ((COR[0] + COR[1]) / 2, COR[2], 2.1)))
    for loc, (x0, x1) in QC_STORE.items():
        a.append((loc, ((x0 + x1) / 2, QC_Y[1], 2.0 if loc == "QC-SH1" else 1.25)))
    for col, cx in MRO_COLS:
        a.append((f"MRO-{col}", (cx, MRO_Y - 0.25, 1.55)))
    a.append(("WH-COLD", ((COLD[0] + COLD[1]) / 2, COLD[2], 2.75)))
    a.append(("WH-FLAM", ((FLAM[0] + FLAM[1]) / 2, FLAM[2], 2.05)))
    a.append(("WH-SAMP", ((BOOTH[0] + BOOTH[1]) / 2, BOOTH[2], 2.8)))
    a.append(("WH-P1", (WEST_BAY, RACK_Y - 0.5, 2.9)))
    a.append(("WH-PAL-03", (EAST_BAYS[0] - 0.4, RACK_Y - 0.5, 1.0)))
    a.append(("WH-PAL-04", (EAST_BAYS[0] + 0.4, RACK_Y - 0.5, 0.75)))
    a.append(("WH-P2", (EAST_BAYS[1], RACK_Y - 0.5, 2.2)))
    a.append(("WH-Q", (7.3, -3.15, 1.5)))
    a.append(("KDX", (1.6, 2.7, 3.35)))
    return a
