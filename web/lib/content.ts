// All page content lives here so the UI components stay presentational.
// IDs, times, durations and targets are examples to discuss, not measured site data.

export type Area = "wh" | "mfg" | "qc" | "qa";

export const AREAS: Record<Area, { name: string; systems: string; people: string }> = {
  wh: { name: "Warehouse", systems: "ERP, WMS, WCS", people: "Dock team, operators" },
  mfg: { name: "Manufacturing", systems: "MES, eBR", people: "Line operators" },
  qc: { name: "QC lab", systems: "LIMS, lab orchestrator", people: "Sample coordinator, reviewers" },
  qa: { name: "QA", systems: "QMS, disposition", people: "QA" },
};

// ---------- The five rules ----------

export const RULES = [
  { title: "Each area keeps its system of record", body: "WMS, MES and LIMS stay in charge of their own data and signatures. Nothing new takes their place." },
  { title: "Connect once, through a shared backbone", body: "Each system gets one adapter to a shared event backbone, using one data model. Links inside an area stay on the standards they already use." },
  { title: "Move work as task-level transport orders", body: "“Move cart C from A to B by 14:00.” Any qualified carrier can do it, whether a robot of any vendor, an AGV or a person." },
  { title: "Sign where custody changes teams", body: "The sender releases, the receiver accepts, and both e-sign. Steps in between, such as doors and airlocks, are recorded automatically." },
  { title: "Plan every failure; people decide quality", body: "Each exception has a first owner and an escalation path. Disposition, accept or reject, and deviations stay with trained people." },
];

// ---------- The brief's seven deliverables as a 10-minute talk ----------

export const TALK = [
  { tag: "Opening", time: "1 min", title: "Problem and five rules", body: "Three areas, three separate ecosystems; one way to connect them.", href: "/brief" },
  { tag: "Use case", time: "1 min", title: "Warehouse to cleanroom, live", body: "Kardex, YuMi mobile manipulator, airlock MAL-2 and Sterimove under one fleet, every message visible.", href: "/" },
  { tag: "Deliverable 1", time: "1.5 min", title: "System diagram", body: "Three levels, one backbone, three small new parts. Red numbers mark missing standards.", href: "/system" },
  { tag: "Deliverable 2", time: "2 min", title: "End-to-end workflow", body: "The brief's eight steps, from production order to released result, with the warehouse in depth.", href: "/flow" },
  { tag: "Deliverable 3", time: "1.5 min", title: "Two exceptions", body: "A lot goes on hold while in transit. A robot fails while carrying a time-critical sample.", href: "/exceptions" },
  { tag: "Deliverables 4, 5", time: "1.5 min", title: "First pilot and roadmap", body: "Twelve weeks on one line with robots already on site; then the whole site, a second site and industry.", href: "/pilot" },
  { tag: "Deliverable 6", time: "1 min", title: "People and change", body: "One owner for the whole flow, a new flow controller role, and training proven by doing.", href: "/people" },
  { tag: "Deliverable 7", time: "1 min", title: "Recommendations", body: "Eight asks to suppliers and industry groups, starting with five missing connections.", href: "/standards" },
];

// ---------- Checkpoints ----------

export type Checkpoint = {
  id: string;
  name: string;
  where: string;
  handover: "1" | "2" | "3" | "R";
  area: Area;
  signer: string;
  automated?: boolean;
  checks: string[];
  record: string;
};

export const CHECKPOINTS: Checkpoint[] = [
  {
    id: "1a",
    name: "Release cart",
    where: "Kardex pick station, warehouse",
    handover: "1",
    area: "wh",
    signer: "Warehouse operator, e-signature in WMS (SAP EWM)",
    checks: ["Cart CART-W-07 and seal T-77104 scanned", "Both lots scanned and still released", "FEFO order kept"],
    record: "The signature stays in WMS. A “departing” EPCIS event goes on the backbone, WMS raises TO-004181 and the MoMa leaves on signature.",
  },
  {
    id: "1b",
    name: "Airlock, automated cycle",
    where: "Automated airlock MAL-2, CNC to Grade D",
    handover: "1",
    area: "mfg",
    signer: "No signature; the airlock PLC records the cycle",
    automated: true,
    checks: ["Outer door opens only with the inner door closed", "Spray, wipe and unpack steps each pass", "Items placed on clean-side cart CART-D-03"],
    record: "The building adapter publishes the cycle record with cycle ID, pass or fail for each step, door events and carrier IDs.",
  },
  {
    id: "1c",
    name: "Accept at line or machine",
    where: "Line 2 place of use, or the machine infeed",
    handover: "1",
    area: "mfg",
    signer: "Line operator, e-signature in MES",
    checks: ["Seal and lots scanned", "Quantity and out-of-storage time within limit", "Lot status checked a third time, at use"],
    record: "The signature stays in MES. An “accepting” event closes handover 1 and WMS moves the stock to line-side.",
  },
  {
    id: "2a",
    name: "Release sample",
    where: "Line 2 sample point",
    handover: "2",
    area: "mfg",
    signer: "Line operator, e-signature in MES",
    checks: ["Sealed container in the locked, logged box", "Sample and seal scanned", "Temperature logger running"],
    record: "Sample, batch and seal IDs, time sampled, signature in MES, carrier ID.",
  },
  {
    id: "2b",
    name: "Accept sample",
    where: "At-line lab or QC sample receipt",
    handover: "2",
    area: "qc",
    signer: "QC sample coordinator, e-signature in LIMS",
    checks: ["Seal intact", "Temperature in range for the whole trip", "Time since sampling within hold time"],
    record: "Accepted in LIMS and the lab clock starts, or rejected with a reason.",
  },
  {
    id: "3",
    name: "Approve result",
    where: "LIMS",
    handover: "3",
    area: "qc",
    signer: "QC reviewer, e-signature in LIMS",
    checks: ["Second-person review", "Specification check", "Linked to the sample's custody events"],
    record: "The result goes to MES, eBR and QA. QA disposition changes the lot status in ERP and WMS.",
  },
  {
    id: "Ra",
    name: "Release returns",
    where: "Line-side return point",
    handover: "R",
    area: "mfg",
    signer: "Line operator, e-signature in MES",
    checks: ["Containers scanned", "Remaining quantity recorded", "Sealed"],
    record: "Container and lot IDs, returned quantity, seal, signature in MES.",
  },
  {
    id: "Rb",
    name: "Accept returns",
    where: "Warehouse returns bench",
    handover: "R",
    area: "wh",
    signer: "Warehouse operator, e-signature in WMS",
    checks: ["Seal, label and quantity", "Container condition", "Stock or quarantine decision"],
    record: "Both signatures and the stock or quarantine decision.",
  },
];

// ---------- Workflow: the brief's eight steps ----------

export const TRIGGERS = [
  "ERP process order",
  "MES material request",
  "WMS pick and kit",
  "Transport order",
  "eBR sampling step",
  "LIMS test",
  "QA disposition",
  "Lot status in WMS",
];

export const STEPS: { n: number; step: string; what: string; by: string; signed: string; cp?: boolean }[] = [
  { n: 1, step: "Manufacturing needs items", what: "ERP releases process order 24-117. MES schedules it and sends WMS a material request for each staging step, with a needed-by time. Spare parts come the same way from a maintenance order.", by: "ERP process order, MES schedule", signed: "Material request in MES" },
  { n: 2, step: "Warehouse prepares, asks a robot", what: "SAP EWM allocates released lots by FEFO. The Kardex presents the tray, the YuMi MoMa picks the two dispensed octreotide containers (KC-40, 0.133 and 0.134 kg) onto cart CART-W-07, and the cart is sealed. The operator scans everything and signs the release; WMS raises the transport order.", by: "MES material request", signed: "1a · release signed in WMS; “departing” event", cp: true },
  { n: 3, step: "Robot travels through doors, lifts, airlock", what: "Fleet management assigns a carrier qualified for every zone on the route, by priority. The building adapter runs airlock MAL-2 (spray, wipe, unpack), then the items go onto the clean-side cart for the Sterimove.", by: "Transport order", signed: "1b · airlock cycle recorded automatically", cp: true },
  { n: 4, step: "Delivers to the line, or loads a machine", what: "The line operator scans the seal and lots, checks out-of-storage time and accepts. When a robot loads a machine, the machine's scanner and MES check identity, and the operator signs the eBR step.", by: "Robot arrival", signed: "1c · accept signed in MES; “accepting” event", cp: true },
  { n: 5, step: "Sample taken", what: "The eBR sampling step logs the sample in LIMS, prints its label and raises a transport order. Destination and priority come from the LIMS test plan. In-line PAT sends results directly, with nothing to carry.", by: "eBR sampling step", signed: "2a · release signed in MES", cp: true },
  { n: 6, step: "Robot takes sample to the lab", what: "A sample robot with a locked, temperature-logged box goes to the at-line lab or central QC. Hold-time-limited samples travel as P1.", by: "Transport order", signed: "Arrival event with the trip's temperature data" },
  { n: 7, step: "Lab plans and tests", what: "QC accepts the sample in LIMS and the lab clock starts. LIMS schedules the tests, and the lab orchestrator runs preparation and instruments over SiLA 2 and LADS.", by: "Sample accepted", signed: "2b · accept signed in LIMS; raw data as AnIML or Allotrope", cp: true },
  { n: 8, step: "Results and status shared", what: "A reviewer approves in LIMS. The result goes to MES, eBR and QA. QA's disposition changes the lot status in ERP and WMS, and anyone with access can see the whole chain in the batch timeline.", by: "Result approved", signed: "3 · approval signed in LIMS; status event", cp: true },
];

export const VARIANTS = [
  { title: "A robot loads a filling or packaging line", body: "The robot docks at the line's infeed, outside the isolator or RABS. Material enters Grade A only through the line's own validated transfer. Robot and line agree “ready to receive” and “load complete” over OPC UA and PackML states. No standard exists for this yet (gap 3)." },
  { title: "At-line, on-line, in-line or central lab", body: "The LIMS test plan picks the destination. The at-line lab gets short P1 trips and the central lab gets regular runs. In-line PAT moves no sample. The analyzer sends results over OPC UA to MES and LIMS." },
  { title: "Incoming-material samples", body: "Samples from the warehouse sampling booth go to QC on the same sample contract (handover 2). Warehouse-to-lab moves need no new design." },
  { title: "Spare parts and consumables", body: "A maintenance order raises a WMS delivery to the machine. It uses the same transport order, and is P1 if the line is down." },
];

