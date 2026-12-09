import "@/components/landing/landing.css";
import { DayFixed } from "@/components/landing/DayFixed";
import { Footer } from "@/components/landing/Footer";
import { Hero, TopBar } from "@/components/landing/Hero";
import { Pause } from "@/components/landing/Pause";
import { Rehearsal } from "@/components/landing/Rehearsal";
import { getRehearsal } from "@/components/landing/story";
import { Takeaway } from "@/components/landing/Takeaway";

export default async function Home() {
  // Real offline runs of the engine on the samples, recomputed once a day so the checklist dates are counted from today.
  const r = await getRehearsal();
  return (
    <div className="lp">
      <TopBar />
      <main id="main">
        <Hero r={r} />
        <Pause />
        <Rehearsal r={r} />
        <DayFixed r={r} />
        <Takeaway r={r} />
      </main>
      <Footer sampleId={r.sampleId} />
    </div>
  );
}
