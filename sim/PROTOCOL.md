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
- Physics everywhere: wheels, joints, totes and items are rigid bodies with mass and friction. Carts dock with an equality constraint that switches on at docking, like a latch. Picking uses the YuMi grippers (an adhesion actuator on the finger pads may help grasp robustness).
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
IDs: process order `24-117`; transport orders `TO-004181` (MoMa leg) and `TO-004182` (Sterimove leg); seal `T-77104`; lots `L2410-05` (material M-10458) and `L2402-11` (material M-20817), both RELEASED at the start.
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
  "lots": [ { "lot": "L2410-05", "material": "M-10458", "status": "RELEASED" }, { "lot": "L2402-11", "material": "M-20817", "status": "RELEASED" } ],
  "exceptions": [ { "id": "B", "title": "Airlock spray-cycle fault", "status": "open" } ] }

// every message between layers, in order
{ "type": "msg", "seq": 17, "t": 12.4, "from": "WMS", "to": "Fleet", "kind": "TransportOrder",
  "standard": "Transport order (JSON)", "topic": "site/warehouse/ewm/transport-order",
  "summary": "TO-004181: CART-W-07 KDX → AL-OUT, P2, needed by 14:00", "payload": { } }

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
{ "cmd": "inject", "exception": "A" }      // or "B"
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

The ERP layer now follows `sim/ERP.md`: SAP S/4HANA as the example, with process order, production material request, inspection lots, batch status, stock per storage location, and material documents with movement types. Earlier rules stay; these are added.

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
  "batches": [ { "material": "M-10458", "batch": "L2410-05", "status": "unrestricted" },
               { "material": "M-20817", "batch": "L2402-11", "status": "unrestricted" } ],
  "stock": [ { "material": "M-10458", "batch": "L2410-05", "qty": 0.1,  "uom": "kg", "sloc": "1000", "type": "unrestricted" },
             { "material": "M-20817", "batch": "L2402-11", "qty": 0.15, "uom": "kg", "sloc": "1000", "type": "unrestricted" } ],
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

**`state` gains `history`:** `{"recording": true, "runId": 7, "db": "data/site.db"}`. A run starts at `start` and is closed when the phase reaches `closed`, with the outcome. A `reset` before then closes the run as `aborted`.

**New client → server commands.** Each one gets one reply, sent only to the client that asked:

| Command | Reply |
|---|---|
| `{"cmd":"history","limit":50}` | `{"type":"history","runs":[{id, started_at, mode, outcome, sim_s, injected, message_count, erp_movements, custody_events}]}` (newest first) |
| `{"cmd":"history_run","id":7}` | `{"type":"history_run","run":{…},"messages":[…],"custody":[…],"actions":[…],"phases":[…],"checkpoints":[…],"exceptions":[…],"transportOrders":[…],"warehouseTasks":[…],"equipment":[…],"telemetry":[…],"erp":{"materialDocs":[…],"stock":[…],"status":[…]}}` |
| `{"cmd":"lot_trace","batch":"L2402-11"}` | `{"type":"lot_trace","batch":…,"warehouseTasks":[…],"stock":[…],"status":[…],"custody":[…]}` (across all runs) |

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
- `telemetry` (robot x, y, yaw, battery and state, every second of sim time)
- `erp_material_docs`
- `erp_stock` (a stock ledger: one row for every change of storage location or stock type)
- `erp_status` (order, PMR, inspection lots and batches)

**Views:** `v_runs`, `v_stock_now`, `v_custody_chain`.

`history.py` reads the database from the command line. `test_store.py` checks that it is complete.

## Changes, version 5 (the warehouse in depth)

