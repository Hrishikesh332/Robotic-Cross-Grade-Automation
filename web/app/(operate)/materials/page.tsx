import type { Metadata } from "next";
import { PageTitle } from "@/components/app/atoms";
import { KitBom, LotTable, MaterialMaster, MaterialsSummary, StockTable, StorageConditions } from "@/components/site/Materials";
import { KindLegend } from "@/components/site/parts";
import { ObjectPage, ObjectTabs } from "@/components/systems/parts";

export const metadata: Metadata = { title: "Materials and stock" };

export default function MaterialsPage() {
  return (
    <ObjectPage>
      <PageTitle eyebrow="Master data from the ERP material master and WMS stock" title="Materials and stock">
        Everything the warehouse holds for order 24-117 and the site. That covers raw materials, packaging, consumables, lab chemicals and labware, and spare parts.
        Each has its grade, pack, storage condition and reorder rule.
      </PageTitle>
      <MaterialsSummary />
      <div className="mt-6">
        <ObjectTabs
          tabs={[
            { id: "stock", label: "Stock", node: <StockTable /> },
            { id: "lots", label: "Lots", node: <LotTable /> },
            { id: "kit", label: "Order 24-117 kits", node: <KitBom /> },
            { id: "master", label: "Material master", node: <MaterialMaster /> },
            { id: "storage", label: "Storage conditions", node: <div className="space-y-3"><KindLegend /><StorageConditions /></div> },
          ]}
        />
      </div>
    </ObjectPage>
  );
}