// Custody: a fixed chain of states for every transport order.
export const LIFECYCLE = [
  { name: "Requested", who: "WMS, MES or LIMS", what: "The requesting system raises one transport order with items, route, priority and needed-by time. In the use case, WMS raises TO-004181 for cart CART-W-07.", signed: false, exits: ["carrier"] },
  { name: "Assigned", who: "Fleet management", what: "One queue, one priority policy. The order goes to a carrier qualified for every zone on its route, here the YuMi MoMa.", signed: false, exits: ["carrier"] },
  { name: "Released", who: "Sender scans and e-signs", what: "The warehouse operator scans cart, seal and both lots and signs in WMS (1a). WMS blocks wrong, expired or unreleased lots before this point.", signed: true, exits: ["rejected", "diverted"] },
  { name: "In transit", who: "Fleet management, carrier", what: "The cart is sealed. Fleet management sends VDA 5050 orders and asks the building adapter for doors and the airlock.", signed: false, exits: ["hold", "diverted", "carrier"] },
  { name: "Airlock", who: "Building adapter, airlock PLC", what: "Airlock MAL-2 runs spray, wipe and unpack, then moves the items onto the clean-side cart. The cycle record is published automatically (1b).", signed: false, exits: ["hold"] },
  { name: "Arrived", who: "Carrier at the place of use", what: "The Sterimove waits at Line 2. A 10-minute acceptance timer starts in the site orchestrator.", signed: false, exits: ["hold", "carrier"] },
  { name: "Accepted", who: "Receiver scans and e-signs", what: "The line operator checks seal, lots, quantity and out-of-storage time, then signs in MES (1c).", signed: true, exits: ["rejected"] },
  { name: "Closed", who: "Custody record", what: "The closing event is archived with the ones before it. WMS moves the stock to line-side; the robots return and charge.", signed: false, exits: [] },
] as const;

export const EXCEPTIONS = {
  hold: { name: "On hold", when: "Fire alarm or fault, for example an airlock spray-cycle fault", then: "Resumes with the seal unbroken; the cycle restarts from spraying", owner: "Flow controller" },
  diverted: { name: "Diverted", when: "The lot went on hold in transit", then: "The cart goes to quarantine point Q1 and is accepted into blocked stock", owner: "Warehouse lead" },
  carrier: { name: "Carrier changed", when: "Robot fault, or no qualified robot in time", then: "Another robot or a person takes over. Signed, same order", owner: "Flow controller" },
  rejected: { name: "Rejected", when: "Wrong lot at release; seal, temperature or hold time at acceptance", then: "With a reason; QA opens a deviation if needed", owner: "Sender or receiver" },
} as const;

export const OWNERS = [
  { area: "wh" as Area, title: "Warehouse", us: true, does: "Receive, put away into the Kardex, pick by FEFO onto the cart, release, take returns.", signs: "1a release, Rb accept", first: "Warehouse operator, then warehouse lead" },
  { area: "mfg" as Area, title: "Manufacturing", us: false, does: "Requests material, accepts at the line or machine, samples, closes out orders.", signs: "1c accept, 2a release, Ra release", first: "Line operator, then shift lead" },
  { area: "qc" as Area, title: "QC lab", us: false, does: "Receives samples, runs preparation and instruments through the orchestrator, reviews results.", signs: "2b accept, 3 approve", first: "QC sample coordinator, then lab lead" },
  { area: "qa" as Area, title: "Across the site", us: false, does: "The flow controller watches every order on the flow board. QA owns the custody procedure and disposition.", signs: "QA disposition into ERP and WMS", first: "Flow controller for robots, doors and alarms" },
];

// ---------- The focused use case ----------

export const USE_CASE = {
  title: "From warehouse to cleanroom manufacturing and back",
  source: "Hackathon background deck, slide 59",
  order: "Process order 24-117, staging 2 of 3, to Line 2",
};

export const EQUIPMENT: { name: string; model: string; vendor: string; role: string; link: string }[] = [
  { name: "Automated storage", model: "Kardex Remstar vertical lift module (VLM)", vendor: "Kardex", role: "The order is placed via SAP EWM; the Kardex brings the tray to its access opening and presents the materials.", link: "WCS, e.g. Kardex Power Pick" },
  { name: "Mobile manipulator (MoMa)", model: "ABB YuMi IRB 14000 dual-arm robot on a mobile base", vendor: "ABB", role: "Picks dispensed kit containers (KC-40, at most 0.45 kg each; rated 0.5 kg per arm, 50 mm grip) from the Kardex tray onto the cart docked to it, then moves the cart to the airlock. Drums and cartons go by pallet AMR.", link: "VDA 5050 from fleet management" },
  { name: "Warehouse AMR", model: "Omron LD-90 with a roller top (699 x 500 x 383 mm, 90 kg payload)", vendor: "Omron", role: "Carries totes of released stock inside the warehouse. In the run it restocks the dispensing booth WH-SAMP with KC-40 kit containers for the next kit, in the west aisle, while the MoMa delivers.", link: "VDA 5050 from fleet management" },
  { name: "Automated airlock", model: "Airlock MAL-2 with interlocked doors, transfer table, spray and wipe stations", vendor: "Site equipment", role: "Unloads the cart, sprays disinfectant, wipes, removes the outer layer and puts the items on the clean-side cart.", link: "OPC UA to the airlock PLC" },
  { name: "Cleanroom AMR", model: "Stäubli Sterimove (804 x 701 x 575 mm, stainless, Grade A to D)", vendor: "Stäubli", role: "Docks under the clean-side cart and carries it to the place of use at Line 2.", link: "VDA 5050 from fleet management" },
];

export const LAB_EQUIPMENT: { model: string; role: string }[] = [
  { model: "Omron LD-90 mobile base", role: "Mobile platform in the LAPP lab pilot" },
  { model: "EngRoTec mobERT with an Omron TM cobot", role: "Mobile manipulator for labware handling, integrated over SiLA 2" },
  { model: "Waters Andrew+ pipetting robot", role: "Sample preparation" },
  { model: "Biosero Green Button Go scheduler", role: "Lab orchestration across instruments" },
  { model: "PAL Robotics TIAGo++", role: "Prototype mobile manipulator" },
];

// ---------- Warehouse: automation and logistics ----------

export type StackLayer = { level: string; name: string; items: { k: string; t: string; s: string; isNew?: boolean }[] };

export const WH_STACK: StackLayer[] = [
  { level: "People", name: "Custody app, flow board", items: [{ k: "Custody app", t: "Custody app", s: "1a and 1c signatures, written into WMS and MES", isNew: true }] },
  { level: "L4", name: "Enterprise", items: [{ k: "ERP", t: "ERP, SAP S/4HANA", s: "Talks to each area only through its level-3 system, both ways" }] },
  { level: "Shared", name: "Backbone", items: [{ k: "Backbone", t: "Shared event backbone", s: "Custody, status and transport events; custody record", isNew: true }] },
  {
    level: "L3",
    name: "Operations",
    items: [
      { k: "WMS", t: "WMS", s: "SAP EWM for stock, FEFO and tasks" },
      { k: "MES", t: "MES", s: "Request, 1c acceptance" },
      { k: "LIMS", t: "LIMS with QM", s: "Inspection lots, samples, results" },
      { k: "Fleet", t: "Fleet management", s: "One queue, three vendors" },
      { k: "Orchestrator", t: "Site orchestrator", s: "Timers, lot holds", isNew: true },
    ],
  },
  {
    level: "L2",
    name: "Control",
    items: [
      { k: "WCS", t: "WCS", s: "Kardex control, e.g. Power Pick" },
      { k: "Airlock PLC", t: "Airlock PLC", s: "Doors, interlock, cycle steps" },
      { k: "Lab", t: "Lab orchestrator", s: "Runs instruments over SiLA 2, LADS" },
    ],
  },
  {
    level: "L1",
    name: "Robots and equipment",
    items: [
      { k: "Kardex VLM", t: "Kardex VLM", s: "Remstar vertical lift module" },
      { k: "YuMi MoMa", t: "YuMi MoMa", s: "ABB YuMi IRB 14000, mobile base" },
      { k: "Sterimove", t: "Sterimove", s: "Stäubli cleanroom AMR" },
    ],
  },
];

export type Connection = { n: number; from: string; to: string; msg: string; std: string; owner: string; gap?: number; erp?: "down" | "up" };

