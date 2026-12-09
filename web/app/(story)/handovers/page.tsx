import type { Metadata } from "next";
import { navNo } from "@/lib/nav";
import { HandoverTabs } from "@/components/HandoverTabs";
import { PageHeader, Section } from "@/components/ui";
import { CONTRACT_TERMS } from "@/lib/content";

export const metadata: Metadata = { title: "Handovers" };

export default function HandoversPage() {
  return (
    <>
      <PageHeader eyebrow={`${navNo("/handovers")} Handovers`} title="Four handovers, each released by the sender and accepted by the receiver.">
        Each team owns its area. The handovers are the contracts between teams, written at task level, so no team needs
        to know another team&apos;s robots or software. Each signature is stored in the system that owns that step; the
        custody event that announces it is shared on the backbone.
      </PageHeader>

      <div className="pb-16">
        <HandoverTabs />
      </div>

      <Section open title="What each pair of teams signs before go-live" intro="Nine terms, agreed once, so nobody improvises a custody decision on the floor.">
        <ul className="grid gap-x-10 sm:grid-cols-2">
          {CONTRACT_TERMS.map((t) => (
            <li key={t} className="flex items-start gap-3 border-b border-line py-3.5">
              <svg aria-hidden viewBox="0 0 16 16" className="mt-1 size-4 shrink-0 text-accent">
                <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {t}
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
