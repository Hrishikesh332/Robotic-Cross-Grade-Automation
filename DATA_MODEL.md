# Data model: warehouse, manufacturing and lab

This is our own vendor-neutral model. SAP is **not part of it**: it appears only in the reference table (section 10) as one example of a system that could hold each record.

It is the target design. The simulation holds only part of it.

Fields ending `_id` and marked FK point to the entity of that name, which may be drawn in another section.

## All systems together

Each entity has one home. Boxes are system roles, not products.

```mermaid
flowchart TB
  subgraph L4["Enterprise level"]
    direction LR
    ERP["<b>Enterprise planning</b><br/>MATERIAL, LOT, LOCATION<br/>STORAGE_CONDITION, STOCK_POLICY<br/>PRODUCTION_ORDER"]
    QMS["<b>Quality management</b><br/>deviations<br/>REGULATORY_SOURCE"]
    IDM["<b>Identity and training</b><br/>PERSON, ROLE<br/>ROLE_ASSIGNMENT"]
    EAM["<b>Asset management</b><br/>EQUIPMENT, EQUIPMENT_LIMIT<br/>MAINTENANCE_PLAN<br/>MAINTENANCE_ORDER"]
  end
  subgraph L3["Site operations"]
    direction LR
    WMS["<b>Warehouse: WMS</b><br/>PICK_TASK, STOCK, STOCK_MOVEMENT<br/>HANDLING_UNIT, UNIT_CONTENT, SEAL"]
    MES["<b>Manufacturing: MES</b><br/>MATERIAL_REQUEST, REQUEST_LINE<br/>PROCESS_STEP, STEP_PARAMETER<br/>equipment gate"]
    LIMS["<b>Quality lab: LIMS</b><br/>SAMPLE, TEST_PLAN, TEST_SPEC<br/>TEST_RESULT, QUALITY_DECISION"]
  end
  subgraph SH["Shared layer"]
    direction LR
    BUS(["<b>Event backbone</b><br/>TRANSPORT_ORDER contract<br/>CONNECTION"])
    ORC["<b>Site orchestrator</b><br/>EXCEPTION_CASE, EQUIPMENT_STATUS<br/>EQUIPMENT_FAULT copy"]
    CUS[("<b>Custody record</b><br/>CUSTODY_EVENT<br/>SENSOR_READING")]
    APP["<b>Custody app</b><br/>SIGNATURE and AUDIT_ENTRY<br/>are saved in WMS, MES or LIMS"]
  end
  subgraph L2["Equipment control"]
    direction LR
    WCS["<b>Storage control</b>"]
    FLT["<b>Fleet manager</b><br/>MISSION, MISSION_STEP<br/>MISSION_ACTION, ROBOT_STATE"]
    BMS["<b>Building control</b><br/>ENVIRONMENT_ZONE<br/>RECIPE, RECIPE_STEP<br/>AIRLOCK_CYCLE, CYCLE_READING"]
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
  EAM -.->|"qualification and maintenance gate"| ORC
  EAM -->|"spare parts request"| WMS

  WMS <-->|"transport order, status"| BUS
  MES <-->|"transport order, status"| BUS
  LIMS <-->|"sample status"| BUS
  BUS <-->|"transport order, status"| FLT
  BUS -->|"custody events (EPCIS 2.0)"| CUS
  BUS <-->|"timers, holds, diversions"| ORC
  ORC -->|"deviation draft"| QMS
  ORC -->|"fault opens maintenance order"| EAM
  APP -->|"release, accept, review"| WMS
  APP --> MES
  APP --> LIMS

  WMS <-->|"pick task"| WCS
  WCS <-->|"OPC UA"| VLM
  FLT -->|"order, instant actions (VDA 5050)"| ROB
  ROB -->|"state, errors (VDA 5050)"| FLT
  FLT <-->|"door and airlock requests (OPC UA)"| BMS
  BMS <-->|"OPC UA"| AIR
  LIMS <-->|"run request (SiLA 2), results (AnIML)"| LAB
  LAB <-->|"OPC UA LADS"| INS
  BMS -->|"cycle record, faults"| BUS
  FLT -->|"arrival, robot status"| BUS
```

## All entities together

Every entity, field and foreign key in one diagram. `PK, FK` marks a composite key. Sections 1 to 9 show the same entities one domain at a time.

The diagram asks for the ELK layout. A renderer without ELK falls back to the default layout, which is harder to read.