export const WH_CONNECTIONS: Connection[] = [
  { n: 1, from: "ERP", to: "MES", msg: "Process order 24-117 released", std: "ISA-95 (B2MML)", owner: "Supply chain, manufacturing", erp: "down" },
  { n: 2, from: "MES", to: "WMS", msg: "Material request for staging 2 of 3, two lines, needed by 14:00", std: "ISA-95 (B2MML); production material request in EWM", owner: "Manufacturing, warehouse" },
  { n: 3, from: "WMS", to: "WCS", msg: "Warehouse task to pick two lines from the Kardex onto CART-W-07", std: "Vendor connector (EWM to Power Pick)", owner: "Warehouse" },
  { n: 4, from: "WCS", to: "Kardex VLM", msg: "Bring tray 14 to the access opening; confirm presented", std: "Kardex machine control", owner: "Warehouse, engineering" },
  { n: 5, from: "WMS", to: "Fleet", msg: "Transport order for the MoMa with CART-W-07 to KDX", std: "Transport order (JSON) over the backbone", owner: "Warehouse", gap: 1 },
  { n: 6, from: "Fleet", to: "YuMi MoMa", msg: "Drive to KDX, pick actions, state back", std: "VDA 5050 over MQTT", owner: "Engineering" },
  { n: 7, from: "WCS", to: "Fleet", msg: "Tray presented, the MoMa may reach in; pick complete", std: "No standard yet for the robot to machine handshake", owner: "Warehouse, engineering", gap: 3 },
  { n: 8, from: "Custody app", to: "WMS", msg: "1a · scans and e-signature, “released to transport”", std: "Custody app; Part 11, Annex 11", owner: "Warehouse" },
  { n: 9, from: "WMS", to: "Backbone", msg: "“departing” custody event; TO-004181 KDX → AL-OUT", std: "EPCIS 2.0; transport order (JSON)", owner: "Warehouse; QA owns the content", gap: 5 },
  { n: 10, from: "WMS", to: "ERP", msg: "Goods movement of picked stock toward the production supply area", std: "ISA-95 (B2MML); standard S/4HANA to EWM integration", owner: "Warehouse", erp: "up" },
  { n: 11, from: "Fleet", to: "Airlock PLC", msg: "Request MAL-2; door states; spray, wipe, unpack steps", std: "OPC UA", owner: "Engineering, facilities", gap: 2 },
  { n: 12, from: "Airlock PLC", to: "Backbone", msg: "1b cycle record with cycle ID, each step pass or fail", std: "OPC UA to EPCIS 2.0 (building adapter)", owner: "Facilities; QA owns the content" },
  { n: 13, from: "WMS", to: "Fleet", msg: "TO-004182 for CART-D-03, AL-IN → L2", std: "Transport order (JSON)", owner: "Warehouse", gap: 1 },
  { n: 14, from: "Fleet", to: "Sterimove", msg: "Dock under CART-D-03, drive to L2, state back", std: "VDA 5050 over MQTT", owner: "Engineering" },
  { n: 15, from: "Custody app", to: "MES", msg: "1c · accept with scans and e-signature", std: "Custody app; Part 11, Annex 11", owner: "Manufacturing" },
  { n: 16, from: "MES", to: "WMS", msg: "Accepted, so the stock is now at line-side", std: "ISA-95 (B2MML)", owner: "Manufacturing, warehouse" },
  { n: 17, from: "MES", to: "ERP", msg: "Production confirmation and material consumption for order 24-117", std: "ISA-95 (B2MML)", owner: "Manufacturing", erp: "up" },
  { n: 18, from: "LIMS", to: "ERP", msg: "Usage decision with the lot status QA decided", std: "ISA-95 (B2MML); QM inspection lot", owner: "QC, QA", erp: "up" },
  { n: 19, from: "ERP", to: "WMS", msg: "Lot status change, e.g. QA hold on L2402-11", std: "ISA-95 (B2MML); status event on the backbone", owner: "QA, warehouse", erp: "down" },
  { n: 20, from: "Orchestrator", to: "Fleet", msg: "Divert TO-004181 to quarantine point Q1", std: "Transport order (JSON)", owner: "IT/OT; rules set by the flow board" },
];

export const ERP_LINKS = [
  { l3: "MES", area: "Manufacturing", down: "Process order, with material master, BOM and recipe", up: "Production confirmation and material consumption" },
  { l3: "WMS (SAP EWM)", area: "Warehouse", down: "Deliveries and lot status", up: "Goods movements for receipt, transfer to production supply and issue" },
  { l3: "LIMS with QM", area: "QC lab", down: "Inspection lot when material arrives or a batch is sampled", up: "Usage decision with the lot status QA decided" },
];

export const ERP_MES_LINE = "ERP and MES do the same kind of job one level apart. Each issues orders and keeps its own records; neither is the hub.";

export const WH_FLOW: { n: string; title: string; who: string; body: string; robot: string; signed?: boolean }[] = [
  { n: "W1", title: "Goods receipt", who: "ERP, WMS, dock team", body: "Received against the purchase order. GS1 labels printed.", robot: "Pallet from the dock to quarantine." },
  { n: "W2", title: "Quarantine", who: "WMS", body: "Every lot starts blocked. The sampling booth sends the incoming sample to QC on the sample contract.", robot: "Blocked stock cannot be picked." },
  { n: "W3", title: "QA release", who: "LIMS, QA, ERP, WMS", body: "QA disposition sets the lot status in ERP; WMS follows. Handover 3 loops back here.", robot: "Status checked again at pick, 1a and use." },
  { n: "W4", title: "Put away", who: "WMS, WCS", body: "Drums and cartons to pallet racking, small containers to the Kardex, slotted by storage condition and expiry so FEFO picking is possible.", robot: "No signature, because it stays inside the area." },
  { n: "W5", title: "Dispense into KC-40", who: "Dispensing operator, WMS", body: "Against the planned order, the octreotide acetate is weighed into two KC-40 containers, potency-adjusted to 50.0 g octreotide each (59.0 g of L2402-11, 58.0 g of L2410-05), double-bagged and buffered in Kardex tray 14 for up to 24 h. The bulk API stays in the −20 °C freezer.", robot: "By the carrier rule, a KC-40 up to 0.45 kg gross goes with the YuMi; anything heavier goes on a pallet AMR." },
  { n: "W6", title: "Order via EWM", who: "MES, WMS", body: "The MES material request becomes a warehouse task for the Kardex, with FEFO lots and the dispensed handling units allocated.", robot: "WMS raises a transport order for the MoMa." },
  { n: "W7", title: "Kardex presents", who: "WCS, Kardex VLM", body: "The lift brings tray 14 to the access opening and extends it.", robot: "WCS tells fleet management the tray is ready." },
  { n: "W8", title: "MoMa picks to the cart", who: "Fleet, YuMi MoMa", body: "The YuMi picks HU-24117-01 and HU-24117-02, one per grasp, onto CART-W-07, docked to it. Each GS1 DataMatrix is scanned against the pick list.", robot: "The cart is sealed with T-77104." },
  { n: "1a", title: "Release the cart", who: "Warehouse operator, WMS", body: "Scan cart, seal and lots, then sign in WMS. Lot status is checked again here.", robot: "The MoMa leaves for airlock MAL-2 on signature.", signed: true },
  { n: "1b", title: "Airlock MAL-2", who: "Fleet, building adapter", body: "Items off the cart, spray, wipe, outer layer removed, onto CART-D-03. Recorded automatically.", robot: "The Sterimove carries on to Line 2 (1c)." },
  { n: "Rb", title: "Returns", who: "Operator, WMS", body: "Empty carts come back with the MoMa. Partial containers return sealed, then go to stock or quarantine.", robot: "Signed accept at the returns bench.", signed: true },
];

export const WH_RULES = [
  "WMS assigns each kit line to a carrier. A KC-40 container up to 0.45 kg gross goes with the YuMi MoMa (rated 0.5 kg per arm, 50 mm grip); drums and cartons go on a pallet AMR through pallet airlock MAL-1.",
  "Only QA-released lots can be picked or released. Status is checked at pick, at release (1a) and again at use on the line.",
  "A lot put on hold reaches every open transport order within seconds, and the cart is diverted to quarantine point Q1 (exception A).",
  "FEFO is enforced at pick. A different lot blocks the pick unless the warehouse lead overrides it with a reason.",
  "Temperature-controlled materials ride in insulated containers with a logger. The out-of-storage limit is checked at 1c.",
  "Warehouse robots stop at the airlock. Only robots qualified for the clean side, such as the Sterimove, go further.",
  "Forklift aisles, robot routes and holding points are mapped into ISO 3691-4 operating zones, with right of way for people.",
];

export const WH_KPIS = [
  { name: "On-time line supply", def: "Share of material orders accepted at 1c before their needed-by time", target: "98%" },
  { name: "Pick accuracy", def: "Lines picked with every lot scan-verified, first time", target: "100%" },
  { name: "Dock-to-line time", def: "Median time from 1a release to 1c accept", target: "Baseline, then down" },
  { name: "Kardex access time", def: "Warehouse task created to tray presented", target: "To agree" },
  { name: "MoMa first-time pick", def: "Picks completed without a retry or a person stepping in", target: "To agree" },
  { name: "Airlock first pass", def: "Airlock cycles passing every step first time, and median cycle time", target: "To agree" },
  { name: "Return turnaround", def: "Time from return release to stock or quarantine decision", target: "Same shift" },
  { name: "Exceptions", def: "Per 100 transport orders, and median time to resolve", target: "15 min median" },
];

// ---------- Handovers ----------

export type Handover = {
  id: "1" | "2" | "3" | "R";
  title: string;
  route: string;
  from: Area;
  to: Area;
  rows: [string, string][];
};

