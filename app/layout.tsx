import type { Metadata, Viewport } from "next";
import { fontVariables } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dry Run: rehearse your event before it happens",
  description:
    "Planning a wedding, an offsite or a meetup yourself? Enter the date, budget and guest count. Three AI agents write the budget, the schedule of the day and a checklist dated from today, send weak parts back with numbers, and run the day minute by minute to find where it breaks before it costs you money.",
  applicationName: "Dry Run",
  openGraph: {
    title: "Dry Run: rehearse your event before it happens",
    description:
      "A plan for your event that is checked, run minute by minute and fixed before the day: a budget that adds up, the day's schedule and a dated checklist.",
    type: "website",
    siteName: "Dry Run",
  },
  twitter: {
    card: "summary",
    title: "Dry Run: rehearse your event before it happens",
    description: "A plan for your event that is checked, run minute by minute and fixed before the day.",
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
