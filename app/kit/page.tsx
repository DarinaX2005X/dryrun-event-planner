import type { Metadata } from "next";
import {
  Agent,
  AgentSign,
  Brand,
  Button,
  Call,
  Choice,
  DeskLine,
  Ledger,
  Mark,
  Measure,
  ModePlate,
  Note,
  Page,
  PlanLine,
  Reason,
  RunSheet,
  SelectField,
  TaskItem,
  TextArea,
  TextField,
  Toggles,
  type CallKind,
  type LedgerLine,
  type MeasurePart,
  type PageState,
  type RunRow,
} from "@/components/kit";
import "./kit.css";

export const metadata: Metadata = { title: "Dry Run kit", robots: { index: false, follow: false } };

/* One event carries the whole kit: a sister's wedding, 80 guests, $18,000, Saturday 20 March 2027, venue 14:00 to 23:00. */
const perGuest = (n: number) => `$${n} a guest`;
const clock = (min: number) => {
  const t = (14 * 60 + min) % (24 * 60);
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};
const minutes = (n: number) => `${Math.round(Math.abs(n))} min`;

const FIRST: LedgerLine[] = [
  {
    key: "venue",
    label: "Venue",
    detail: "Hall and garden, 14:00 to 23:00",
    amount: 4800,
    why: { agent: "workhorse", reason: "The hall's weekend rate for nine hours, from the venue's price list." },
  },
  {
    key: "catering",
    label: "Catering",
    detail: "80 guests",
    amount: 1120,
    check: {
      mine: 14,
      need: 35,
      max: 60,
      format: perGuest,
      round: 1,
      evidence: (
        <>
          Food comes to <strong>$14 a guest</strong>. A seated wedding dinner in this budget costs at least <strong>$35 a guest</strong>.
        </>
      ),
      fix: "Move $1,840.00 from contingency to catering.",
    },
  },
  { key: "bar", label: "Bar and staff", amount: 1450 },
  { key: "photo", label: "Photographer", amount: 2100 },
  { key: "music", label: "Music", amount: 1600 },
  { key: "decor", label: "Decor and flowers", amount: 1350 },
  { key: "attire", label: "Attire", amount: 1200 },
  { key: "stationery", label: "Invitations", amount: 340 },
  { key: "transport", label: "Transport home", amount: 600 },
  { key: "contingency", label: "Contingency", detail: "19% kept for surprises", amount: 3440 },
];

const REVISED: LedgerLine[] = [
  { key: "venue", label: "Venue", detail: "Hall and garden, 14:00 to 23:00", amount: 4800 },
  {
    key: "catering",
    label: "Catering",
    detail: "$37 a guest for 80 guests",
    amount: 2960,
    was: 1120,
    why: { agent: "workhorse", reason: "Raised to $37 a guest after Devil's Advocate's check; a seated dinner here starts at $35." },
  },
  { key: "bar", label: "Bar and staff", detail: "Two bartenders", amount: 1450 },
  { key: "photo", label: "Photographer", amount: 2100 },
  { key: "music", label: "Music", amount: 1600 },
  { key: "decor", label: "Decor and flowers", amount: 1350 },
  { key: "attire", label: "Attire", amount: 1200 },
  { key: "stationery", label: "Invitations", amount: 340 },
  { key: "transport", label: "Transport home", amount: 600 },
  { key: "contingency", label: "Contingency", detail: "9% kept for surprises", amount: 1600, was: 3440 },
];

const OVER: LedgerLine[] = [
  { key: "venue", label: "Venue", amount: 4800 },
  { key: "catering", label: "Catering", amount: 2960 },
  { key: "bar", label: "Bar and staff", amount: 1450 },
  { key: "photo", label: "Photographer", amount: 2100 },
  { key: "band", label: "Live band instead of a DJ", amount: 3200 },
  { key: "rest", label: "Decor, attire, invitations, transport", amount: 3490 },
  { key: "contingency", label: "Contingency", amount: 1600 },
];