export const HANDOVERS: Handover[] = [
  {
    id: "1", title: "Materials", route: "Warehouse to manufacturing", from: "wh", to: "mfg",
    rows: [
      ["Checkpoints", "1a is the release of the picked, sealed cart (signed in WMS). 1b is the automated airlock cycle at MAL-2, recorded without a signature. 1c is the accept at Line 2 or at the machine infeed (signed in MES)."],
      ["Requested by", "MES, when the process order's staging step is due. SAP EWM turns the request into Kardex picks and raises the transport orders."],
      ["Priority set by", "The MES needed-by time. The manufacturing shift lead can raise it to P1 for line-stop risk, with a reason."],
      ["Released by", "The warehouse operator scans cart CART-W-07, seal T-77104 and every lot. WMS blocks unreleased, expired or wrong lots. E-signature in WMS."],
      ["Carried by", "The YuMi MoMa tows the cart to the airlock. After the cycle, the Stäubli Sterimove carries clean-side cart CART-D-03 to Line 2. A person with the app can take over at any point."],
      ["Accepted by", "The line operator scans seal and lots in MES, checks quantity and out-of-storage time, and e-signs. For machine loading, the machine scanner and MES check identity."],
      ["Proof in the record", "Lot, cart and seal IDs; both signatures; the airlock cycle record; time at each checkpoint; carrier IDs"],
      ["Who is updated", "WMS (stock is now line-side), MES and eBR (material staged), and the warehouse lead if it is rejected"],
      ["Agreed between", "Warehouse and manufacturing teams"],
    ],
  },
  {
    id: "2", title: "Sample", route: "Manufacturing or warehouse to QC lab", from: "mfg", to: "qc",
    rows: [
      ["Checkpoints", "2a is the release at the sample point. 2b is the accept at the at-line lab or at QC sample receipt."],
      ["Requested by", "MES at the eBR sampling step. It logs the sample in LIMS, prints the label and raises the transport order. LIMS sets the destination from the test plan."],
      ["Priority set by", "LIMS, from the test plan. Release-critical or hold-time-limited samples are P1, routine ones P2. The QC lab lead can re-prioritise."],
      ["Released by", "The line operator puts the sealed container in the locked, temperature-logged box, scans sample and seal, and e-signs in MES."],
      ["Carried by", "A sample robot, or a person with the same app if no robot can make the hold time (exception B)"],
      ["Accepted by", "The QC sample coordinator checks the seal, temperature for the whole trip and time since sampling in LIMS, then accepts (the lab clock starts) or rejects with a reason."],
      ["Proof in the record", "Sample, batch and seal IDs; time sampled; transit temperature and duration; both signatures; carrier"],
      ["Who is updated", "LIMS (received, queued), MES and eBR (sample in the lab), and QA only on rejection or excursion"],
      ["Agreed between", "Manufacturing and QC lab teams; warehouse and QC for incoming samples"],
    ],
  },
  {
    id: "3", title: "Result", route: "QC lab to manufacturing, QA and warehouse", from: "qc", to: "wh",
    rows: [
      ["Checkpoints", "3 is the result approval in LIMS. eBR receives it, and the QA disposition sets the lot status in ERP and WMS."],
      ["Requested by", "LIMS, when testing is complete. Inside the lab, the orchestrator runs preparation and instruments over SiLA 2 and LADS, and data comes back as AnIML or Allotrope."],
      ["Priority set by", "Inherits the sample's class"],
      ["Released by", "QC reviewer, with second-person review and e-signature in LIMS"],
      ["Accepted by", "MES and eBR record the result against the batch step; QA reviews it for disposition."],
      ["Proof in the record", "Result, specification check, approver, and a link to the sample's custody events from handover 2"],
      ["Who is updated", "Manufacturing (next step or batch release), QA, and WMS, where the lot status changes and handover 1 checks it next time."],
      ["Agreed between", "QC lab, manufacturing and QA, with the warehouse for lot status"],
    ],
  },
  {
    id: "R", title: "Returns", route: "Manufacturing back to warehouse", from: "mfg", to: "wh",
    rows: [
      ["Checkpoints", "Ra is the release at the line-side return point. Rb is the accept at the warehouse returns bench."],
      ["Requested by", "MES at order close-out (partial containers, unused material), or the line operator for empty carts. WMS raises the transport order."],
      ["Priority set by", "P4 by default. Raised to P3 when line-side space runs short."],
      ["Released by", "The line operator scans containers, records the remaining quantity, seals, and e-signs in MES for anything going back to stock."],
      ["Carried by", "Any qualified robot, usually on its way back from a delivery"],
      ["Accepted by", "The warehouse operator checks seal, label, quantity and container condition in WMS, then puts the item back in stock, or in quarantine if anything is in doubt."],
      ["Proof in the record", "Container and lot IDs, returned quantity, seal, both signatures, and the stock or quarantine decision"],
      ["Who is updated", "WMS (stock and status), MES and eBR (material balance for the batch)"],
      ["Agreed between", "Manufacturing and warehouse teams"],
    ],
  },
];

export const CONTRACT_TERMS = [
  "The handover point and its holding point",
  "The item, its GS1 labels and its seal",
  "The time window and priority rule",
  "How it is confirmed (scan and e-signature on both sides)",
  "Conditions such as temperature, hold time and out-of-storage time",
  "Which carriers are allowed (robot types, or a person)",
  "The custody event, its fields and IDs",
  "What counts as a reject, and where rejects go",
  "Who to call, and the downtime fallback",
];

// ---------- System ----------

export const SYSTEMS: { name: string; eg?: string; does: string; owner: string; change: string; isNew?: boolean; wh?: boolean }[] = [
  { name: "ERP", eg: "e.g. SAP S/4HANA", does: "Production plan and process orders, material and batch master data, purchasing, lot status after the QA decision", owner: "Supply chain; QA for status", change: "None; existing interfaces" },
  { name: "WMS", eg: "e.g. SAP EWM", does: "Stock, locations, picking, staging, lot status checks, signatures at 1a and at returns", owner: "Warehouse", change: "Configuration, plus one adapter for transport orders and events", wh: true },
  { name: "WCS", eg: "e.g. Kardex Power Pick", does: "Drives the Kardex lift and tray from WMS warehouse tasks", owner: "Warehouse", change: "Existing vendor connector to EWM", wh: true },
  { name: "MES and eBR", does: "Running process orders, recipes, equipment status, material requests, line-side acceptance, sampling step, electronic batch record", owner: "Manufacturing", change: "Configuration, plus one adapter" },
  { name: "LIMS and lab orchestration", does: "Sample login, test plans, scheduling, receipt, results, review. The orchestrator runs the instruments.", owner: "QC", change: "One adapter; orchestrator on SiLA 2 and LADS" },
  { name: "QMS", does: "Deviations, CAPA, change control", owner: "QA", change: "An API that opens a deviation from an exception" },
  { name: "Asset management", eg: "e.g. SAP PM, EAM / CMMS", does: "Equipment, maintenance and calibration plans, maintenance orders and spare-part reservations. Publishes the equipment gate MES checks before each step.", owner: "Engineering; QA releases GMP equipment", change: "Publish equipment status on the backbone" },
  { name: "Identity and training", does: "People, roles and training records. Decides who may sign which checkpoint.", owner: "HR, QA for training", change: "Read access for the custody app" },
  { name: "Fleet management", does: "One queue for all transport orders. It picks robots by zone and priority, and handles traffic, doors, lifts and charging.", owner: "Engineering", change: "A VDA 5050 master control, or the existing fleet manager plus an adapter", wh: true },
  { name: "Local equipment control", does: "Safe control of robots, lines, instruments, doors, lifts and airlocks. Interlocks stay here.", owner: "Engineering, facilities, QC", change: "OPC UA adapters where missing" },
  { name: "Event backbone", does: "Carries custody, status and transport events between areas, on topics by ISA-95 level (site, area, line)", owner: "IT/OT", change: "An on-prem broker", isNew: true, wh: true },
  { name: "Custody record and batch timeline", does: "Archives every custody event, append-only, and shows the whole chain for a batch", owner: "IT/OT runs it; QA owns its content", change: "New, validated", isNew: true, wh: true },
  { name: "Site orchestrator", does: "Watches the contracts through acceptance timers, lot-hold diversion and exception routing. It holds no master data and signs nothing.", owner: "IT/OT; the flow board sets its rules", change: "New, rule-based", isNew: true },
  { name: "Custody app", does: "One three-tap screen to release, accept or reject anywhere. It writes the signature into the system that owns the step.", owner: "IT/OT", change: "New, validated", isNew: true, wh: true },
];

export const OLD_AND_NEW = [
  "Older fleets and devices join through a translation adapter, as in the ISPE Plug & Produce principles. The existing warehouse robots keep their own fleet manager.",
  "Doors without a network interface get an I/O module behind an OPC UA gateway.",
  "For a system that can't send events, its adapter checks it regularly and publishes the changes.",
  "When a system is replaced, only its adapter changes. The contracts and the data model stay.",
  "ERP, WMS, MES, LIMS and QMS as systems of record, the existing fleet manager, the building control system, and instruments that already speak SiLA 2 or LADS are used as they are.",
];

export const HIERARCHY = [
  { level: "7–6", name: "Service, procedure", body: "ERP, MES and LIMS (the batch, the test plan, the chromatography run)" },
  { level: "5", name: "Task", body: "The transport order. Handover contracts, fleet management and the site orchestrator all work at this level.", hit: true },
  { level: "4", name: "Subtask", body: "Vendor fleet managers and the lab orchestrator (dock, pick, place, labware transfer)" },
  { level: "3–1", name: "Motion, actuators", body: "Each vendor's own controllers. Nobody outside the fleet touches these." },
];

export const IDENTITY = [
  { obj: "Material lot", id: "GTIN plus lot number (GS1)", on: "GS1 DataMatrix label" },
  { obj: "Cart, tote, pallet, sample box", id: "GRAI for returnable carts and totes, SSCC for pallets", on: "Label, optional RFID" },
  { obj: "Seal", id: "Seal number", on: "Tamper-evident seal" },
  { obj: "Sample", id: "LIMS sample ID, linked to batch and step", on: "Label printed at sampling" },
  { obj: "Location", id: "GLN with extension, mapped to ISA-95 site, area, line", on: "Location labels, robot maps" },
  { obj: "Transport order", id: "Order ID", on: "Every event about the move" },
  { obj: "Person, robot", id: "User ID; asset ID", on: "Badge and login; fleet management" },
];

export const SOURCES = [
  { info: "Material and batch master, process orders", src: "ERP", store: "ERP database; ISA-95 (B2MML) messages", read: "Planners in ERP; MES and WMS by message" },
  { info: "Lot QA status", src: "QA decision, recorded in ERP", store: "ERP; status event on the backbone", read: "WMS and MES enforce it; everyone sees it in the timeline" },
  { info: "Stock, locations, picks", src: "WMS", store: "WMS database", read: "Warehouse in WMS; others in the timeline" },
  { info: "Order execution, eBR, sampling", src: "MES", store: "MES and eBR database", read: "Manufacturing in MES; QA in eBR review" },
  { info: "Samples, test plans, results", src: "LIMS", store: "LIMS; raw data in the lab data system as AnIML or Allotrope", read: "QC in LIMS; MES and QA by message" },
  { info: "Release and accept signatures", src: "The system that owns the step", store: "That system's audit trail (Part 11, Annex 11)", read: "In that system; the event points to it" },
  { info: "Custody events", src: "The system where the event happened", store: "Custody record in append-only EPCIS 2.0 JSON-LD, kept as long as the batch record", read: "QA in the batch timeline; others through one read API" },
  { info: "Transport task, robot position", src: "Fleet management", store: "Fleet database; VDA 5050 state. Operational data, not a GxP record.", read: "Flow controller on the flow board" },
  { info: "Transit temperature", src: "Logger in the container or box", store: "Sensor data inside the arrival event", read: "Receiver at acceptance; QA" },
  { info: "Airlock cycle, door states", src: "Building control system", store: "Building system history; airlock event on the backbone", read: "Engineering; QA for moves between cleanroom grades" },
  { info: "Equipment state", src: "Line control (PLC, SCADA)", store: "OPC UA, PackML states; historian", read: "MES; engineering" },
  { info: "Deviations", src: "QMS", store: "QMS database", read: "QA; area leads" },
];

