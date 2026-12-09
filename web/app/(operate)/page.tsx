import type { Metadata } from "next";
import { Cockpit } from "@/components/cockpit/Cockpit";

export const metadata: Metadata = { title: { absolute: "Cockpit | Connected Site" } };

export default function CockpitPage() {
  return <Cockpit />;
}
