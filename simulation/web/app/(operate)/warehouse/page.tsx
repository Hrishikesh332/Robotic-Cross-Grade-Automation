import type { Metadata } from "next";
import { Card, PageTitle } from "@/components/app/atoms";
import { WarehouseReference } from "@/components/reference/WarehouseReference";
import { Equipment, WarehouseHeader, WarehouseTasks, WarehouseTransport } from "@/components/systems/Areas";
import { ObjectPage, ObjectTabs, OfflineNote, Records, SystemConnections } from "@/components/systems/parts";

export const metadata: Metadata = { title: "Warehouse" };

const ALSO = ["WCS", "Fleet"];

export default function WarehousePage() {
  return (
    <ObjectPage>
      <PageTitle eyebrow="Level 3 and below · SAP EWM, Kardex WCS, fleet manager" title="Warehouse">
        EWM turns the order into warehouse tasks, the Kardex presents the tray, and one fleet manager sends the ABB YuMi
        MoMa and the Stäubli Sterimove. The cart leaves the warehouse only after 1a.
      </PageTitle>
      <OfflineNote />
      <WarehouseHeader />
      <div className="mt-6">
        <ObjectTabs
          tabs={[
            { id: "tasks", label: "Tasks", node: <WarehouseTasks /> },
            { id: "transport", label: "Transport orders", node: <WarehouseTransport /> },
            {
              id: "equipment",
              label: "Equipment",
              node: (
                <Card title="Kardex, MoMa and Sterimove">
                  <Equipment ids={["KARDEX-1", "YUMI-MOMA-1", "STERIMOVE-1"]} />
                </Card>
              ),
            },
            { id: "connections", label: "Connections", node: <SystemConnections system="WMS" also={ALSO} /> },
            { id: "messages", label: "Messages", node: <Records system="WMS" also={ALSO} /> },
            { id: "reference", label: "Reference", node: <WarehouseReference /> },
          ]}
        />
      </div>
    </ObjectPage>
  );
}
