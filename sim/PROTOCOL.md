# Warehouse-to-cleanroom simulation: scene and protocol

The contract between the MuJoCo simulation server (`sim/`) and the Next.js app (`web/`).
Both sides build against this file. Change it only by agreement.

## The use case (one, in depth)

**From warehouse to cleanroom manufacturing and back** (slide 59 of the hackathon's LAPP deck), for process order 24-117, staging kit 2 of 3, to Line 2.
This is the warehouse team's part of the brief (steps 1 to 4), with the real equipment named in the deck:

| Step | Area | Real equipment | What it does |
|---|---|---|---|
| Automated storage | Warehouse, CNC | **Kardex Remstar vertical lift module** (VLM) | The order is placed via SAP EWM; the Kardex presents the tray with the materials at its access opening |
| Mobile manipulator (MoMa) | Warehouse, CNC | **ABB YuMi IRB 14000** dual-arm (7 joints per arm) on a column and mobile base, ABB's "mobile YuMi" | Picks the items from the Kardex tray, places them on the transport cart docked to it, moves the cart to the airlock |
| Automated airlock MAL-2 | CNC → Grade D | Airlock with interlocked doors, transfer table, spray and wipe stations | Items unloaded from the cart, disinfectant spraying, wiping, outer layer removed, items put on the clean-side cart |
| Cleanroom AMR | Grade D | **Stäubli Sterimove** (804 x 701 x 575 mm, stainless, Grade A to D) | Carries the clean-side cart to the place of use at Line 2 |
| … and back | both | MoMa and Sterimove | Empty carts return; robots go to their chargers |

Two robot vendors (ABB, Stäubli) run under **one fleet management** over VDA 5050. This is the interoperability point of the demo.

### Real models in the scene

- **ABB YuMi IRB 14000**: from the open `yumi_description` URDF (BSD) with its meshes, converted to MJCF, with position actuators on all 14 arm joints and the two grippers. Mounted on a column on a differential-drive base (base modelled on the mobile-YuMi concept: about 0.75 x 0.55 x 0.35 m).
- **Stäubli Sterimove**: modelled to its published footprint (804 x 701 x 575 mm), stainless body, four hygienic wheels, green status light strip, docking pins on top to carry a cart.
- **Kardex Remstar VLM**: tall cabinet (about 2.0 x 1.4 x 3.2 m), internal lift carriage and a tray that extends at the access opening (prismatic joints).
- **Omron LD-90**: modelled to its published footprint (699 x 500 x 383 mm, payload 90 kg) with a roller top for one 600 x 400 mm tote; differential drive, safety-scanner windows, light ring. It works in the warehouse only (see version 5).
- Physics everywhere: wheels, joints, totes and items are rigid bodies with mass and friction. Carts dock with an equality constraint that switches on at docking, like a latch. The YuMi holds items by friction between its finger pads at the gripper's force limit, with no weld, and the LD-90's tote moves on motor-driven rollers (see "Changes, physics").
- Text labels and logos are not rendered in the 3D scene; the UI names the equipment.

### Layers

Every move is driven through the layers. No layer is skipped.

| Layer (UI name) | ISA-95 | Role in the sim |
|---|---|---|
| `ERP` | L4 | SAP S/4HANA: releases process order 24-117; owns lot status (QA hold in exception A) |
| `QMS` | L4 | Receives a deviation draft when needed |
| `MES` | L3 | Sends the material request to WMS; accepts at 1c (with the line operator) |
| `WMS` | L3 | SAP EWM: allocates released lots by FEFO, creates warehouse tasks, records the 1a signature, raises transport orders |
| `WCS` | L2 | Kardex control (for example Power Pick): drives the Kardex lift and tray |
| `Fleet` | L3 | Fleet management: one queue for both vendors; VDA 5050 orders to the MoMa and the Sterimove |
| `Orchestrator` | L3 | Site orchestrator: acceptance timer, lot-hold diversion, exception routing |
| `Building` | L2 | Airlock PLC: door interlock, transfer table, spray, wipe and unpack steps (OPC UA) |
| `Robots` | L1 | YUMI-MOMA-1, STERIMOVE-1, KARDEX-1 |
| `Backbone` | shared | Event backbone and custody record (EPCIS 2.0 events) |
| `People` | HITL | Custody app (warehouse operator, line operator), flow board (flow controller) |

### Named things

Locations: `KDX` Kardex access opening (MoMa picking position), `CH-W` MoMa charger, `AL-OUT` airlock outer side (cart drop), `AL-IN` airlock clean side (clean cart), `CH-D` Sterimove charger, `L2` Line 2 place of use (checkpoint 1c), `Q1` warehouse quarantine point.
Doors: `AL-OUT` (outer), `AL-IN` (inner). Carts: `CART-W-07` (warehouse side), `CART-D-03` (clean side).
IDs: process order `24-117`; transport orders `TO-004181` (MoMa leg) and `TO-004182` (Sterimove leg); seal `T-77104`; lots `L2410-05` and `L2402-11`, both octreotide acetate (material M-20817) and both RELEASED at the start.
Cameras: `overview`, `kardex`, `moma` (follows the MoMa), `airlock`, `sterimove` (follows the Sterimove), `line`.

## Normal flow (phases)

`idle` → `order_released` → `kardex_present` → `picking` → `await_1a` → `to_airlock` → `airlock_load` → `airlock_cycle` → `clean_transfer` → `transport_d` → `await_1c` → `returning` → `closed`

1. ERP → MES: process order released (ISA-95 B2MML). MES → WMS: material request with needed-by. WMS (EWM) allocates FEFO lots and sends a warehouse task to WCS.
2. WCS → Kardex: present tray. The Kardex lift brings the tray to the access opening and extends it.
3. Fleet → MoMa (VDA 5050): go to KDX with CART-W-07 docked. The YuMi picks both items from the tray onto the cart.
4. WMS: picks scan-verified, cart sealed; waits for the 1a signature (people). After `sign 1a`: `departing` EPCIS event, WMS raises TO-004181, and Fleet sends the MoMa to AL-OUT.
5. Fleet → Building: request the airlock. The outer door opens; the YuMi moves the items from the cart onto the airlock transfer table; the door closes. The cycle runs: spray, wipe, unpack (outer layer removed). The inner door opens and the transfer table moves the items onto CART-D-03. Building publishes the 1b event with the cycle record.
6. WMS raises TO-004182. Fleet → Sterimove (VDA 5050): dock under CART-D-03, carry it to L2.
7. At L2, MES checks identity and waits for the 1c acceptance (people). After `accept 1c`: `accepting` event, WMS moves stock to line-side.
8. And back: the MoMa returns the empty cart to KDX and charges; the Sterimove returns to CH-D. Phase `closed`, outcome `delivered`.

## Exceptions

- **A, lot on QA hold in transit** (inject during `picking`, `await_1a` or `to_airlock`): ERP sets L2402-11 to HOLD → WMS blocks it → Orchestrator finds the open order → Fleet sends the MoMa with the cart to Q1 → phase `diverting`, then `await_quarantine` → `sign Q1` (warehouse operator) → `closed` with outcome `diverted`.
- **B, airlock fault** (inject during `airlock_load` or `airlock_cycle`): Building reports a spray-cycle fault; the doors stay locked and the items stay in the airlock → phase `airlock_fault` → `resolve B` (flow controller resets) → the cycle restarts from spraying → normal flow resumes.
- **D, dispatch blocked at 1a** (inject during `order_released`, `kardex_present` or `picking`, until the YuMi picks HU-24117-02): the container is 30 g short in the physics model → the wrist force sensor weighs it at 0.104 kg against EWM's 0.134 kg → the dispatch gate fails → WMS blocks 1a and refuses `sign 1a` → Fleet sends the MoMa with the cart to Q1 → phase `diverting`, then `await_quarantine` → `sign Q1` → `closed` with outcome `blocked`. Any other failed dispatch rule takes the same path.

## Transport

WebSocket at `ws://127.0.0.1:8765`.

### Server → client

- **Binary message:** one JPEG frame (1920 x 1080) from the selected camera, up to 20 fps.
- **Text messages**, JSON with a `type`:

```jsonc
{ "type": "hello", "version": 1, "scenario": "warehouse-to-cleanroom",
  "cameras": ["overview","kardex","moma","airlock","sterimove","line"],
  "robots": [ {"id":"YUMI-MOMA-1","model":"ABB YuMi IRB 14000 on mobile base","vendor":"ABB"},
              {"id":"STERIMOVE-1","model":"Stäubli Sterimove cleanroom AMR","vendor":"Stäubli"},
              {"id":"KARDEX-1","model":"Kardex Remstar vertical lift module","vendor":"Kardex"} ] }

// about 5 Hz
{ "type": "state", "t": 41.2, "speed": 1, "auto": false, "camera": "overview",
  "phase": "to_airlock", "outcome": null,           // outcome: "delivered" | "diverted" | null
  "orders": [ { "id": "TO-004181", "leg": "Warehouse → airlock", "carrier": "YUMI-MOMA-1", "status": "IN_TRANSIT", "priority": "P2" },
              { "id": "TO-004182", "leg": "Airlock → Line 2", "carrier": "STERIMOVE-1", "status": "PLANNED", "priority": "P2" } ],
  "checkpoints": { "1a": "signed", "1b": "pending", "1c": "pending" },   // pending | ready | signed | done
  "awaiting": [ { "checkpoint": "1a", "role": "Warehouse operator", "title": "Release cart to transport",
                  "checks": [ {"label":"Cart CART-W-07, seal T-77104","value":"scanned"}, {"label":"Lots scanned","value":"2 of 2"} ] } ],
  "robots": [ { "id": "YUMI-MOMA-1", "kind": "MOMA", "x": 3.1, "y": -2.0, "yaw": 1.57, "battery": 84, "state": "DRIVING", "node": "AL-OUT", "task": "Towing CART-W-07" },
              { "id": "STERIMOVE-1", "kind": "AMR", "x": 9.0, "y": 1.0, "yaw": 0, "battery": 91, "state": "IDLE", "node": "CH-D", "task": "" },
              { "id": "KARDEX-1", "kind": "VLM", "state": "TRAY_PRESENTED", "task": "Tray 14 at access opening" } ],
  "doors": [ { "id": "AL-OUT", "state": "CLOSED" }, { "id": "AL-IN", "state": "CLOSED" } ],
  "airlock": { "step": "IDLE", "remaining": 0 },   // IDLE | LOADING | SPRAY | WIPE | UNPACK | TRANSFER | FAULT
  "lots": [ { "lot": "L2410-05", "material": "M-20817", "status": "RELEASED" }, { "lot": "L2402-11", "material": "M-20817", "status": "RELEASED" } ],
  "exceptions": [ { "id": "B", "title": "Airlock spray-cycle fault", "status": "open" } ],
  // stock: every quant from the warehouse ledger; "hu" when it is in a handling unit; status also "in_transfer"
  "stock": [ { "location": "YUMI-MOMA-1", "lot": "L2402-11", "material": "M-20817", "qty": 0.059, "uom": "kg", "status": "in_transfer", "hu": "HU-24117-02" } ],
  // MES: the electronic batch record of 24-117 (sim/ebr.py); web/lib/sim.ts MesSnap has the full types
  "mes": { "order": "24-117", "recipe": "MR-OCT200-500 v3.0", "state": "running",        // ISA-88: idle | running | held | complete
           "phases": { "P3.5.1": { "s": "done", "t": 197.7, "v": { "pH": 4.21 }, "ok": { "pH": true }, "by": "line-op-022" }, … },
           "clocks": { "OST": { "start": 54.5, "stop": 196.9, "elapsed": 142.4 }, "BULK": { … }, "SAMPLE": { … } },
           "exceptions": [ … ], "gate": [ … ], "filler": { "state": "EXECUTE", "filled": 23846, … }, "checks": [ … ],
           "review": null, "rbe": { "rules": [ { "id": "RB1", "status": "pass", "text": "…" }, … ], … } },
  // the warehouse module (sim/wh); web/lib/warehouse.ts has the full types
  "warehouse": { "ledger": { "movements": 6, "head": "cca640cc0495b5e2", "verified": true, "brokenAt": null },
                 "measures": { "picksConfirmed": 3, "pickAccuracy": 100, "dockToLineS": null, "openTasks": 0, "blockedTasks": 0,
                               "checks": { "pass": 26, "warn": 3, "fail": 0 } },
                 "units": [ … ], "tasks": [ … ], "movements": [ … ], "checks": [ … ], "transport": [ … ], "seals": [ … ] } }

// every message between layers, in order
{ "type": "msg", "seq": 17, "t": 12.4, "from": "WMS", "to": "Fleet", "kind": "TransportOrder",
  "standard": "Transport order (JSON)", "topic": "site/warehouse/ewm/transport-order",
  "summary": "TO-004181 moves CART-W-07 KDX → AL-OUT, P2, needed by 14:00", "payload": { } }

// custody events, also sent as a msg with to = "Backbone"
{ "type": "custody", "seq": 18, "t": 12.4, "checkpoint": "1a", "event": { /* EPCIS 2.0 ObjectEvent */ } }
```

`standard` is one of: `ISA-95 (B2MML)`, `VDA 5050`, `OPC UA`, `EPCIS 2.0`, `Transport order (JSON)`, `Custody app`, `Internal`.

### Client → server (JSON text)

```jsonc
{ "cmd": "start" }                         // ERP releases the order; only from idle
{ "cmd": "reset" }                         // back to idle, scene reset
{ "cmd": "sign", "checkpoint": "1a", "user": "wh-op-017" }     // also "Q1" in exception A
{ "cmd": "accept", "checkpoint": "1c", "user": "line-op-022" }
{ "cmd": "reject", "checkpoint": "1c", "reason": "Seal broken" }
{ "cmd": "inject", "exception": "A" }      // or "B" or "D"
{ "cmd": "resolve", "exception": "B" }
{ "cmd": "camera", "name": "moma" }
{ "cmd": "auto", "on": true }              // auto-sign and auto-accept after 3 s; for unattended demos
{ "cmd": "speed", "x": 2 }                 // 1, 2 or 4
```

The server ignores commands that don't fit the current phase and replies with `{ "type": "error", "message": "..." }`.

## Changes, version 2 (all 8 steps of the problem statement)

The user asked that everything in the problem statement's workflow is connected, not only the material leg. The use case now continues through the brief's steps 5 to 8. The material leg stays the physical focus.

**Connection map.** `sim/connections.json` lists every connection (58 in the normal run, 59 from version 3; 11 in exception A, 6 in exception B), grouped by the 8 steps of the brief's example scenario. Every `msg` the server sends carries the connection id in a new field `conn` (for example `"conn": "C14"`). `sim/test_connections.py` runs each scenario headless and fails if any connection in `runs` is missing or out of order within its step. The web app shows the map as a checklist grouped by brief step, ticking live.

**New layers:** `LIMS` (L3: sample login, test plan, results, review) and `Lab` (L2: lab orchestrator). Lab instruments (HPLC-1) count as `Robots` (L1 equipment), shown in the UI as "Robots and equipment".

**New standards values:** `SiLA 2`, `OPC UA LADS`, `AnIML`, `SAP standard connection`.

**Scene additions:** an at-line QC lab next to Line 2 in the Grade D area (`QC-AL`: receipt bench and an HPLC-sized instrument), and a small locked sample box that the Sterimove carries on its top. Camera `lab`.

**Phases** after `await_1c`:
`await_1c` → `producing` (short) → `await_2a` → `sample_transport` → `await_2b` → `testing` → `await_3` → `returning` → `closed`.
The sample trip is P1. The Sterimove takes it from L2 to QC-AL before it returns to CH-D, which shows priority in action.

**Checkpoints** in `state.checkpoints`: `1a`, `1b`, `1c`, `2a`, `2b`, `3`.

**New commands:**
```jsonc
{ "cmd": "sign", "checkpoint": "2a", "user": "line-op-022" }    // release the sample
{ "cmd": "accept", "checkpoint": "2b", "user": "qc-coord-004" } // QC accepts the sample
{ "cmd": "approve", "checkpoint": "3", "user": "qc-rev-011" }   // reviewer approves the result
```
Auto mode also signs 2a, accepts 2b and approves 3 after 3 s each.

## Changes, version 3 (ERP defined in detail)

The ERP layer (`sim/layers/erp.py`) uses SAP S/4HANA as the example, with process order, production material request, inspection lots, batch status, stock per storage location, and material documents with movement types. Earlier rules stay; these are added.

**Connection map.** New connection **C02b** (ERP → WMS, `ProductionMaterialRequest`, `SAP standard connection`, step 1), right after C02. The normal run now has **59** connections. Summaries for C01, C03, C15, C33, C34, S20, S22, A1, A2, A7 and A11 now name the SAP document and movement type. C15, C33, A1 and A11 now use `SAP standard connection` as the standard, because EWM and ERP post to each other through the built-in integration. `connections.json` is the source of truth: take summaries from it.

**ERP state.** The ERP layer keeps these objects and changes them **only when the named connection fires**:

| Connection | Change in `state.erp` |
|---|---|
| reset | order `24-117` status `CRTD`; batches unrestricted; stock: both lots in `1000` unrestricted; inspection lot type 01 for each lot shown as `UD` (passed incoming); no material docs |
| C01 | order `REL`, reservation `0091872`; add inspection lot `030000004711` type `03` status `REL` |
| C02b | `pmr` = `{id: "24117", psa: "PSA-L2", status: "created"}` |
| C03 | `pmr.status` = `"Kit 2 of 3 called off"` |
| C15 | material doc `4900012871` mvt `313`; both lots `sloc: "transfer→1100"`, `type: "in transfer"` |
| C33 | material doc `4900012874` mvt `315`; both lots `sloc: "1100"`, `type: "unrestricted"`; `pmr.status` = `"Kit 2 of 3 staged"` |
| C34 | order `PCNF` |
| S20 | inspection lot `030000004711` status `RREC`, `result: "ASSAY 99.1 %"`, then `UD` |
| S22 | material doc `4900012877` mvt `261`; both lots `sloc: "24-117"`, `type: "consumed"` |
| A1 | batch `L2402-11` status `restricted` |
| A11 | material doc `4900012875` mvt `314` (both lots back to `1000`), then material doc `4900012876` mvt `344` (`L2402-11` `type: "blocked"`); `L2410-05` stays `1000` unrestricted |

If exception A is injected before 1a, A11 posts only the `344` (no `314`, because there was no `313`).
Exception B posts nothing in ERP.

**`state` gains `erp`:**

```jsonc
"erp": {
  "processOrder": { "id": "24-117", "type": "PI01", "status": "REL", "resource": "LINE-2", "reservation": "0091872" },
  "pmr": { "id": "24117", "psa": "PSA-L2", "status": "Kit 2 of 3 called off" },   // null before C02b
  "inspectionLots": [ { "id": "030000004711", "type": "03", "status": "REL", "result": null } ],
  "batches": [ { "material": "M-20817", "batch": "L2410-05", "status": "unrestricted" },
               { "material": "M-20817", "batch": "L2402-11", "status": "unrestricted" } ],
  "stock": [ { "material": "M-20817", "batch": "L2410-05", "qty": 0.058, "uom": "kg", "sloc": "1000", "type": "unrestricted" },
             { "material": "M-20817", "batch": "L2402-11", "qty": 0.059, "uom": "kg", "sloc": "1000", "type": "unrestricted" } ],
  "materialDocs": [ { "id": "4900012871", "mvt": "313", "text": "Stock removal 1000 → 1100 (in transfer)", "t": 52.3, "conn": "C15" } ]
}
```

The `msg` for each of these connections carries the same document numbers in its `payload`. For example, C15 has `{"materialDoc": "4900012871", "mvt": "313", "items": [...]}`.

## Changes, simulation side (server as built, backward compatible)

These notes record what the server does where the text above leaves room. Nothing above is removed or renamed.

- **`hello.version` is `3`.** `hello.cameras` is `["focus","overview","kardex","moma","airlock","sterimove","line","lab"]`. `focus` (follow task) is the default `state.camera`. `hello.robots` adds `{"id":"HPLC-1","model":"HPLC system (at-line QC lab)","vendor":"Lab instrument"}`.
- **`state.robots`** has four entries:
  - `YUMI-MOMA-1` with kind `MOMA`, and `STERIMOVE-1` with kind `AMR`. Both carry x, y, yaw, battery, state, node and task.
  - `KARDEX-1` with kind `VLM`, and `HPLC-1` with kind `INSTRUMENT`. These two carry state and task only.
  - Robot states in use:
    - `CHARGING`, `IDLE`, `DRIVING`, `DOCKING`, `PICKING`, `UNLOADING`, `LOADING`, `WAITING` (mobile robots)
    - `STORED`, `PRESENTING`, `TRAY_PRESENTED`, `STORING` (Kardex)
    - `IDLE`, `RUNNING`, `COMPLETE` (HPLC)
- **`state.checkpoints`** uses `pending` → `ready` (awaited) → `signed` → `done`. `1b` becomes `ready` when the airlock cycle starts and `done` after the transfer.
- **`state.lots[].status`** is `RELEASED` or `HOLD`. It is derived from the ERP batch status (`restricted` → `HOLD`).
- **`state.orders`** adds `TO-004183`, `"Line 2 → QC-AL (sample)"`, carrier `STERIMOVE-1`, priority `P1`. Order status values are `PLANNED`, `RELEASED`, `IN_TRANSIT`, `DELIVERED`, `DIVERTED` and `CLOSED`.
- **`state.outcome`** can also be `"rejected"`. That happens after `{"cmd":"reject","checkpoint":"1c"}`: C30 carries the rejection, the robots return, and CART-D-03 stays at L2. C31 to C34 and S01 to S22 do not fire. ERP keeps the 313 posting, with stock in transfer.
- **`custody.checkpoint`** labels:
  - `1a` (C14), `1b` (C22), `1c` (C28 arriving and C31 accepting), `2a` (S05), `2b` (S09 arriving and S12 accepting), `3` (S21)
  - in exception A: `hold` (A3) and `Q1` (A10)
- **Exception A** while `picking`: A1 to A3 fire at once. The MoMa then finishes the pick in hand before A4 diverts it, so a part is never dropped. If A comes before 1a, A11 posts only `344`. If it comes after 1a, A11 posts `314` then `344`.
- **Exception B** injected during `airlock_load` raises the fault when the cycle starts. `resolve B` is accepted only in phase `airlock_fault`. The cycle restarts from `SPRAY` and the normal flow resumes. `state.airlock.step` is `FAULT` while it waits.
- **Commands** that do not fit the phase reply with `{"type":"error","message":...}` to the sender only. Successful commands are followed at once by a `state`.
  - `start` works only from `idle`. After `closed`, send `reset` first.
  - `sign` is used for `1a`, `2a` and `Q1`, `accept` for `1c` and `2b`, and `approve` for `3`.
- **`seq`** increases across resets, so it is never reused within a server session.
- **Frames**: JPEG 1920 x 1080, up to 20 fps (measured 17 to 19 fps at speed 4 on this laptop). The `moma` and `sterimove` cameras are smoothed chase views. `focus` zooms in on the current task (Kardex tray, YuMi gripper, airlock, robot on the move, Line 2, sample box, HPLC) and pulls back while the work moves across the site; its easing runs in wall time, so it keeps its pace at speed 2 and 4.

## Changes, version 4 (history store)

Every run is recorded live in SQLite. This happens in `sim/store.py`; the default database is `sim/data/site.db`. Start the server with `--db PATH` to use another file, or with `--no-db` to turn recording off. The store only observes, so the scenario and the messages are unchanged.

**`state` gains `history`:** `{"recording": true, "runId": 7, "db": "data/site.db"}`. A run starts at `start` and is closed when the phase reaches `closed`, with the outcome. A `reset` before then closes the run as `aborted`. If the server stops without closing a run (killed, crashed, machine off), the next server to start on the same database closes it with outcome `interrupted`, the sim time and message count it recorded, and a note; `run_owner` tells it which process records each run, so a run another live server is still recording is left open.

**New client → server commands.** Each one gets one reply, sent only to the client that asked:

| Command | Reply |
|---|---|
| `{"cmd":"history","limit":50}` | `{"type":"history","runs":[{id, started_at, mode, outcome, sim_s, injected, message_count, erp_movements, custody_events}]}` (newest first) |
| `{"cmd":"history_run","id":7}` | `{"type":"history_run","run":{…},"messages":[…],"custody":[…],"actions":[…],"phases":[…],"checkpoints":[…],"exceptions":[…],"transportOrders":[…],"warehouseTasks":[…],"equipment":[…],"telemetry":[…],"erp":{"materialDocs":[…],"stock":[…],"status":[…]},"warehouse":{"opening":[…],"closing":[…],"movements":[…],"tasks":[…],"checks":[…],"units":[…],"unitEvents":[…],"seals":[…],"transport":[…],"ledger":{…}},"travel":[…],"arms":[…],"sensors":[…],"grasps":[…],"people":[…],"mes":[…]}` |
| `{"cmd":"lot_trace","batch":"L2402-11"}` | `{"type":"lot_trace","batch":…,"warehouseTasks":[…],"stock":[…],"status":[…],"custody":[…],"movements":[…],"checks":[…]}` (across all runs; `movements` and `checks` from the warehouse ledger and rule gates) |

**Tables:**
- `runs`
- `messages` (with the full payload)
- `custody_events` (EPCIS, with who signed and the seal)
- `actions` (who did what: start, sign, accept, approve, reject, inject, resolve, auto, speed; auto-signs are flagged)
- `phases`
- `checkpoints`
- `exceptions`
- `transport_orders` (status history)
- `warehouse_tasks`
- `equipment_events` (YuMi MoMa, LD-90, Sterimove, Kardex, HPLC, the airlock doors and the cycle step)
- `telemetry` (robot x, y, yaw, battery and state: every 0.2 s of sim time while the robot moves, every 5 s while it stands, and at once when its state, node or battery changes)
- `arm_telemetry` (the YuMi's arms: 7 joint angles in rad and the tool point in world metres, every 0.2 s while an arm moves, and when it stops)
- `sensor_readings` (device, sensor, value, unit; written when a reading moves by more than its deadband, at most ten a second, at least every 10 s while it drifts: YuMi grip force, jaw gap and wrist force per arm; the distance sensors `ld_rear_eye` and `hatch_eye`; power in W and energy in Wh of each robot; Kardex lift and tray; airlock door positions, wiper carriage and pusher; roller speed of each conveyor)
- `grasp_checks` (every YuMi grasp: item, handling unit, lot, where, attempt, pass or fail, grip force, jaw gap, weight measured on the wrist force sensor and the weight expected)
- `people_telemetry` (each person in the scene: x, y, yaw, walking, carrying)
- `run_owner` (the process id and host that record each run)
- `mes_record` (the electronic batch record as it changes: `Procedure`, `Phase` with values, performer and verifier, `Clock`, `Deviation`, `GateCheck`, `Filler`, `FillCheck`, `Review`; `data` is the full object as JSON)
- `erp_material_docs`
- `erp_stock` (a stock ledger: one row for every change of storage location or stock type)
- `erp_status` (order, PMR, inspection lots and batches)

**Views:** `v_runs`, `v_stock_now`, `v_custody_chain`, `v_robot_travel` (distance driven, battery at start and end, energy drawn, per robot and run), `v_mes_now` (the last state of every batch-record object per run).

Schema version 4 added the motion, sensor, grasp, people and batch-record tables. It only adds tables, so a database is upgraded in place and an older server still writing to it keeps working. `test_motion_store.py` checks the new tables.

`history.py` reads the database from the command line. `test_store.py` checks that it is complete.

## Changes, version 5 (the warehouse in depth)

The warehouse grows west to x = -11 m (`sim/warehouse.py`). The east part is unchanged (Kardex, pallet racks, quarantine Q1), so every existing pose, route and message stays the same. The hall adds shelving WH-L1, WH-C1 and WH-C2, the corrosives cabinet WH-COR (bins WH-COR-A for acids and WH-COR-B for bases; it replaced shelf WH-R2), spare-part bins MRO-A to MRO-E, the cold room WH-COLD (2–8 °C), the flammables cabinet WH-FLAM, the sampling and dispensing booth WH-SAMP, the pallet bay WH-P1 with an LD-90 pick face, and a goods-receipt dock. The east racks hold WH-PAL-03, WH-PAL-04 and WH-P2, and the quarantine cage holds WH-Q.

**Real stock.** Every lot in `site_data.json` outside the Kardex is drawn at its location, sized from its pack and quantity. Each lot has a status label (green released, yellow quarantine, red blocked), and the simulation recolours it live: in exception A, the rest of L2402-11 in the Kardex is blocked too.

**A third robot.** The Omron LD-90 (`LD90-1`, vendor `Omron`, kind `AMR`) shares the fleet manager with the MoMa and the Sterimove. When EWM creates the kit tasks (C04), it also creates replenishment WT-7790. The LD-90 then carries tote TOTE-0412 (50 KC-40 of lot KC40-2609) from the WH-P1 pick face to the WH-SAMP hatch, for kit 3 of 3, and returns to its charger. Its route uses the west aisle only and shares no node with the MoMa. The task sends five new connections, step `W`: W1 WMS → Fleet transport order, W2 Fleet → LD-90 VDA 5050 order, W3 and W4 LD-90 states (loaded, delivered), and W5 Fleet → WMS confirmation. It is a bin-to-bin move inside storage location 1000, so there is no ERP posting: ERP keeps KC40-2609 at 350 pc in SLoc 1000, and the bin and handling unit are EWM's. So that the lot's trail still has no gap, EWM then publishes W6, WMS → Backbone: an EPCIS 2.0 `stocking` ObjectEvent for TOTE-0412 with 50 pc of KC40-2609, `sourceList` WH-P1 and `destinationList` WH-SAMP, read point WH-SAMP. It goes into the custody record with checkpoint `WH`: a warehouse-internal move, not a hand-over, so nobody signs. W1 to W6 are in `runs.normal`, which now has 65 ids.

**History store.** `warehouse_tasks` now records task records from any EWM message that carries them: C04 (kit picks) and W1 (WT-7790, `conn` W1). With `transport_orders` (WT-7790 RELEASED → IN_TRANSIT → DELIVERED → CLOSED), `equipment_events` and `telemetry` for LD90-1, and the `WH` custody event, the LD-90 move is in the record of every run, aborted runs included. `lot_trace("KC40-2609")` returns it.

**Locations:** `CH-L` LD-90 charger (-2.1, -2.3), `WH-P1` pick face (-2.1, 2.95), `WH-SAMP` booth hatch (-5.2, 2.45).

**`hello`:** `cameras` is `["focus","overview","warehouse","inventory","kardex","moma","ld90","airlock","sterimove","line","lab"]`. `warehouse` is a wide view of the whole warehouse with a compact tag on every location. `inventory` looks at the storage hall, with a tag per location showing its lots, quantities and status. `ld90` follows the LD-90, looking west down its aisle from the east (a fixed azimuth, so the shelving never blocks it). `robots` adds `{"id":"LD90-1","model":"Omron LD-90 with roller top (warehouse AMR)","vendor":"Omron"}`.

**`state`:** `robots` has a third mobile robot, `LD90-1`, with x, y, yaw, battery, state, node and task. `orders` gains `WT-7790`. A new field, `stock`, lists every lot at its location, live: `[{"location":"WH-P1","lot":"KC40-2609","material":"M-30210","qty":300,"uom":"pc","status":"released"}, {"location":"WH-SAMP","lot":"KC40-2609",…,"qty":50,"hu":"TOTE-0412"}, …]`. `status` is `released`, `quarantine` or `blocked` (an ERP batch on QA hold). While the LD-90 carries the tote, its rows have location `LD90-1`.

**Follow task:** while the order is released, `focus` shows the whole warehouse, so the LD-90 setting off and the Kardex are both in view.

## Changes, physics (sensors, friction grasp, powered rollers; backward compatible)

Nothing is renamed or removed; the fields below are new.

**Friction grasp.** The YuMi's grasp welds are gone. The SmartGripper squeezes at 15 N, and friction pads on the fingers hold the item. Each grasp is checked on the finger touch sensors and the jaw gap, and retried once if it fails. Each handling unit is weighed on the wrist force sensor.

**C10 and C20** (YuMi VDA 5050 state at KDX and at AL-OUT) carry the check of each handling unit in VDA 5050 `information`:
`{"infoType":"PAYLOAD_CHECK","infoLevel":"INFO","infoReferences":[{"referenceKey":"loadId","referenceValue":"HU-24117-01"},{"referenceKey":"lot","referenceValue":"L2410-05"}],"infoDescription":"HU-24117-01 gross 0.131 kg measured on the wrist force sensor, 0.133 kg expected; grip 15.0 N; PASS"}`. The expected weight is EWM's `grossKg` from C04. A check passes when the grasp holds and the weight is within 10 %.

**`state.robots[]`:** every mobile robot adds `powerW` (electrical draw now: measured actuator power through the drive-train efficiency, plus the electronics load) and `energyWh` (drawn since the run started). `battery` now follows that energy against the pack size, so it changes by about 1 % in a run, not 10 %. `YUMI-MOMA-1` adds `gripper`: `{"forceN": 15.0, "gapMm": 45.4, "lastCheck": {"t": 30.16, "item": "item_a", "where": "KDX", "attempt": 1, "ok": true, "gripN": 15.0, "gapMm": 45.4, "kg": 0.131, "expectKg": 0.133}}`.

**LD-90 tote:** W3 fires once the rollers have pulled TOTE-0412 against the LD-90's end stop. W4 fires once the hatch rollers have centred it in the WH-SAMP hatch. Both transfers are physical and stopped by distance sensors, and take about 3 s each.

## Changes: MES and the batch record
- **`state.mes`** carries the batch record: every phase of the control recipe (MR-OCT200-500 v3.0, `site_data.json` `masterRecipe`) with its status, values, limit checks and signers; the clocks OST, BULK and SAMPLE; exceptions and notes; the equipment gate; the PackML filler; the fill-weight checks; and the review-by-exception rules RB1 to RB7.
- **Phases** after 1c: `compounding` → `producing` (sample due) → `filling` (only while the filler still runs) → `closing` → `await_br` → `closed`.
- **New checkpoint `BR`**: `{ "cmd": "approve", "checkpoint": "BR", "user": "prod-sup-031" }` signs the batch record review by exception. Auto mode signs it too.
- **New connections M01 to M09**: OPC UA job orders and responses to VSL-L2, FIT-L2 and FILLER-L2 (OPC 10031-4, PackML), bioburden to LIMS, the BR request and signature, and ProductionPerformance to ERP.
- **Exceptions in the record**: A holds the record with a deviation linked to A7; B records the repeated cycle on 1b, linked to B6; a 1c rejection holds the record with a deviation on 1c.

## Changes: signing rights and the Admin page (backward compatible)

- **Who may sign what.** `site_data.json` `access` holds roles, users, the checkpoint each role may sign (`rights`, with the course it needs) and training with a valid-until date. The store copies them into `users`, `roles`, `role_checkpoints`, `courses` and `training` (schema version 3), and the scenario checks every `sign`, `accept`, `approve` and `reject` against them on the site date. The default signers are all allowed, so existing clients work as before. Auto-sign uses the default signer, or another allowed user if the default is not allowed.
- **A refused signature** leaves the checkpoint waiting and answers `{"type":"error","message":"Refused, line-op-022 (Line operator) may not sign 1a, the Warehouse operator signs it","refused":{"checkpoint":"1a","user":"line-op-022","cmd":"sign"}}`. The reasons: unknown user, deactivated user, role without the right (the super admin has none), course not trained, training expired. The store records it in `actions` with `cmd` `refused` and the reason in `detail`.
- **ERP master data** in the store: `md_materials`, `md_lots` (retest, expiry), `md_bom`, `md_kits`, `md_kit_lines`, refreshed from `site_data.json` on every start. `v_erp_stock_md` and `v_erp_batch_md` join stock moves and batch status to the material and lot.
- **Admin queries** (answered only to the client that asked; an error carries `"reply"` with the query's name):

| Client sends | Server answers |
|---|---|
| `{"cmd":"admin"}` | `{"type":"admin","asOf":"2026-12-08","expiringDays":30,"checkpoints":[…],"roles":[…],"rights":[…],"adminRole":"SUPER-ADMIN","courses":[…],"users":[{"id","name","role","roleName","active","note","admin","onlySigner","checkpoints","canSign","training"}],"training":[{"user","course","validUntil","daysLeft","state"}],"runs":[{"id",…,"records","recording"}],"refused":[…],"log":[…],"db":{"path","bytes","schemaVersion","runTables"}}` |
| `{"cmd":"export_run","id":7}` | `{"type":"export_run","id":7,"run":{…},"schemaVersion":3,"exportedAt":…,"tables":{"messages":[…],"wh_movements":[…],…}}`: every row of every table with that `run_id`, as stored |
| `{"cmd":"delete_run","id":7,"confirm":7,"user":"admin-001"}` | `{"type":"delete_run","id":7,"deleted":{"messages":59,…},"rows":1287}`. Only the Super admin may delete, `confirm` must repeat the id, and the run that is recording is refused. The warehouse ledger is purged through `wh/db.py` `purge_run`, and the deletion is logged in `admin_log`. |
| `{"cmd":"access_change","action":"deactivate","user":"line-op-022","by":"admin-001"}`, also `"activate"`, and `"train"` with `"course":"SOP-QC-009"` | `{"type":"access_change","action":"deactivate","by":"admin-001","user":"line-op-022","active":false}`, or for `train` `{…,"course","completed","validUntil"}` (completed on the site date, valid for the course's months). Only the Super admin may change access, never to deactivate themselves. The change is written to `users` or `training`, logged in `admin_log`, checked from the next signature on, and replayed on top of the seed when the store opens again. Without a database it lasts until the server stops. |

## Changes: transport timing, release-by and ETA (backward compatible)

These fields are added; none is removed. The model is `sim/wh/eta.py`, the plan is in `site_data.json` `transportPlan`.

**`state.orders`** and **`state.warehouse.transport`**: every order gains the following fields.
- `nextOrder`: the order that carries the unit on (TO-004181 → TO-004182).
- `planP50Min` and `planP90Min`: real-world minutes of the leg, from the plan.
- `dispatchBy`: ISO release-by time, = `neededBy` − the p90 of this leg and of the legs after it − a 10-minute buffer.
- `eta` (ISO) and `etaT` (run seconds), `etaBasis` (`recorded`, `plan` or `no history`) and `etaN` (recorded runs behind the estimate). These are set at release, to the release time plus the p90 of the recorded transits of the leg.
- `finalEta`: the ETA at the end of the chain.
- `late`: set at delivery.
- `etaStatus`: `on track`, `overdue`, `on time` or `late`.
- `slackMin`: minutes between the arrival at the end of the chain and `neededBy`; positive means early.

`warehouse.measures` gains `etaOnTime` (% of timed deliveries by their ETA) and `etaTimed`.

**C16 and C25** (transport order, WMS → Fleet) also carry `dispatchBy`, `planP90Min` and, on C16, `nextOrder`.

**History store:** `wh_transport_events` gains the columns `next_order`, `plan_p50_min`, `plan_p90_min`, `dispatch_by`, `eta_t`, `eta`, `eta_basis`, `eta_n`, `late`, `final_eta_t` and `final_eta`. Existing databases get them on start, and older rows keep NULL. A new view, `v_wh_transit`, gives release to delivery per order and run, with the ETA the order was given; the live ETA learns from it. `history_run` → `warehouse` gains `transit`.

## Changes: storage compatibility and the QC lab store (backward compatible)

Nothing is removed from any message. The rules are in `sim/wh/rules.py`.

**Locations.** Shelf `WH-R2` is gone. Its lots are now in the corrosives cabinet (`WH-COR-A` for acids, `WH-COR-B` for bases) and in the QC lab store. The QC lab store is `QC-ST`, storage location 1200, under area `QC`. Its bins are the `QC-SH1` shelf, the `QC-FLAM` solvent cabinet, the `QC-COR` acid cabinet and the `QC-REF` reference-standard fridge, and `state.stock` rows can have these locations. The reference standard RS-M20817-05 moved from `WH-COLD` to `QC-REF`. Five QC working-stock lots are new: HV2-2604, SF45-2605, TIP1K-2607, DW96-2603 and ACN-2607.

**`state.warehouse.checks`** has two new rule names: `COMPATIBILITY` (at `task_create` and `putaway`) and `STOCK`. It also has one new gate, `issue`.

**`state.warehouse.movements`**: at S13 and S14, ASSAY-12 takes its consumables from the QC store. That is six `CONSUME` movements, each with:
- `from_loc` in QC-ST and `to_loc` null;
- `conn` S13 (user ANDREW-1) or S14 (user HPLC-1);
- a `reason` naming the step and the sample.

The history store records them like any other movement.

**Cameras.** The `inventory` and `warehouse` tags show `WH-COR` instead of `WH-R2`, with both compartments under one tag. The QC store is drawn along the south side of the lab.

## Changes: exception D, dispatch blocked at 1a (backward compatible)

Nothing is removed. `connections.json` gains step `D`, run `exceptionD` and connections D1 to D10. `test_connections.py` and `test_headless.py` run it.

**The rule.** The YuMi's grasp and weight check of each unit it picks (finger touch sensors, jaw gap, wrist force sensor against EWM's gross weight within ±10 %) is now a warehouse rule, `PAYLOAD` (`sim/wh/rules.py`). It runs at gate `pick` when the robot reports it (C10) and again at gate `dispatch` with every other dispatch rule. A unit with no weight check fails. When any dispatch rule fails, 1a is blocked.

**The flow.** C12 is not sent. Instead D1 (WMS → People, 1a blocked, with the failed checks), the failed units go to blocked status where they are, D2 (TO-004181 diverted to Q1) and D3 (VDA 5050 order KDX → Q1), D4 (flow board) and D5 (QMS deviation draft), D6 (MES delays kit 2; the batch record holds P2.2.2 with a deviation linked to D6). The MoMa tows the sealed cart to Q1. D7 asks for `sign Q1`, D8 is the signature, D9 the EPCIS `holding` event at Q1, D10 the goods movement. ERP posts mvt 344 for the failed unit's batch only (document 4900012878). The batch status stays unrestricted, since one container failed, not the lot. Units that passed get a return task to their bins. The process order stays REL.

**Commands.**
- `{ "cmd": "inject", "exception": "D" }` lowers HU-24117-02's mass by 30 g in the physics model (MuJoCo's derived constants are recomputed), so only the wrist sensor can tell. Allowed until the YuMi picks HU-24117-02.
- `sign 1a` while 1a is blocked returns `Refused, 1a is blocked by the dispatch gate (…)` with the failed checks, and the history store records it as a refused action.

**State.**
- `state.checkpoints["1a"]` can be `blocked`.
- `state.outcome` can be `blocked`.
- `state.injected` lists the exceptions thrown into the run (`A`, `B`, `D`).
- `state.dispatchBlock` is null, or `{units, lots, rules, failed: [{subject, rule, lot, detail}], results}` once 1a is blocked.
- `state.awaiting` for Q1 in exception D lists why the cart is there.
- `state.warehouse.checks` has rule `PAYLOAD` at gates `pick` and `dispatch`. When 1a is blocked, the dispatch rows carry `conn` D1 instead of C12.

**Web app.** The cockpit's curveball menu has "A container weighs wrong" (D). 1a turns red when blocked, and the closed card reads "Blocked at 1a" with the measured weight.

## Changes: QA disposition and QP certification (backward compatible)

Nothing is removed. The flow no longer ends at M09: QA disposes the batch and a Qualified Person certifies it (EU GMP Annex 16). `connections.json` gains M10 to M17 in step 8 and in run `normal`, the layer `QMS` (`layers/qms.py`) now sends and receives, and `access` gains two roles. `test_release.py` runs it.

**The flow.** After M09, phase `qa_review`. LIMS sends the bioburden result of S-24117-010 (M10). In the plant it comes 3 to 5 days after sampling; the simulation does not wait. It closes P3.5.4, the last open result, so RB7 passes. MES hands the reviewed record to QA as an ISA-88 Part 4 batch production record (M11): the rules RB1 to RB7, every exception with its deviation link, and the open results. QMS asks for the disposition (M12, phase `await_qa`), and the QA officer signs it (M13).

**The gate.** Release needs every review rule to pass and no deviation open on the order. QMS keeps the deviation drafts it receives (B6, D5) as open deviations, numbered from `DEV-2026-0412`. A batch-record deviation that never reached QMS counts as open too. If anything blocks, QA's signature records the disposition `on hold` with the reasons, and the QP is not asked. Otherwise the disposition is `released`. QMS then asks for the certification (M14, phase `await_qp`), and the QP certifies and enters the batch in the QP register `QPR-2026-0117` (M15).

**ERP.** The usage decision no longer comes from a timer 1.5 s after S20. S20 records results only (`RREC`, and `usageDecision` reads "by QA at batch disposition (M16)"). M16 (QMS → ERP) carries QA's usage decision `A` on inspection lot `030000004711`, by the QA officer, and the status of batch 24-117 of `OCT-200-6R`. M09 creates that batch `restricted`. M16 sets it `unrestricted` once it is certified, or keeps it `restricted` with the reasons while it is on hold. The process order stays `PCNF`, and final confirmation and goods receipt `101` stay outside the run. M17 publishes the batch status on the backbone as an EPCIS event: `inspecting` and `sellable_not_accessible` when released, `holding` and `unavailable` when on hold. It is also a `custody` event with checkpoint `QP` when released, or `QA` when on hold.

| Conn | From → to | Kind | Payload (main fields) |
|---|---|---|---|
| M10 | LIMS → MES | QualityTestResult | `QualityTestResult` S-24117-010, bioburden 2 CFU/100 mL (≤ 10), `ApprovedBy` |
| M11 | MES → QMS | BatchProductionRecord (ISA-88 Part 4) | `ReviewedBy`, `Produced`, `Yield`, `ReviewRules`, `Exceptions`, `OpenResults` |
| M12 | QMS → People | AwaitDisposition | `checkpoint` `QA`, `releasePossible`, `blockedBy` |
| M13 | People → QMS | Signature | `checkpoint` `QA`, `user`, `meaning`, `decision` (`released` or `on hold`), `reasons`, `rules`, `deviations`, simulated `signature` |
| M14 | QMS → People | AwaitCertification | `checkpoint` `QP`, the QA `disposition`, `register`; only after a release |
| M15 | People → QMS | Signature | `checkpoint` `QP`, `user`, `meaning` "Batch certified for release (EU GMP Annex 16)", `register`; only after a release |
| M16 | QMS → ERP | UsageDecision | `usageDecision` {inspectionLot, code `A`, by}, `MaterialLot` {ID 24-117, Status `Released` or `Restricted`, Disposition, DispositionBy, CertifiedBy, Reason}, `batch` {status} |
| M17 | QMS → Backbone | StatusEvent (EPCIS 2.0) | ObjectEvent for `urn:epc:class:lgtin:4012345.060200.24-117`, with `site:batchStatus`, `site:disposition`, `site:signedBy` |

Run B fires every normal connection except M14 and M15. Its repeated airlock cycle fails RB3 and leaves DEV-2026-0412 open, so the batch stays on hold.

**Commands.**
- `{ "cmd": "sign", "checkpoint": "QA", "user": "qa-off-007" }` signs the disposition. Whether it releases or holds follows from the gate, and the card shows which before anyone signs.
- `{ "cmd": "approve", "checkpoint": "QP", "user": "qp-001" }` certifies the batch.
- Both go through the access check like every other checkpoint. The super admin, the QC reviewer and the QA officer at QP are refused. Auto mode signs both.

**Access** (`site_data.json`, seeded into the store). Roles `QA-OFF` (QA officer) and `QP` (Qualified Person). Checkpoints `QA` (system QMS, `sign`) and `QP` (QMS, `approve`). Users `qa-off-007` (M. Dubois) and `qp-001` (E. Lindqvist). Courses `SOP-QA-070` and `SOP-QA-075`. The crew is now nine: one person per signing role, a flow controller and the super admin. Process steps I4 to I6 name the new connections.

**State.**
- `state.phase` can be `qa_review`, `await_qa` or `await_qp`.
- `state.awaiting` for `QA` lists the batch record, the review rules, the open deviations, both results, the yield and the disposition that will follow.
- `state.mes` gains `disposition` {status, by, t, meaning, signature, reasons, rules, deviations} and `certification` {status `certified`, by, t, meaning, signature, register}. Both are null until signed.
- `state.erp` gains `productBatch` {material, batch, qty, uom, status, reason, disposition, certifiedBy}. The type-03 inspection lot gains `usageDecision` and `decidedBy`.
- `state.qms` is new: {deviations: [{id, source, title, area, order, impact, status, t}], disposition, certification}.

**History store.** `mes_record` gains the objects `Disposition` (id `QA`) and `Certification` (id `QP`). `erp_status` gains `Batch` 24-117 (`restricted` at M09, `unrestricted` at M16 once certified) and `BatchDisposition` 24-117 (`released` or `on hold`, at M16). The inspection lot's `UD` row now carries conn M16. Signatures and refusals at QA and QP go to `actions`, like the others.