export const ORDER_JSON = `{
  "orderId": "TO-004181",
  "type": "MATERIAL",
  "requestedBy": { "system": "MES", "ref": "Process order 24-117, staging 2 of 3" },
  "raisedBy": "WMS",
  "priority": "P2",
  "neededBy": "2026-12-08T14:00:00+01:00",
  "items": [
    { "lot": "urn:epc:class:lgtin:4012345.020817.L2410-05", "qty": 0.058, "uom": "KGM" },
    { "lot": "urn:epc:class:lgtin:4012345.020817.L2402-11", "qty": 0.059, "uom": "KGM" }
  ],
  "container": { "id": "urn:epc:id:grai:4012345.00001.CARTW07", "seal": "T-77104" },
  "from": "urn:epc:id:sgln:4012345.00001.KDX",
  "via": ["urn:epc:id:sgln:4012345.00003.MAL-2"],
  "to": "urn:epc:id:sgln:4012345.00002.L2",
  "conditions": { "tempC": [15, 25], "maxOutOfStorageMin": 240 },
  "carriers": ["MOMA", "AMR", "PERSON"],
  "custody": { "release": "WMS", "accept": "MES" }
}`;

export const EVENT_JSON = `{
  "@context": [
    "https://ref.gs1.org/standards/epcis/2.0.0/epcis-context.jsonld",
    { "site": "https://example.org/site-vocab/" }
  ],
  "type": "ObjectEvent",
  "eventTime": "2026-12-08T13:31:07+01:00",
  "eventTimeZoneOffset": "+01:00",
  "action": "OBSERVE",
  "bizStep": "departing",
  "disposition": "in_transit",
  "epcList": ["urn:epc:id:grai:4012345.00001.CARTW07"],
  "quantityList": [
    { "epcClass": "urn:epc:class:lgtin:4012345.020817.L2410-05", "quantity": 0.058, "uom": "KGM" },
    { "epcClass": "urn:epc:class:lgtin:4012345.020817.L2402-11", "quantity": 0.059, "uom": "KGM" }
  ],
  "readPoint": { "id": "urn:epc:id:sgln:4012345.00001.KDX" },
  "bizTransactionList": [
    { "type": "prodorder", "bizTransaction": "urn:example:prodorder:24-117" }
  ],
  "site:transportOrder": "TO-004181",
  "site:checkpoint": "1a",
  "site:seal": "T-77104",
  "site:signature": { "recordIn": "WMS", "user": "wh-op-017", "meaning": "released to transport" },
  "site:carrier": "YUMI-MOMA-1"
}`;

// ---------- Robots ----------

export const ZONES = ["Warehouse", "Corridors, lifts", "Controlled, Grade D", "Grade C", "QC lab"];

export const ZONE_MATRIX: { carrier: string; eg: string; cells: string[] }[] = [
  { carrier: "Warehouse robot", eg: "YuMi MoMa with cart; pallet AMRs", cells: ["Yes", "Yes", "To the airlock only", "No", "No"] },
  { carrier: "Cleanroom robot", eg: "Stäubli Sterimove", cells: ["No", "Yes", "Yes, after the airlock cycle", "Hands over at the airlock", "No"] },
  { carrier: "Sample robot", eg: "Locked, logged box", cells: ["Incoming samples", "Yes", "Pass-out hatch only", "No", "Yes"] },
  { carrier: "Mobile arm (lab)", eg: "mobERT with Omron TM cobot", cells: ["No", "No", "No", "No", "Yes, under the lab orchestrator"] },
  { carrier: "Person with the app", eg: "Any trained role", cells: ["Yes", "Yes", "Yes, gowned", "Yes, gowned", "Yes"] },
];

export const PRIORITIES = [
  { cls: "P1", name: "Critical", work: "Line-stop risk; release-critical or hold-time-limited samples", target: "10 min", setBy: "MES or LIMS rule; flow controller, with a reason" },
  { cls: "P2", name: "Scheduled", work: "Line supply in its time window; routine in-process samples", target: "Before needed-by", setBy: "Requesting system" },
  { cls: "P3", name: "Routine", work: "Stability and retained samples; replenishment", target: "2 h", setBy: "Requesting system" },
  { cls: "P4", name: "Background", work: "Returns, empty carts, waste", target: "When idle", setBy: "Requesting system" },
];

export const WORKED_EXAMPLE = [
  { t: "13:41", body: "Line 2 releases an in-process sample. The line waits for the result, so LIMS marks it P1, needed at the at-line lab by 14:00." },
  { t: "", body: "Robot A is handing over a P2 kit at 1c. It is not interrupted." },
  { t: "", body: "Robot B is taking empty carts back (P4). Fleet management sends it to the nearest holding point, drops the P4 back into the queue and gives B the sample." },
  { t: "13:44", body: "B picks up the sample at 2a. The P4 job is done later, when a robot is idle." },
  { t: "", body: "If no robot could make it, the flow board would suggest a person as carrier (exception B)." },
];

export const AIRLOCK_STEPS = [
  "Fleet management asks the building adapter for airlock MAL-2 over OPC UA.",
  "The outer door opens only if the inner door is closed and the airlock is free. The interlock stays in the PLC; software above it can ask but never bypass.",
  "The YuMi MoMa moves the items from CART-W-07 onto the transfer table, and the outer door closes.",
  "The cycle runs through disinfectant spray, wipe and outer layer removal. Each step's pass or fail is recorded.",
  "The inner door opens and the transfer table moves the items onto CART-D-03. The airlock publishes the 1b event, and the Sterimove docks under the cart.",
  "At lifts, the robot calls the lift and rides alone unless a risk assessment allows mixed rides.",
  "On any fault, doors go to their safe state, items stay in the airlock and the flow controller is alerted.",
];

export const UNAVAILABLE = [
  { what: "One robot", then: "Its order goes to another qualified robot. The cart stays sealed and the seal keeps custody intact." },
  { what: "A whole vendor fleet", then: "Other qualified fleets take over; otherwise people carry with the app." },
  { what: "A route, door or lift", then: "The robot reroutes or waits at a holding point. P1 orders can switch to a person." },
  { what: "The airlock", then: "Material waits at the outside holding point and is moved by hand under the SOP." },
  { what: "Fleet management", then: "Robots finish their mission and stop. Orders stay in WMS, MES and LIMS, and people carry them." },
  { what: "The backbone", then: "Each adapter stores events locally and sends them in order once it is back. Nothing is lost." },
];

// ---------- Exceptions ----------

export type TimelineRow = { t: string; body: string; who: string };

export const EXCEPTION_A = {
  tag: "Exception A · quality",
  title: "A lot goes on QA hold while its cart is on the way",
  lead: "Status was checked at pick and at release, but it can still change in transit.",
  rows: [
    { t: "13:31", body: "Cart CART-W-07 is released at 1a with lots L2410-05 and L2402-11, both released.", who: "Warehouse operator, WMS" },
    { t: "13:36", body: "QA puts L2402-11 on hold in ERP after a supplier notice. ERP publishes a status event.", who: "QA" },
    { t: "13:36", body: "WMS blocks the stock. The site orchestrator finds open order TO-004181 with that lot; the MoMa is on its way to airlock MAL-2.", who: "WMS, site orchestrator" },
    { t: "13:37", body: "Fleet management sends the MoMa with the cart to quarantine point Q1. The flow controller and warehouse lead are alerted, and MES is told that staging 2 is late, with the reason.", who: "Fleet management, flow board" },
    { t: "13:44", body: "The warehouse operator checks the seal and accepts the cart into blocked stock, signing in WMS.", who: "Warehouse operator" },
    { t: "13:58", body: "WMS proposes the next released FEFO lot. The Kardex presents it, the MoMa re-picks, the cart is released at 1a and accepted at 1c at 14:12. The shift lead accepts the 12-minute delay.", who: "Warehouse lead, shift lead" },
  ] as TimelineRow[],
  people: "QA places the hold; the warehouse lead re-kits; the shift lead accepts the delay or raises it to P1.",
  record: "Hold, diversion, quarantine acceptance and the new kit, all on the same batch timeline. No deviation, because the lot never reached the line.",
  otherwise: "MES blocks it at the use scan, the line returns it on the returns route, and QA checks whether any was used. If it was, QA opens a deviation in QMS.",
};

export const EXCEPTION_B = {
  tag: "Exception B · robot failure",
  title: "A robot stops while carrying a time-critical sample",
  lead: "The sample must be tested within 60 minutes of sampling, at 2 to 8 °C.",
  rows: [
    { t: "10:02", body: "Sample S-24117-012 is released at 2a as P1. Robot AMR-S-02 leaves for the QC lab.", who: "Line operator, MES" },
    { t: "10:09", body: "The robot stops in corridor C2 with a drive fault. The box stays locked and the logger keeps recording.", who: "Fleet management" },
    { t: "10:09", body: "The site orchestrator finds 53 minutes of hold time left, and no free qualified robot can arrive within 25 minutes. The flow board suggests a person.", who: "Site orchestrator" },
    { t: "10:11", body: "The flow controller accepts and assigns a QC runner in the app.", who: "Flow controller" },
    { t: "10:15", body: "The runner scans robot and sample and opens the box with their badge. They check the seal and sign “custody taken” (carrier changed, same order).", who: "QC runner, custody app" },
    { t: "10:24", body: "QC accepts at 2b in LIMS. The seal is intact, the trip stayed between 3.9 and 5.6 °C, and 22 minutes have passed since sampling. A technician recovers the robot.", who: "QC sample coordinator, technician" },
  ] as TimelineRow[],
  people: "The flow controller changes the carrier; QC accepts or rejects; engineering decides when the robot returns to service.",
  record: "Fault, carrier change with signature, acceptance and temperature data, all on one order. There is no gap in custody and no paper.",
  otherwise: "QC rejects at 2b with a reason, LIMS asks MES for a resample, and QA opens a deviation if the sample can't be repeated.",
};

export type FailureKind = "Warehouse" | "Transport" | "Custody" | "Site";

