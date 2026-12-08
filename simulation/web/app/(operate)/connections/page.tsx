import type { Metadata } from "next";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/atoms";
import { ConnectionsBoard } from "@/components/systems/Connections";
import { ObjectPage } from "@/components/systems/parts";

export const metadata: Metadata = { title: "Connections" };

export default function ConnectionsPage() {
  return (
    <ObjectPage>
      <PageTitle eyebrow="The brief's eight steps, as connections" title="Connections">
        Every message between two systems, grouped by the step of the brief it serves. Each one ticks when it fires. Click
        an id to see its payload.
      </PageTitle>
      <Suspense fallback={<p className="text-sm text-muted">Loading connections…</p>}>
        <ConnectionsBoard />
      </Suspense>
    </ObjectPage>
  );
}
