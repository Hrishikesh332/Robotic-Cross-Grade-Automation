import type { Metadata } from "next";
import { Card, PageTitle } from "@/components/app/atoms";
import { Equipment, QcHeader, QcOverview } from "@/components/systems/Areas";
import { ObjectPage, ObjectTabs, OfflineNote, Records, SystemConnections } from "@/components/systems/parts";
import { LAB_EQUIPMENT } from "@/lib/content";

export const metadata: Metadata = { title: "QC" };

const ALSO = ["Lab"];

function LabReference() {
  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <div>
        <h3 className="font-semibold">QC context: the LAPP lab pilot</h3>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          The hackathon deck&apos;s lab pilot equipment. Handover 2 ends at sample receipt, so the lab can change its own
          automation without changing its contract with manufacturing.
        </p>
      </div>
      <ul className="divide-y divide-line rounded-xl border border-line">
        {LAB_EQUIPMENT.map((l) => (
          <li key={l.model} className="grid gap-1 px-4 py-3 sm:grid-cols-2 sm:gap-6">
            <span className="text-sm font-medium">{l.model}</span>
            <span className="text-sm text-muted">{l.role}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function QcPage() {
  return (
    <ObjectPage>
      <PageTitle eyebrow="Level 3 and below · LIMS with QM, lab orchestrator, HPLC-1" title="QC">
        LIMS plans the test, the lab orchestrator runs it on HPLC-1, and the reviewer approves the result at 3. The result
        goes to the batch record and to the inspection lot in ERP.
      </PageTitle>
      <OfflineNote />
      <QcHeader />
      <div className="mt-6">
        <ObjectTabs
          tabs={[
            { id: "overview", label: "Overview", node: <QcOverview /> },
            {
              id: "instrument",
              label: "Instrument",
              node: (
                <Card title="HPLC-1 and the sample carrier">
                  <Equipment ids={["HPLC-1", "STERIMOVE-1"]} />
                </Card>
              ),
            },
            { id: "connections", label: "Connections", node: <SystemConnections system="LIMS" also={ALSO} /> },
            { id: "messages", label: "Messages", node: <Records system="LIMS" also={ALSO} /> },
            { id: "reference", label: "Lab pilot", node: <LabReference /> },
          ]}
        />
      </div>
    </ObjectPage>
  );
}
