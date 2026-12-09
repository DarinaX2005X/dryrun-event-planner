import "@/components/landing/landing.css";
import { DayRun } from "@/components/landing/DayRun";
import { Finale } from "@/components/landing/Finale";
import { Footer } from "@/components/landing/Footer";
import { Hero, TopBar } from "@/components/landing/Hero";
import { How } from "@/components/landing/How";
import { Pause } from "@/components/landing/Pause";
import { Result } from "@/components/landing/Result";
import { getLanding } from "@/components/landing/story";

export default async function Home() {
  // Real offline runs of the engine on the samples, recomputed once a day so the checklist dates are counted from today.
  const data = await getLanding();
  return (
    <div className="lp">
      <TopBar />
      <main id="main">
        <Hero data={data} />
        <Pause />
        <How data={data} />
        <DayRun data={data} />
        <Result data={data} />
        <Finale data={data} />
      </main>
      <Footer sampleId={data.day.sampleId} />
    </div>
  );
}
