# Warehouse-to-cleanroom simulation (MuJoCo)

The physics side of the demo. The use case is **from warehouse to cleanroom manufacturing and back**, for process order 24-117, kit 2 of 3, to Line 2. A Kardex VLM presents tray 14. An ABB YuMi on a mobile base picks both lots onto CART-W-07 and tows the cart to airlock MAL-2. The airlock sprays, wipes and unpacks the items, then moves them onto CART-D-03. A Stäubli Sterimove carries that cart to Line 2. After that it takes the in-process sample to the at-line QC lab (HPLC-1). Results go back to MES and ERP, and the robots return to their chargers.

The warehouse is modelled in depth: a storage hall with shelving, spare-part bins, a cold room, a flammables cabinet, the dispensing booth and a goods-receipt dock, with every lot from `site_data.json` at its location and a live status label. At the same time as the delivery, an Omron LD-90 restocks the dispensing booth with a tote of KC-40 containers, in the same fleet queue (connections W1 to W5). The `warehouse`, `inventory` and `ld90` cameras show it.

Every move goes through the layer modules: ERP, MES, WMS, LIMS, Orchestrator, WCS, Fleet, Building, Lab, Robots, People and Backbone. Every message carries its connection id from `connections.json`. `PROTOCOL.md` is the contract with the Next.js app in `web/`, and `ERP.md` defines the SAP side.

## YuMi model (once, not stored in this repository)

The ABB YuMi URDF and meshes (BSD licence) come from OrebroUniversity, tested at commit `fb7f57d`. From the repository root:

```bash
git clone https://github.com/OrebroUniversity/yumi.git sim/assets/yumi_src
git -C sim/assets/yumi_src checkout fb7f57d
```

## Run

```bash
cd sim
python3.12 -m venv .venv && .venv/bin/pip install mujoco websockets numpy pillow   # once (already set up here)
```

| What | Command |
|---|---|
| WebSocket server for the web app (`ws://127.0.0.1:8765`) | `.venv/bin/python server.py` (add `--auto` to auto-sign) |
| Interactive MuJoCo viewer | `.venv/bin/mjpython viewer.py` (`--manual` for no auto-sign) |
| Headless end-to-end tests | `.venv/bin/python test_headless.py` |
| Connection-map tests (every id, in order, ERP final state) | `.venv/bin/python test_connections.py` |
| Videos | `.venv/bin/python record.py --exceptions` → `out/warehouse_to_cleanroom.mp4`, `out/exception_A.mp4`, `out/exception_B.mp4`, `out/poster.jpg` |
| Store tests (every run recorded completely) | `.venv/bin/python test_store.py` |
| Site data tests (references resolve, web copy identical; values in `site_data.json`) | `.venv/bin/python test_site_data.py` |
| Read the history | `.venv/bin/python history.py` (runs), `history.py run 3`, `history.py lot L2402-11`, `history.py stock`, `history.py export 3` |
| Regenerate the MJCF for inspection | `.venv/bin/python scene.py` → `scene_out.xml` |

The tests are plain scripts, and they also run under pytest if it is installed. `record.py` needs `ffmpeg` on PATH or at `/opt/homebrew/bin/ffmpeg`.

## Files

