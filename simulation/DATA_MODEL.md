# Data model: warehouse, manufacturing and lab

This is our own vendor-neutral model. SAP is **not part of it**: it appears only in the reference table (section 7) as one example of a system that could hold each record.

It is the target design. The simulation holds only part of it.

Fields ending `_id` and marked FK point to the entity of that name, which may be drawn in another section.

## All systems together

Each entity has one home. Boxes are system roles, not products.

```mermaid
flowchart TB
  subgraph L4["Enterprise level"]
    direction LR
    ERP["<b>Enterprise planning</b><br/>MATERIAL, LOT, LOCATION<br/>PRODUCTION_ORDER"]
    QMS["<b>Quality management</b><br/>deviations"]
    IDM["<b>Identity and training</b><br/>PERSON, ROLE<br/>ROLE_ASSIGNMENT"]
    EAM["<b>Asset management</b><br/>EQUIPMENT"]
  end
  subgraph L3["Site operations"]
    direction LR
    WMS["<b>Warehouse: WMS</b><br/>PICK_TASK, STOCK, STOCK_MOVEMENT<br/>HANDLING_UNIT, UNIT_CONTENT, SEAL"]
    MES["<b>Manufacturing: MES</b><br/>MATERIAL_REQUEST<br/>REQUEST_LINE"]
    LIMS["<b>Quality lab: LIMS</b><br/>SAMPLE, TEST_PLAN, TEST_SPEC<br/>TEST_RESULT, QUALITY_DECISION"]
  end
  subgraph SH["Shared layer"]
    direction LR
    BUS(["<b>Event backbone</b><br/>TRANSPORT_ORDER contract"])
    ORC["<b>Site orchestrator</b><br/>EXCEPTION_CASE"]
    CUS[("<b>Custody record</b><br/>CUSTODY_EVENT<br/>SENSOR_READING")]
    APP["<b>Custody app</b><br/>SIGNATURE is saved in<br/>WMS, MES or LIMS"]
  end
  subgraph L2["Equipment control"]
    direction LR
    WCS["<b>Storage control</b>"]
    FLT["<b>Fleet manager</b><br/>MISSION, MISSION_STEP"]
    BMS["<b>Building control</b><br/>AIRLOCK_CYCLE"]
    LAB["<b>Lab orchestrator</b><br/>TEST_RUN"]
  end
  subgraph L1["Equipment"]
    direction LR
    VLM["Vertical lift module"]
    ROB["Mobile robots"]
    AIR["Airlock and doors"]
    INS["Lab instruments"]
  end

  ERP <-->|"order, lot status, confirmations (ISA-95)"| MES
  ERP <-->|"requirements, stock postings"| WMS
  ERP <-->|"inspection results"| LIMS
  MES -->|"material request (ISA-95)"| WMS
  MES <-->|"sample login, result (ISA-95)"| LIMS
  IDM -.->|"users and training"| APP
  EAM -.->|"qualification status"| ORC

  WMS <-->|"transport order, status"| BUS
  MES <-->|"transport order, status"| BUS
  LIMS <-->|"sample status"| BUS
  BUS <-->|"transport order, status"| FLT
  BUS -->|"custody events (EPCIS 2.0)"| CUS
  BUS <-->|"timers, holds, diversions"| ORC
  ORC -->|"deviation draft"| QMS
  APP -->|"release, accept, review"| WMS
  APP --> MES
  APP --> LIMS

  WMS <-->|"pick task"| WCS
  WCS <-->|"OPC UA"| VLM
  FLT <-->|"VDA 5050"| ROB
  FLT <-->|"door and airlock requests (OPC UA)"| BMS
  BMS <-->|"OPC UA"| AIR
  LIMS <-->|"run request (SiLA 2), results (AnIML)"| LAB
  LAB <-->|"OPC UA LADS"| INS
  BMS -->|"cycle record"| BUS
  FLT -->|"arrival"| BUS
```

## All entities together

Fields are in sections 1 to 6.

