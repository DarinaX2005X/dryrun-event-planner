import type { Metadata } from "next";
import {
  Agent,
  Brand,
  Button,
  Call,
  Choice,
  DeskLine,
  Ledger,
  ModePlate,
  Note,
  Page,
  PlanLine,
  RunSheet,
  SelectField,
  TaskItem,
  TextField,
  type CallKind,
  type LedgerLine,
  type RunRow,
} from "@/components/kit";

export const metadata: Metadata = { title: "Dry Run kit", robots: { index: false, follow: false } };

/* One event carries the whole kit: a sister's wedding, 80 guests, $18,000, Saturday 20 March 2027. */
const perGuest = (n: number) => `$${n} a guest`;

const FIRST: LedgerLine[] = [
  { key: "venue", label: "Venue", detail: "Hall and garden, 6 hours", amount: 4800 },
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
  { key: "venue", label: "Venue", detail: "Hall and garden, 6 hours", amount: 4800 },
  { key: "catering", label: "Catering", detail: "$37 a guest for 80 guests", amount: 2960, was: 1120 },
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

const RUN_HOLD: RunRow[] = [
  { id: "setup", start: "14:00", end: "16:00", title: "Setup", who: "Venue team and florist" },
  { id: "arrive", start: "16:00", title: "Guests arrive", who: "80 guests over 25 minutes" },
  { id: "ceremony", start: "16:30", end: "17:00", title: "Ceremony" },
  {
    id: "photos",
    start: "17:00",
    end: "18:00",
    title: "Photos and drinks",
    who: "1 bartender",
    hold: "At 17:05 all 80 guests reach the bar at once. One bartender serves about 60 drinks an hour, so the queue grows to 23 minutes.",
  },
  { id: "dinner", start: "18:00", end: "19:30", title: "Dinner served", who: "Caterer, 4 servers" },
  { id: "toasts", start: "19:30", end: "20:00", title: "Toasts" },
];

const RUN_FIXED: RunRow[] = [
  { id: "ceremony", start: "16:30", end: "17:00", title: "Ceremony" },
  {
    id: "photos",
    start: "17:00",
    end: "18:00",
    title: "Photos and drinks",
    who: "2 bartenders until 18:00",
    fixed: "Second bartender added. The longest queue is now 6 minutes.",
  },
  { id: "dinner", start: "18:00", end: "19:30", title: "Dinner served", who: "Caterer, 4 servers" },
  { id: "toasts", start: "19:30", end: "20:00", title: "Toasts" },
  { id: "dance", start: "20:00", end: "22:30", title: "Dancing", who: "DJ" },
  { id: "home", start: "22:30", end: "23:00", title: "Last song and transport home", who: "2 minibuses" },
];

const COLORS: { token: string; role: string; use: string; ratio?: string; paper?: boolean }[] = [
  { token: "--field", role: "Desk and house", use: "Page background" },
  { token: "--field-raised", role: "Desk panel", use: "Where the agents sit" },
  { token: "--field-inset", role: "Well", use: "Fields, the run track" },
  { token: "--on-field", role: "Text on dark", use: "Everything read on the dark", ratio: "15.4 : 1" },
  { token: "--on-field-2", role: "Secondary text", use: "Roles, owners, help", ratio: "8.6 : 1" },
  { token: "--on-field-3", role: "Quiet text", use: "Ends of blocks, placeholders", ratio: "5.6 : 1" },
  { token: "--gel", role: "Accent fill", use: "The main action only", ratio: "white 5.4 : 1" },
  { token: "--gel-bright", role: "Accent on dark", use: "Working now, focus, links", ratio: "8.0 : 1" },
  { token: "--tungsten", role: "Work light", use: "The line of now in a run" },
  { token: "--hold", role: "Sent back", use: "A held figure, a break in the day", ratio: "6.6 : 1" },
  { token: "--go", role: "Approved", use: "Adds up, fixed, done", ratio: "9.3 : 1" },
  { token: "--standby", role: "Checking", use: "Under Devil's Advocate's eye", ratio: "9.8 : 1" },
  { token: "--paper-white", role: "First draft", use: "Every part starts here", paper: true },
  { token: "--paper-blue", role: "Revised once", use: "After one return", paper: true },
  { token: "--paper-pink", role: "Revised twice", use: "After two returns", paper: true },
  { token: "--paper-yellow", role: "Three times", use: "After three returns", paper: true },
  { token: "--paper-green", role: "Four and more", use: "After four returns", paper: true },
];

const TYPE: { token: string; spec: string; sample: string; display?: boolean }[] = [
  { token: "--t-hero", spec: "Anybody 700, 56 to 112", sample: "$18,000.00", display: true },
  { token: "--t-figure", spec: "Anybody 700, 40 to 56", sample: "101 days to the wedding", display: true },
  { token: "--t-title", spec: "Anybody 700, 32", sample: "Your sister's wedding", display: true },
  { token: "--t-time", spec: "Anybody 700, 22", sample: "17:05", display: true },
  { token: "--t-amount", spec: "Anybody 700, 19, tabular", sample: "$2,960.00", display: true },
  { token: "--t-heading", spec: "Schibsted 700, 20", sample: "Budget" },
  { token: "--t-body", spec: "Schibsted 400, 16 / 1.5", sample: "Food comes to $14 a guest, below what a seated dinner costs." },
  { token: "--t-label", spec: "Schibsted 700, 14", sample: "Guests" },
  { token: "--t-note", spec: "Schibsted 400, 14", sample: "Count everyone who eats, children too." },
];

const SPACE = [4, 8, 12, 16, 24, 32, 48, 64, 96];
const CALLS: CallKind[] = ["queued", "drafting", "standby", "hold", "go", "yours"];

export default function KitPage() {
  return (
    <main className="kit" id="main">
      <header className="kit__top">
        <Brand href="/kit" />
        <h1 className="kit__title display">Design kit</h1>
        <p className="kit__lead">
          Everything Dry Run is built from, on one wedding: 80 guests, $18,000, Saturday 20 March 2027. Values live in app/globals.css, decisions in
          .vibemachina/DESIGN.md.
        </p>
      </header>

      {/* 1. The product object at work: the desk and the stage */}
      <section className="kit__section" aria-labelledby="k-act">
        <h2 className="kit__h display" id="k-act">
          A plan under rehearsal
        </h2>
        <div className="scene">
          <aside className="desk scene__desk" aria-label="Agents">
            <ModePlate mode="offline" detail="no key needed" />
            <div className="scene__agents">
              <Agent agent="mastermind" showRole={false} />
              <Agent agent="workhorse" live showRole={false} />
              <Agent agent="devil" showRole={false} />
            </div>
            <ol aria-live="polite" aria-label="What the agents did">
              <DeskLine agent="mastermind">Split the wedding into the budget, the day and a checklist from today.</DeskLine>
              <DeskLine agent="workhorse" tool="the budget calculator">
                Drafted the budget for 80 guests.
              </DeskLine>
              <DeskLine agent="devil" hold>
                Sent the budget back: food is $14 a guest.
              </DeskLine>
              <DeskLine agent="workhorse">Revising the budget.</DeskLine>
            </ol>
          </aside>
          <div className="stage scene__stage">
            <div className="scene__main">
              <Page title="Budget" state="hold" owner="workhorse" callWord="Sent back">
                <Ledger lines={FIRST} budget={18000} currency="USD" />
              </Page>
            </div>
            <div className="scene__side">
              <Page title="Budget" state="go" round={2} owner="workhorse" callWord="Approved after 1 return" arrive>
                <div role="table" aria-label="Changed lines">
                  <PlanLine label="Catering" detail="$37 a guest" figure="$2,960.00" was="$1,120.00" />
                  <PlanLine label="Contingency" detail="9% kept" figure="$1,600.00" was="$3,440.00" />
                </div>
              </Page>
              <Page title="The day" state="standby" owner="devil">
                <p className="kit__pagetext">Running 14:00 to 23:00 for 80 guests.</p>
              </Page>
              <Page title="Checklist" state="drafting" owner="workhorse">
                <p className="kit__pagetext">Book the venue by Friday 11 December. Ask three caterers for a tasting quote.</p>
              </Page>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Run the day */}
      <section className="kit__section" aria-labelledby="k-run">
        <h2 className="kit__h display" id="k-run">
          The day, run by the clock
        </h2>
        <div className="stage kit__runs">
          <div>
            <Call kind="hold" word="Stopped at 17:05" />
            <RunSheet rows={RUN_HOLD} at="photos" label="First run of the day" />
          </div>
          <div>
            <Call kind="go" word="Second run, no stops" />
            <RunSheet rows={RUN_FIXED} label="Second run of the day" />
          </div>
        </div>
      </section>

      {/* 3. Budget that adds up and one that does not */}
      <section className="kit__section" aria-labelledby="k-ledger">
        <h2 className="kit__h display" id="k-ledger">
          The budget adds up, or says by how much it does not
        </h2>
        <div className="stage kit__pair">
          <Page title="Budget" state="go" round={3} owner="workhorse">
            <Ledger lines={REVISED} budget={18000} currency="USD" />
          </Page>
          <Page title="Budget, with a live band" state="hold" owner="devil">
            <Ledger lines={OVER} budget={18000} currency="USD" />
          </Page>
        </div>
      </section>

      {/* 4. Tokens */}
      <section className="kit__section" aria-labelledby="k-color">
        <h2 className="kit__h display" id="k-color">
          Colour
        </h2>
        <div className="kit__table" role="table" aria-label="Colour roles">
          {COLORS.map((c) => (
            <div className="kit__trow" role="row" key={c.token}>
              <span role="cell" className="kit__chip" style={{ background: `var(${c.token})` }} />
              <span role="cell" className="kit__role">
                {c.role}
                <small>{c.token}</small>
              </span>
              <span role="cell" className="kit__use">
                {c.use}
              </span>
              <span role="cell" className="kit__ratio">
                {c.ratio ?? (c.paper ? "ink 12.6 : 1 or more" : "")}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="kit__section" aria-labelledby="k-type">
        <h2 className="kit__h display" id="k-type">
          Type
        </h2>
        <div className="kit__table" role="table" aria-label="Type roles">
          {TYPE.map((t) => (
            <div className="kit__trow kit__trow--type" role="row" key={t.token}>
              <span role="cell" className="kit__role">
                {t.token}
                <small>{t.spec}</small>
              </span>
              <span
                role="cell"
                className={t.display ? "display" : undefined}
                style={{ font: `var(${t.token})`, fontVariationSettings: t.token === "--t-amount" ? '"wdth" 88' : undefined }}
              >
                {t.sample}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="kit__section" aria-labelledby="k-space">
        <h2 className="kit__h display" id="k-space">
          Space, corner, light
        </h2>
        <div className="kit__space">
          {SPACE.map((s, i) => (
            <div key={s} className="kit__spacerow">
              <span className="kit__role">
                --s-{i + 1}
                <small>{s} px</small>
              </span>
              <span className="kit__bar" style={{ width: s }} />
            </div>
          ))}
        </div>
        <p className="kit__pagetext kit__note">
          One corner, 3 px, on paper and controls; only lamps are round. One light from above and slightly left, so shadows fall down and to the right. Earlier
          versions of a page lie under it, offset at the top.
        </p>
      </section>

      {/* 5. Controls in every state */}
      <section className="kit__section" aria-labelledby="k-controls">
        <h2 className="kit__h display" id="k-controls">
          Controls in every state
        </h2>
        <div className="kit__states">
          {(["primary", "secondary", "quiet"] as const).map((v) => (
            <div className="kit__staterow" key={v}>
              <span className="kit__role">{v}</span>
              <Button variant={v}>{v === "primary" ? "Start the dry run" : v === "secondary" ? "Change the brief" : "Why?"}</Button>
              <Button variant={v} className="is-hover" tabIndex={-1}>
                Hover
              </Button>
              <Button variant={v} className="is-focus" tabIndex={-1}>
                Focus
              </Button>
              <Button variant={v} className="is-press" tabIndex={-1}>
                Pressed
              </Button>
              <Button variant={v} disabled>
                Disabled
              </Button>
              <Button variant={v} pending>
                Checking
              </Button>
            </div>
          ))}
        </div>
        <div className="kit__fields">
          <TextField label="Budget" figure inputMode="numeric" defaultValue="18000" help="Everything you can spend, in one currency." />
          <TextField label="City" placeholder="Almaty" className="kit__hover" />
          <TextField label="Guests" figure inputMode="numeric" defaultValue="0" error="Add at least 2 guests to plan an event." />
          <SelectField label="Currency" defaultValue="USD">
            <option value="USD">US dollar</option>
            <option value="EUR">Euro</option>
            <option value="KZT">Tenge</option>
          </SelectField>
        </div>
        <Choice
          legend="What are you planning"
          name="kit-type"
          defaultValue="wedding"
          options={[
            { value: "wedding", label: "Wedding" },
            { value: "birthday", label: "Birthday" },
            { value: "corporate", label: "Team offsite" },
            { value: "meetup", label: "Meetup" },
          ]}
        />
      </section>

      <section className="kit__section" aria-labelledby="k-calls">
        <h2 className="kit__h display" id="k-calls">
          Calls, agents, notes
        </h2>
        <div className="kit__calls">
          {CALLS.map((c) => (
            <Call key={c} kind={c} />
          ))}
        </div>
        <div className="kit__agents">
          <Agent agent="mastermind" />
          <Agent agent="workhorse" live />
          <Agent agent="devil" />
        </div>
        <ol className="kit__notes" aria-label="Devil's Advocate's notes">
          <Note
            part="Budget"
            evidence={
              <>
                Food comes to <strong>$14 a guest</strong>, at least <strong>$35</strong> is needed.
              </>
            }
            fix="Move $1,840.00 from contingency to catering."
          />
          <Note part="The day" fixed evidence="One bartender for 80 guests at 17:05. A second one now works until 18:00." />
        </ol>
      </section>

      <section className="kit__section" aria-labelledby="k-pages">
        <h2 className="kit__h display" id="k-pages">
          A page in each state
        </h2>
        <div className="stage kit__pages">
          <Page title="Checklist" state="queued" />
          <Page title="Checklist" state="drafting" owner="workhorse">
            <p className="kit__pagetext">Book the venue by Friday. Ask three caterers for a quote.</p>
          </Page>
          <Page title="The day" state="standby" owner="devil">
            <p className="kit__pagetext">Running 14:00 to 23:00.</p>
          </Page>
          <Page title="Budget" state="go" round={4} owner="workhorse" callWord="Approved after 3 returns">
            <p className="kit__pagetext">Yellow pages. Three earlier versions lie under it.</p>
          </Page>
        </div>
        <div className="stage kit__single">
          <Page title="This week" state="go" owner="workhorse">
            <ul>
              <TaskItem title="Book the venue" who="You" due="Fri 11 Dec" left="in 2 days" rush />
              <TaskItem title="Ask three caterers for a tasting quote" who="You" due="Tue 15 Dec" left="in 6 days" />
              <TaskItem title="Send save-the-dates" who="Your sister" due="Mon 21 Dec" left="in 12 days" done />
            </ul>
          </Page>
        </div>
      </section>
    </main>
  );
}
