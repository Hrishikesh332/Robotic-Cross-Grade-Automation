import type { Metadata } from "next";
import { PageTitle } from "@/components/app/atoms";
import { KindLegend } from "@/components/site/parts";
import { AirlockRecipe, GradeLimits, ProcessSteps, Sources, ZoneTable } from "@/components/site/Process";
import { ObjectPage, ObjectTabs } from "@/components/systems/parts";

export const metadata: Metadata = { title: "Process and conditions" };

export default function ProcessPage() {
  return (
    <ObjectPage>
      <PageTitle eyebrow="Every step, its limits and its record" title="Process and conditions">
        From goods receipt to the QC decision, each step with where it happens, who does it, the parameters it must meet, what it records and what happens
        when it fails. Room conditions and the airlock recipe come from the same data.
      </PageTitle>
      <div className="mb-5">
        <KindLegend />
      </div>
      <ObjectTabs
        tabs={[
          { id: "steps", label: "Steps", node: <ProcessSteps /> },
          { id: "zones", label: "Rooms", node: <ZoneTable /> },
          { id: "grades", label: "Grade limits", node: <GradeLimits /> },
          { id: "airlock", label: "Airlock recipe", node: <AirlockRecipe /> },
          { id: "sources", label: "Sources", node: <Sources /> },
        ]}
      />
    </ObjectPage>
  );
}