```mermaid
erDiagram
    MATERIAL ||--o{ LOT : "has"
    LOCATION |o--o{ LOCATION : "contains"
    LOCATION ||--o{ EQUIPMENT : "hosts"
    PERSON ||--o{ ROLE_ASSIGNMENT : "holds"
    ROLE ||--o{ ROLE_ASSIGNMENT : "granted by"
    PRODUCTION_ORDER ||--o{ MATERIAL_REQUEST : "calls off"
    MATERIAL_REQUEST ||--|{ REQUEST_LINE : "lists"
    REQUEST_LINE ||--o{ PICK_TASK : "fulfilled by"
    PRODUCTION_ORDER |o--o{ STOCK_MOVEMENT : "books"
    STOCK_MOVEMENT |o--o| STOCK_MOVEMENT : "reverses"
    TRANSPORT_ORDER ||--o{ MISSION : "executed as"
    MISSION ||--|{ MISSION_STEP : "consists of"
    HANDLING_UNIT ||--o{ TRANSPORT_ORDER : "moved by"
    HANDLING_UNIT ||--o{ UNIT_CONTENT : "holds"
    HANDLING_UNIT ||--o{ SEAL : "closed with"
    TRANSPORT_ORDER ||--o{ AIRLOCK_CYCLE : "passes through"
    CUSTODY_EVENT |o--o| SIGNATURE : "points to"
    CUSTODY_EVENT ||--o{ SENSOR_READING : "carries"
    CUSTODY_EVENT |o--o| CUSTODY_EVENT : "corrects"
    TEST_PLAN ||--|{ TEST_SPEC : "defines"
    TEST_PLAN ||--o{ SAMPLE : "applied to"
    SAMPLE ||--o{ TEST_RUN : "tested in"
    TEST_RUN ||--o{ TEST_RESULT : "produces"
    SAMPLE |o--o{ QUALITY_DECISION : "decided by"
    MATERIAL ||--o{ REQUEST_LINE : "requested as"
    LOT ||--o{ PICK_TASK : "picked in"
    LOT ||--o{ STOCK : "stocked as"
    LOT ||--o{ STOCK_MOVEMENT : "moved by"
    LOCATION ||--o{ STOCK : "stores"
    HANDLING_UNIT ||--o{ PICK_TASK : "filled by"
    MATERIAL_REQUEST |o--o{ TRANSPORT_ORDER : "moved by"
    LOCATION ||--o{ TRANSPORT_ORDER : "origin and destination"
    EQUIPMENT ||--o{ MISSION : "performs"
    LOCATION ||--o{ MISSION_STEP : "visited in"
    EQUIPMENT ||--o{ AIRLOCK_CYCLE : "runs"
    TRANSPORT_ORDER ||--o{ CUSTODY_EVENT : "evidenced by"
    HANDLING_UNIT ||--o{ CUSTODY_EVENT : "observed in"
    LOCATION ||--o{ CUSTODY_EVENT : "read at"
    PERSON ||--o{ SIGNATURE : "signs"
    PRODUCTION_ORDER ||--o{ SAMPLE : "sampled by"
    SAMPLE |o--o{ UNIT_CONTENT : "carried as"
    LOT |o--o{ UNIT_CONTENT : "carried as"
    MATERIAL ||--o{ TEST_PLAN : "tested by"
    EQUIPMENT ||--o{ TEST_RUN : "executes"
    SIGNATURE |o--o| TEST_RESULT : "approves"
    SIGNATURE |o--o| QUALITY_DECISION : "authorises"
    LOT |o--o{ QUALITY_DECISION : "decided by"
    TRANSPORT_ORDER |o--o{ EXCEPTION_CASE : "raises"
    SIGNATURE |o--o| EXCEPTION_CASE : "closes"
```

## 1. Master data

```mermaid
erDiagram
    MATERIAL ||--o{ LOT : "has"
    LOCATION |o--o{ LOCATION : "contains"
    LOCATION ||--o{ EQUIPMENT : "hosts"
    PERSON ||--o{ ROLE_ASSIGNMENT : "holds"
    ROLE ||--o{ ROLE_ASSIGNMENT : "granted by"
    MATERIAL {
        string material_id PK
        string gtin UK
        string description
        string base_uom
        string storage_condition
        boolean batch_managed
    }
    LOT {
        string lot_id PK
        string material_id FK
        string lot_number
        date expiry_date
        date retest_date
        string quality_status
    }
    LOCATION {
        string location_id PK
        string parent_location_id FK
        string sgln UK
        string isa95_level
        string cleanroom_grade
        string location_type
    }
    EQUIPMENT {
        string equipment_id PK
        string location_id FK
        string equipment_class
        string vendor
        string model
        string interface_standard
        string qualification_status
    }
    PERSON {
        string user_id PK
        string name
        string department
    }
    ROLE {
        string role_id PK
        string name
    }
    ROLE_ASSIGNMENT {
        string user_id FK
        string role_id FK
        date trained_until
    }
```

## 2. Demand and warehouse execution

