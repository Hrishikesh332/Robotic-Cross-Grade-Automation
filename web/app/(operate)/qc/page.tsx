import type { Metadata } from "next";
import { PageTitle } from "@/components/app/atoms";
import { Equipment } from "@/components/systems/Areas";
import { QcHeader, QcOverview, QcStore } from "@/components/systems/Qc";
import { ObjectPage, ObjectTabs, OfflineNote, Records, SystemConnections } from "@/components/systems/parts";
import { LAB_EQUIPMENT } from "@/lib/content";

export const metadata: Metadata = { title: "QC" };

const ALSO = ["Lab"];

function LabReference() {
  return (
    <ul className="divide-y divide-line rounded-xl border border-line">
      {LAB_EQUIPMENT.map((l) => (
        <li key={l.model} className="grid gap-1 px-4 py-3 sm:grid-cols-2 sm:gap-6">
          <span className="text-sm font-medium">{l.model}</span>
          <span className="text-sm text-muted">{l.role}</span>
        </li>
      ))}
    </ul>
  );
}

export default function QcPage() {
  return (
    <ObjectPage>
      <PageTitle eyebrow="LIMS and the at-line lab" title="QC">
        The in-process sample from Line 2, from release to approved result.
      </PageTitle>
      <OfflineNote />
      <QcHeader />
      <div className="mt-6">
        <ObjectTabs
          tabs={[
            { id: "overview", label: "Overview", node: <QcOverview /> },
            { id: "store", label: "Lab store", node: <QcStore /> },
            {
              id: "instrument",
              label: "Instrument",
              node: <Equipment ids={["HPLC-1", "STERIMOVE-1"]} />,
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