export const FAILURES: { what: string; kind: FailureKind; caught: string; robot: string; owner: string; escalate: string; record: string }[] = [
  { what: "Wrong, expired or unreleased lot", kind: "Warehouse", caught: "WMS scan at pick or 1a", robot: "Doesn't leave", owner: "Warehouse operator", escalate: "Warehouse lead", record: "Release rejected, with reason" },
  { what: "Short pick or incomplete kit", kind: "Warehouse", caught: "WMS completeness check", robot: "Not called", owner: "Warehouse operator", escalate: "Warehouse lead, then MES planner", record: "Order delayed, new needed-by" },
  { what: "Lot status changes in transit", kind: "Warehouse", caught: "ERP status event, site orchestrator", robot: "Diverted to quarantine", owner: "Warehouse lead", escalate: "QA", record: "Exception A" },
  { what: "Robot fault or low battery", kind: "Transport", caught: "Fleet management", robot: "Stops safely; box or cart stays sealed", owner: "Flow controller reassigns or sends a person", escalate: "Engineering", record: "Exception B" },
  { what: "Aisle blocked; door, lift or airlock fault", kind: "Transport", caught: "Fleet management, building adapter", robot: "Reroutes, or waits at a holding point", owner: "Flow controller", escalate: "Facilities", record: "Delay with cause; airlock cycle repeated" },
  { what: "Nobody accepts within 10 min", kind: "Custody", caught: "Site orchestrator timer", robot: "Waits, then goes to the area holding point", owner: "Receiving area lead", escalate: "Flow controller", record: "Escalation events" },
  { what: "Seal broken, temperature out of range, hold time passed", kind: "Custody", caught: "Checks at acceptance", robot: "Waits for decision", owner: "Receiver rejects", escalate: "QA opens a deviation; MES asks for a resample", record: "Rejection linked to the deviation" },
  { what: "Delivered to the wrong point", kind: "Custody", caught: "Location scan at acceptance", robot: "Waits", owner: "Receiving area lead", escalate: "Flow controller", record: "Mismatch event, then reroute" },
  { what: "Fire alarm", kind: "Site", caught: "Fire panel through the building adapter", robot: "Parks clear of escape routes; doors fail safe", owner: "Building emergency team", escalate: "EHS", record: "Hold on open orders; hold times rechecked at all-clear" },
  { what: "Person and robot near-miss", kind: "Site", caught: "Safety scanner, e-stop", robot: "Stops", owner: "Flow controller", escalate: "EHS", record: "Incident linked to the order" },
  { what: "Backbone or orchestrator down", kind: "Site", caught: "Health monitor", robot: "Finishes its mission", owner: "IT/OT on call", escalate: "Site IT", record: "Events buffered and sent in order, marked late" },
  { what: "WMS, MES or LIMS down", kind: "Site", caught: "Health monitor", robot: "No new orders from that system", owner: "System owner", escalate: "Site IT", record: "Paper custody form under the downtime SOP, entered later" },
];

// ---------- GxP ----------

export const PROTECT = [
  { title: "Right material", body: "Lot status is checked at pick, at release and at use, and a hold reaches robots in transit within seconds." },
  { title: "Right condition", body: "Items travel sealed, with temperature logged for the whole trip. Hold time and out-of-storage time are checked at acceptance." },
  { title: "Right place", body: "Robots enter only zones they are qualified for. Crossings into Grade D follow the contamination control strategy." },
  { title: "Right record", body: "Every handover is signed twice, every step in between is recorded automatically, and gaps show up in the timeline." },
  { title: "Right decision", body: "Quality decisions stay with trained people." },
];

export const PEOPLE_DECIDE = [
  "Lot disposition and batch release (QA, Qualified Person)",
  "Accepting or rejecting at every handover",
  "Classifying a deviation and assessing its impact",
  "Overriding FEFO or transport priority, always with a reason",
  "Releasing material from quarantine",
  "Restarting after a fire alarm, safety stop or incident",
  "Approving a robot for a new zone, or changing a contract",
];

export const ALCOA = [
  { k: "Attributable", v: "Every event names the user, robot or system, and each signature states its meaning." },
  { k: "Legible", v: "One documented event format, EPCIS 2.0, readable for the whole retention period." },
  { k: "Contemporaneous", v: "Events are time-stamped at the scan, on synchronised clocks." },
  { k: "Original", v: "The signature stays in the system that owns the step; the event points to it." },
  { k: "Accurate", v: "Identities are scanned, never typed." },
  { k: "Complete", v: "Every order has a fixed chain of states, and a missing one is flagged." },
  { k: "Consistent", v: "One GS1 ID per item, in every system." },
  { k: "Enduring", v: "The custody record is append-only and kept as long as the batch record." },
  { k: "Available", v: "QA sees a batch's whole chain in one timeline." },
];

export const VALIDATION = [
  { part: "WMS, MES, LIMS, ERP, QMS", impact: "High, already validated", how: "Change control for new configuration and interfaces; regression tests" },
  { part: "Adapters", impact: "High, because they carry GxP data", how: "Validated as interfaces with mapping, failure and reconciliation tests. Validated once, then verified at each site." },
  { part: "Custody record and batch timeline", impact: "High, because QA reviews it", how: "Part 11 and Annex 11 controls for audit trail, access and retention, and a backup and restore test" },
  { part: "Custody app", impact: "High, because it captures signatures", how: "Signature meaning and identity checks, usability tested with operators" },
  { part: "Site orchestrator", impact: "Medium, because it diverts and alerts but decides nothing about quality", how: "Rule tests, configuration control" },
  { part: "Fleet management and robots", impact: "Low to medium, transport only", how: "Qualified for their zones (cleanability, particles); maps and zones under change control; no GxP data stored" },
  { part: "Airlocks and doors", impact: "Already qualified", how: "Decontamination cycle validated for items and robots crossing into Grade D" },
  { part: "Backbone and network", impact: "Infrastructure", how: "Installation qualification, monitoring, load tests" },
];

export const SAFETY = [
  "ISO 3691-4 operating zones for robots and forklifts, with right of way for people, and a zone risk assessment before go-live.",
  "ISO 10218 for robot arms on mobile robots, such as the YuMi MoMa, that pick from storage or load machines and instruments.",
  "Door and airlock interlocks stay in the PLC. Software can request, never bypass.",
  "On a fire alarm, every robot parks clear of escape routes.",
];

export const CYBER = [
  "Robots, line control, lab and business systems sit in separate network zones. The backbone is the only route between them.",
  "The broker uses mutual TLS and per-system topic permissions, so a system can only publish its own events.",
  "Robots have no internet access. Vendor remote support goes through a monitored jump host, approved per session.",
  "Supplier requirements ask for signed firmware, software bills of materials and IEC 62443-4-2 certified components.",
  "A restore drill runs before go-live, and adapters buffer events if the network drops.",
];

export const ACCESS = [
  { who: "Warehouse, line and QC operators", sees: "Their next handover, with every check pre-filled", via: "Custody app on a handheld" },
  { who: "Flow controller", sees: "Every open transport order, robot and exception", via: "Flow board" },
  { who: "QA", sees: "A batch's whole chain, exceptions first; deviations", via: "Batch timeline, QMS" },
  { who: "Area leads, planners", sees: "On-time delivery, lead times and open exceptions in their area", via: "Dashboards, their own system" },
  { who: "QC analysts", sees: "Samples arriving, with transit data", via: "LIMS" },
  { who: "Engineering", sees: "Robot health, door and airlock faults", via: "Fleet management, building system" },
  { who: "Suppliers", sees: "No GxP data; only their own equipment, in approved sessions", via: "Jump host" },
];

// ---------- Pilot and roadmap ----------

export const PILOT_SCOPE = [
  { title: "Route A by robot", tag: "Our team", body: "Warehouse pick station to airlock MAL-2, then Line 2, with returns coming back. The existing warehouse robots stop at the airlock, and an operator moves the items through it, as today." },
  { title: "Route B by people", tag: "Same app", body: "Line 2 sample point to QC sample receipt, carried by people with the same app and transport orders. Later a robot replaces the person with no change to MES or LIMS." },
  { title: "Result loop", tag: "Data only", body: "LIMS approval goes into eBR, and QA disposition reaches WMS through ERP. No new lab automation." },
  { title: "Boundaries", tag: "Low risk", body: "One product, day shift. Paper stays the record until the shadow weeks show the events are complete." },
];

export const PILOT_BUILD = "On-prem backbone and custody record; adapters for WMS, MES, LIMS, ERP status and the existing fleet manager; the custody app; a building adapter for two doors; the flow board; and a thin orchestrator with two rules, the acceptance timer and lot-hold diversion. Site-wide priority rules come later, because one fleet's own priorities are enough for one route.";

export const PILOT_WHY = [
  "It uses robots and systems the site already runs.",
  "It needs no cleanroom qualification of a robot within twelve weeks.",
  "It touches all three areas through the sample route and the result loop.",
  "Every piece built is reused later.",
];

export type Bar = { start: number; len: number; kind?: "shadow" | "live" };

export const GANTT: { task: string; bars: Bar[] }[] = [
  { task: "Flow simulation and baseline measures", bars: [{ start: 0, len: 2 }] },
  { task: "Contracts signed; zone and GxP risk assessment; works council", bars: [{ start: 0, len: 3 }] },
  { task: "Build backbone, adapters, app, board", bars: [{ start: 2, len: 5 }] },
  { task: "SOPs; super-users trained first", bars: [{ start: 4, len: 4 }] },
  { task: "Risk-based validation", bars: [{ start: 5, len: 4 }] },
  { task: "Route A · shadow, then live", bars: [{ start: 7, len: 2, kind: "shadow" }, { start: 9, len: 3, kind: "live" }] },
  { task: "Route B by people · shadow, then live", bars: [{ start: 8, len: 2, kind: "shadow" }, { start: 10, len: 2, kind: "live" }] },
  { task: "Drills of exceptions A and B", bars: [{ start: 9, len: 2 }] },
  { task: "Go / no-go for phase 2", bars: [{ start: 11, len: 1 }] },
];

export const TARGETS = [
  { value: "100%", label: "of handovers with both signatures and every event" },
  { value: "98%", label: "of line supply accepted before needed-by" },
  { value: "0", label: "unreleased or wrong lots reaching the line" },
  { value: "15 min", label: "median time to resolve an exception" },
  { value: "0", label: "safety incidents" },
  { value: "2 of 2", label: "exception drills passed without paper" },
];

export const ROADMAP = [
  { phase: "Phase 1", when: "Months 0–3", title: "Pilot to prove the contract", items: ["One route by robot, one by people", "Complete custody record without paper", "Both exceptions drilled"], proof: "QA accepts the custody record as the record." },
  { phase: "Phase 2", when: "Months 3–12", title: "Whole site", items: ["All lines, at-line and central labs", "Sample robots replace people on Route B", "The full use case with the YuMi MoMa at the Kardex, automated airlock and Sterimove into Grade D", "A second robot vendor joins over VDA 5050, with no change to WMS, MES or LIMS", "First machine-loading trial; at-line PAT results on the backbone"], proof: "A new vendor onboarded in under eight weeks." },
  { phase: "Phase 3", when: "Months 12–24", title: "Second site, with a reuse kit", items: ["Event vocabulary and data model", "Contract templates", "Adapter library for common systems", "Validation templates", "Training modules and the flow simulation model"], proof: "Second site live in half the effort of the first." },
  { phase: "Phase 4", when: "From month 24", title: "Industry", items: ["Share the custody event profile and handshake specifications with ISPE, GS1, the OPC Foundation and VDMA", "Write them into supplier requirements"], proof: "Suppliers ship the interfaces as standard." },
];