```mermaid
erDiagram
    PRODUCTION_ORDER ||--o{ MATERIAL_REQUEST : "calls off"
    MATERIAL_REQUEST ||--|{ REQUEST_LINE : "lists"
    REQUEST_LINE ||--o{ PICK_TASK : "fulfilled by"
    PRODUCTION_ORDER |o--o{ STOCK_MOVEMENT : "books"
    STOCK_MOVEMENT |o--o| STOCK_MOVEMENT : "reverses"
    PRODUCTION_ORDER {
        string order_id PK
        string product_material_id FK
        string line_location_id FK
        string status
        datetime planned_start
    }
    MATERIAL_REQUEST {
        string request_id PK
        string order_id FK
        string destination_location_id FK
        int kit_number
        datetime needed_by
        string status
    }
    REQUEST_LINE {
        string request_id FK
        int line_no
        string material_id FK
        decimal quantity
        string uom
    }
    PICK_TASK {
        string task_id PK
        string request_id FK
        int line_no
        string lot_id FK
        string source_location_id FK
        string target_unit_id FK
        decimal quantity
        string status
    }
    STOCK {
        string lot_id FK
        string location_id FK
        string stock_status
        decimal quantity
        string uom
    }
    STOCK_MOVEMENT {
        string movement_id PK
        string lot_id FK
        string order_id FK
        string from_location_id FK
        string to_location_id FK
        string movement_reason
        decimal quantity
        string reverses_movement_id FK
        datetime posted_at
    }
```

## 3. Transport and fleet

```mermaid
erDiagram
    TRANSPORT_ORDER ||--o{ MISSION : "executed as"
    MISSION ||--|{ MISSION_STEP : "consists of"
    HANDLING_UNIT ||--o{ TRANSPORT_ORDER : "moved by"
    HANDLING_UNIT ||--o{ UNIT_CONTENT : "holds"
    HANDLING_UNIT ||--o{ SEAL : "closed with"
    TRANSPORT_ORDER ||--o{ AIRLOCK_CYCLE : "passes through"
    TRANSPORT_ORDER {
        string transport_id PK
        string request_id FK
        string unit_id FK
        string from_location_id FK
        string to_location_id FK
        string priority
        datetime needed_by
        string status
    }
    HANDLING_UNIT {
        string unit_id PK
        string grai UK
        string unit_type
        string current_location_id FK
        string clean_status
    }
    UNIT_CONTENT {
        string unit_id FK
        string lot_id FK
        string sample_id FK
        decimal quantity
        datetime loaded_at
        datetime unloaded_at
    }
    SEAL {
        string seal_no PK
        string unit_id FK
        datetime applied_at
        datetime broken_at
    }
    MISSION {
        string mission_id PK
        string transport_id FK
        string equipment_id FK
        int update_no
        string status
    }
    MISSION_STEP {
        string mission_id FK
        int sequence_no
        string location_id FK
        string action_type
        string status
    }
    AIRLOCK_CYCLE {
        string cycle_id PK
        string transport_id FK
        string equipment_id FK
        string recipe
        datetime started_at
        datetime ended_at
        string result
    }
```

## 4. Custody and signatures

```mermaid
erDiagram
    CUSTODY_EVENT |o--o| SIGNATURE : "points to"
    CUSTODY_EVENT ||--o{ SENSOR_READING : "carries"
    CUSTODY_EVENT |o--o| CUSTODY_EVENT : "corrects"
    CUSTODY_EVENT {
        uuid event_id PK
        string transport_id FK
        string unit_id FK
        string location_id FK
        string checkpoint
        string biz_step
        string disposition
        datetime event_time
        datetime record_time
        string source_system
        uuid signature_id FK
        uuid corrects_event_id FK
        string previous_hash
        string event_hash
    }
    SIGNATURE {
        uuid signature_id PK
        string user_id FK
        string meaning
        datetime signed_at
        string auth_method
        string record_hash
        string owning_system
    }
    SENSOR_READING {
        uuid event_id FK
        string sensor_type
        decimal min_value
        decimal max_value
        string uom
    }
```

## 5. Samples and quality

```mermaid
erDiagram
    TEST_PLAN ||--|{ TEST_SPEC : "defines"
    TEST_PLAN ||--o{ SAMPLE : "applied to"
    SAMPLE ||--o{ TEST_RUN : "tested in"
    TEST_RUN ||--o{ TEST_RESULT : "produces"
    SAMPLE |o--o{ QUALITY_DECISION : "decided by"
    SAMPLE {
        string sample_id PK
        string order_id FK
        string test_plan_id FK
        string sampled_at_location_id FK
        datetime sampled_at
        datetime test_due_by
        string status
    }
    TEST_PLAN {
        string test_plan_id PK
        string version
        string material_id FK
    }
    TEST_SPEC {
        string test_plan_id FK
        string characteristic
        decimal lower_limit
        decimal upper_limit
        string uom
        string method
    }
    TEST_RUN {
        string run_id PK
        string sample_id FK
        string equipment_id FK
        datetime started_at
        string raw_data_uri
    }
    TEST_RESULT {
        string result_id PK
        string run_id FK
        string characteristic
        decimal value
        string evaluation
        uuid review_signature_id FK
    }
    QUALITY_DECISION {
        string decision_id PK
        string lot_id FK
        string sample_id FK
        string decision
        string reason
        uuid signature_id FK
    }
```