/* The day as lengths in minutes from 14:00, as the run lived it, then after the fix */
const DAY_FIRST: MeasurePart[] = [
  { key: "setup", label: "Setup", value: 120 },
  { key: "arrive", label: "Arrival", value: 30 },
  { key: "ceremony", label: "Ceremony", value: 35 },
  { key: "photos", label: "Photos and drinks", value: 60, hold: true },
  { key: "dinner", label: "Dinner", value: 102, hold: true },
  { key: "toasts", label: "Toasts", value: 35 },
  { key: "party", label: "Dancing", value: 150 },
  { key: "home", label: "Last song", value: 32 },
];
/* After the fix, measured from the ceremony at 16:30: the numerals still fall on whole hours */
const FROM_CEREMONY = 16 * 60 + 30;
const clockFrom = (origin: number) => (min: number) => clock(origin - 14 * 60 + min);
const DAY_FIXED: MeasurePart[] = [
  { key: "ceremony", label: "Ceremony", value: 35 },
  { key: "photos", label: "Photos and drinks", value: 55 },
  { key: "dinner", label: "Dinner", value: 95 },
  { key: "buffer", label: "Buffer", value: 10 },
  { key: "toasts", label: "Toasts", value: 30 },
  { key: "party", label: "Dancing", value: 130 },
  { key: "home", label: "Last song", value: 30 },
];

const RUN_HOLD: RunRow[] = [
  { id: "setup", start: "14:00", end: "16:00", title: "Setup", who: "Venue team and florist" },
  { id: "arrive", start: "16:00", title: "Guests arrive", who: "80 guests over 25 minutes" },
  { id: "ceremony", start: "16:30", end: "17:05", title: "Ceremony", who: "Ran 5 minutes over" },
  {
    id: "photos",
    start: "17:05",
    end: "18:05",
    title: "Photos and drinks",
    who: "1 bartender",
    hold: (
      <>
        At 17:10, <strong>80 guests</strong> reach the bar together. One bartender pours about 60 drinks an hour, so the line grows to{" "}
        <strong>23 minutes</strong>.
      </>
    ),
    why: { agent: "workhorse", reason: "One bartender came with the venue package; the run counts drinks per guest per hour from the catering norm." },
  },
  { id: "dinner", start: "18:05", end: "19:47", title: "Dinner served", who: "Caterer, 4 servers, took 102 minutes" },
  { id: "toasts", start: "19:47", end: "20:22", title: "Toasts" },
];

const RUN_FIXED: RunRow[] = [
  { id: "ceremony", start: "16:30", end: "17:05", title: "Ceremony" },
  {
    id: "photos",
    start: "17:05",
    end: "18:00",
    title: "Photos and drinks",
    who: "2 bartenders",
    fixed: "Second bartender booked. The longest line is now 6 minutes.",
    why: { agent: "workhorse", reason: "Day-run fixer: two bartenders keep the line under 10 minutes at the 17:10 peak." },
  },
  { id: "dinner", start: "18:00", end: "19:35", title: "Dinner served", who: "Caterer, 8 servers" },
  { id: "buffer", start: "19:35", end: "19:45", title: "Buffer before toasts" },
  { id: "toasts", start: "19:45", end: "20:15", title: "Toasts" },
  { id: "dance", start: "20:15", end: "22:25", title: "Dancing", who: "DJ, ends 20 minutes earlier" },
  {
    id: "home",
    start: "22:25",
    end: "22:55",
    title: "Last song and transport home",
    who: "2 minibuses, 1 coat-check attendant",
    warn: (
      <>
        At 22:40 most guests want their coats at once. One attendant hands back about 2 a minute, so the line reaches <strong>9 minutes</strong>.
      </>
    ),
  },
];

const COLORS: { token: string; role: string; use: string; ratio?: string }[] = [
  { token: "--field", role: "The mat", use: "Page background" },
  { token: "--field-raised", role: "A board", use: "Plan parts, the desk" },
  { token: "--field-inset", role: "A well", use: "Inputs, the open check" },
  { token: "--on-field", role: "Text", use: "Everything read", ratio: "15.1 : 1" },
  { token: "--on-field-2", role: "Second text", use: "Roles, owners, help", ratio: "9.1 : 1" },
  { token: "--on-field-3", role: "Quiet text", use: "Scale numerals, ends of blocks", ratio: "6.1 : 1" },
  { token: "--tape", role: "The tape", use: "The measured length, the main action", ratio: "ink 11.8 : 1" },
  { token: "--tape-bright", role: "Tape-yellow text", use: "Links, focus, your decision", ratio: "12.4 : 1" },
  { token: "--hold", role: "Past the limit", use: "Sent back, the day breaks here", ratio: "6.3 : 1" },
  { token: "--go", role: "Fits", use: "Adds up, approved, fixed", ratio: "9.9 : 1" },
  { token: "--standby", role: "Pencil", use: "Being checked now", ratio: "9.7 : 1" },
];

