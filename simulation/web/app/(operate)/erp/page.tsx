import type { Metadata } from "next";
import { PageTitle } from "@/components/app/atoms";
import { ErpReference } from "@/components/reference/ErpReference";
import { ErpDocuments, ErpHeader, ErpInterfaces, ErpQuality, ErpStock } from "@/components/systems/Erp";
import { ObjectPage, ObjectTabs, OfflineNote, Records } from "@/components/systems/parts";

export const metadata: Metadata = { title: "ERP" };

export default function ErpPage() {
  return (
    <ObjectPage>
      <PageTitle eyebrow="Level 4 · SAP S/4HANA as the example" title="ERP">
        Plans the order, owns stock value and batch status, and keeps the official postings. It talks to each area only
        through that area&apos;s level-3 system.
      </PageTitle>
      <OfflineNote />
      <ErpHeader />
      <div className="mt-6">
        <ObjectTabs
          tabs={[
            { id: "docs", label: "Documents", node: <ErpDocuments /> },
            { id: "stock", label: "Stock", node: <ErpStock /> },
            { id: "quality", label: "Quality", node: <ErpQuality /> },
            { id: "interfaces", label: "Interfaces", node: <ErpInterfaces /> },
            { id: "messages", label: "Messages", node: <Records system="ERP" /> },
            { id: "reference", label: "Reference", node: <ErpReference /> },
          ]}
        />
      </div>
    </ObjectPage>
  );
}