| File | What it holds |
|---|---|
| `scene.py` | MJCF generator. The YuMi is converted from the BSD `yumi_description` URDF in `assets/yumi_src`: 14 arm joints with position actuators, two parallel grippers, on a column on a differential-drive base. The scene also holds the Kardex (lift and tray slides), airlock MAL-2, the Sterimove, both carts, Line 2, the at-line QC lab with HPLC-1, the Q1 quarantine cage, people, lanes and cameras. |
| `warehouse.py` | The warehouse in depth: hall layout, racks and shelving, cold room, flammables cabinet, dispensing booth, dock, quarantine cage, every lot drawn at its location with a status label, the Omron LD-90 and its tote, and the label anchors for the camera tags. |
| `control.py` | Trapezoidal axes, diff-drive path following, DLS inverse kinematics for each YuMi arm, quintic joint moves, and weld latches. |
| `world.py` | `World`: the model, controllers, kinematic animations (bag removal, sample box hand-over), batteries, airlock visuals, and pick-and-place skills. |
| `layers/` | One module per layer. `Bus` checks the sender against `connections.json` and stamps `conn`, `kind`, `standard` and `summary` on every message. `erp.py` keeps the SAP state and changes it only when connections fire. |
| `scenario.py` | The flows (normal, sample, return, exception A divert, exception B fault), commands, `hello` and `state`. A small generator scheduler runs them against sim time. |
| `runs.py` | Headless driver shared by the tests and the recorder. |
| `render.py` | Offscreen cameras. Fixed cameras come from the model; `moma`, `sterimove` and `ld90` are smoothed chase cameras; `focus` (the default) follows the current task and zooms in on it. `warehouse` and `inventory` frames carry a live tag for every stock location. |
| `server.py` | asyncio WebSocket server: up to 20 fps JPEG at 1920 x 1080, state at 5 Hz, messages as they fire. |
| `record.py` | Recorder that films with the follow-task camera (the older cut-based director is kept as `directed=True`), time-lapse by phase, burned-in captions, and H.264 output. |
| `viewer.py` | Passive MuJoCo viewer with terminal commands. |
| `store.py` | History store: records every run live in SQLite (`data/site.db`). It keeps messages with full payloads, custody events, who did what, warehouse tasks, transport orders, equipment states, robot telemetry each second, ERP documents, the stock ledger and status history. |
| `history.py` | Command-line reader for the history: runs, one run's timeline, a lot trace, current stock, JSON export, ad-hoc SQL. |

## History (database)

The server records every run in `data/site.db` (SQLite in WAL mode, so it can be read while recording). Use `--db PATH` for another file or `--no-db` to turn recording off. Delete `data/site.db` to start a demo with an empty history. The web app can query the history over the WebSocket (`history`, `history_run`, `lot_trace`; see PROTOCOL.md version 4). The store only observes: removing it changes nothing in the run.

## How things work

- **Physics:** implicitfast at 2 ms, with a 10 ms control tick. Wheels are sphere colliders with friction 1.4. The floor friction is low so that casters and cart feet slide.
- **Render meshes:** the YuMi meshes are decimated once by vertex clustering (3 mm grid, 1.2 M → 78 k triangles) into `assets/yumi_lowpoly/`, so a 1080p frame renders in about 35 ms.
- **Driving:** each robot drives its two wheel velocity actuators along the route. Each route ends at a final heading.
- **Carts:** a weld equality docks the cart to its robot and switches on and off like a latch. The Sterimove lifts CART-D-03 by ramping that weld.
- **Picking:** the YuMi plans each grasp with inverse kinematics and moves its joints along quintic profiles. Its fingers close on the item, and a grasp weld then holds the item until it is placed.
- **Kardex, airlock and lab:** the Kardex lift and tray are actuated slides, and so are the airlock doors, the transfer carriage and its pusher.
- **Airlock visuals:** the airlock spray is a mist volume. The wiper is a mocap body.
- **Outer bags:** the bags are welded to the items and peeled off into the bin.

## Known limitations

- Grasps are held by a weld latch once the fingers close. There is no friction grasp.
- The bag peel, the sample-box hand-overs (L2 table → Sterimove, Sterimove → receipt bench) and the LD-90's roller transfers (pick face → deck → booth hatch → bench) are kinematic animations, not robot motions.
- The people are static figures.
- Fleet routing is fixed per leg. There is no traffic management: the LD-90's west-aisle route shares no node with the MoMa, so none is needed in this run.
- Stock is drawn from `site_data.json` at scene build. Only status and the LD-90's tote change during a run; a lot consumed by the order is not removed from its shelf.
