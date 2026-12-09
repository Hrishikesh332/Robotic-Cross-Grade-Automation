import type { Metadata } from "next";
import { PageTitle } from "@/components/app/atoms";
import { SystemReference } from "@/components/reference/SystemReference";
import { ObjectPage, ObjectTabs } from "@/components/systems/parts";
import { SystemMap } from "@/components/systems/SystemMap";

export const metadata: Metadata = { title: "System map" };

export default function SystemPage() {
  return (
    <ObjectPage>
      <PageTitle eyebrow="ISA-95 levels" title="System map">
        Which systems each step of the run uses, and the messages between them.
      </PageTitle>
      <ObjectTabs
        tabs={[
          { id: "map", label: "Map", node: <SystemMap /> },
          { id: "reference", label: "Reference", node: <SystemReference /> },
        ]}
      />
    </ObjectPage>
  );
}
