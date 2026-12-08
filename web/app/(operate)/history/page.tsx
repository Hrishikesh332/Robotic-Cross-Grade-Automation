import type { Metadata } from "next";
import { Suspense } from "react";
import { History } from "@/components/history/History";
import { ObjectPage } from "@/components/systems/parts";

export const metadata: Metadata = { title: "History" };

export default function HistoryPage() {
  return (
    <ObjectPage>
      <Suspense fallback={<p className="text-sm text-muted">Loading history…</p>}>
        <History />
      </Suspense>
    </ObjectPage>
  );
}