```mermaid
---
config:
  layout: elk
---
erDiagram
    %% ---------- Master data ----------
    MATERIAL ||--o{ LOT : "has"
    LOCATION |o--o{ LOCATION : "contains"
    LOCATION ||--o{ EQUIPMENT : "hosts"
    PERSON ||--o{ ROLE_ASSIGNMENT : "holds"
    ROLE ||--o{ ROLE_ASSIGNMENT : "granted by"
    MATERIAL ||--|| STOCK_POLICY : "replenished by"
    EQUIPMENT |o--o{ MATERIAL : "spare part for"

    %% ---------- Site, zones and process ----------
    ENVIRONMENT_ZONE ||--o{ LOCATION : "conditions of"
    ENVIRONMENT_ZONE ||--o{ EQUIPMENT : "hosts"
    ENVIRONMENT_ZONE |o--o{ ENVIRONMENT_ZONE : "pressure reference for"
    STORAGE_CONDITION ||--o{ MATERIAL : "stored under"
    ENVIRONMENT_ZONE |o--o{ PROCESS_STEP : "runs"
    PROCESS_STEP ||--o{ STEP_CONNECTION : "evidenced by"
    CONNECTION ||--o{ STEP_CONNECTION : "evidence for"
    ROLE |o--o{ PROCESS_STEP : "performs"
    RECIPE |o--o{ PROCESS_STEP : "used in"
    EQUIPMENT ||--o{ RECIPE : "runs"
    RECIPE ||--|{ RECIPE_STEP : "consists of"
    EQUIPMENT ||--o{ EQUIPMENT_LIMIT : "limited by"
    PROCESS_STEP |o--o{ STEP_PARAMETER : "must meet"
    RECIPE_STEP |o--o{ STEP_PARAMETER : "must meet"
    REGULATORY_SOURCE |o--o{ EQUIPMENT_LIMIT : "basis for"
    REGULATORY_SOURCE |o--o{ STEP_PARAMETER : "basis for"
    REGULATORY_SOURCE |o--o{ ENVIRONMENT_ZONE : "basis for"
    REGULATORY_SOURCE |o--o{ STORAGE_CONDITION : "basis for"
    REGULATORY_SOURCE |o--o{ MATERIAL : "basis for"

    %% ---------- Demand and warehouse execution ----------
    MATERIAL ||--o{ PRODUCTION_ORDER : "produced by"
    LOCATION ||--o{ PRODUCTION_ORDER : "line for"
    PRODUCTION_ORDER |o--o{ MATERIAL_REQUEST : "calls off"
    LOCATION ||--o{ MATERIAL_REQUEST : "receives"
    MATERIAL_REQUEST ||--|{ REQUEST_LINE : "lists"
    MATERIAL ||--o{ REQUEST_LINE : "requested as"
    REQUEST_LINE ||--o{ PICK_TASK : "fulfilled by"
    LOT ||--o{ PICK_TASK : "picked in"
    LOCATION ||--o{ PICK_TASK : "source of"
    HANDLING_UNIT ||--o{ PICK_TASK : "filled by"
    LOT ||--o{ STOCK : "stocked as"
    LOCATION ||--o{ STOCK : "stores"
    LOT ||--o{ STOCK_MOVEMENT : "moved by"
    LOCATION ||--o{ STOCK_MOVEMENT : "from and to"
    PRODUCTION_ORDER |o--o{ STOCK_MOVEMENT : "books"
    STOCK_MOVEMENT |o--o| STOCK_MOVEMENT : "reverses"

    %% ---------- Transport and airlock ----------
    MATERIAL_REQUEST |o--o{ TRANSPORT_ORDER : "moved by"
    HANDLING_UNIT ||--o{ TRANSPORT_ORDER : "moved by"
    LOCATION ||--o{ TRANSPORT_ORDER : "from and to"
    LOCATION |o--o{ HANDLING_UNIT : "holds now"
    HANDLING_UNIT ||--o{ UNIT_CONTENT : "holds"
    LOT |o--o{ UNIT_CONTENT : "carried as"
    SAMPLE |o--o{ UNIT_CONTENT : "carried as"
    HANDLING_UNIT ||--o{ SEAL : "closed with"
    TRANSPORT_ORDER ||--o{ AIRLOCK_CYCLE : "passes through"
    EQUIPMENT ||--o{ AIRLOCK_CYCLE : "runs"
    RECIPE ||--o{ AIRLOCK_CYCLE : "executed as"
    AIRLOCK_CYCLE ||--o{ CYCLE_READING : "measures"
    RECIPE_STEP ||--o{ CYCLE_READING : "measured in"

    %% ---------- Robot control and status ----------
    TRANSPORT_ORDER |o--o{ MISSION : "executed as"
    PICK_TASK |o--o{ MISSION : "executed as"
    EQUIPMENT ||--o{ MISSION : "performs"
    MISSION ||--|{ MISSION_STEP : "consists of"
    LOCATION ||--o{ MISSION_STEP : "visited in"
    MISSION_STEP ||--o{ MISSION_ACTION : "runs"
    EQUIPMENT ||--o{ CARRIER_CAPABILITY : "limited by"
    CARRIER_CAPABILITY }o--o{ REQUEST_LINE : "assigned to"
    EQUIPMENT ||--o{ ROBOT_STATE : "reports"
    MISSION |o--o{ ROBOT_STATE : "progress of"
    EQUIPMENT ||--o{ EQUIPMENT_STATUS : "changes to"
    LOCATION |o--o{ EQUIPMENT_STATUS : "at"
    EQUIPMENT ||--o{ EQUIPMENT_FAULT : "raises"
    MISSION |o--o{ EQUIPMENT_FAULT : "interrupted by"
    AIRLOCK_CYCLE |o--o{ EQUIPMENT_FAULT : "interrupted by"
    EQUIPMENT |o--o{ AIRLOCK_CYCLE : "requests"

    %% ---------- Maintenance ----------
    EQUIPMENT ||--o{ MAINTENANCE_PLAN : "maintained by"
    REGULATORY_SOURCE |o--o{ MAINTENANCE_PLAN : "basis for"
    EQUIPMENT ||--o{ MAINTENANCE_ORDER : "worked on in"
    MAINTENANCE_PLAN |o--o{ MAINTENANCE_ORDER : "creates"
    EQUIPMENT_FAULT |o--o{ MAINTENANCE_ORDER : "triggers"
    MAINTENANCE_ORDER |o--o{ MATERIAL_REQUEST : "reserves spares by"
    SIGNATURE |o--o| MAINTENANCE_ORDER : "releases"

    %% ---------- Custody and signatures ----------
    TRANSPORT_ORDER ||--o{ CUSTODY_EVENT : "evidenced by"
    HANDLING_UNIT ||--o{ CUSTODY_EVENT : "observed in"
    LOCATION ||--o{ CUSTODY_EVENT : "read at"
    CUSTODY_EVENT ||--o{ SENSOR_READING : "carries"
    CUSTODY_EVENT |o--o| CUSTODY_EVENT : "corrects"
    SIGNATURE |o--o| CUSTODY_EVENT : "signs"
    PERSON ||--o{ SIGNATURE : "signs"
    PERSON |o--o{ AUDIT_ENTRY : "changes"

    %% ---------- Samples and quality ----------
    MATERIAL ||--o{ TEST_PLAN : "tested by"
    TEST_PLAN ||--|{ TEST_SPEC : "defines"
    TEST_PLAN ||--o{ SAMPLE : "applied to"
    PRODUCTION_ORDER ||--o{ SAMPLE : "sampled by"
    LOCATION ||--o{ SAMPLE : "sampled at"
    SAMPLE ||--o{ TEST_RUN : "tested in"
    EQUIPMENT ||--o{ TEST_RUN : "executes"
    TEST_RUN ||--o{ TEST_RESULT : "produces"
    SIGNATURE |o--o| TEST_RESULT : "approves"
    LOT |o--o{ QUALITY_DECISION : "decided by"
    SAMPLE |o--o{ QUALITY_DECISION : "evidence for"
    SIGNATURE |o--o| QUALITY_DECISION : "authorises"

    %% ---------- Exceptions ----------
    TRANSPORT_ORDER |o--o{ EXCEPTION_CASE : "raises"
    LOT |o--o{ EXCEPTION_CASE : "concerns"
    EQUIPMENT_FAULT |o--o{ EXCEPTION_CASE : "escalated as"
    SIGNATURE |o--o| EXCEPTION_CASE : "closes"

    MATERIAL {
        string material_id PK
        string gtin UK "GS1 GTIN"
        string description
        string category "raw, packaging, consumable, lab, spare"
        string material_type
        string grade "Ph. Eur., USP, ISO"
        string base_uom
        string pack "container and liners"
        string condition_id FK
        boolean batch_managed
        int shelf_life_months
        int retest_months
        string hazard_codes "GHS H-statements"
        string sampling_rule
        string handling_note
        string equipment_id FK "spares only"
        string criticality "spares only"
        string basis_source_id FK
    }
    LOT {
        string lot_id PK
        string material_id FK
        string lot_number
        date received_date
        date expiry_date
        date retest_date
        string quality_status
    }
    LOCATION {
        string location_id PK
        string parent_location_id FK
        string zone_id FK
        string sgln UK "GS1 SGLN"
        string isa95_level
        string location_type
    }
    EQUIPMENT {
        string equipment_id PK
        string location_id FK
        string zone_id FK
        string name
        string equipment_class "AMR, MOMA, VLM, airlock, instrument"
        string vendor
        string model
        string serial_number "VDA 5050 serialNumber"
        string interface_standard
        string gmp_impact "direct or indirect"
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
        string user_id PK, FK
        string role_id PK, FK
        date trained_until
    }
    STOCK_POLICY {
        string material_id PK, FK
        decimal min_qty "safety stock"
        decimal reorder_point
        decimal max_qty
        int lead_time_days
        decimal daily_use
    }
    ENVIRONMENT_ZONE {
        string zone_id PK
        string name
        string area
        string grade "Annex 1 A to D, or CNC"
        decimal temp_set
        decimal temp_min
        decimal temp_max
        decimal rh_min
        decimal rh_max
        string dp_versus_zone_id FK
        decimal dp_min_pa
        decimal dp_target_pa
        int air_changes_per_hour
        int recovery_min
        string monitoring
        string basis_source_id FK
    }
    STORAGE_CONDITION {
        string condition_id PK "SC-CRT, SC-COLD"
        string name
        decimal temp_min
        decimal temp_max
        decimal temp_alert_min
        decimal temp_alert_max
        decimal rh_max
        decimal rh_alert_max
        string light
        string basis_source_id FK
    }
    REGULATORY_SOURCE {
        string source_id PK
        string title
        string reference "section or table"
    }
    PROCESS_STEP {
        string step_id PK "A1 to R2"
        string phase
        string title
        string zone_id FK
        string performer_role_id FK
        string system_of_record "WMS, MES, LIMS"
        string recipe_id FK
        string checkpoint "1a, 1b, 1c, 2a, 2b, 3, Rb"
        string record
        string on_fail
    }
    STEP_PARAMETER {
        string owner_id PK, FK "process step or recipe step"
        string name PK
        string target
        decimal min_value
        decimal max_value
        string uom
        string text
        string kind "reg, guide, vendor, method, site"
        string basis_source_id FK
    }
    EQUIPMENT_LIMIT {
        string equipment_id PK, FK
        string name PK "payload, speed, battery at start"
        string target
        decimal min_value
        decimal max_value
        string uom
        string text
        string kind "reg, guide, vendor, method, site"
        string basis_source_id FK
    }
    CONNECTION {
        string connection_id PK "C04, S09, B1"
        string from_system
        string to_system
        string kind
        string standard "VDA 5050, OPC UA, EPCIS 2.0"
        string topic
    }
    STEP_CONNECTION {
        string step_id PK, FK
        string connection_id PK, FK
    }
    RECIPE {
        string recipe_id PK "MAL2-MAT-01"
        string version
        string equipment_id FK
        string agent "H2O2 3 %"
        string wipe_agent
        string validation_status
    }
    RECIPE_STEP {
        string recipe_id PK, FK
        string step_code PK "PRECHECK, SPRAY"
        int sequence_no
        string name
    }
    PRODUCTION_ORDER {
        string order_id PK
        string product_material_id FK
        string line_location_id FK
        decimal batch_size_l
        int planned_units
        string status
        datetime planned_start
    }
    MATERIAL_REQUEST {
        string request_id PK
        string order_id FK "production, or"
        string maint_order_id FK "maintenance"
        string destination_location_id FK
        int kit_number
        datetime needed_by
        string status
    }
    REQUEST_LINE {
        string request_id PK, FK
        int line_no PK
        string material_id FK
        decimal quantity
        string uom
    }
    PICK_TASK {
        string task_id PK
        string request_id FK
        int line_no FK
        string lot_id FK
        string source_location_id FK
        string target_unit_id FK
        decimal quantity
        string status
    }
    STOCK {
        string lot_id PK, FK
        string location_id PK, FK
        string stock_status PK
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
    TRANSPORT_ORDER {
        string transport_id PK
        string requested_by_system "WMS, MES, LIMS, EAM"
        string request_id FK
        string unit_id FK
        string from_location_id FK
        string to_location_id FK
        string priority "P1 sample, P2 material"
        datetime needed_by
        int max_transit_min "sample hold time"
        string status
    }
    HANDLING_UNIT {
        string unit_id PK
        string grai UK "GS1 GRAI"
        string unit_type
        string current_location_id FK
        string clean_status
    }
    UNIT_CONTENT {
        string unit_id PK, FK
        datetime loaded_at PK
        string lot_id FK "lot or sample"
        string sample_id FK "lot or sample"
        decimal quantity
        datetime unloaded_at
    }
    SEAL {
        string seal_no PK
        string unit_id FK
        datetime applied_at
        datetime broken_at
    }
    AIRLOCK_CYCLE {
        string cycle_id PK
        string transport_id FK
        string equipment_id FK "airlock"
        string recipe_id FK
        string requested_by_equipment_id FK "robot"
        datetime started_at
        datetime ended_at
        string result
    }
    CYCLE_READING {
        string cycle_id PK, FK
        string recipe_id FK
        string step_code PK, FK
        string parameter PK
        decimal value
        string uom
        boolean within_limit
    }
    CARRIER_CAPABILITY {
        string equipment_id PK, FK "YUMI-MOMA-1"
        string unit_type PK "KC-40, pallet"
        decimal max_item_gross_kg "0.45 (rated 0.5 per arm)"
        decimal max_grip_mm "50"
        string zones_allowed "warehouse to AL-OUT"
    }
    MISSION {
        string mission_id PK "VDA 5050 orderId"
        int update_no PK "orderUpdateId"
        string transport_id FK "transport, or"
        string task_id FK "pick task"
        string equipment_id FK "robot"
        string reason "new, divert, reassign, return"
        datetime issued_at
        string status
    }
    MISSION_STEP {
        string mission_id PK, FK
        int update_no PK, FK
        int sequence_no PK "VDA 5050 sequenceId"
        string node_id
        string location_id FK
        decimal x
        decimal y
        decimal theta
        string map_id
        decimal max_speed "edge into this node"
        boolean released
        string status
    }
    MISSION_ACTION {
        string mission_id PK, FK
        int update_no PK, FK
        string action_id PK
        int sequence_no FK
        string action_type "pick, drop, dockLoad, startCharging"
        string blocking_type "HARD, SOFT, NONE"
        string load_id "unit, lot or sample"
        string source
        string target
        string status "WAITING, RUNNING, FINISHED, FAILED"
    }
    ROBOT_STATE {
        string equipment_id PK, FK
        datetime recorded_at PK
        int header_id
        string mission_id FK
        int update_no FK
        string last_node_id
        int last_sequence_no
        decimal x
        decimal y
        decimal theta
        string map_id
        boolean driving
        decimal battery_charge
        boolean charging
        string operating_mode "AUTOMATIC, MANUAL"
        string e_stop
        boolean field_violation
        string loads
    }
    EQUIPMENT_STATUS {
        string equipment_id PK, FK
        datetime changed_at PK
        string state "IDLE, DRIVING, CHARGING, RUNNING, OPEN, LOCKED"
        string location_id FK
        string task
        string mes_gate "ok, warn, block"
    }
    EQUIPMENT_FAULT {
        string fault_id PK
        string equipment_id FK
        string mission_id FK
        int update_no FK
        string cycle_id FK
        string fault_code "SPR-031"
        string description
        string level "WARNING, FATAL"
        decimal measured_value
        string limit_text
        datetime raised_at
        datetime cleared_at
    }
    MAINTENANCE_PLAN {
        string plan_id PK
        string equipment_id FK
        string task
        string plan_type "PM, calibration, qualification, cleaning, safety"
        int interval
        string interval_unit "days, months, picks, hours, batches, runs"
        date last_done
        decimal counter_used
        date next_due
        string mes_gate "block or warn"
        string basis_source_id FK
    }
    MAINTENANCE_ORDER {
        string maint_order_id PK
        string equipment_id FK
        string plan_id FK "plan, or"
        string fault_id FK "fault"
        string priority
        string status
        datetime due
        boolean gmp_impact
        datetime opened_at
        datetime completed_at
        uuid release_signature_id FK "QA, if GMP impact"
    }
    CUSTODY_EVENT {
        uuid event_id PK
        string transport_id FK
        string unit_id FK
        string location_id FK
        string checkpoint
        string biz_step "EPCIS 2.0"
        string disposition "EPCIS 2.0"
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
        string meaning "Part 11 meaning"
        datetime signed_at
        string auth_method
        string record_hash
        string owning_system
    }
    SENSOR_READING {
        uuid event_id PK, FK
        string sensor_type PK "Temperature, RelativeHumidity"
        decimal min_value
        decimal max_value
        string uom
    }
    AUDIT_ENTRY {
        string entry_id PK
        string owning_system
        string record_type
        string record_id
        string field
        string old_value
        string new_value
        string user_id FK
        datetime changed_at
        string reason
    }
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
        string test_plan_id PK, FK
        string characteristic PK
        decimal lower_limit
        decimal upper_limit
        string uom
        string method
    }
    TEST_RUN {
        string run_id PK
        string sample_id FK
        string equipment_id FK "instrument"
        datetime started_at
        string raw_data_uri "AnIML"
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
    EXCEPTION_CASE {
        string case_id PK
        string transport_id FK
        string lot_id FK
        string fault_id FK
        string case_type
        string detected_by
        datetime opened_at
        datetime closed_at
        string resolution
        string deviation_ref "QMS deviation"
        uuid closing_signature_id FK
    }
```

