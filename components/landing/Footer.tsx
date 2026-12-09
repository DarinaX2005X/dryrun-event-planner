import { Mark } from "@/components/kit";
import { PLAN_HREF } from "./Hero";
import { sampleHref } from "./story";

const REPO = "https://github.com/DarinaX2005X/dryrun-event-planner";

/** The stage after the show: the ghost light left on, and the links. */
export function Footer({ sampleId }: { sampleId: string }) {
  return (
    <footer className="lp-foot">
      <div className="lp-foot__lamp" aria-hidden="true">
        <Mark />
      </div>
      <div className="lp-foot__body">
        <p className="lp-foot__line">
          <span className="brand__word">Dry Run</span>
          <span>Rehearse your event before it happens.</span>
        </p>
        <nav className="lp-foot__nav" aria-label="Footer">
          <a className="lp-link" href={PLAN_HREF}>
            Plan my event
          </a>
          <a className="lp-link" href={sampleHref(sampleId)}>
            Try a sample
          </a>
          <a className="lp-link" href="#how">
            How it works
          </a>
          <a className="lp-link" href="#numbers">
            Where the numbers come from
          </a>
          <a className="lp-link" href={REPO} rel="noreferrer">
            Source code on GitHub
          </a>
        </nav>
      </div>
    </footer>
  );
}
