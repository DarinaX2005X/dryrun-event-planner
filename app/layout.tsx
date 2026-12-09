import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import "./globals.css";

const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], display: "swap", variable: "--font-archivo" });

export const metadata: Metadata = {
  title: "Dry Run: event plans checked before your guests arrive",
  description:
    "Enter the event type, date, budget and guest count. Three AI agents write the schedule, budget split and checklist, and Devil's Advocate checks every number and sends mistakes back before you see the plan.",
  applicationName: "Dry Run",
  openGraph: {
    title: "Dry Run",
    description: "Three agents plan your event and argue about it until the numbers hold.",
    type: "website",
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: "#10201c",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={archivo.variable}>
      <body>
        <a className="skip" href="#brief">
          Skip to the event brief
        </a>
        {children}
      </body>
    </html>
  );
}
