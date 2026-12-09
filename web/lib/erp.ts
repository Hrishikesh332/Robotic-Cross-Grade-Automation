// ERP for the focus use case. SAP S/4HANA (with EWM and QM) is the reference example;
// each SAP object has an ISA-95 equivalent, and every number is an example.

export const ERP_SCOPE = {
  does: "Plans, owns the master data, owns stock value and lot status, and keeps the official postings. It talks to each area only through that area's level-3 system (MES for manufacturing, EWM for the warehouse, LIMS with QM for QC).",
  doesNot: "Control robots, doors or the airlock, track positions, or store custody signatures. It receives summarised postings at the moments custody changes.",
};

export const ERP_ORG: { obj: string; value: string; meaning: string }[] = [
  { obj: "Plant", value: "DE01", meaning: "The site" },
  { obj: "Storage location", value: "1000 Warehouse (CNC), EWM-managed, warehouse number W001", meaning: "Where the Kardex stock is" },
  { obj: "Storage location", value: "1100 Line 2 production supply (Grade D)", meaning: "Line-side stock" },
  { obj: "Production supply area (EWM)", value: "PSA-L2", meaning: "Staging target in EWM, linked to storage location 1100" },
  { obj: "Resource (work centre)", value: "LINE-2", meaning: "The filling line" },
  { obj: "Stock types used", value: "Unrestricted, quality inspection, blocked, stock in transfer", meaning: "" },
];

export const ERP_MASTER: { obj: string; example: string; settings: string }[] = [
  { obj: "Material master", example: "M-20817 (octreotide acetate, kg, retest 12 months, stored at −20 °C), M-10458 (phenol, kg)", settings: "Batch management on; shelf-life and retest dates; QM inspection setup for types 01 and 03; EWM warehouse product with Kardex storage type" },
  { obj: "Batch master", example: "L2410-05 (expiry 2027-10), L2402-11 (retest 2026-12-20)", settings: "Batch status management on (unrestricted or restricted); classification for potency" },
  { obj: "Master recipe (PP-PI)", example: "Recipe for the product on LINE-2", settings: "Phases for staging 1–3, dispensing, filling and in-process sampling, with MES as the control recipe destination" },
  { obj: "Bill of materials", example: "0.059 kg M-20817 lot L2402-11 and 0.058 kg lot L2410-05 for kit 2 of 3, each potency-adjusted to 50.0 g octreotide in a KC-40 container", settings: "Staging indicator set to pick parts, staged by EWM to PSA-L2" },
  { obj: "Production version", example: "Recipe plus BOM, valid for LINE-2", settings: "" },
  { obj: "Inspection plan (QM)", example: "In-process test plan IPC-07, characteristic ASSAY (98.0–102.0 %)", settings: "Inspection lot type 03 created at order release; results from LIMS" },
];

export const ERP_BEFORE_RUN =
  "Before the run, both lots have passed incoming inspection. Goods receipt 101 placed them in quality inspection stock (inspection lot type 01), then QA's usage decision posted 321 to unrestricted.";

export const ERP_FLOW: { n: number; when: string; doc: string; posting: string; conn: string; custody?: boolean }[] = [
  { n: 1, when: "Planning", doc: "Planned order 43127 (from MRP)", posting: "Converted to a process order", conn: "" },
  { n: 2, when: "Release", doc: "Process order 24-117 (order type PI01)", posting: "CRTD → REL; reservation 0091872 created for the components", conn: "C01" },
  { n: 3, when: "Release", doc: "Inspection lot 030000004711 (type 03, in-process)", posting: "REL", conn: "C01" },
  { n: 4, when: "Release", doc: "Production material request (PMR) 24117 in EWM, from the order components", posting: "Created for PSA-L2", conn: "C02b" },
  { n: 5, when: "MES schedules", doc: "Order acknowledged by MES", posting: "MES status scheduled", conn: "C02" },
  { n: 6, when: "Staging call-off", doc: "MES calls off kit 2 of 3 against the PMR", posting: "EWM creates warehouse tasks from the Kardex to PSA-L2", conn: "C03, C04" },
  { n: 7, when: "1a release", doc: "Material document 4900012871, movement 313 (stock removal, two-step transfer 1000 → 1100)", posting: "Stock in transfer, in nobody's storage location while it travels", conn: "C15", custody: true },
  { n: 8, when: "1c accept", doc: "Material document 4900012874, movement 315 (placement in storage location 1100)", posting: "Unrestricted in 1100", conn: "C33", custody: true },
  { n: 9, when: "1c accept", doc: "Process order phase confirmation, staging 2 of 3 done", posting: "Order REL → PCNF (partially confirmed)", conn: "C34" },
  { n: 10, when: "Results", doc: "Inspection lot 030000004711, results recorded from LIMS (ASSAY 99.1 %)", posting: "RREC; usage decision by QA, UD", conn: "S20" },
  { n: 11, when: "Step done", doc: "Phase confirmation for dispensing and in-process control, with goods issue 261 of the staged materials, material document 4900012877", posting: "PCNF; consumption posted", conn: "S22" },
  { n: 12, when: "Later, outside the run", doc: "Final confirmation, goods receipt 101 of the batch (inspection lot type 04)", posting: "DLV, TECO", conn: "" },
];

