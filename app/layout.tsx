import type { Metadata, Viewport } from "next";
import { fontVariables } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dry Run: rehearse your event before it happens",
  description:
    "Enter the event type, date, budget and guest count. Three AI agents write the budget, the schedule of the day and a dated checklist, Devil's Advocate sends weak parts back with numbers, and the day is run hour by hour to find where it breaks.",
  applicationName: "Dry Run",
  openGraph: {
    title: "Dry Run",
    description: "Rehearse your event before it happens: a plan that is checked, broken and fixed in front of you.",
    type: "website",
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: "#17161a",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={fontVariables}>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
