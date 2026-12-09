import { Card } from "@/components/app/atoms";
import { SourceTag } from "@/components/site/parts";
import { MASTER_RECIPE } from "@/lib/site";

const MR = MASTER_RECIPE;

/** What this MES does that a classic eBR does not: the robot chain is part of the batch record. */
const IDEAS: { title: string; text: string; where: string; basis: string[] }[] = [
  {
    title: "The handover is a batch-record entry",
    text:
      "Each robot leg and each handover (1a, 1b, 1c, 2a, 2b) is a phase of the control recipe. Its custody event, signer, seal and conditions fill the phase, so the batch record and the custody chain are one record, not two logs a reviewer has to reconcile.",
    where: "UP2 and P5.4, filled from C13, C22, C30, S04, S11",
    basis: ["CH4", "CFR211"],
  },
  {
    title: "The recipe pulls the material",
    text:
      "MES calls kit 2 off at the time the recipe needs it (start of P3.3.1) minus the planned lead time of the robot chain, instead of at order release. The kit arrives as the vessel is ready, so out-of-storage time stays short.",
    where: "P2.2.1, call-off C03",
    basis: ["ISA95", "TAPPIA24"],
  },
  {
    title: "Clocks run across systems",
    text:
      "Out-of-storage time starts at the Kardex pick (WMS) and stops at the last addition (MES); the sample clock starts at sampling (MES) and stops when the HPLC run starts (lab). MES starts and stops each clock from events of other systems, and checks it against the recipe limit.",
    where: "OST, BULK, SAMPLE",
    basis: ["ANNEX1"],
  },
  {
    title: "Review by exception covers logistics and equipment",
    text:
      "The review rules check signatures, values, clocks and handovers, and the equipment gate checks robots and the airlock the same way as the vessel and the filler. The supervisor reads what the rules flag and signs once, with the meaning of the signature.",
    where: "RB1 to RB7, P1.2.1, BR",
    basis: ["GAMP5", "PART11", "ANNEX11"],
  },
];

const MAP: { std: string; basis: string; here: string }[] = [
  { std: "ISA-88 procedural model", basis: "ISA88", here: "Master recipe MR-OCT200-500 v3.0 → control recipe for 24-117, with 6 unit procedures and 36 phases; procedure state idle, running, held, complete." },
  { std: "ISA-95 Part 3 activities", basis: "ISA95", here: "Dispatching (job orders), execution, data collection (phase values), tracking (genealogy), performance analysis (ProductionPerformance to ERP)." },
  { std: "OPC UA for ISA-95 job control", basis: "OPC10031", here: "M01 and M05 send the JobOrder to VSL-L2 and FILLER-L2 with parameters and material and equipment requirements; M02 and M06 return the JobResponse with the data MES records." },
  { std: "PackML", basis: "PACKML", here: "FILLER-L2 reports IDLE → EXECUTE → COMPLETE and its produced and defective counts; MES reads them into P5.5.1 and the reconciliation." },
  { std: "Batch record contents", basis: "CH4", here: "EU GMP 4.20 (a) to (i) and 21 CFR 211.188 mapped to the record; see the Review tab." },
  { std: "Second-person verification", basis: "CFR211", here: "Line clearance, dispensing, the excipient additions and both octreotide additions are performed and verified by two different people (211.101(d)); RB2 checks it." },
  { std: "Electronic signatures", basis: "PART11", here: "Each signature carries signer, time and meaning and is linked to its record (11.50, 11.70); BR is signed with the meaning “reviewed by exception”." },
  { std: "Review by exception", basis: "GAMP5", here: "Rules run when each value is recorded; humans review only the flagged items, the notes and the open results." },
  { std: "Sterile manufacture", basis: "ANNEX1", here: "PUPSIT and post-use filter integrity, bioburden before filtration, Grade A monitoring during the fill, bulk hold time." },
  { std: "QP certification", basis: "ANNEX16", here: "MES hands over a reviewed record with open items listed; QA disposition and QP certification follow outside MES." },
];

/** How the MES of this site is built, and what it rests on. */
export function MesDesign() {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        {IDEAS.map((i, n) => (
          <section key={i.title} className="rounded-xl border border-line bg-bg p-4">
            <p className="text-xs text-muted">Idea {n + 1}</p>
            <p className="mt-0.5 text-[15px] font-semibold">{i.title}</p>
            <p className="mt-1.5 text-[13px] text-muted">{i.text}</p>
            <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
              <span>{i.where}</span>
              {i.basis.map((b) => (
                <SourceTag key={b} id={b} />
              ))}
            </p>
          </section>
        ))}
      </div>
      <Card title="Standards, and where each shows in this MES" pad={false}>
        <ul className="divide-y divide-line">
          {MAP.map((m) => (
            <li key={m.std} className="grid gap-x-4 gap-y-1 px-4 py-2.5 text-[13px] sm:grid-cols-[14rem_minmax(0,1fr)]">
              <span className="flex flex-wrap items-center gap-1.5 font-medium">
                {m.std} <SourceTag id={m.basis} />
              </span>
              <span className="text-muted">{m.here}</span>
            </li>
          ))}
        </ul>
      </Card>
      <p className="text-xs text-muted">
        {MR.model} Approved by {MR.approvedBy}; effective {MR.effective}.
      </p>
    </div>
  );
}
