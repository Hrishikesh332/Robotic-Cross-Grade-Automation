import type { Metadata } from "next";
import { PageTitle } from "@/components/app/atoms";
import { DueList, EquipmentList, Findings, MaintenanceFlow, MaintenanceSummary } from "@/components/site/Maintenance";
import { ObjectPage, ObjectTabs } from "@/components/systems/parts";

export const metadata: Metadata = { title: "Equipment and maintenance" };

export default function MaintenancePage() {
  return (
    <ObjectPage>
      <PageTitle eyebrow="Asset management, enforced by MES" title="Equipment and maintenance">
        Maintenance, calibration and requalification plans for every machine and robot on the route, with the spare parts the warehouse keeps for them.
        MES checks the status before each step and stops it if a blocking plan is overdue.
      </PageTitle>
      <MaintenanceSummary />
      <div className="mt-6">
        <ObjectTabs
          tabs={[
            { id: "action", label: "Needs action", node: <div className="space-y-4"><DueList /><Findings /></div> },
            { id: "equipment", label: "Equipment", node: <EquipmentList /> },
            { id: "flow", label: "How it works", node: <MaintenanceFlow /> },
          ]}
        />
      </div>
    </ObjectPage>
  );
}
