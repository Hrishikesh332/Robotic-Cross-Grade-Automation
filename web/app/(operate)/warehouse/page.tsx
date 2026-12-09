import type { Metadata } from "next";
import { PageTitle } from "@/components/app/atoms";
import { WarehouseReference } from "@/components/reference/WarehouseReference";
import { Equipment } from "@/components/systems/Areas";
import { WarehouseHeader, WarehouseTasks } from "@/components/systems/Warehouse";
import { WarehouseLive } from "@/components/systems/WarehouseLive";
import { TransportContracts } from "@/components/warehouse/Contracts";
import { WarehouseDesign } from "@/components/warehouse/Design";
import { WarehouseBasis } from "@/components/diagrams/WarehouseBasis";
import { WarehouseLedger } from "@/components/warehouse/Ledger";
import { WarehouseLocations } from "@/components/warehouse/Locations";
import { WarehouseUnits } from "@/components/warehouse/Units";
import { ObjectPage, ObjectTabs, OfflineNote, Records, SystemConnections } from "@/components/systems/parts";

export const metadata: Metadata = { title: "Warehouse" };

const ALSO = ["WCS", "Fleet"];

export default function WarehousePage() {
  return (
    <ObjectPage>
      <PageTitle eyebrow="EWM, Kardex and the robot fleet" title="Warehouse">
        Kit 2 of 3 from the Kardex to the cart, and every lot at its location.
      </PageTitle>
      <OfflineNote />
      <WarehouseHeader />
      <div className="mt-6">
        <ObjectTabs
          tabs={[
            { id: "overview", label: "Overview", node: <WarehouseTasks /> },
            { id: "basis", label: "Design basis", node: <WarehouseBasis /> },
            { id: "stock", label: "Stock", node: <WarehouseLive /> },
            { id: "ledger", label: "Ledger", node: <WarehouseLedger /> },
            { id: "units", label: "Units", node: <WarehouseUnits /> },
            { id: "locations", label: "Locations", node: <WarehouseLocations /> },
            { id: "equipment", label: "Equipment", node: <Equipment ids={["KARDEX-1", "YUMI-MOMA-1", "LD90-1", "STERIMOVE-1"]} /> },
            { id: "transport", label: "Transport orders", node: <TransportContracts />, technical: true },
            { id: "design", label: "How it is built", node: <WarehouseDesign />, technical: true },
            { id: "connections", label: "Connections", node: <SystemConnections system="WMS" also={ALSO} /> },
            { id: "messages", label: "Messages", node: <Records system="WMS" also={ALSO} /> },
            { id: "reference", label: "Reference", node: <WarehouseReference /> },
          ]}
        />
      </div>
    </ObjectPage>
  );
}