export const EMERGING = [
  { title: "Live digital twin", body: "The physics simulation from week 1 stays connected to live events. It predicts late deliveries and tests layout changes before anything moves." },
  { title: "AI that suggests, people decide", body: "Optimised robot assignment, and exception triage that drafts the deviation from the event chain. Rules still govern P1, and QA still decides." },
  { title: "Fewer samples to carry", body: "In-line PAT and real-time release testing remove trips altogether. The best sample transport is the one not needed." },
  { title: "Self-describing equipment", body: "Robots and modules describe their capabilities and zones in an Asset Administration Shell or MTP, so onboarding becomes configuration." },
];

export const EMERGING_NOTE = "Mobile arms that load machines and instruments, and private 5G for robot coverage in large buildings and lifts, are also useful. Blockchain is not needed. One site with validated audit trails and an append-only record already has the trust it would bring.";

// ---------- People and change ----------

export const CHANGE = [
  { who: "Warehouse operator", today: "Walks totes to the line", next: "Releases, and handles exceptions" },
  { who: "Line operator", today: "Fetches material, walks samples", next: "Accepts at the line; releases samples" },
  { who: "QC", today: "Samples arrive at random, without transit data", next: "Accepts with temperature and time attached" },
  { who: "QA", today: "Reviews paper transfer forms", next: "Reviews by exception in one timeline" },
  { who: "Engineering", today: "One vendor, one custom link", next: "Several vendors behind one interface" },
  { who: "Flow controller (new)", today: "No such role", next: "Watches all flows, assigns carriers, runs escalations" },
];

export const DECISIONS = [
  { d: "A lot may be used", by: "QA", enforced: "ERP status; checks in WMS and MES", esc: "Head of QA, Qualified Person" },
  { d: "What is needed, and by when", by: "Manufacturing planner", enforced: "MES", esc: "Production manager" },
  { d: "Which lot is picked", by: "FEFO rule; the warehouse lead overrides with a reason", enforced: "WMS", esc: "Warehouse manager" },
  { d: "Transport priority", by: "Rules; the flow controller overrides with a reason", enforced: "Fleet management", esc: "End-to-end process owner" },
  { d: "Accept or reject a handover", by: "Receiving operator", enforced: "WMS, MES or LIMS", esc: "Area lead, then QA" },
  { d: "A robot may enter a zone", by: "QA with engineering", enforced: "Zone map in fleet management", esc: "Change control" },
  { d: "A deviation and its impact", by: "QA", enforced: "QMS", esc: "Head of QA" },
  { d: "Restart after an alarm or incident", by: "EHS and flow controller", enforced: "Fleet management, building", esc: "Site emergency lead" },
  { d: "A change to a contract or the data model", by: "Flow board", enforced: "Change control, design authority", esc: "End-to-end process owner" },
];

export const INVOLVEMENT = [
  "Two super-users from each area co-design the contracts and the screens.",
  "Operators try the flow in the simulation before any robot moves.",
  "Shadow weeks run before live, and a weekly feedback round follows go-live.",
  "Anyone may stop a robot or reject a handover, without blame.",
];

export const COMMUNICATION = [
  { when: "Week 0", what: "Site leadership explains why. The goal is less walking and fewer errors, not fewer people." },
  { when: "Week 2", what: "Design sprints with super-users." },
  { when: "Week 6", what: "Demo in the simulation." },
  { when: "Week 8", what: "Hands-on practice during shadow mode." },
  { when: "Go-live", what: "Floor walks, then a monthly results board on site." },
];

export const TRUST = [
  "Area leads sign their contracts before go-live.",
  "An agreement with the works council (or employee representatives) that event data is not used to monitor individual performance.",
  "Tracking of the share of handovers without paper and of override and rejection trends, and a quarterly trust survey.",
];

export const ROLES: { role: string; wh?: boolean; isNew?: boolean; does: string; training: string; proof: string }[] = [
  { role: "Warehouse operator", wh: true, does: "Picks, stages and releases at 1a; accepts returns", training: "2 h · custody app, seals and labels, working beside robots, downtime fallback", proof: "First 5 releases supervised" },
  { role: "Warehouse lead", wh: true, does: "Handles rejects, holds and FEFO overrides; sequences staging", training: "3 h · the above, plus override rules and the escalation matrix", proof: "Practical sign-off" },
  { role: "Line operator", does: "Accepts at 1c, releases samples at 2a and returns", training: "3 h · custody app, airlock steps, sample box", proof: "First 5 of each supervised" },
  { role: "QC sample coordinator", does: "Accepts or rejects samples at 2b", training: "2 h · receipt checks, rejection criteria, LIMS receipt", proof: "Practical sign-off" },
  { role: "Flow controller", isNew: true, does: "Watches all orders, reassigns carriers, overrides priority, runs escalations and restarts", training: "3 days · fleet management, flow board, escalation matrix, fire and outage drills", proof: "Drill passed, then 2 shadow shifts" },
  { role: "Robot technician", does: "Recovers robots, maintenance, map and zone changes under change control", training: "Vendor course for each fleet, plus 1 day of site procedures", proof: "Vendor certificate, site sign-off" },
  { role: "QA", does: "Owns the custody procedure, reviews the timeline, handles deviations", training: "Half a day · timeline review, deviation triggers, periodic review", proof: "Review of a pilot batch" },
  { role: "IT/OT", does: "Runs the backbone, adapters and custody record, including access, backups and cybersecurity", training: "1 day, plus runbook", proof: "Restore test passed" },
  { role: "Everyone on site", does: "Shares corridors with robots", training: "15 min · right of way, e-stop, keep docks and holding points clear", proof: "Site induction record" },
];

// ---------- Standards and recommendations ----------

export const STANDARDS = [
  { std: "ISA-95 / IEC 62264", where: "Levels, the site-area-line hierarchy, order and material messages between ERP, MES, WMS and LIMS, backbone topic names", value: "One structure and vocabulary from planning to the floor" },
  { std: "OPC UA", where: "Line equipment, PAT analyzers, doors, lifts, airlocks", value: "Structured data with information models, alarms and audit events" },
  { std: "LADS (OPC UA)", where: "Lab instruments reporting status and results", value: "Lab devices look the same as plant devices to MES and dashboards" },
  { std: "SiLA 2", where: "Lab orchestrator to instruments and mobile arms", value: "Instruments become plug-and-play services inside the lab" },
  { std: "VDA 5050 (version 3)", where: "Fleet management to robots of any vendor, here the YuMi MoMa and the Sterimove; zones for cleanroom boundaries", value: "Mixed fleets under one queue" },
  { std: "MTP and PackML", where: "Process modules and line states", value: "Equipment can be added and orchestrated without custom code" },
  { std: "GS1 IDs and EPCIS 2.0", where: "Item, container and location IDs; custody events with sensor data", value: "One identity and one chain of custody across systems" },
  { std: "MQTT", where: "Backbone transport", value: "Light, event-driven, widely supported on the floor" },
  { std: "AnIML, Allotrope", where: "Raw data and results from the lab", value: "Results that outlive the instrument software" },
  { std: "SAP standard connections", where: "S/4HANA to EWM, production supply in EWM, QM lot status, EWM to the Kardex WCS, EWM warehouse robotics", value: "No custom code in ERP and WMS" },
];

export const RECOMMENDATIONS = [
  { n: 1, title: "A transport order interface above VDA 5050", body: "VDA 5050 stops at the fleet manager. Every WMS, MES and LIMS still needs a custom link to ask for a move and follow it. A vendor-neutral transport order and status interface is needed.", who: "VDA and VDMA, OPC Foundation, ISA-95 committee, WMS and MES vendors" },
  { n: 2, title: "A common model for doors, lifts and airlocks", body: "Each site integrates these by hand. An OPC UA information model would cover requests, states and the airlock's decontamination cycle.", who: "OPC Foundation, VDMA, building automation suppliers" },
  { n: 3, title: "A robot-to-machine load handshake", body: "Semiconductor fabs standardised this long ago (SEMI E84). Pharma needs a handshake between a mobile robot and a filling line, a packaging line or a storage system such as the Kardex, mapped to PackML states and VDA 5050 actions.", who: "OMAC (PackML), VDMA, equipment makers" },
  { n: 4, title: "A robot-to-instrument labware handover", body: "SiLA 2 and LADS describe instruments, and VDA 5050 describes robots, but nothing maps one to the other. A shared mapping and reference implementation are needed.", who: "SiLA consortium, OPC Foundation LADS group, VDA 5050 group" },
  { n: 5, title: "A GxP custody event profile", body: "EPCIS was built for supply chains between companies. An intra-site pharma profile would define steps for release, accept, airlock transfer and sample receipt, signature meaning and sensor data.", who: "ISPE with GS1 Healthcare" },
  { n: 6, title: "Guidance for qualifying shared robots across grades", body: "Who owns a robot that serves GMP and non-GMP areas, how to qualify it, and how to validate airlock decontamination for robots.", who: "ISPE Good Practice Guide, with regulators' input" },
  { n: 7, title: "Machine-readable capability descriptions", body: "Robots, modules and instruments should state their capabilities, zones and interfaces in a standard form, such as an Asset Administration Shell or MTP, so onboarding becomes configuration.", who: "IDTA, NAMUR, ISPE Plug & Produce community" },
  { n: 8, title: "Supplier commitments in every purchase", body: "Part 11-ready audit trails, conformance tests for VDA 5050, SiLA 2 and LADS, IEC 62443-4-2 certification, software bills of materials, and open APIs without fees per interface.", who: "All suppliers, through user requirement specifications" },
];

// ---------- Value, success criteria, Q&A ----------

