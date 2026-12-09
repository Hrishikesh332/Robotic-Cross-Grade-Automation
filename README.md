# Connected Pharma Site

One GMP material flow, end to end. Mobile robots move a kit from the warehouse into a cleanroom, and a sample back to the QC lab. Every handover is signed and recorded. The robots, the airlock and the warehouse are simulated in real physics (MuJoCo), and an operator web app (Next.js) runs the order live.

Built for the ISPE × Takeda hackathon 2026, *One connected pharma site*.

![Cockpit running order 24-117 with the live simulation](docs/demo.gif)

## What it shows

- **Real physics, real equipment.** A Kardex VLM presents the tray. An ABB YuMi on a mobile base picks both lots with a force-limited friction grasp and weighs each one on its wrist sensor. Airlock MAL-2 sprays, wipes and unpacks. A Stäubli Sterimove delivers to Line 2, and an Omron LD-90 restocks the dispensing booth at the same time.
- **No point-to-point links.** ERP, MES, WMS, LIMS, QMS, fleet manager, WCS, building and lab are separate layers. They talk only through the 109 named connections in [`sim/connections.json`](sim/connections.json), each over a real standard: ISA-95, VDA 5050, OPC UA, EPCIS 2.0, SiLA 2 and AnIML.
- **A record at every handover.** Signatures at checkpoints 1a to 3 check role and training. The stock ledger is double-entry and hash-chained. The batch record supports review by exception, and every run is stored in SQLite.
- **Exceptions you can trigger live.** A: a lot goes on QA hold in transit and the cart is diverted to quarantine. B: an airlock fault. D: a short-weight unit is caught at dispatch.

## How it works

![Warehouse service, components and interfaces](docs/warehouse-service.png)

**The warehouse service** is our module. ERP, MES and the handover app reach it through a single interface. Each request first passes the rule checks: lot status, expiry, storage, seal and weight. A request that passes becomes a pick list or a transport order in the task manager, which drives the Kardex, the fleet manager and the airlock. Every move is written to the tamper-evident stock ledger, and every handover to the event record.

![Site system architecture by ISA-95 level](docs/site-architecture.png)

**The site** is laid out by ISA-95 level, and each system keeps its own records. Every system connects once, through its own adapter, to a shared layer that holds the message bus, the handover record (EPCIS 2.0) and the site orchestrator. No system is wired to another directly. Each machine link uses a published standard (OPC UA, OPC UA LADS or VDA 5050), and the airlock opens only when its own control system decides it is safe.

## Run it

Requires Python 3.12, Node 20 or later, and `ffmpeg` (only for recording videos).

**1. YuMi model** (BSD licence, cloned once, not stored here)

```bash
git clone https://github.com/OrebroUniversity/yumi.git sim/assets/yumi_src
git -C sim/assets/yumi_src checkout fb7f57d
```

**2. Simulation server** on `ws://127.0.0.1:8765`

```bash
cd sim
python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python server.py            # add --auto to sign handovers automatically
```

**3. Web app** on http://localhost:3000

```bash
cd web
npm install
npm run dev
```

Open the Cockpit and release the order. Then sign each handover as it comes up, or switch on Auto-sign. Use *Throw a curveball* to inject an exception.

## Tests

Each test is a plain script and also runs under pytest. Run them from `sim/`:

| Test | What it checks |
|---|---|
| `test_headless.py` | Every flow runs end to end, with the final ERP state |
| `test_physics.py` | Grasps, weight checks, IK accuracy, contact depth, roller transfers, energy |
| `test_connections.py` | Every connection id fires, in order |
| `test_warehouse.py` | The ledger reconciles, the hash chain holds, the gates work, ETA and release-by |
| `test_storage.py` | Hazard classes, acids kept apart from bases, the QC lab store |
| `test_ebr.py` | Batch record phases, limits, two-person steps, review rules |
| `test_access.py` | Signing rights, training expiry, the super admin's limits |
| `test_release.py` | QA disposition and QP certification |
| `test_store.py`, `test_motion_store.py` | Every run is recorded completely |
| `test_site_data.py` | Site data references resolve, and the web copy matches |

## Repository layout

| Path | What it holds |
|---|---|
| `sim/` | MuJoCo scene, controllers and scenario. `server.py` streams camera frames and live state over WebSocket. |
| `sim/layers/` | One module per system (ERP, MES, WMS, LIMS, QMS, fleet, WCS, building, lab, people, backbone). |
| `sim/wh/` | The warehouse service from the first diagram: interface (`service.py`), rule checks (`rules.py`), task manager (`tasks.py`, `transport.py`) and stock ledger (`ledger.py`). |
| `sim/site_data.json` | Site master data: materials, lots, locations, the recipe, people and training. |
| `sim/PROTOCOL.md` | The WebSocket contract between the simulation and the web app. |
| `web/` | Next.js app with the cockpit, one live view per system, run history and admin, plus the pitch pages. |

Signatures are simulated, and nobody is authenticated. SAP, EWM and the robot models are examples of real products, not integrations.
