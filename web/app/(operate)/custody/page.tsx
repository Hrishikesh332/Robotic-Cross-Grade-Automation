import type { Metadata } from "next";
import { PageTitle } from "@/components/app/atoms";
import { FoldCard } from "@/components/app/Fold";
import { CustodyChain, CustodyEvents } from "@/components/systems/Areas";
import { CustodySummary } from "@/components/systems/Custody";
import { ObjectPage, OfflineNote, SystemConnections } from "@/components/systems/parts";

export const metadata: Metadata = { title: "Custody" };

export default function CustodyPage() {
  return (
    <ObjectPage>
      <PageTitle eyebrow="Custody app and event backbone (EPCIS 2.0)" title="Custody">
        Every time responsibility changes hands, someone signs in their own system and an EPCIS event goes on the
        backbone. 1b needs no signature, because the airlock records its cycle.
      </PageTitle>
      <OfflineNote />
      <CustodySummary />
      <h2 className="mb-3 mt-8 text-[13px] font-semibold">The custody chain</h2>
      <CustodyChain />
      <div className="mt-8 space-y-3">
        <FoldCard title="EPCIS events in this run">
          <CustodyEvents />
        </FoldCard>
        <SystemConnections system="Backbone" also={["People"]} folded />
      </div>
    </ObjectPage>
  );
}
