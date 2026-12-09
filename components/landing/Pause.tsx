/** Who it is for, and why the plan needs checking: two sourced cases from organisers, then the turn to the product. */
export function Pause() {
  return (
    <section className="lp-pause" aria-labelledby="lp-pause-h">
      <h2 className="lp-pause__h" id="lp-pause-h">
        You are organising a wedding, an offsite or a meetup yourself, with real money and a date that is getting close
      </h2>
      <div className="lp-pause__cases">
        <blockquote className="lp-case">
          <p>
            Three weeks before the wedding, a couple was told the venue would add more than <strong className="display">$10,000</strong> in service and
            sustainability fees from the fine print.
          </p>
          <footer className="lp-case__src">
            <a href="https://www.reddit.com/r/weddingplanning/comments/1nqueew/being_told_theres_an_extra_10k_charge_to_the/" rel="noreferrer">
              r/weddingplanning
            </a>
          </footer>
        </blockquote>
        <blockquote className="lp-case">
          <p>
            <strong className="display">65%</strong> of event planners go over budget, by <strong className="display">20%</strong> on average, and catering
            invoices often add an 18% service charge the first quote left out.
          </p>
          <footer className="lp-case__src">
            <a href="https://qondor.com/blog/the-hidden-costs-of-event-planning" rel="noreferrer">
              Qondor, The Hidden Costs of Event Planning
            </a>
          </footer>
        </blockquote>
      </div>
      <p className="lp-pause__turn">Dry Run looks for surprises like these while your event is still a plan on paper.</p>
    </section>
  );
}
