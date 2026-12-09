import type { Metadata } from "next";
import { PageTitle } from "@/components/app/atoms";
import { BatchRecord } from "@/components/mes/BatchRecord";
import { MesDesign } from "@/components/mes/Design";
import { MesFlow } from "@/components/diagrams/MesFlow";
import { MesAction, MesHeader, MesKpis } from "@/components/mes/Header";
import { Line } from "@/components/mes/Line";
import { Materials } from "@/components/mes/Materials";
import { Review } from "@/components/mes/Review";
import { ObjectPage, ObjectTabs, OfflineNote, Records, SystemConnections } from "@/components/systems/parts";

export const metadata: Metadata = { title: "MES" };

export default function MesPage() {
  return (
    <ObjectPage>
      <PageTitle eyebrow="Level 3 · manufacturing execution" title="MES">
        Runs order 24-117 from its control recipe and keeps the batch record, robot handovers included.
      </PageTitle>
      <OfflineNote />
      <div className="space-y-4">
        <MesAction />
        <MesHeader />
        <MesKpis />
      </div>
      <div className="mt-6">
        <ObjectTabs
          tabs={[
            { id: "record", label: "Batch record", node: <BatchRecord /> },
            { id: "workflow", label: "Workflow", node: <MesFlow /> },
            { id: "review", label: "Review", node: <Review /> },
            { id: "materials", label: "Materials", node: <Materials /> },
            { id: "line", label: "Line 2", node: <Line /> },
            { id: "design", label: "How it works", node: <MesDesign />, technical: true },
            { id: "connections", label: "Connections", node: <SystemConnections system="MES" /> },
            { id: "messages", label: "Messages", node: <Records system="MES" /> },
          ]}
        />
      </div>
    </ObjectPage>
  );
}