The warehouse grows west to x = -11 m (`sim/warehouse.py`). The east part is unchanged (Kardex, pallet racks, quarantine Q1), so every existing pose, route and message stays the same. The hall adds shelving WH-L1, WH-R2, WH-C1 and WH-C2, spare-part bins MRO-A to MRO-E, the cold room WH-COLD (2–8 °C), the flammables cabinet WH-FLAM, the sampling and dispensing booth WH-SAMP, the pallet bay WH-P1 with an LD-90 pick face, and a goods-receipt dock. The east racks hold WH-PAL-03, WH-PAL-04 and WH-P2, and the quarantine cage holds WH-Q.

**Real stock.** Every lot in `site_data.json` outside the Kardex is drawn at its location, sized from its pack and quantity. Each lot has a status label (green released, yellow quarantine, red blocked), and the simulation recolours it live: in exception A, the rest of L2402-11 in the Kardex is blocked too.

**A third robot.** The Omron LD-90 (`LD90-1`, vendor `Omron`, kind `AMR`) shares the fleet manager with the MoMa and the Sterimove. When EWM creates the kit tasks (C04), it also creates replenishment WT-7790. The LD-90 then carries tote TOTE-0412 (50 KC-40 of lot KC40-2609) from the WH-P1 pick face to the WH-SAMP hatch, for kit 3 of 3, and returns to its charger. Its route uses the west aisle only and shares no node with the MoMa. The task sends five new connections, step `W`: W1 WMS → Fleet transport order, W2 Fleet → LD-90 VDA 5050 order, W3 and W4 LD-90 states (loaded, delivered), and W5 Fleet → WMS confirmation. It is a bin-to-bin move inside storage location 1000, so there is no ERP posting: ERP keeps KC40-2609 at 350 pc in SLoc 1000, and the bin and handling unit are EWM's. So that the lot's trail still has no gap, EWM then publishes W6, WMS → Backbone: an EPCIS 2.0 `stocking` ObjectEvent for TOTE-0412 with 50 pc of KC40-2609, `sourceList` WH-P1 and `destinationList` WH-SAMP, read point WH-SAMP. It goes into the custody record with checkpoint `WH`: a warehouse-internal move, not a hand-over, so nobody signs. W1 to W6 are in `runs.normal`, which now has 65 ids.

**History store.** `warehouse_tasks` now records task records from any EWM message that carries them: C04 (kit picks) and W1 (WT-7790, `conn` W1). With `transport_orders` (WT-7790 RELEASED → IN_TRANSIT → DELIVERED → CLOSED), `equipment_events` and `telemetry` for LD90-1, and the `WH` custody event, the LD-90 move is in the record of every run, aborted runs included. `lot_trace("KC40-2609")` returns it.

**Locations:** `CH-L` LD-90 charger (-2.1, -2.3), `WH-P1` pick face (-2.1, 2.95), `WH-SAMP` booth hatch (-5.2, 2.45).

**`hello`:** `cameras` is `["focus","overview","warehouse","inventory","kardex","moma","ld90","airlock","sterimove","line","lab"]`. `warehouse` is a wide view of the whole warehouse with a compact tag on every location. `inventory` looks at the storage hall, with a tag per location showing its lots, quantities and status. `ld90` follows the LD-90, looking west down its aisle from the east (a fixed azimuth, so the shelving never blocks it). `robots` adds `{"id":"LD90-1","model":"Omron LD-90 with roller top (warehouse AMR)","vendor":"Omron"}`.

**`state`:** `robots` has a third mobile robot, `LD90-1`, with x, y, yaw, battery, state, node and task. `orders` gains `WT-7790`. A new field, `stock`, lists every lot at its location, live: `[{"location":"WH-P1","lot":"KC40-2609","material":"M-30210","qty":300,"uom":"pc","status":"released"}, {"location":"WH-SAMP","lot":"KC40-2609",…,"qty":50,"hu":"TOTE-0412"}, …]`. `status` is `released`, `quarantine` or `blocked` (an ERP batch on QA hold). While the LD-90 carries the tote, its rows have location `LD90-1`.

**Follow task:** while the order is released, `focus` shows the whole warehouse, so the LD-90 setting off and the Kardex are both in view.
