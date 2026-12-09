// What each checkpoint code means, in plain words. One place for the Admin page and the cockpit.
// Who may sign and which training they need come from the simulation (access section of site_data.json);
// this file only explains the codes.

export type CheckpointGroup = { id: string; title: string; route: string };

export type CheckpointDef = {
  id: string;
  /** Short name, for column heads and buttons. */
  name: string;
  group: string;
  /** What happens here and what the signature confirms, in one or two sentences. */
  means: string;
  where: string;
  /** The role that signs, or null when a machine records it. */
  signer: string | null;
  /** The system the signature or record lands in. */
  system: string;
  /** What the signature or record sets off. */
  then: string;
  automated?: boolean;
};

/** How the codes are built, in one paragraph. */
export const CODE_KEY =
  "The number is the handover. Handover 1 moves materials from the warehouse to Line 2, 2 moves a sample to the QC lab, 3 sends the result back. " +
  "The letter is the step within it, in order, so a is the sender releasing and the last letter is the receiver accepting. " +
  "1b sits between them. The airlock records it, and nobody signs. " +
  "BR, QA, QP and Q1 are not handovers. BR closes the batch record, QA signs the batch disposition, QP certifies the batch for release, and Q1 takes a diverted cart into quarantine.";

export const CHECKPOINT_GROUPS: CheckpointGroup[] = [
  { id: "1", title: "Handover 1 · materials", route: "Warehouse to Line 2, through airlock MAL-2" },
  { id: "2", title: "Handover 2 · sample", route: "Line 2 to the at-line QC lab" },
  { id: "3", title: "Handover 3 · result", route: "QC lab to production and QA" },
  { id: "BR", title: "Batch record", route: "Production review before QA" },
  { id: "REL", title: "Batch release", route: "QA disposition, then QP certification (EU GMP Annex 16)" },
  { id: "Q", title: "Exception · cart to quarantine", route: "Only when a lot goes on hold in transit or the dispatch gate blocks 1a" },
];

export const CHECKPOINT_DEFS: CheckpointDef[] = [
  {
    id: "1a",
    name: "Release cart",
    group: "1",
    means: "The warehouse operator confirms that the picked kit is complete, sealed and still released, and hands the cart to the robot.",
    where: "Kardex pick station, warehouse",
    signer: "Warehouse operator",
    system: "WMS",
    then: "The YuMi MoMa leaves with the cart for airlock MAL-2.",
  },
  {
    id: "1b",
    name: "Airlock cycle",
    group: "1",
    means: "Airlock MAL-2 decontaminates the items and moves them onto the clean-side cart. Nobody signs. The airlock records every step and value.",
    where: "Airlock MAL-2, warehouse to Grade D",
    signer: null,
    system: "Airlock PLC",
    then: "The Sterimove carries the clean-side cart to Line 2.",
    automated: true,
  },
  {
    id: "1c",
    name: "Accept at Line 2",
    group: "1",
    means: "The line operator confirms that the right material arrived intact and within its out-of-storage time, and takes it over. They can reject it instead.",
    where: "Line 2 place of use",
    signer: "Line operator",
    system: "MES",
    then: "WMS moves the stock to line-side and handover 1 is closed.",
  },
  {
    id: "2a",
    name: "Release sample",
    group: "2",
    means: "The line operator confirms that the sample is labelled and sealed in the logged box, and hands it to transport.",
    where: "Line 2 sample point",
    signer: "Line operator",
    system: "MES",
    then: "The Sterimove carries the sample box to QC-AL at priority P1.",
  },
  {
    id: "2b",
    name: "Accept sample",
    group: "2",
    means: "The QC sample coordinator checks the seal, the transit temperature and the time since sampling, and takes the sample into the lab.",
    where: "QC-AL sample receipt",
    signer: "QC sample coordinator",
    system: "LIMS",
    then: "The lab clock starts and LIMS schedules the tests.",
  },
  {
    id: "3",
    name: "Approve result",
    group: "3",
    means: "The QC reviewer approves the test result after a second-person review of the data and the audit trail.",
    where: "LIMS, QC lab",
    signer: "QC reviewer",
    system: "LIMS",
    then: "The result goes to MES and the batch record, and on to QA for disposition.",
  },
  {
    id: "BR",
    name: "Review batch record",
    group: "BR",
    means: "The production supervisor reviews the batch record by exception, so only values out of limit, missing signatures and open deviations need a decision.",
    where: "MES, batch record review",
    signer: "Production supervisor",
    system: "MES",
    then: "The reviewed batch record goes to QA for batch release.",
  },
  {
    id: "QA",
    name: "Sign disposition",
    group: "REL",
    means: "The QA officer reviews what the review rules found, the open deviations and the lab results, and signs the batch disposition. Release needs every rule to pass and no deviation open; otherwise the signature puts the batch on hold.",
    where: "QMS, batch disposition",
    signer: "QA officer",
    system: "QMS",
    then: "A released batch goes to the Qualified Person. A batch on hold stays restricted in ERP.",
  },
  {
    id: "QP",
    name: "Certify batch",
    group: "REL",
    means: "The Qualified Person certifies that the batch was made and checked as approved, and enters it in the QP register.",
    where: "QMS, QP register",
    signer: "Qualified Person",
    system: "QMS",
    then: "ERP gets the usage decision and sets batch 24-117 unrestricted.",
  },
  {
    id: "Q1",
    name: "Accept into quarantine",
    group: "Q",
    means: "The cart may not go on. Either a lot went on QA hold while the cart was on the way, or the dispatch gate blocked 1a, for example because a container failed the robot's weight check. The robot took the cart to quarantine bay Q1, and the warehouse operator receives the failed stock into blocked stock.",
    where: "Quarantine cart bay Q1, warehouse",
    signer: "Warehouse operator",
    system: "WMS",
    then: "The failed stock stays blocked until QA decides. Units that passed go back to their bins.",
  },
];

const BY_ID = new Map(CHECKPOINT_DEFS.map((d) => [d.id, d]));
const GROUP_BY_ID = new Map(CHECKPOINT_GROUPS.map((g) => [g.id, g]));

export const cpDef = (id?: string | null) => (id ? BY_ID.get(id) : undefined);
export const cpGroup = (id?: string | null) => GROUP_BY_ID.get(cpDef(id)?.group ?? "");

/** "1a · Release cart" for tooltips; the bare code if it is not defined. */
export const cpLabel = (id: string) => {
  const d = cpDef(id);
  return d ? `${id} · ${d.name}` : id;
};
