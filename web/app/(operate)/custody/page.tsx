import type { Metadata } from "next";
import { PageTitle } from "@/components/app/atoms";
import { CustodyChain, CustodyEvents } from "@/components/systems/Areas";
import { ObjectPage, OfflineNote, SystemConnections } from "@/components/systems/parts";

export const metadata: Metadata = { title: "Custody" };

export default function CustodyPage() {
  return (
    <ObjectPage>
      <PageTitle eyebrow="Custody app and event backbone · EPCIS 2.0" title="Custody">
        Every time responsibility changes hands, someone signs in their own system and an EPCIS event goes on the
        backbone. 1b needs no signature: the airlock records its cycle.
      </PageTitle>
      <OfflineNote />
      <CustodyChain />
      <h2 className="mb-3 mt-8 text-[13px] font-semibold">EPCIS events in this run</h2>
      <CustodyEvents />
      <div className="mt-8">
        <SystemConnections system="Backbone" also={["People"]} />
      </div>
    </ObjectPage>
  );
}
