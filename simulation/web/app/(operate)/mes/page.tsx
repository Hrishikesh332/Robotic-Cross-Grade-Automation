import type { Metadata } from "next";
import { PageTitle } from "@/components/app/atoms";
import { MesHeader, MesOverview } from "@/components/systems/Areas";
import { ObjectPage, ObjectTabs, OfflineNote, Records, SystemConnections } from "@/components/systems/parts";

export const metadata: Metadata = { title: "MES" };

export default function MesPage() {
  return (
    <ObjectPage>
      <PageTitle eyebrow="Level 3 · manufacturing" title="MES">
        Runs the order on Line 2 and keeps the electronic batch record. It accepts the kit at 1c and releases the sample at 2a.
      </PageTitle>
      <OfflineNote />
      <MesHeader />
      <div className="mt-6">
        <ObjectTabs
          tabs={[
            { id: "overview", label: "Overview", node: <MesOverview /> },
            { id: "connections", label: "Connections", node: <SystemConnections system="MES" /> },
            { id: "messages", label: "Messages", node: <Records system="MES" /> },
          ]}
        />
      </div>
    </ObjectPage>
  );
}
