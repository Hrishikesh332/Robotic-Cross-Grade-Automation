import type { Metadata } from "next";
import { PageTitle } from "@/components/app/atoms";
import { SystemReference } from "@/components/reference/SystemReference";
import { ObjectPage, ObjectTabs } from "@/components/systems/parts";
import { SystemMap } from "@/components/systems/SystemMap";

export const metadata: Metadata = { title: "System map" };

export default function SystemPage() {
  return (
    <ObjectPage>
      <PageTitle eyebrow="ISA-95 levels, live" title="System map">
        Is everything connected, and structured to the standard? Each line lights up as its message passes, labelled with
        the standard it uses. ERP reaches each area only through that area&apos;s level-3 system.
      </PageTitle>
      <ObjectTabs
        tabs={[
          { id: "map", label: "Live map", node: <SystemMap /> },
          { id: "reference", label: "Reference", node: <SystemReference /> },
        ]}
      />
    </ObjectPage>
  );
}
