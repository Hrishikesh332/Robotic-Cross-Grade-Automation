# ERP for the use case: warehouse to cleanroom manufacturing and back

SAP S/4HANA is used as the example, with embedded or decentral SAP EWM and QM. The concept stays vendor-neutral: each SAP object below has an ISA-95 equivalent, and the B2MML message is given next to each SAP interface.
All numbers are examples.

## 1. What ERP does here, and what it does not

ERP (level 4) **plans, owns the master data, owns stock value and lot status, and keeps the official postings.** It talks to each area only through that area's level-3 system: **MES** for manufacturing, **EWM** for the warehouse, **LIMS (with QM)** for QC.
ERP does **not** control robots, doors or the airlock, track positions, or store custody signatures. It receives summarised postings at the moments custody changes.

## 2. Organisation

| Object | Value | Meaning |
|---|---|---|
| Plant | `DE01` | The site |
| Storage location | `1000` Warehouse (CNC), EWM-managed, warehouse number `W001` | Where the Kardex stock is |
| Storage location | `1100` Line 2 production supply (Grade D) | Line-side stock |
| Production supply area (EWM) | `PSA-L2` | Staging target in EWM, linked to SLoc 1100 |
| Resource (work centre) | `LINE-2` | The filling line |
| Stock types used | unrestricted, quality inspection, blocked, stock in transfer | |

## 3. Master data the run depends on

| Object | Example | Key settings |
|---|---|---|
| Material master | `M-10458` (polysorbate 80, kg), `M-20817` (API, kg) | Batch management on; shelf-life and retest dates; QM inspection setup for types 01 and 03; EWM warehouse product with Kardex storage type |
| Batch master | `L2410-05` (expiry 2027-10), `L2402-11` (retest 2026-12-20) | Batch status management on: unrestricted or restricted; classification for potency |
| Master recipe (PP-PI) | Recipe for the product on `LINE-2` | Phases: staging 1–3, dispensing, filling, **in-process sampling** with control recipe destination MES |
| Bill of materials | 0.10 kg M-10458, 0.15 kg M-20817 for kit 2 of 3, each dispensed into a KC-40 container | Staging indicator: pick parts, staged by EWM to `PSA-L2` |
| Production version | Recipe + BOM, valid for `LINE-2` | |
| Inspection plan (QM) | In-process test plan `IPC-07`, characteristic `ASSAY` (98.0–102.0 %) | Inspection type 03 lot created at order release; results from LIMS |

Before the run, both lots have passed incoming inspection: goods receipt `101` into quality inspection stock (inspection lot type `01`), then QA's usage decision posted `321` to unrestricted.

## 4. Document flow in the run

| # | When | ERP document | Status or posting | Connection |
|---|---|---|---|---|
| 1 | Planning | Planned order `43127` (from MRP) | converted to process order | — |
| 2 | Release | **Process order `24-117`** (order type PI01) | `CRTD` → `REL`; reservation `0091872` created for the components | C01 |
| 3 | Release | **Inspection lot `030000004711`** (type 03, in-process) | `REL` | C01 |
| 4 | Release | **Production material request (PMR) `24117`** in EWM, from the order components | created for `PSA-L2` | C02b |
| 5 | MES schedules | Order acknowledged by MES | MES status *scheduled* | C02 |
| 6 | Staging call-off | MES calls off kit 2 of 3 against the PMR | EWM creates warehouse tasks from Kardex to `PSA-L2` | C03, C04 |
| 7 | **1a release** | **Material document `4900012871`**, movement **`313`** (stock removal, two-step transfer 1000 → 1100) | stock **in transfer**: in nobody's storage location while it travels | C15 |
| 8 | **1c accept** | **Material document `4900012874`**, movement **`315`** (placement in SLoc 1100) | unrestricted in `1100` | C33 |
| 9 | 1c accept | Process order **phase confirmation**: staging 2 of 3 done | order `REL` → `PCNF` (partially confirmed) | C34 |
| 10 | Results | Inspection lot `030000004711`: results recorded from LIMS (ASSAY 99.1 %) | `RREC`; usage decision by QA, `UD` | S20 |
| 11 | Step done | Process order **phase confirmation** for dispensing and in-process control, with **goods issue `261`** of the staged materials, material document `4900012877` | `PCNF`; consumption posted | S22 |
| 12 | Later, outside the run | Final confirmation, goods receipt `101` of the batch (inspection lot type 04), `DLV`, `TECO` | | — |

Why two-step transfer (`313`/`315`): ERP then shows the material as **in transfer** for exactly the time custody is with the carrier, between the 1a and 1c signatures. Stock figures and custody events say the same thing.

## 5. Stock in ERP, step by step