## 1. Master data

```mermaid
erDiagram
    MATERIAL ||--o{ LOT : "has"
    LOCATION |o--o{ LOCATION : "contains"
    LOCATION ||--o{ EQUIPMENT : "hosts"
    PERSON ||--o{ ROLE_ASSIGNMENT : "holds"
    ROLE ||--o{ ROLE_ASSIGNMENT : "granted by"
    MATERIAL ||--|| STOCK_POLICY : "replenished by"
    EQUIPMENT |o--o{ MATERIAL : "spare part for"
    MATERIAL {
        string material_id PK
        string gtin UK "GS1 GTIN"
        string description
        string category "raw, packaging, consumable, lab, spare"
        string material_type
        string grade "Ph. Eur., USP, ISO"
        string base_uom
        string pack "container and liners"
        string condition_id FK
        boolean batch_managed
        int shelf_life_months
        int retest_months
        string hazard_codes "GHS H-statements"
        string sampling_rule
        string handling_note
        string equipment_id FK "spares only"
        string criticality "spares only"
        string basis_source_id FK
    }
    LOT {
        string lot_id PK
        string material_id FK
        string lot_number
        date received_date
        date expiry_date
        date retest_date
        string quality_status
    }
    LOCATION {
        string location_id PK
        string parent_location_id FK
        string zone_id FK
        string sgln UK "GS1 SGLN"
        string isa95_level
        string location_type
    }
    EQUIPMENT {
        string equipment_id PK
        string location_id FK
        string zone_id FK
        string name
        string equipment_class "AMR, MOMA, VLM, airlock, instrument"
        string vendor
        string model
        string serial_number "VDA 5050 serialNumber"
        string interface_standard
        string gmp_impact "direct or indirect"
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
        string user_id PK, FK
        string role_id PK, FK
        date trained_until
    }
    STOCK_POLICY {
        string material_id PK, FK
        decimal min_qty "safety stock"
        decimal reorder_point
        decimal max_qty
        int lead_time_days
        decimal daily_use
    }
```

