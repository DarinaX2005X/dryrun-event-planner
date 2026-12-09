import type { Metadata } from "next";
import { ShareView } from "./ShareView";

export const metadata: Metadata = {
  title: "A shared event plan | Dry Run",
  description: "An event plan rehearsed by Dry Run: a budget that adds up, the day by the clock and a checklist dated from today.",
  robots: { index: false, follow: false },
};

export default function SharePage() {
  return <ShareView />;
}