const TYPE: { token: string; spec: string; sample: string; display?: boolean }[] = [
  { token: "--t-hero", spec: "Anybody 700, 56 to 120", sample: "$18,000.00", display: true },
  { token: "--t-figure", spec: "Anybody 700, 40 to 60", sample: "101 days to go", display: true },
  { token: "--t-title", spec: "Anybody 700, 34", sample: "Maya's wedding", display: true },
  { token: "--t-time", spec: "Anybody 700, 22", sample: "17:10", display: true },
  { token: "--t-amount", spec: "Anybody 700, 19, tabular", sample: "$2,960.00", display: true },
  { token: "--t-heading", spec: "Schibsted 700, 20", sample: "Budget" },
  { token: "--t-body", spec: "Schibsted 400, 16 / 1.5", sample: "Food comes to $14 a guest, below what a seated dinner costs." },
  { token: "--t-label", spec: "Schibsted 700, 14", sample: "Guests" },
  { token: "--t-note", spec: "Schibsted 400, 14", sample: "Count everyone who eats, children too." },
];

const SPACE = [4, 8, 12, 16, 24, 32, 48, 64, 96];
const CALLS: CallKind[] = ["queued", "drafting", "standby", "hold", "go", "yours"];
const PAGE_STATES: { state: PageState; round: number; text: string }[] = [
  { state: "queued", round: 1, text: "Starts when the budget is approved." },
  { state: "drafting", round: 1, text: "Workhorse is laying out the dates." },
  { state: "standby", round: 1, text: "Devil's Advocate is going over every line." },
  { state: "hold", round: 1, text: "Catering is $21 a guest short." },
  { state: "go", round: 2, text: "Adds up to the budget." },
  { state: "yours", round: 3, text: "Raise the budget or keep it lean." },
];