## 6. Exceptions

```mermaid
erDiagram
    EXCEPTION_CASE {
        string case_id PK
        string transport_id FK
        string case_type
        string detected_by
        datetime opened_at
        datetime closed_at
        string resolution
        string deviation_ref
        uuid closing_signature_id FK
    }
```

## 7. Reference mapping

SAP names are examples for orientation, not verified against a system.

| Entity | System of record (role) | Standard | SAP reference |
|---|---|---|---|
| MATERIAL, LOT | Enterprise planning | ISA-95 material definition and lot; GS1 GTIN | Material master, batch master |
| LOCATION | Site master data | ISA-95 equipment hierarchy; GS1 SGLN | Plant, storage location, EWM bin |
| EQUIPMENT | Asset management | ISA-95 equipment | PM equipment, EWM resource |
| PERSON, ROLE, ROLE_ASSIGNMENT | Identity and training systems | ISA-95 personnel | User and role administration |
| PRODUCTION_ORDER | Planning, executed in MES | ISA-95 operations schedule | Process order |
| MATERIAL_REQUEST, REQUEST_LINE | MES | ISA-95 material requirement | EWM production material request |
| PICK_TASK | WMS | None | EWM warehouse task |
| STOCK, STOCK_MOVEMENT | WMS and enterprise planning | ISA-95 material actual | Stock, material document |
| HANDLING_UNIT, UNIT_CONTENT, SEAL | WMS | GS1 GRAI or SSCC | Handling unit |
| TRANSPORT_ORDER | The requesting system | No common standard (our gap) | EWM warehouse order is the nearest |
| MISSION, MISSION_STEP | Fleet manager | VDA 5050 | None assumed |
| AIRLOCK_CYCLE | Building control | OPC UA, no airlock model | None assumed |
| CUSTODY_EVENT, SENSOR_READING | Custody record | GS1 EPCIS 2.0 | None assumed |
| SIGNATURE | System that owns the step | 21 CFR Part 11, EU GMP Annex 11 | Digital signature |
| SAMPLE, TEST_PLAN, TEST_SPEC | LIMS | ISA-95 quality test specification | QM inspection lot and plan |
| TEST_RUN, TEST_RESULT | LIMS and lab orchestrator | SiLA 2, OPC UA LADS, AnIML | QM results recording |
| QUALITY_DECISION | QA, in LIMS or planning | ISA-95 quality test result | QM usage decision |
| EXCEPTION_CASE | Orchestrator; deviation in QMS | None | QM notification |

## 8. Gaps found (8 December 2026)

Connection tests pass (normal run, exception A twice, exception B). They check message order and ERP end state, not the points below.

### Rules and data integrity
| # | Gap | Where | Fix |
|---|---|---|---|
| 1 | LIMS sends the usage decision, and ERP sets `UD` by timer. No QA person decides. | `sim/layers/lims.py` (S20), `sim/layers/erp.py` | Add a QA decision step; LIMS sends results only |
| 2 | Sample departure event (2a) has no signer | `sim/layers/mes.py` `s05_departing` | Pass the user |
| 3 | Reviewer is hardcoded as `qc-rev-011`, whoever approves | `sim/layers/lims.py` S19, S21 | Pass the user |
| 4 | Signatures are flagged `part11: true` with no authentication | `sim/layers/people.py` | Label as simulated |
| 5 | Events do not point to a signature, although the web app says they do | `sim/layers/backbone.py` | Add `signature_id` |
| 6 | Custody record is in memory only | `sim/layers/backbone.py` | Say so; append-only store in the pilot |
| 7 | Rejection at 1c leaves stock in transfer with no deviation or return | `sim/scenario.py` | Add return posting and deviation |

### Standards
| # | Gap | Fix |
|---|---|---|
| 8 | GRAI for carts and the `bizTransaction` URN are not valid GS1 formats | 12 digits of prefix plus asset type; 13-digit GLN |
| 9 | Payloads are B2MML-style JSON, not schema-valid B2MML | Say "ISA-95 aligned" |
| 10 | The transport order is custom JSON | Present it as the missing standard |

### Against the SAP reference
| # | Point | Fix |
|---|---|---|
| 11 | `ERP.md` says in-transfer stock is in nobody's storage location. After `313`, SAP shows it as stock in transfer at the receiving storage location. | Correct the wording here and in `web/lib/erp.ts` |
| 12 | `313`/`315` driven by EWM staging is our design choice. Standard advanced production integration stages with warehouse tasks to the supply area. | Confirm with an EWM expert, or present as an option |
| 13 | Exception A uses both batch status restricted and `344` blocked stock | Confirm the site's convention |
| 14 | Carts are not EWM handling units | Map cart to handling unit |