## 2. Site, zones and process

These entities hold the detail behind the flow: what each room and storage place must be, which steps the process has and what each must meet. The values live in `sim/site_data.json` (the simulation reads it; `web/lib/site_data.json` is a copy, checked by `sim/test_site_data.py`). The web app shows them on **Process**, **Materials** and **Maintenance**.

Every parameter records where its value comes from: `reg` (regulation or pharmacopoeia), `guide` (regulatory guidance value), `vendor`, `method` (validated method) or `site` (our assumption, to confirm with the site). `STEP_PARAMETER` belongs to a process step or a recipe step; `EQUIPMENT_LIMIT` to one machine. `CONNECTION` is one message of `sim/connections.json`; a step is evidenced by the connections that fire in it.

```mermaid
erDiagram
    ENVIRONMENT_ZONE ||--o{ LOCATION : "conditions of"
    ENVIRONMENT_ZONE ||--o{ EQUIPMENT : "hosts"
    ENVIRONMENT_ZONE |o--o{ ENVIRONMENT_ZONE : "pressure reference for"
    STORAGE_CONDITION ||--o{ MATERIAL : "stored under"
    ENVIRONMENT_ZONE |o--o{ PROCESS_STEP : "runs"
    PROCESS_STEP ||--o{ STEP_CONNECTION : "evidenced by"
    CONNECTION ||--o{ STEP_CONNECTION : "evidence for"
    ROLE |o--o{ PROCESS_STEP : "performs"
    RECIPE |o--o{ PROCESS_STEP : "used in"
    EQUIPMENT ||--o{ RECIPE : "runs"
    RECIPE ||--|{ RECIPE_STEP : "consists of"
    EQUIPMENT ||--o{ EQUIPMENT_LIMIT : "limited by"
    PROCESS_STEP |o--o{ STEP_PARAMETER : "must meet"
    RECIPE_STEP |o--o{ STEP_PARAMETER : "must meet"
    REGULATORY_SOURCE |o--o{ EQUIPMENT_LIMIT : "basis for"
    REGULATORY_SOURCE |o--o{ STEP_PARAMETER : "basis for"
    REGULATORY_SOURCE |o--o{ ENVIRONMENT_ZONE : "basis for"
    REGULATORY_SOURCE |o--o{ STORAGE_CONDITION : "basis for"
    REGULATORY_SOURCE |o--o{ MATERIAL : "basis for"
    ENVIRONMENT_ZONE {
        string zone_id PK
        string name
        string area
        string grade "Annex 1 A to D, or CNC"
        decimal temp_set
        decimal temp_min
        decimal temp_max
        decimal rh_min
        decimal rh_max
        string dp_versus_zone_id FK
        decimal dp_min_pa
        decimal dp_target_pa
        int air_changes_per_hour
        int recovery_min
        string monitoring
        string basis_source_id FK
    }
    STORAGE_CONDITION {
        string condition_id PK "SC-CRT, SC-COLD"
        string name
        decimal temp_min
        decimal temp_max
        decimal temp_alert_min
        decimal temp_alert_max
        decimal rh_max
        decimal rh_alert_max
        string light
        string basis_source_id FK
    }
    REGULATORY_SOURCE {
        string source_id PK
        string title
        string reference "section or table"
    }
    PROCESS_STEP {
        string step_id PK "A1 to R2"
        string phase
        string title
        string zone_id FK
        string performer_role_id FK
        string system_of_record "WMS, MES, LIMS"
        string recipe_id FK
        string checkpoint "1a, 1b, 1c, 2a, 2b, 3, Rb"
        string record
        string on_fail
    }
    STEP_PARAMETER {
        string owner_id PK, FK "process step or recipe step"
        string name PK
        string target
        decimal min_value
        decimal max_value
        string uom
        string text
        string kind "reg, guide, vendor, method, site"
        string basis_source_id FK
    }
    EQUIPMENT_LIMIT {
        string equipment_id PK, FK
        string name PK "payload, speed, battery at start"
        string target
        decimal min_value
        decimal max_value
        string uom
        string text
        string kind "reg, guide, vendor, method, site"
        string basis_source_id FK
    }
    CONNECTION {
        string connection_id PK "C04, S09, B1"
        string from_system
        string to_system
        string kind
        string standard "VDA 5050, OPC UA, EPCIS 2.0"
        string topic
    }
    STEP_CONNECTION {
        string step_id PK, FK
        string connection_id PK, FK
    }
    RECIPE {
        string recipe_id PK "MAL2-MAT-01"
        string version
        string equipment_id FK
        string agent "H2O2 3 %"
        string wipe_agent
        string validation_status
    }
    RECIPE_STEP {
        string recipe_id PK, FK
        string step_code PK "PRECHECK, SPRAY"
        int sequence_no
        string name
    }
```