export const VALUE = [
  { value: "45 → 10", label: "Interfaces for ten systems, pairwise links compared with one adapter each" },
  { value: "0", label: "Wrong or unreleased lots at the line, because status is checked three times and holds reach robots in transit" },
  { value: "Weeks", label: "To add a robot vendor or an instrument, not a project. The target is under eight weeks." },
  { value: "Faster", label: "Dock-to-line and sample-to-lab times; QC starts with full transit data, so batches release sooner" },
  { value: "1 timeline", label: "For QA to review by exception, instead of chasing paper forms" },
  { value: "Half", label: "The effort for the second site, with the reuse kit (target)" },
];

export const CRITERIA = [
  { c: "Clarity", a: "Five rules, one system diagram, one route map, one live use case", see: "/system" },
  { c: "End-to-end thinking", a: "Eight steps from process order to released result. The warehouse is worked out in depth, and every handover to manufacturing and QC is defined.", see: "/flow" },
  { c: "Clear responsibilities", a: "Every system's job, every decision's owner, every failure's first owner", see: "/people" },
  { c: "Interoperability", a: "A standard per connection, one adapter per system, any carrier, two robot vendors under one fleet, and five missing standards named", see: "/standards" },
  { c: "Quality and safety", a: "Status checked three times; two-party signatures; zone qualification; ISO 3691-4; IEC 62443", see: "/gxp" },
  { c: "Feasibility", a: "A 12-week pilot on robots and systems the site already runs, with clear proof points", see: "/pilot" },
  { c: "People", a: "One flow owner, a new flow controller role, co-design, training proven by doing, and a works council agreement", see: "/people" },
  { c: "Value", a: "Faster supply and testing, no wrong lots, new vendors in weeks, ten adapters instead of 45 links", see: "/value" },
  { c: "Scope", a: "Technology plus workflows, governance through the flow board, ownership and an adoption plan", see: "/pilot" },
];

export const QA_ROUND = [
  { q: "Isn't the backbone just a new monolith?", a: "No. It carries and archives events, owns no master data and makes no quality decision. The broker can be swapped without touching any system." },
  { q: "What starts the process?", a: "The ERP process order. After that, the MES material request, the eBR sampling step and LIMS approval each trigger the next step." },
  { q: "Can one fleet serve all three areas?", a: "One logical fleet, yes, with one queue and one set of rules. Physically, each robot goes only where it is qualified. The use case runs an ABB and a Stäubli robot in the same queue." },
  { q: "Urgent sample against routine delivery?", a: "The P1 sample takes the next free robot or recalls one doing P3 or P4 work. It never interrupts a handover." },
  { q: "What if a robot fails?", a: "Another robot takes over, or a person carries the item with the same app. The seal and the order stay the same." },
  { q: "What must be validated?", a: "The record, the adapters and the app. Robots are qualified for their zones but don't hold GxP data." },
  { q: "Which decisions stay with people?", a: "Disposition, accept or reject, deviations, overrides, quarantine release and restarts." },
  { q: "Who owns the whole process?", a: "The site head of operations, as end-to-end process owner, with a monthly flow board." },
  { q: "How do old systems join?", a: "Through a translation adapter. When a system is replaced, only its adapter changes." },
  { q: "How does it scale to another site?", a: "With the reuse kit of vocabulary, contracts, adapters, validation templates and training." },
];

export const SURVEY = [
  { f: "Replanning, rerouting", s: 10, how: "Fleet management reroutes around blocked aisles; vendor fleets replan locally" },
  { f: "Door, elevator integration", s: 10, how: "Building adapters open doors, call lifts and run airlock cycles" },
  { f: "AMR support", s: 8, how: "Any vendor over VDA 5050, or through an adapter" },
  { f: "AGV support", s: 7, how: "Same interface, VDA 5050" },
  { f: "Fire alarm integration", s: 7, how: "Robots park clear of escape routes; open orders go on hold" },
  { f: "Manual vehicle support", s: 5, how: "Partly, with shared-aisle zones and right of way; forklifts aren't tracked" },
  { f: "Task dispatching", s: 5, how: "One transport order format and four priority classes" },
  { f: "Battery management", s: 5, how: "Fleet management assigns by charge; fleets handle charging" },
  { f: "Parking management", s: 5, how: "Named holding points in every area" },
  { f: "Custom interfaces (APIs)", s: 4, how: "One documented transport order and event format" },
  { f: "VDA 5050 compatibility", s: 3, how: "Used under the hood for robot fleets" },
  { f: "OPC UA compatibility", s: 3, how: "Used for equipment and building adapters" },
  { f: "On-prem deployment", s: 2, how: "Backbone, custody record and fleet management run on-prem" },
  { f: "Private cloud deployment", s: 1, how: "Possible for dashboards and the reuse kit, not for control" },
  { f: "MQTT compatibility", s: 1, how: "Backbone transport" },
  { f: "SaaS deployment", s: 0, how: "Not used for control" },
];

export const WISHES = [
  { title: "Easy to learn", body: "Three-tap custody app and one flow board" },
  { title: "Existing Omron robots", body: "Kept, behind an adapter to their fleet manager" },
  { title: "Cleanroom demarcation", body: "Zone matrix; airlock checkpoint 1b" },
  { title: "Analytical instruments", body: "Lab orchestrator over SiLA 2 and LADS" },
];

export const RESEARCH = [
  { title: "Pharma 4.0 Plug & Produce architectural principles", src: "ISPE, 2024", kind: "Industry", finding: "Architectural principles for plug and produce, with OPC UA and MTP as building blocks. Legacy equipment joins through a translation layer.", took: "Each system connects once through an adapter; old systems join the same way." },
  { title: "LAPP framework", src: "ISPE iSpeak", kind: "Industry", finding: "Who owns and qualifies mobile robots in QC labs is still an open question.", took: "Engineering owns the robots, each area owns its records, and QA owns the custody procedure." },
  { title: "LAPP pilot with the mobERT mobile manipulator; LAPP reference architecture", src: "Wolf et al., 2024; SLAS Technology, 2024", kind: "Paper", finding: "A mobile manipulator was integrated over SiLA 2 for HPLC sample preparation. True plug and play is not yet ensured.", took: "Handover 2 ends at sample receipt, so the lab can change its own automation without changing its contract with manufacturing." },
  { title: "EPCIS 2.0", src: "GS1, also ISO/IEC 19987:2024", kind: "Standard", finding: "Records what, when, where, why and how for each object, in JSON-LD, with sensor data.", took: "Custody events follow EPCIS 2.0, with site fields for checkpoint, seal and signature." },
  { title: "VDA 5050 version 3.0", src: "VDA and VDMA, 2026", kind: "Standard", finding: "One open interface between a master control and mixed robot fleets. Version 3 adds a zone concept for free-navigating robots.", took: "Fleets connect over VDA 5050. Zones mark cleanroom boundaries, forklift aisles and holding points." },
  { title: "SAP EWM warehouse robotics", src: "SAP", kind: "Vendor", finding: "EWM can hand warehouse tasks to robot fleet managers, and partners offer VDA 5050 bridges.", took: "The WMS-to-fleet link exists inside one vendor ecosystem, but not as a neutral standard (recommendation 1)." },
  { title: "Automated cross-grade material transfer, parts I and II", src: "ISPE iSpeak", kind: "Industry", finding: "Most mobile robots can't go through validated decontamination. Cleanroom-ready robots exist, and airlock decontamination is the central hurdle.", took: "A zone matrix per carrier; robots enter Grade D only after a validated airlock cycle. The pilot doesn't depend on it." },
  { title: "Open-RMF, scaling to production; lift and door integration", src: "ROSCon 2024", kind: "Open source", finding: "Fleets and building devices plug in through separate adapters, so one offline door doesn't block the rest.", took: "Building adapters are small and independent, one per device." },
  { title: "Task allocation in mobile robot fleets, a review", src: "Meseguer Valenzuela and Blanes Noguera, 2025", kind: "Review", finding: "Surveys central and decentral task assignment across fleets and lists open gaps.", took: "One queue in fleet management assigns across vendors. Each fleet still plans its own paths." },
  { title: "Task allocation with temporal and ordering constraints", src: "Nunes, McIntire and Gini, 2017", kind: "Paper", finding: "Classifies allocation problems by time windows and precedence.", took: "Every order carries a time window (needed-by, hold time). A sample order can't start before its sampling step." },
  { title: "Review of AMRs for the warehouse environment", src: "Keith and La, 2024", kind: "Review", finding: "Unlike AGVs, AMRs navigate without installed infrastructure.", took: "The pilot needs no floor changes. When the layout changes, the map changes." },
  { title: "Validation of AMRs in the pharmaceutical industry", src: "Omron, 2023", kind: "White paper", finding: "Many mobile robot uses don't create high-integrity data, so validation can be scaled to risk. Configuration and access still need control.", took: "Validate the record and the interfaces; qualify the robots for their zones." },
  { title: "ISO 3691-4:2023, driverless industrial trucks", src: "ISO", kind: "Standard", finding: "Sets operating zones by how likely people are to be present, and requires each safety requirement to be verified.", took: "Aisles mapped into zones with right of way for people; the pilot starts with a zone risk assessment." },
  { title: "LIMS chain of custody", src: "Tomlinson et al., 2006", kind: "Paper", finding: "Electronic custody records can replace paper only with compliant e-signatures and system security.", took: "Signatures stay in the Part 11-compliant system that owns the step. Paper is only the downtime fallback." },
  { title: "Digital twin for an AMR operating environment", src: "Sensors, 2021", kind: "Paper", finding: "Testing design assumptions in a digital twin sped up an intralogistics rollout and lowered its cost.", took: "Weeks 1–2 simulate routes, fleet size and door timings before any robot moves." },
  { title: "Why fully autonomous warehouses are still out of reach", src: "Supply Chain Management Review", kind: "Trade", finding: "People shift to supervising robots and handling exceptions. Missing fallback modes are a common failure.", took: "A flow controller on every shift, and a person can always take over as carrier." },
  { title: "ISA-95 and the Unified Namespace", src: "HiveMQ", kind: "Vendor", finding: "MQTT topic trees can follow ISA-95 levels such as site, area and line.", took: "Backbone topics such as site/warehouse/custody/1a." },
  { title: "GMP pharma warehouse management", src: "Practical guide", kind: "Vendor", finding: "Quarantine before release, automatic holds, FEFO, and release recorded with a reason.", took: "The warehouse rules, with status checked again at release." },
];