export const ERP_TWO_STEP =
  "The two-step transfer (313, then 315) lets ERP show the material as in transfer for exactly the time custody is with the carrier, between the 1a and 1c signatures. Stock figures and custody events say the same thing.";

export const ERP_STOCK: { moment: string; a: string; b: string; tone?: "transfer" | "done" }[] = [
  { moment: "Start", a: "SLoc 1000, unrestricted", b: "SLoc 1000, unrestricted" },
  { moment: "After 1a (313)", a: "In transfer to 1100", b: "In transfer to 1100", tone: "transfer" },
  { moment: "After 1c (315)", a: "SLoc 1100, unrestricted", b: "SLoc 1100, unrestricted" },
  { moment: "After consumption (261)", a: "Consumed on order 24-117", b: "Consumed on order 24-117", tone: "done" },
];

export const ERP_EXCEPTION_A = [
  "QA sets batch L2402-11 to restricted (batch status) and records the reason. ERP sends the batch status to EWM and MES (A1, A2), and the change is published as a status event (A3).",
  "EWM blocks the stock, and the orchestrator diverts the cart to Q1.",
  "MES reports kit 2 of 3 delayed (A7). The order stays REL, and the needed-by time moves.",
  "At Q1, after the warehouse operator's signature (A9), EWM posts 314 (material document 4900012875, reversal of the 313, back to SLoc 1000) for both lots. It then posts 344 (material document 4900012876, unrestricted → blocked) for L2402-11, and puts L2410-05 back into the Kardex as unrestricted (A11).",
  "QA links the hold to a QMS record. ERP takes no other action until QA decides to release the batch again (343 and unrestricted status), or to scrap and return it.",
];
export const ERP_EXCEPTION_A_NOTE = "If the hold arrives before 1a, there is no 313 to reverse. EWM posts 344 directly.";
export const ERP_EXCEPTION_B =
  "No ERP posting. The stock stays in transfer, which is correct, because the material is in the airlock. Only QMS gets a deviation draft (B6). ERP sees the delay only if MES reports one.";

export const ERP_INTERFACES: { conn: string; route: string; content: string; sap: string; isa: string }[] = [
  { conn: "C01", route: "ERP → MES", content: "Process order with recipe phases, components, inspection lot", sap: "Process order download, IDoc LOIPRO or OData API", isa: "ProductionSchedule / OperationsSchedule" },
  { conn: "C02", route: "MES → ERP", content: "Order received and scheduled", sap: "Status confirmation", isa: "ProductionSchedule response" },
  { conn: "C02b", route: "ERP → EWM", content: "Production material request from order components", sap: "Advanced production integration (built in)", isa: "MaterialRequirement" },
  { conn: "C15", route: "EWM → ERP", content: "Goods movement 313 at 1a", sap: "EWM goods movement posting (built in), or MBGMCR", isa: "MaterialActual" },
  { conn: "C33", route: "EWM → ERP", content: "Goods movement 315 at 1c", sap: "Same", isa: "MaterialActual" },
  { conn: "C34", route: "MES → ERP", content: "Phase confirmation, staging 2 of 3", sap: "Process order confirmation API", isa: "ProductionPerformance / OperationsPerformance" },
  { conn: "S20", route: "LIMS → ERP", content: "Inspection results on lot 030000004711", sap: "QM-IDI interface for subsystems", isa: "QualityTestResult" },
  { conn: "S22", route: "MES → ERP", content: "Phase confirmation with goods issue 261", sap: "Confirmation API with goods movements", isa: "ProductionPerformance with MaterialActual" },
  { conn: "A1, A2", route: "ERP → EWM, MES", content: "Batch status restricted", sap: "Batch replication, IDoc BATMAS", isa: "MaterialLot status" },
  { conn: "A7", route: "MES → ERP", content: "Kit delayed, new needed-by", sap: "Order status or confirmation API", isa: "ProductionPerformance" },
  { conn: "A11", route: "EWM → ERP", content: "314, then 344", sap: "EWM goods movement posting", isa: "MaterialActual" },
];
export const ERP_MASTER_REPLICATION =
  "Master data (materials, batches, recipes) reaches MES and EWM by the usual replication (MATMAS, BATMAS, recipe download) before the run.";

export const ERP_ROLES: { role: string; does: string; when: string }[] = [
  { role: "Production supervisor", does: "Converts the planned order and releases process order 24-117", when: "Before the run" },
  { role: "QA", does: "Usage decisions; batch status (hold, release); in-process lot usage decision", when: "Incoming lots; exception A; after S20" },
  { role: "MES service user", does: "Confirmations, goods issue 261", when: "C34, S22" },
  { role: "EWM", does: "Goods movements 313, 315, 314, 344", when: "C15, C33, A11" },
  { role: "LIMS service user", does: "Inspection results", when: "S20" },
  { role: "Warehouse and line operators", does: "Nothing in ERP. They sign in the custody app, which writes to EWM and MES.", when: "" },
];

export const MOVEMENT_TYPES: Record<string, string> = {
  "101": "Goods receipt",
  "261": "Goods issue to the order",
  "313": "Stock removal, in transfer",
  "314": "Reversal of 313",
  "315": "Placement after transfer",
  "321": "Quality inspection → unrestricted",
  "343": "Blocked → unrestricted",
  "344": "Unrestricted → blocked",
};
