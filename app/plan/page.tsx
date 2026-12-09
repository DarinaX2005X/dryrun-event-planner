import type { Metadata } from "next";
import { Workspace } from "@/components/workspace/Workspace";

export const metadata: Metadata = {
  title: "Plan your event | Dry Run",
  description:
    "Enter the event, the date, the budget and the guests. Three agents draft the budget, the day and a dated checklist, send weak parts back with numbers and run the day hour by hour.",
};

export default async function PlanPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const sample = typeof params.sample === "string" ? params.sample : undefined;
  return <Workspace sample={sample} />;
}
