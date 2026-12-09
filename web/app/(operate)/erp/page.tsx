import type { Metadata } from "next";
import { PageTitle } from "@/components/app/atoms";
import { ErpReference } from "@/components/reference/ErpReference";
import { ErpDocuments, ErpException, ErpHeader, ErpInterfaces, ErpKpis, ErpOverview, ErpQuality, ErpStock } from "@/components/systems/Erp";
import { ObjectPage, ObjectTabs, OfflineNote, Records } from "@/components/systems/parts";

export const metadata: Metadata = { title: "ERP" };

export default function ErpPage() {
  return (
    <ObjectPage>
      <PageTitle eyebrow="Level 4 · SAP S/4HANA" title="ERP">
        The official record of order 24-117, with its postings, stock and quality.
      </PageTitle>
      <OfflineNote />
      <div className="space-y-4">
        <ErpHeader />
        <ErpException />
        <ErpKpis />
      </div>
      <div className="mt-6">
        <ObjectTabs
          tabs={[
            { id: "overview", label: "Overview", node: <ErpOverview /> },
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