export default function KitPage() {
  return (
    <main className="kit" id="main">
      <header className="kit__top">
        <Brand href="/kit" />
        <Button variant="secondary">Try a sample</Button>
      </header>

      {/* 1. The first screen: one object, the day measured against the venue */}
      <section className="kit__hero" aria-labelledby="k-hero">
        <div className="kit__heroText">
          <h1 className="kit__heroH" id="k-hero">
            Rehearse your event before the day
          </h1>
          <p className="kit__heroP">
            Enter the date, the budget and the guests. Three agents write the budget, the day and a checklist, then run the day minute by minute and show where
            it runs past what you have.
          </p>
          <Button>Plan my event</Button>
        </div>
        <div className="kit__heroObject">
          <Measure
            size="hero"
            housing
            caption="Maya's wedding day, as Dry Run ran it"
            parts={DAY_FIRST}
            limit={540}
            limitLabel="Venue until 23:00"
            format={minutes}
            scaleFormat={clock}
            step={15}
            majorEvery={4}
            marks={[{ at: 190, label: "The bar line hits 23 minutes" }]}
          />
        </div>
      </section>

      {/* 2. The working screen: the desk and the bench */}
      <section className="kit__section" aria-labelledby="k-act">
        <h2 className="kit__h" id="k-act">
          A plan under rehearsal
        </h2>
        <div className="scene">
          <aside className="desk scene__desk" aria-label="Agents">
            <ModePlate mode="offline" detail="no key needed" />
            <div className="scene__agents">
              <Agent agent="mastermind" />
              <Agent agent="workhorse" live />
              <Agent agent="devil" />
            </div>
            <ol aria-live="polite">
              <DeskLine agent="mastermind">Split the wedding into the budget, the day and a checklist from today.</DeskLine>
              <DeskLine agent="workhorse" tool="Budget allocator">
                Drafted the budget for 80 guests.
              </DeskLine>
              <DeskLine agent="devil" hold>
                Sent the budget back: food is $14 a guest.
              </DeskLine>
              <DeskLine agent="workhorse" tool="Budget allocator">
                Redoing catering from $35 a guest.
              </DeskLine>
            </ol>
          </aside>
          <div className="stage">
            <div className="scene__stage">
              <div className="scene__main">
                <Page title="Budget" state="hold" owner="workhorse" headingLevel={3}>
                  <Ledger lines={FIRST} budget={18000} currency="USD" caption="Budget, first draft" />
                </Page>
              </div>
              <div className="scene__side">
                <Page title="The day" state="standby" owner="workhorse">
                  <RunSheet rows={RUN_HOLD.slice(0, 3)} at="ceremony" label="The day, first draft" />
                </Page>
                <Page title="Checklist" state="drafting" owner="workhorse">
                  <p className="kit__pagetext">Book the venue by Friday 11 December. Ask three caterers for a tasting quote.</p>
                </Page>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. The day run, where it breaks and how it was fixed */}
      <section className="kit__section" aria-labelledby="k-day">
        <h2 className="kit__h" id="k-day">
          Where the day runs past 23:00, and the fix
        </h2>
        <div className="kit__band">
          <Measure
            caption="After the fix"
            parts={DAY_FIXED}
            limit={23 * 60 - FROM_CEREMONY}
            limitLabel="Venue until 23:00"
            format={minutes}
            scaleFormat={clockFrom(FROM_CEREMONY)}
            origin={FROM_CEREMONY}
            step={15}
            was={23 * 60 + 24 - FROM_CEREMONY}
            wasLabel="was 23:24"
          />
        </div>
        <div className="kit__runs">
          <div>
            <div className="kit__runhead">
              <Call kind="hold" word="Stopped at 17:10" />
            </div>
            <RunSheet rows={RUN_HOLD} at="photos" label="First run of the day" />
          </div>
          <div>
            <div className="kit__runhead">
              <Call kind="go" word="Second run, ends 22:55" />
            </div>
            <RunSheet rows={RUN_FIXED} label="Second run of the day" />
          </div>
        </div>
      </section>

      {/* 4. The result: the plan that fits */}
      <section className="kit__section kit__result" aria-labelledby="k-res">
        <div className="kit__resultHead">
          <h2 className="kit__h" id="k-res">
            The plan fits
          </h2>
          <p className="kit__resultTotal display">$18,000.00</p>
          <p className="kit__resultSay">Every line adds up to the budget, and the day ends five minutes before the venue closes.</p>
          <div className="kit__actions">
            <Button>Add to my calendar</Button>
            <Button variant="secondary">Copy the plan link</Button>
            <Button variant="quiet">Print</Button>
          </div>
        </div>
        <div className="kit__pair">
          <Page title="Budget" round={2} state="go" owner="workhorse" callWord="Approved after 1 return" fill={18000 / 18000}>
            <Ledger lines={REVISED} budget={18000} currency="USD" caption="Budget, revised" />
          </Page>
          <div className="kit__stack">
            <Page title="Budget with a live band" round={3} state="yours" owner="devil" callWord="Your decision">
              <Ledger lines={OVER} budget={18000} currency="USD" caption="Budget with a live band" />
            </Page>
            <Page title="Checklist" round={2} state="go" owner="workhorse" fill={37 / 101}>
              <ul aria-label="This week">
                <TaskItem
                  title="Book the venue"
                  who="You"
                  due="Fri 11 Dec"
                  left="in 2 days"
                  rush
                  why={{ agent: "workhorse", reason: "Halls book 12 months ahead; with 101 days left this goes first." }}
                />
                <TaskItem title="Ask three caterers for a tasting" who="You" due="Mon 14 Dec" left="in 5 days" done />
                <TaskItem title="Book a second bartender" who="Venue" due="Fri 15 Jan" left="in 5 weeks" />
              </ul>
            </Page>
          </div>
        </div>
      </section>

      {/* 5. Parts in every state */}
      <section className="kit__section" aria-labelledby="k-states">
        <h2 className="kit__h" id="k-states">
          A part of the plan in each state
        </h2>
        <div className="kit__states">
          {PAGE_STATES.map((p) => (
            <Page key={p.state} title="Checklist" round={p.round} state={p.state}>
              <p className="kit__pagetext">{p.text}</p>
            </Page>
          ))}
        </div>
        <div className="kit__calls">
          {CALLS.map((c) => (
            <Call key={c} kind={c} />
          ))}
        </div>
      </section>

      {/* 6. Agents, notes and Why? */}
      <section className="kit__section" aria-labelledby="k-agents">
        <h2 className="kit__h" id="k-agents">
          Three tools on the bench
        </h2>
        <div className="kit__pair">
          <div className="kit__agents">
            <Agent agent="mastermind" />
            <Agent agent="workhorse" live />
            <Agent agent="devil" />
          </div>
          <div>
            <ol>
              <Note
                part="Budget"
                evidence={
                  <>
                    Food comes to <strong>$14 a guest</strong>; a seated dinner starts at <strong>$35</strong>.
                  </>
                }
                fix="Move $1,840.00 from contingency to catering."
              />
              <Note part="Budget" fixed evidence={<>Catering is now $37 a guest.</>} />
            </ol>
            <div role="table" aria-label="A line with its reason">
              <PlanLine
                label="Photographer"
                detail="8 hours with an assistant"
                figure="$2,100.00"
                why={{ agent: "mastermind", reason: "Weddings of 80 spend about 12% on photos; this keeps it under that." }}
              />
            </div>
            <Reason
              why={{ agent: "devil", reason: "The bar norm is 1 bartender for 50 guests at peak, from the caterers' staffing guide." }}
              label="Why this check?"
            />
          </div>
        </div>
      </section>

      {/* 7. Controls in every state */}
      <section className="kit__section" aria-labelledby="k-ctrl">
        <h2 className="kit__h" id="k-ctrl">
          Buttons and fields
        </h2>
        <div className="kit__grid">
          <div className="kit__col">
            <Button>Plan my event</Button>
            <Button className="is-hover">Hover</Button>
            <Button className="is-press">Pressed</Button>
            <Button pending>Planning</Button>
            <Button disabled>Plan my event</Button>
          </div>
          <div className="kit__col">
            <Button variant="secondary">Edit the brief</Button>
            <Button variant="secondary" className="is-hover">
              Hover
            </Button>
            <Button variant="quiet">Print</Button>
            <Button variant="quiet" className="is-hover">
              Hover
            </Button>
            <Button variant="secondary" disabled>
              Edit the brief
            </Button>
          </div>
          <div className="kit__col kit__col--wide">
            <TextField label="Name it" placeholder="Maya turns 30" />
            <TextField label="Guests" figure defaultValue="80" help="Count everyone who eats, children too." />
            <TextField label="Budget" figure defaultValue="0" error="Enter a budget above zero, in USD." />
            <TextField label="Date" type="date" figure defaultValue="2027-03-20" />
          </div>
          <div className="kit__col kit__col--wide">
            <SelectField label="Currency" defaultValue="USD">
              <option value="USD">US dollar</option>
              <option value="EUR">Euro</option>
              <option value="INR">Indian rupee</option>
            </SelectField>
            <TextField label="City" placeholder="Optional" disabled />
            <Toggles
              legend="Anything to plan around"
              name="kit-needs"
              defaultValues={["diet", "kids"]}
              options={[
                { value: "diet", label: "Dietary needs" },
                { value: "access", label: "Step-free access" },
                { value: "kids", label: "Children" },
                { value: "outdoor", label: "Outdoors" },
              ]}
            />
            <TextArea label="Notes for the agents" placeholder="The couple wants a short ceremony and a late dinner." />
            <Choice
              legend="Start from"
              name="kit-sample"
              defaultValue="wedding"
              options={[
                { value: "wedding", label: "Wedding" },
                { value: "conference", label: "Conference" },
                { value: "birthday", label: "Birthday" },
                { value: "meetup", label: "Meetup" },
              ]}
            />
            <Choice
              legend="What kind of event"
              name="kit-type"
              error="Pick the kind of event, so the agents know which norms apply."
              options={[
                { value: "wedding", label: "Wedding" },
                { value: "birthday", label: "Birthday" },
                { value: "meetup", label: "Meetup" },
              ]}
            />
          </div>
        </div>
      </section>

      {/* 8. Tokens */}
      <section className="kit__section" aria-labelledby="k-tok">
        <h2 className="kit__h" id="k-tok">
          Colour, type, space
        </h2>
        <div className="kit__tokens">
          <div role="table" aria-label="Colours" className="kit__table">
            {COLORS.map((c) => (
              <div role="row" key={c.token} className="kit__trow">
                <span role="cell" className="kit__chip" style={{ background: `var(${c.token})` }} />
                <span role="rowheader">
                  <span className="kit__role">{c.role}</span>
                  <small className="kit__use">
                    {c.token}, {c.use.toLowerCase()}
                  </small>
                </span>
                <span role="cell" className="kit__ratio display">
                  {c.ratio ?? ""}
                </span>
              </div>
            ))}
          </div>
          <div role="table" aria-label="Type roles" className="kit__table">
            {TYPE.map((t) => (
              <div role="row" key={t.token} className="kit__trow kit__trow--type">
                <span role="cell" className={t.display ? "display" : undefined} style={{ font: `var(${t.token})` }}>
                  {t.sample}
                </span>
                <small role="rowheader" className="kit__use">
                  {t.token}, {t.spec}
                </small>
              </div>
            ))}
          </div>
        </div>
        <div className="kit__space" aria-label="Spacing scale">
          {SPACE.map((s) => (
            <span key={s} className="kit__spacerow">
              <span className="kit__bar" style={{ width: s }} />
              <span className="display">{s}</span>
            </span>
          ))}
        </div>
        <div className="kit__marks">
          <Mark className="kit__mark kit__mark--l" title="Dry Run mark" />
          <Mark className="kit__mark kit__mark--s" />
          <span className="kit__markTile">
            <Mark />
          </span>
          <AgentSign agent="mastermind" className="kit__mark kit__mark--s" />
          <AgentSign agent="workhorse" className="kit__mark kit__mark--s" />
          <AgentSign agent="devil" className="kit__mark kit__mark--s" />
        </div>
      </section>
    </main>
  );
}
