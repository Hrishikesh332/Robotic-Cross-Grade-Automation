import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Shell } from "@/components/app/Shell";
import { SimProvider } from "@/components/sim/SimProvider";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Cockpit | Connected Site", template: "%s | Connected Site" },
  description:
    "Run process order 24-117 from the warehouse to the cleanroom and back, and watch every system react, from ERP, MES, EWM and LIMS to the fleet, the airlock and the robots.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
      <body className="min-h-dvh bg-bg font-sans text-ink">
        <SimProvider>
          <Shell>{children}</Shell>
        </SimProvider>
      </body>
    </html>
  );
}