## 3. Demand and warehouse execution

A production order starts the flow. A material request comes from a production order or from a maintenance order (spare parts).

```mermaid
erDiagram
    MATERIAL ||--o{ PRODUCTION_ORDER : "produced by"
    LOCATION ||--o{ PRODUCTION_ORDER : "line for"
    PRODUCTION_ORDER |o--o{ MATERIAL_REQUEST : "calls off"
    LOCATION ||--o{ MATERIAL_REQUEST : "receives"
    MATERIAL_REQUEST ||--|{ REQUEST_LINE : "lists"
    MATERIAL ||--o{ REQUEST_LINE : "requested as"
    REQUEST_LINE ||--o{ PICK_TASK : "fulfilled by"
    LOT ||--o{ PICK_TASK : "picked in"
    LOCATION ||--o{ PICK_TASK : "source of"
    HANDLING_UNIT ||--o{ PICK_TASK : "filled by"
    LOT ||--o{ STOCK : "stocked as"
    LOCATION ||--o{ STOCK : "stores"
    LOT ||--o{ STOCK_MOVEMENT : "moved by"
    LOCATION ||--o{ STOCK_MOVEMENT : "from and to"
    PRODUCTION_ORDER |o--o{ STOCK_MOVEMENT : "books"
    STOCK_MOVEMENT |o--o| STOCK_MOVEMENT : "reverses"
    PRODUCTION_ORDER {
        string order_id PK
        string product_material_id FK
        string line_location_id FK
        decimal batch_size_l
        int planned_units
        string status
        datetime planned_start
    }
    MATERIAL_REQUEST {
        string request_id PK
        string order_id FK "production, or"
        string maint_order_id FK "maintenance"
        string destination_location_id FK
        int kit_number
        datetime needed_by
        string status
    }
    REQUEST_LINE {
        string request_id PK, FK
        int line_no PK
        string material_id FK
        decimal quantity
        string uom
    }
    PICK_TASK {
        string task_id PK
        string request_id FK
        int line_no FK
        string lot_id FK
        string source_location_id FK
        string target_unit_id FK
        decimal quantity
        string status
    }
    STOCK {
        string lot_id PK, FK
        string location_id PK, FK
        string stock_status PK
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

## 4. Transport and airlock

Any system can ask for a transport (`requested_by_system`); one fleet serves the warehouse, manufacturing and the lab. `priority` and `needed_by` decide the order: a time-critical sample (P1) goes before a routine delivery (P2), and `max_transit_min` is the sample's hold time. An airlock cycle follows a validated recipe. `CYCLE_READING` keeps the values measured in each recipe step (pressure difference, spray pressure, contact time, particles), so the cycle record can be checked against `STEP_PARAMETER`.

```mermaid
erDiagram
    MATERIAL_REQUEST |o--o{ TRANSPORT_ORDER : "moved by"
    HANDLING_UNIT ||--o{ TRANSPORT_ORDER : "moved by"
    LOCATION ||--o{ TRANSPORT_ORDER : "from and to"
    LOCATION |o--o{ HANDLING_UNIT : "holds now"
    HANDLING_UNIT ||--o{ UNIT_CONTENT : "holds"
    LOT |o--o{ UNIT_CONTENT : "carried as"
    SAMPLE |o--o{ UNIT_CONTENT : "carried as"
    HANDLING_UNIT ||--o{ SEAL : "closed with"
    TRANSPORT_ORDER ||--o{ AIRLOCK_CYCLE : "passes through"
    EQUIPMENT ||--o{ AIRLOCK_CYCLE : "runs"
    RECIPE ||--o{ AIRLOCK_CYCLE : "executed as"
    AIRLOCK_CYCLE ||--o{ CYCLE_READING : "measures"
    RECIPE_STEP ||--o{ CYCLE_READING : "measured in"
    TRANSPORT_ORDER {
        string transport_id PK
        string requested_by_system "WMS, MES, LIMS, EAM"
        string request_id FK
        string unit_id FK
        string from_location_id FK
        string to_location_id FK
        string priority "P1 sample, P2 material"
        datetime needed_by
        int max_transit_min "sample hold time"
        string status
    }
    HANDLING_UNIT {
        string unit_id PK
        string grai UK "GS1 GRAI"
        string unit_type
        string current_location_id FK
        string clean_status
    }
    UNIT_CONTENT {
        string unit_id PK, FK
        datetime loaded_at PK
        string lot_id FK "lot or sample"
        string sample_id FK "lot or sample"
        decimal quantity
        datetime unloaded_at
    }
    SEAL {
        string seal_no PK
        string unit_id FK
        datetime applied_at
        datetime broken_at
    }
    AIRLOCK_CYCLE {
        string cycle_id PK
        string transport_id FK
        string equipment_id FK "airlock"
        string recipe_id FK
        string requested_by_equipment_id FK "robot"
        datetime started_at
        datetime ended_at
        string result
    }
    CYCLE_READING {
        string cycle_id PK, FK
        string recipe_id FK
        string step_code PK, FK
        string parameter PK
        decimal value
        string uom
        boolean within_limit
    }
```

## 5. Robot control and status

**Assignment** comes first: WMS assigns every kit line to a carrier whose `CARRIER_CAPABILITY` fits it (unit type, gross mass, grip, zones it may enter).

**Control** goes down: the fleet manager turns a transport order or a pick task into a VDA 5050 order (`MISSION`). A change of route, such as the diversion to quarantine in exception A, is a new `update_no` of the same mission. Each `MISSION_STEP` is a node with the edge leading to it; `MISSION_ACTION` is what the robot does there (pick, drop, dock a cart, start charging).

**Status** comes up: `ROBOT_STATE` is the VDA 5050 state message (position, battery, driving, safety, action progress), sampled about once a second. If a robot or route is unavailable, the fleet manager issues a new `update_no` (divert) or a new mission on another robot (reassign). `EQUIPMENT_STATUS` keeps only changes of state, for every piece of equipment (robots, Kardex, airlock and doors, HPLC), with the maintenance gate MES reads before each step. `EQUIPMENT_FAULT` is a VDA 5050 error or an OPC UA alarm, such as SPR-031 on the airlock.

```mermaid
erDiagram
    TRANSPORT_ORDER |o--o{ MISSION : "executed as"
    PICK_TASK |o--o{ MISSION : "executed as"
    EQUIPMENT ||--o{ MISSION : "performs"
    MISSION ||--|{ MISSION_STEP : "consists of"
    LOCATION ||--o{ MISSION_STEP : "visited in"
    MISSION_STEP ||--o{ MISSION_ACTION : "runs"
    EQUIPMENT ||--o{ CARRIER_CAPABILITY : "limited by"
    CARRIER_CAPABILITY }o--o{ REQUEST_LINE : "assigned to"
    EQUIPMENT ||--o{ ROBOT_STATE : "reports"
    MISSION |o--o{ ROBOT_STATE : "progress of"
    EQUIPMENT ||--o{ EQUIPMENT_STATUS : "changes to"
    LOCATION |o--o{ EQUIPMENT_STATUS : "at"
    EQUIPMENT ||--o{ EQUIPMENT_FAULT : "raises"
    MISSION |o--o{ EQUIPMENT_FAULT : "interrupted by"
    AIRLOCK_CYCLE |o--o{ EQUIPMENT_FAULT : "interrupted by"
    EQUIPMENT |o--o{ AIRLOCK_CYCLE : "requests"
    CARRIER_CAPABILITY {
        string equipment_id PK, FK "YUMI-MOMA-1"
        string unit_type PK "KC-40, pallet"
        decimal max_item_gross_kg "0.45 (rated 0.5 per arm)"
        decimal max_grip_mm "50"
        string zones_allowed "warehouse to AL-OUT"
    }
    MISSION {
        string mission_id PK "VDA 5050 orderId"
        int update_no PK "orderUpdateId"
        string transport_id FK "transport, or"
        string task_id FK "pick task"
        string equipment_id FK "robot"
        string reason "new, divert, reassign, return"
        datetime issued_at
        string status
    }
    MISSION_STEP {
        string mission_id PK, FK
        int update_no PK, FK
        int sequence_no PK "VDA 5050 sequenceId"
        string node_id
        string location_id FK
        decimal x
        decimal y
        decimal theta
        string map_id
        decimal max_speed "edge into this node"
        boolean released
        string status
    }
    MISSION_ACTION {
        string mission_id PK, FK
        int update_no PK, FK
        string action_id PK
        int sequence_no FK
        string action_type "pick, drop, dockLoad, startCharging"
        string blocking_type "HARD, SOFT, NONE"
        string load_id "unit, lot or sample"
        string source
        string target
        string status "WAITING, RUNNING, FINISHED, FAILED"
    }
    ROBOT_STATE {
        string equipment_id PK, FK
        datetime recorded_at PK
        int header_id
        string mission_id FK
        int update_no FK
        string last_node_id
        int last_sequence_no
        decimal x
        decimal y
        decimal theta
        string map_id
        boolean driving
        decimal battery_charge
        boolean charging
        string operating_mode "AUTOMATIC, MANUAL"
        string e_stop
        boolean field_violation
        string loads
    }
    EQUIPMENT_STATUS {
        string equipment_id PK, FK
        datetime changed_at PK
        string state "IDLE, DRIVING, CHARGING, RUNNING, OPEN, LOCKED"
        string location_id FK
        string task
        string mes_gate "ok, warn, block"
    }
    EQUIPMENT_FAULT {
        string fault_id PK
        string equipment_id FK
        string mission_id FK
        int update_no FK
        string cycle_id FK
        string fault_code "SPR-031"
        string description
        string level "WARNING, FATAL"
        decimal measured_value
        string limit_text
        datetime raised_at
        datetime cleared_at
    }
```

### Kit 2 of 3, as reworked

WMS assigns every kit line to a carrier when it creates the warehouse tasks. A line goes to the YuMi MoMa only if it is dispensed into a KC-40 container (amber HDPE, 40 × 100 × 90 mm, 60 g) and its gross mass is at most 0.45 kg. Anything heavier goes on a pallet AMR.

| Kit | Carrier | Lines |
|---|---|---|
| 1 of 3 | Pallet AMR through MAL-1 | Mannitol M-10442 25 kg (one drum), single-use bag, filters, tubing, NaOH, HCl |
| 2 of 3 | YuMi MoMa, MAL-2, Sterimove | Polysorbate 80 M-10458 lot L2410-05, 100 g in HU-24117-01 (0.175 kg gross); API M-20817 lot L2402-11, 150 g in HU-24117-02 (0.225 kg gross) |
| 3 of 3 | Pallet AMR through MAL-1 | Vials, stoppers, seals, EM plates |

The product is DP-24, 0.3 mg/mL: per mL API 0.3 mg, mannitol 50 mg, polysorbate 80 0.2 mg, WFI to 1 mL; 500 L, about 48,000 vials. `sim/test_site_data.py` checks that the kit, the scene's item masses and the ERP quantities agree and stay within the carrier's limits.

## 6. Maintenance

Plans run by time or by counter (picks, hours, batches, runs). A due plan or a fault opens a maintenance order, which reserves spare parts by a material request; a blocking plan that is overdue sets the MES gate to `block`. After work with GMP impact, QA releases the equipment with a signature.

```mermaid
erDiagram
    EQUIPMENT ||--o{ MAINTENANCE_PLAN : "maintained by"
    REGULATORY_SOURCE |o--o{ MAINTENANCE_PLAN : "basis for"
    EQUIPMENT ||--o{ MAINTENANCE_ORDER : "worked on in"
    MAINTENANCE_PLAN |o--o{ MAINTENANCE_ORDER : "creates"
    EQUIPMENT_FAULT |o--o{ MAINTENANCE_ORDER : "triggers"
    MAINTENANCE_ORDER |o--o{ MATERIAL_REQUEST : "reserves spares by"
    SIGNATURE |o--o| MAINTENANCE_ORDER : "releases"
    MAINTENANCE_PLAN {
        string plan_id PK
        string equipment_id FK
        string task
        string plan_type "PM, calibration, qualification, cleaning, safety"
        int interval
        string interval_unit "days, months, picks, hours, batches, runs"
        date last_done
        decimal counter_used
        date next_due
        string mes_gate "block or warn"
        string basis_source_id FK
    }
    MAINTENANCE_ORDER {
        string maint_order_id PK
        string equipment_id FK
        string plan_id FK "plan, or"
        string fault_id FK "fault"
        string priority
        string status
        datetime due
        boolean gmp_impact
        datetime opened_at
        datetime completed_at
        uuid release_signature_id FK "QA, if GMP impact"
    }
```

## 7. Custody and signatures

Custody events are append-only and hash-chained; a wrong event is corrected by a new one that points to it. Every system of record also keeps its own audit trail (`AUDIT_ENTRY`): who changed which field, from what, to what, when and why (21 CFR Part 11, EU GMP Annex 11).

```mermaid
erDiagram
    TRANSPORT_ORDER ||--o{ CUSTODY_EVENT : "evidenced by"
    HANDLING_UNIT ||--o{ CUSTODY_EVENT : "observed in"
    LOCATION ||--o{ CUSTODY_EVENT : "read at"
    CUSTODY_EVENT ||--o{ SENSOR_READING : "carries"
    CUSTODY_EVENT |o--o| CUSTODY_EVENT : "corrects"
    SIGNATURE |o--o| CUSTODY_EVENT : "signs"
    PERSON ||--o{ SIGNATURE : "signs"
    PERSON |o--o{ AUDIT_ENTRY : "changes"
    CUSTODY_EVENT {
        uuid event_id PK
        string transport_id FK
        string unit_id FK
        string location_id FK
        string checkpoint
        string biz_step "EPCIS 2.0"
        string disposition "EPCIS 2.0"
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
        string meaning "Part 11 meaning"
        datetime signed_at
        string auth_method
        string record_hash
        string owning_system
    }
    SENSOR_READING {
        uuid event_id PK, FK
        string sensor_type PK "Temperature, RelativeHumidity"
        decimal min_value
        decimal max_value
        string uom
    }
    AUDIT_ENTRY {
        string entry_id PK
        string owning_system
        string record_type
        string record_id
        string field
        string old_value
        string new_value
        string user_id FK
        datetime changed_at
        string reason
    }
```

## 8. Samples and quality

```mermaid
erDiagram
    MATERIAL ||--o{ TEST_PLAN : "tested by"
    TEST_PLAN ||--|{ TEST_SPEC : "defines"
    TEST_PLAN ||--o{ SAMPLE : "applied to"
    PRODUCTION_ORDER ||--o{ SAMPLE : "sampled by"
    LOCATION ||--o{ SAMPLE : "sampled at"
    SAMPLE ||--o{ TEST_RUN : "tested in"
    EQUIPMENT ||--o{ TEST_RUN : "executes"
    TEST_RUN ||--o{ TEST_RESULT : "produces"
    SIGNATURE |o--o| TEST_RESULT : "approves"
    LOT |o--o{ QUALITY_DECISION : "decided by"
    SAMPLE |o--o{ QUALITY_DECISION : "evidence for"
    SIGNATURE |o--o| QUALITY_DECISION : "authorises"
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
        string test_plan_id PK, FK
        string characteristic PK
        decimal lower_limit
        decimal upper_limit
        string uom
        string method
    }
    TEST_RUN {
        string run_id PK
        string sample_id FK
        string equipment_id FK "instrument"
        datetime started_at
        string raw_data_uri "AnIML"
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

## 9. Exceptions

Exception A starts from a lot (QA hold in transit), exception B from an equipment fault (airlock spray cycle).

```mermaid
erDiagram
    TRANSPORT_ORDER |o--o{ EXCEPTION_CASE : "raises"
    LOT |o--o{ EXCEPTION_CASE : "concerns"
    EQUIPMENT_FAULT |o--o{ EXCEPTION_CASE : "escalated as"
    SIGNATURE |o--o| EXCEPTION_CASE : "closes"
    EXCEPTION_CASE {
        string case_id PK
        string transport_id FK
        string lot_id FK
        string fault_id FK
        string case_type
        string detected_by
        datetime opened_at
        datetime closed_at
        string resolution
        string deviation_ref "QMS deviation"
        uuid closing_signature_id FK
    }
```

## 10. Reference mapping

Which system is the trusted source of each record, where it is stored and who reads it. SAP names are examples for orientation, not verified against a system.

| Entity | Trusted source (system role) | Standard or basis | Stored as | Read by | SAP reference |
|---|---|---|---|---|---|
| MATERIAL, LOT | Enterprise planning | ISA-95 material definition and lot; GS1 GTIN; Ph. Eur., USP, CLP/GHS | ERP database | Everyone, through each system | Material master, batch master |
| STORAGE_CONDITION | Enterprise planning (material master) | USP <659>, ISO 2230, WHO TRS 961 Annex 9 | ERP database | Warehouse, QA | Storage conditions |
| STOCK_POLICY | Enterprise planning (MRP); WMS for MRO bins | None | ERP database | Planners, maintenance | MRP reorder point, safety stock |
| LOCATION | Site master data | ISA-95 equipment hierarchy; GS1 SGLN | ERP and WMS databases | Everyone | Plant, storage location, EWM bin |
| ENVIRONMENT_ZONE | Building management and environmental monitoring | EU GMP Annex 1 Tables 5 and 6, ISO 14644-1 | BMS / EMS database, trends as time series | QA, production, engineering | Functional location |
| EQUIPMENT, EQUIPMENT_LIMIT | Asset management | ISA-95 equipment | EAM database | Engineering, MES | PM equipment, EWM resource |
| MAINTENANCE_PLAN, MAINTENANCE_ORDER | Asset management (CMMS) | EU GMP Chapter 3, Annex 15, ISO 21501-4, ISO 8655 | EAM database | Engineering; MES reads the gate | PM maintenance plan, PM order |
| PERSON, ROLE, ROLE_ASSIGNMENT | Identity and training systems | ISA-95 personnel | Directory and LMS | Every system, at sign-in | User and role administration |
| REGULATORY_SOURCE | Quality management (document control) | None | QMS documents | QA, validation | None assumed |
| PROCESS_STEP, STEP_PARAMETER, CONNECTION | MES master recipe (eBR); WMS and LIMS for their steps | ISA-95 work master; ISA-88 | MES database; connections as versioned JSON | Operators on each step | Master recipe operation, process instruction |
| PRODUCTION_ORDER | Planning, executed in MES | ISA-95 operations schedule | ERP and MES databases | Production, planners | Process order |
| MATERIAL_REQUEST, REQUEST_LINE | MES; maintenance for spares | ISA-95 material requirement | MES database | Warehouse | EWM production material request, reservation |
| PICK_TASK | WMS | None | WMS database | Warehouse operators | EWM warehouse task |
| STOCK, STOCK_MOVEMENT | WMS and enterprise planning | ISA-95 material actual | WMS and ERP databases | Warehouse, finance | Stock, material document |
| HANDLING_UNIT, UNIT_CONTENT, SEAL | WMS | GS1 GRAI or SSCC | WMS database | Warehouse, receiving area | Handling unit |
| TRANSPORT_ORDER | The requesting system | No common standard (our gap) | Event backbone, JSON | Flow controller in the cockpit | EWM warehouse order is the nearest |
| CARRIER_CAPABILITY | Fleet manager (limits); WMS applies them to kit lines | Vendor data (ABB IRB 14000: 0.5 kg per arm, 50 mm gripper stroke) | Fleet manager database | Warehouse planners | None assumed |
| MISSION, MISSION_STEP, MISSION_ACTION | Fleet manager | VDA 5050 order (nodes, edges, actions) | Fleet manager database; JSON over MQTT | Flow controller | None assumed |
| ROBOT_STATE | Fleet manager | VDA 5050 state | Time series; JSON over MQTT | Flow controller, maintenance | None assumed |
| EQUIPMENT_STATUS | Site orchestrator, from each controller | OPC UA, VDA 5050, ISA-95 equipment capability | Orchestrator database | Cockpit, MES gate | None assumed |
| EQUIPMENT_FAULT | Controller that raised it | VDA 5050 errors, OPC UA alarms and conditions | Controller alarm log, copied to the orchestrator | Flow controller, maintenance | PM malfunction report |
| RECIPE, RECIPE_STEP | Building control | ISA-88 recipe; USP <1072>, EN 17126 | Airlock PLC, versioned | Engineering, QA | None assumed |
| AIRLOCK_CYCLE, CYCLE_READING | Building control | OPC UA, no airlock model | Cycle record in the BMS, sent as an event | QA review of the batch | None assumed |
| CUSTODY_EVENT, SENSOR_READING | Custody record | GS1 EPCIS 2.0 | Append-only, hash-chained event store; EPCIS JSON-LD | Everyone (read only); QA for batch review | None assumed |
| SIGNATURE, AUDIT_ENTRY | System that owns the step or record | 21 CFR Part 11, EU GMP Annex 11 | Each system of record | QA, inspectors | Digital signature, change documents |
| SAMPLE, TEST_PLAN, TEST_SPEC | LIMS | ISA-95 quality test specification | LIMS database | QC lab | QM inspection lot and plan |
| TEST_RUN, TEST_RESULT | LIMS and lab orchestrator | SiLA 2, OPC UA LADS, AnIML | LIMS database; raw data as AnIML files | QC lab, QA | QM results recording |
| QUALITY_DECISION | QA, in LIMS or planning | ISA-95 quality test result | LIMS and ERP databases | Production, warehouse, planners | QM usage decision |
| EXCEPTION_CASE | Orchestrator; deviation in QMS | None | Orchestrator database; deviation in QMS | Flow controller, QA | QM notification |

## 11. What the simulation holds

The simulation keeps what it runs in SQLite (`sim/store.py`, `sim/data/site.db`) and reads master data from `sim/site_data.json`.

| Entity | Where the simulation holds it | Not yet held |
|---|---|---|
| MATERIAL, LOT, STOCK_POLICY, STORAGE_CONDITION, ENVIRONMENT_ZONE, EQUIPMENT, EQUIPMENT_LIMIT, CARRIER_CAPABILITY, MAINTENANCE_PLAN, PROCESS_STEP, STEP_PARAMETER, RECIPE, RECIPE_STEP, REGULATORY_SOURCE | `site_data.json` (`materials`, `lots`, `stockPolicy`, `storageConditions`, `zones`, `equipment[].limits`, `equipment[].plans`, `process`, `airlockRecipe`, `sources`) | Locations as a hierarchy linked to zones |
| CONNECTION | `connections.json` | Link from each process step (`process[].steps[].conns` holds it in part) |
| PICK_TASK | `warehouse_tasks` | Status |
| STOCK, STOCK_MOVEMENT | `erp_stock`, `erp_material_docs` | Reversal link |
| TRANSPORT_ORDER | `transport_orders` (status history, carrier, priority) | Handling unit, from and to, requesting system, hold time |
| MISSION, MISSION_STEP, MISSION_ACTION | VDA 5050 `order` payloads in `messages` | Own tables |
| ROBOT_STATE | `telemetry` (position, heading, battery, state, node); VDA 5050 `state` payloads in `messages` | Safety state and action states as columns |
| EQUIPMENT_STATUS | `equipment_events` (robots, Kardex, HPLC, doors, airlock step) | MES gate |
| EQUIPMENT_FAULT | OPC UA fault payload (B1) in `messages`; exception B in `exceptions` | Own table |
| AIRLOCK_CYCLE, CYCLE_READING | Cycle record payload in `messages`; measured values in `airlockRecipe.measured` | Own tables |
| CUSTODY_EVENT, SENSOR_READING | `custody_events` | Hash chain, correction link |
| SIGNATURE, AUDIT_ENTRY | `actions` (who signed or acted, when, at which checkpoint) | Meaning, record hash, field-level audit trail |
| EXCEPTION_CASE | `exceptions` | Deviation reference |
| MAINTENANCE_ORDER, ROLE_ASSIGNMENT, TEST_SPEC, QUALITY_DECISION | Not held | |

## 12. Gaps found (8 December 2026)

Connection tests pass (normal run, exception A twice, exception B). They check message order and ERP end state, not the points below.

### Rules and data integrity
| # | Gap | Where | Fix |
|---|---|---|---|
| 1 | LIMS sends the usage decision, and ERP sets `UD` by timer. No QA person decides. | `sim/layers/lims.py` (S20), `sim/layers/erp.py` | Add a QA decision step; LIMS sends results only |
| 2 | Sample departure event (2a) has no signer | `sim/layers/mes.py` `s05_departing` | Pass the user |
| 3 | Reviewer is hardcoded as `qc-rev-011`, whoever approves | `sim/layers/lims.py` S19, S21 | Fixed |
| 4 | Signatures are flagged `part11: true` with no authentication | `sim/layers/people.py` | Fixed |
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

### Found in the site data

| # | Finding | Fix |
|---|---|---|
| 15 | The ABB YuMi IRB 14000 lifts 0.5 kg per arm; kit 2 of 3 was a 25 kg drum and a 1.2 kg container | Fixed: kit 2 is two KC-40 containers (0.175 and 0.225 kg gross); the drum moves to kit 1 on a pallet AMR |
| 16 | Spare gripper fingers (SP-MO-001) out of stock, fingers at 1,880 of 2,000 picks | Order now, lead time 21 days |
| 17 | MAL-2 pressure transmitter calibration due 2026-12-15 and blocks the airlock when overdue | Schedule this week |
| 18 | Andrew+ pipette calibration overdue since 2026-11-30 | Manual sample preparation until calibrated |
| 19 | Contact time, purge time, out-of-storage time and dispensed hold time are site assumptions | Confirm against the site's validation studies |