| Moment | M-10458 / L2410-05 (0.10 kg) | M-20817 / L2402-11 (0.15 kg) |
|---|---|---|
| Start | SLoc 1000, unrestricted | SLoc 1000, unrestricted |
| After 1a (`313`) | In transfer to 1100 | In transfer to 1100 |
| After 1c (`315`) | SLoc 1100, unrestricted | SLoc 1100, unrestricted |
| After consumption (`261`) | Consumed on order 24-117 | Consumed on order 24-117 |

## 6. Exceptions in ERP

**A. Lot on QA hold in transit**
1. QA sets batch `L2402-11` to **restricted** (batch status) and records the reason. ERP sends the batch status to EWM and MES (A1, A2), and the change is published as a status event (A3).
2. EWM blocks the stock, and the orchestrator diverts the cart to Q1.
3. MES reports kit 2 of 3 delayed (A7). The order stays `REL`, and the needed-by time moves.
4. At Q1, after the warehouse operator's signature (A9), EWM posts **`314`** (material document `4900012875`, reversal of the `313`, back to SLoc 1000) for both lots. It then posts **`344`** (material document `4900012876`, unrestricted → blocked) for `L2402-11`, and puts `L2410-05` back into the Kardex as unrestricted (A11).
5. QA links the hold to a QMS record. ERP takes no other action until QA decides: release the batch again (`343` and unrestricted status), or scrap and return it.
If the hold arrives before 1a, there is no `313` to reverse. EWM posts `344` directly.

**B. Airlock fault**: no ERP posting. The stock stays in transfer, which is correct, because the material is in the airlock. Only QMS gets a deviation draft (B6). ERP sees the delay only if MES reports one.

## 7. Interfaces between ERP and the level-3 systems

| Connection | From → to | Content | SAP standard connection (example) | ISA-95 / B2MML |
|---|---|---|---|---|
| C01 | ERP → MES | Process order with recipe phases, components, inspection lot | Process order download, IDoc `LOIPRO` or OData API | ProductionSchedule / OperationsSchedule |
| C02 | MES → ERP | Order received and scheduled | Status confirmation | ProductionSchedule response |
| C02b | ERP → EWM | Production material request from order components | Advanced production integration (built in) | MaterialRequirement |
| C15 | EWM → ERP | Goods movement `313` at 1a | EWM goods movement posting (built in), or `MBGMCR` | MaterialActual |
| C33 | EWM → ERP | Goods movement `315` at 1c | Same | MaterialActual |
| C34 | MES → ERP | Phase confirmation, staging 2 of 3 | Process order confirmation API | ProductionPerformance / OperationsPerformance |
| S20 | LIMS → ERP | Inspection results on lot 030000004711 | QM-IDI interface for subsystems | QualityTestResult (test result) |
| S22 | MES → ERP | Phase confirmation with goods issue `261` | Confirmation API with goods movements | ProductionPerformance with MaterialActual |
| A1, A2 | ERP → EWM, MES | Batch status restricted | Batch replication, IDoc `BATMAS` | MaterialLot status |
| A7 | MES → ERP | Kit delayed, new needed-by | Order status or confirmation API | ProductionPerformance |
| A11 | EWM → ERP | `314`, then `344` | EWM goods movement posting | MaterialActual |

Master data (materials, batches, recipes) reaches MES and EWM by the usual replication (`MATMAS`, `BATMAS`, recipe download) before the run.

## 8. Who works in ERP in this use case

| Role | Does in ERP | When |
|---|---|---|
| Production planner | Converts the planned order and releases process order 24-117 | Before the run |
| QA | Usage decisions; batch status (hold, release); in-process lot usage decision | Incoming lots; exception A; after S20 |
| MES service user | Confirmations, goods issue 261 | C34, S22 |
| EWM | Goods movements 313, 315, 314, 344 | C15, C33, A11 |
| LIMS service user | Inspection results | S20 |
| Warehouse and line operators | Nothing in ERP. They sign in the custody app, which writes to EWM and MES. | |

## 9. In the simulation

The `ERP` layer keeps these documents and stocks, and changes them only on the connections above. `state.erp` (protocol version 3) carries them for the live page:

```jsonc
"erp": {
  "processOrder": { "id": "24-117", "type": "PI01", "status": "PCNF", "resource": "LINE-2", "reservation": "0091872" },
  "pmr": { "id": "24117", "psa": "PSA-L2", "status": "Kit 2 of 3 staged" },
  "inspectionLots": [ { "id": "030000004711", "type": "03", "status": "RREC", "result": "ASSAY 99.1 %" } ],
  "batches": [ { "material": "M-10458", "batch": "L2410-05", "status": "unrestricted" },
               { "material": "M-20817", "batch": "L2402-11", "status": "unrestricted" } ],
  "stock": [ { "material": "M-10458", "batch": "L2410-05", "qty": 0.1, "uom": "kg", "sloc": "transfer→1100", "type": "in transfer" } ],
  "materialDocs": [ { "id": "4900012871", "mvt": "313", "text": "Stock removal 1000 → 1100", "t": 52.3, "conn": "C15" } ]
}
```
