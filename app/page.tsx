import { Planner } from "@/components/Planner";
import { llmConfigFromEnv } from "@/lib/llm/openrouter";

export const dynamic = "force-dynamic";

export default function Home() {
  const live = llmConfigFromEnv() !== null;
  return <Planner initialMode={live ? "live" : "offline"} />;
}
