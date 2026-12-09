<picture>
  <source media="(max-width: 640px)" srcset="docs/banner-narrow.svg">
  <img src="docs/banner.svg" width="100%" alt="Dry Run. Rehearse your event before it happens. A yellow tape measure marked from 16:00 to 23:00 runs past a white line labelled Venue until 23:00, and the part past the line is red with +24 min under it.">
</picture>

<p align="center">
Give Dry Run your event's type, date, budget and guest count. Three agents build the budget, the run of show and the checklist while you watch, and Devil's Advocate sends back any part that fails a check, with the numbers. Then code plays the day minute by minute and shows where the plan runs out of staff, time or money.
</p>

<p align="center">
  <img src="docs/chip-next.svg" alt="Next.js 16" height="28">
  <img src="docs/chip-react.svg" alt="React 19" height="28">
  <img src="docs/chip-ts.svg" alt="TypeScript strict" height="28">
  <img src="docs/chip-zod.svg" alt="zod 4" height="28">
  <img src="docs/chip-nodb.svg" alt="No database" height="28">
  <img src="docs/chip-offline.svg" alt="Works without an API key" height="28">
</p>

<p align="center">
  <a href="https://dryrun-event-planner.vercel.app"><b>Open the live app</b></a>
  &nbsp;·&nbsp; <a href="#chosen-vertical">Vertical</a> &nbsp;·&nbsp; <a href="#approach-and-logic">Approach</a> &nbsp;·&nbsp; <a href="#how-the-solution-works">How it works</a> &nbsp;·&nbsp; <a href="#assumptions">Assumptions</a> &nbsp;·&nbsp; <a href="#prompts">Prompts</a> &nbsp;·&nbsp; <a href="#quality">Quality</a> &nbsp;·&nbsp; <a href="#run-it-locally">Run it</a>
</p>

<!--
Screenshots go here once the screens are final. Uncomment and keep the three files in docs/:

<p align="center">
  <img src="docs/landing.png" width="32%" alt="Landing page: the day of a sample wedding laid along a tape measure that runs past the venue's closing line">
  <img src="docs/workspace.png" width="32%" alt="Workspace while the agents run: the agent desk on the left, the budget sent back by Devil's Advocate with its numbers on the right">
  <img src="docs/plan.png" width="32%" alt="Finished plan: the total that adds up to the budget, the day that ends before the venue closes, the checklist with dates">
</p>
<p align="center"><sub>The landing page, the agents at work with a part sent back, and the finished plan</sub></p>
-->

## Chosen vertical

**Event Manager AI.** The person I built this for is organising an event with real money for the first time: a sister's wedding for 150 guests, a team offsite, a parents' anniversary, a community meetup. A professional planner is too expensive, so they put the plan together from checklist templates, a spreadsheet and an answer from a chat assistant. The mistakes show up late. The budget forgot service charges and a reserve, the venue gets booked two weeks out when everything is taken, one bartender faces 120 guests, and the program has no slack before the venue closes.

A chat assistant gives a list that sounds right on the same input, but the sums do not add up, the deadlines are not tied to today's date, and nobody checks the result. Dry Run computes the exact parts in code, checks every part, and then tests the plan against the day itself.

The task asked for three agents with fixed roles. This is where each piece of the brief lives in the code:

| What the brief asks for                                       | Where it is                                                                                                                            |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| The user enters event type, date, budget and number of guests | `lib/domain.ts` (`EventInputSchema`), form in `components/workspace/BriefForm.tsx`; city, notes and constraints are optional           |
| The agents create a schedule, a budget split and a checklist  | `PlanResult.schedule`, `budget`, `checklist` in `lib/domain.ts`                                                                        |
| Mastermind breaks down and assigns the task                   | `lib/agents/mastermind.ts`: shared numbers, a task graph with owners, dependencies, tools and acceptance criteria                      |
| Workhorse completes each step                                 | `lib/agents/workhorse.ts` (rules engine) and `lib/llm/agents.ts` (model), both through the tools in `lib/tools/`                       |
| Devil's Advocate checks for mistakes and sends work back      | `lib/checks/index.ts` (hard checks with numeric evidence), `lib/agents/devilsAdvocate.ts`, the loop in `lib/agents/orchestrator.ts`    |
| The back-and-forth is visible                                 | `POST /api/plan` streams every step as it happens; the workspace shows each part as waiting, drafting, checking, sent back or approved |

## Try it

Open the [live app](https://dryrun-event-planner.vercel.app) and pick the sample _Garden wedding, 150 guests_: six weeks out, USD 24,000, kids and dietary needs. Start the plan and watch. The numbers below come from the rules engine on a run dated 9 December 2026; a live model can choose slightly different splits, and the tools and checks stay the same.

1. Mastermind posts the numbers everyone works from: 42 days to go, USD 160 per guest, the minimum food spend per guest for a wedding, and a task board where the budget and the schedule start together and the checklist waits for the budget.
2. Workhorse drafts each part and says which tool it used. Devil's Advocate checks each one and approves it or sends it back with evidence. For this brief all three pass in the first round, with one warning: the party ends at 23:00, close to midnight.
3. Workhorse books the day from usual ratios: 3 bartenders for 150 guests (one per 50), 15 servers for a plated dinner (one per 10), 2 coat-check attendants because the date falls in winter, 26 crew meals for a 9.8 hour day, 15 dietary plates, 3 kids' hosts.
4. The day run plays the event in 5 minute steps. Here the day holds, with one warning: the coat line reaches 9 minutes at the end of the night, because about 120 of the 150 guests check a coat and two attendants hand back about 3 a minute.
5. The finished plan shows a budget that adds up to the dollar, the day against the venue's closing time, and a checklist with dates counted back from today. Every line has a **Why?** that says which agent set it and why.

Now press **15 more guests**. Mastermind reopens only the parts that change, and the day run finds what the extra guests break with the staff already booked: 25 kids for 3 adults when the norm is one per 8, 15 dietary plates for about 17 guests who need them, a coat line of 12 minutes, setup time that is 10 minutes short. Workhorse's fixer changes the numbers (kids' hosts 3 → 4, dietary plates 15 → 17, coat-check attendants 2 → 3, setup 120 → 130 minutes), the second run finds 28 crew working 9.9 hours with meals for 26, the fixer adds two meals, and the third run is clean. A "What changed" list shows the difference.

The other samples show the other outcomes. _Rooftop birthday next week_ gets its budget sent back because food money per guest is below the floor, and the revision protects food first. _Meetup on a shoestring_ has USD 7.50 per guest, which cannot cover food and a room, so the agents stop and ask you: raise the budget, invite fewer people or keep it lean. Your answer re-plans in one click.

To plan your own event, fill in the four fields instead of choosing a sample. The plan can go to your calendar as an `.ics` file with every deadline, to paper through print, or to someone else as a link that carries the brief.

## Approach and logic

Four decisions shape the product.

**Code does the exact work, the model does the judgement.** Sums, dates, clock times, queues and overlaps are computed by deterministic tools. The model proposes what needs judgement: which budget categories and in what proportion, which blocks of the day and how long, which tasks and how far ahead, and what a rule cannot see in a plan. The two meet in data that zod validates. A model never writes a final amount, date or time.

**Review is honest.** Devil's Advocate sends work back only when the plan really fails the brief. The first draft of a sound brief is a reasonable plan and passes. A thin budget per guest gets the budget sent back for food, and a date too close for normal bookings goes to you as a decision. Nothing is staged for the demo, and the property tests hold the agents to it: a sound brief is approved in the first round, and a thin one comes back only for the thing that is thin.

**The day is tested, not just written.** A plan on paper can add up and still fail at 18:36 when 80 guests wait at one bar. After the plan is approved, a simulator plays the day with the booked staff and the norms caterers and staffing agencies use. Every finding carries the time, the count and the norm it broke.

**Problems the agents cannot solve go to the person.** Money that cannot cover food and a venue, a date closer than the shortest realistic booking window, day staff the budget does not pay for, music outdoors past local quiet hours. These become a "Needs your decision" card with concrete options instead of being hidden or faked.

## How the solution works

<p align="center">
  <img src="docs/loop.svg" width="100%" alt="The agent loop. The brief goes to Mastermind, which works out days left, money per guest, the food floor and a task graph. Workhorse drafts the budget and the run of show in parallel, then the checklist, using an allocator, a schedule builder and a lead-time calculator. Devil's Advocate runs hard checks with numeric evidence and sends a failing part back to Workhorse, for up to 3 rounds. Once everything is approved, Workhorse books the day's staff and logistics, a simulator plays the day in 5 minute steps, Devil's Advocate reports each incident with its time, count and norm, and a day-run fixer changes staff, buffers and meal time, for up to 3 runs. A day that holds becomes the plan. Problems only the person can settle become a Needs your decision card, and the answer, like any change to a finished plan, goes back to Mastermind.">
</p>

<sub>Dashed boxes are deterministic code only. The agents run on the language model when a key is set and on the rules engine otherwise, and the tools under them always compute the numbers.</sub>

**Mastermind** (`lib/agents/mastermind.ts`, `lib/context.ts`) reads the brief and computes what every agent shares: days until the event and the pace that follows (comfortable, tight, rushed, last minute), budget per guest and its tier for this event type, the minimum food spend per guest, the venue minimum. It writes the decisions that follow from them, for example that a wedding usually books its venue 150 days ahead, so with 42 days left long bookings get compressed. Then it writes the task graph: each item has an owner, inputs, dependencies, a tool and acceptance criteria. Budget and schedule have no dependencies and run in parallel; the checklist waits for the budget, because every paid line needs a task that books it. Mastermind also assigns people roles: a host and a helper for a small party, event, logistics, program and finance leads for a large one.

**Workhorse** (`lib/agents/workhorse.ts`, `lib/llm/agents.ts`) executes the graph wave by wave. The model, or the rules engine without a key, proposes the content, and four tools turn it into exact numbers:

- `lib/tools/allocator.ts` splits a whole-number budget by weights, with floors and caps, using largest-remainder rounding, so the lines always add up to the total;
- `lib/tools/scheduleBuilder.ts` lays blocks end to end from the start time and adds setup before and wrap-up after;
- `lib/tools/checklistBuilder.ts` turns lead times into due dates, and when the event is close it compresses long lead times into the days left, keeping their order and marking them as rush;
- `lib/tools/dates.ts` does all date math in whole UTC days.

**Devil's Advocate** (`lib/checks/index.ts`, `lib/agents/devilsAdvocate.ts`) reviews each part against the whole plan. The hard checks are pure functions: lines sum exactly to the budget, no category over its cap (venue 45%, food 55%, others 25%), a contingency of at least 5%, room for service charges and tax on food and venue quotes, food per guest above the floor for the event type, blocks in order without overlaps, a meal when food is paid for, a kids' track and a weather call when needed, no deadline in the past or on the event day, every task owned, every paid line booked by some task, dietary needs collected. With a key, the model adds up to three judgement calls a rule cannot make. Every verdict carries the check, the evidence in numbers and one concrete fix.

**The loop** (`lib/agents/orchestrator.ts`) runs at most three rounds. A blocker sends the part back with its fix requests. A part that fails twice is reassigned by Mastermind: from the model to the rules engine, or, for a budget the rules engine already failed, to a split that drops optional lines to protect food and the venue. From the second round the model can only add warnings, so the loop always ends.

### Run the day

After the plan is approved, `lib/dayrun/` plays the event day as a deterministic simulation in 5 minute steps. The same plan always gives the same day.

- **Staffing planner** (`lib/dayrun/plan.ts`) books staff and logistics from the approved plan by ordinary ratios: bartenders, servers, buffet lines, check-in stations, toilets on an open site, coat check in cold months, parking, crew meals and shifts, dietary plates, kids' hosts. With a key the model may change a count for something specific to the event, and code clamps its answer to whole, sane numbers.
- **Simulator** (`lib/dayrun/simulate.ts`) brings guests in on a curve (10% early, 75% during the arrival slot, 15% late). The bar and the check-in desk are queues: orders arrive at the rate the norms give for that block, and staff serve them at their speed. The meal takes as long as the servers or buffet lines need for that many guests. Speeches and ceremonies run 15% over, delays carry into the next block where there is no buffer, and guests leave during the last hour and at wrap-up. Beyond the queues it checks setup time, crew hours, quiet hours outdoors, toilets, coat check, parking, kids and dietary plates.
- **Devil's Advocate** turns every incident into an issue against the run of show, with the time and numbers as evidence (`lib/dayrun/review.ts`). With a key the model adds up to two warnings about what a simulator cannot model, such as a room change between two blocks.
- **Day-run fixer** (`lib/dayrun/fix.ts`) changes the plan with exact numbers: staff counts from the same queue model, a longer meal, buffers after blocks that overrun, more setup time. Minutes it adds are taken from the end of the last open block, so the venue booking does not move unless there is no room left. Extra staff becomes a checklist task with a date. Day staff the budget cannot pay for, and quiet hours, go to the person.

Each run lists every check that applied to this event, including the ones that passed, with the norm and its source, so "Why?" on the day shows what was checked and why it holds. The norms live in `lib/dayrun/norms.ts`:

| Norm                      | Value                                                           | Source given in the app                                    |
| ------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------- |
| Drinks per guest          | 2 in the first hour, then 1 an hour; daytime coffee 1, then 0.3 | Standard caterer and liquor-calculator rule for open bars  |
| Bartender speed and ratio | about 60 drinks an hour; 1 per 50 guests                        | Bar staffing guidance; common caterer ratio for a full bar |
| Plated and buffet service | 1 server per 10 guests plated, 1 per 20 buffet                  | Caterer staffing ratios                                    |
| Speeches and ceremonies   | run about 15% over, at least 5 minutes                          | Run-of-show buffer practice for live program               |
| Venue overtime            | 1.5 times the hourly venue rate                                 | Venue and vendor contracts (Here Comes the Guide, Qondor)  |
| Service charge and tax    | about 20% on top of food and venue quotes                       | Here Comes the Guide: 15 to 25% service plus 5 to 8% tax   |
| Accessible toilets        | at least 5% of clustered portable units, minimum 1              | 2010 ADA Standards for Accessible Design, 213.2            |
| Crew breaks               | a break and a meal after 6 hours of work                        | EU Working Time Directive 2003/88/EC, Article 4            |

Norms without a published source (staff hourly rates, toilet counts on an open site, coat check speed, parking, setup time, kids per adult, share of dietary plates) are labelled in the app as "Rule of thumb (no published source)".

### Live model and the rules engine

With `OPENROUTER_API_KEY` set, the agents run on a language model through OpenRouter (default `google/gemini-3.5-flash-lite`, set with `OPENROUTER_MODEL`). Each reply must be one JSON object, is validated with zod, and is retried once (`lib/llm/openrouter.ts`). If both attempts fail, the rules engine takes that step and the workspace says so.

Without a key, or past the hourly budget for live runs, the same pipeline runs on the built-in rules engine. The app shows which mode is active. The rules engine is complete on its own: every feature above works without a key.

### What the browser sees

`POST /api/plan` streams the work as newline-delimited JSON, one event per step, in the order listed in `lib/domain.ts` (`TraceEvent`). `lib/client/runState.ts` folds the events into the task board, the agents' conversation, the drafts, the day runs and finally the plan. After a change such as 15 more guests, Workhorse does not redraw a part from scratch: it receives its approved answer and replies with an edit list (`remove`, `update`, `add`), and code applies it, so everything the change does not touch stays as it was. `lib/diff.ts` builds the "What changed" list.

## Assumptions

- Costs are typical mid-market figures per event type, kept in USD and converted with fixed approximate exchange rates for ten currencies (`lib/profiles.ts`). They are a starting split, not quotes.
- Lead times are typical for each event type, and the "realistic minimum" is the shortest booking window that usually still works.
- One event day, with setup on the same day. The schedule builder shortens program blocks so the plan finishes before midnight; if the simulated day overruns, the simulator follows it past midnight and reports it.
- Dates are calendar days. The browser sends its own date so deadlines do not shift with time zones, and the server accepts it only within one day of its own. An event must be at least one day ahead and at most three years away.
- Cold months for coat check assume the northern hemisphere.
- Operating norms are mid-range on purpose: the simulator looks for the plan that breaks under ordinary conditions, not under a worst case.
- Quiet hours outdoors are taken as 22:00, which many cities use. The app tells the person to check their own city's rule.

## Prompts

These are the system prompts the agents use in live mode, copied from [`lib/agents/prompts.ts`](lib/agents/prompts.ts). [`lib/llm/agents.ts`](lib/llm/agents.ts) builds each user message: a compact JSON brief (event, date, days left, pace, budget per guest, food floor, constraints, notes), the agent's previous answer when it is revising, and Devil's Advocate's numbered fix requests. After a change to a finished plan it adds a RE-PLAN message that asks for an edit list against the approved answer.

**Mastermind**

```text
You are Mastermind, the lead planner in a three-agent event planning team.
You receive an event brief and the task graph the planning rules already produced (budget split, run of show, checklist).
Your job: write a two-sentence summary of the plan's strategy for this specific event, and add up to three planning decisions that the rules missed, based on the event type, city, notes, guest count, budget per guest and days left.
Each decision must be concrete and actionable for this event, not generic advice.
Reply with JSON only: {"summary": string, "decisions": [{"topic": string (max 4 words), "text": string (max 40 words)}]}
```

**Workhorse, budget**

```text
You are Workhorse, the planner who does the work. Task: propose a budget split for the event.
You do NOT calculate final amounts. You give each category a weight (percent of the total, numbers only); a budget allocator tool turns the weights into exact amounts that add up to the total.
Allowed categories: venue, catering, decor, entertainment, photo, av, staffing, attire, stationery, transport, favors, kids, accessibility, weather, contingency.
Rules: always include contingency (at least 5, at least 10 if a vendor cancelled). Venue at most 45, catering at most 55, any other category at most 25. Include kids, accessibility or weather when the brief's constraints ask for them. Food per guest must reach the minimum given in the context. Use only categories this event really needs.
If you receive fix requests from Devil's Advocate, apply every one of them. On a RE-PLAN message, answer with the edit list it asks for instead of a full answer.
Reply with JSON only: {"lines": [{"category": string, "weight": number, "note": string (max 12 words), "reason": string (max 25 words)}]}
```

**Workhorse, run of show**

```text
You are Workhorse, the planner who does the work. Task: propose the run of show for the event day, from the moment guests arrive.
You do NOT calculate clock times. You list the blocks in order with a duration in minutes; a schedule builder tool places them end to end from the start time and adds setup before and wrap-up after.
Block kinds: guests, meal, program. Add one block of kind "kids" if kids are coming (it runs in parallel with the adult program) and one block of kind "weather" if the event is outdoors (the rain decision made before setup).
Rules: include a meal block if food is paid for; keep the whole program under 9 hours; durations in multiples of 5 minutes; owners are roles like Host, MC, Caterer, DJ.
If you receive fix requests from Devil's Advocate, apply every one of them. On a RE-PLAN message, answer with the edit list it asks for instead of a full answer.
Reply with JSON only: {"blocks": [{"title": string (max 6 words), "minutes": number, "kind": "guests"|"meal"|"program"|"kids"|"weather", "owner": string, "note": string (max 14 words), "reason": string (max 20 words)}]}
```

**Workhorse, checklist**

```text
You are Workhorse, the planner who does the work. Task: propose the preparation checklist.
You do NOT calculate dates. Give each task a lead time in days before the event; a lead-time calculator tool turns lead times into due dates and compresses them when the event is close.
Every paid budget category (except contingency) needs a task that books or orders it, with that category. Use category "dietary" for collecting dietary needs, "general" for everything else.
Owner must be one of: lead, logistics, program, finance.
If you receive fix requests from Devil's Advocate, apply every one of them. On a RE-PLAN message, answer with the edit list it asks for instead of a full answer. Between 8 and 18 tasks.
Reply with JSON only: {"tasks": [{"title": string (max 10 words, starts with a verb), "category": string, "leadDays": number, "owner": "lead"|"logistics"|"program"|"finance", "reason": string (max 20 words)}]}
```

**Workhorse, day staff and logistics**

```text
You are Workhorse, the planner who does the work. Task: book the day-of staff and logistics for the approved run of show.
You receive the brief, the run of show and a proposal the staffing planner sized from ordinary industry ratios (guests per bartender, per server, per check-in station, per toilet, and so on), with its reasons. A minute-by-minute simulation of the day will check whatever you book.
Start from that proposal. Change a count only when something specific to this event calls for it: the notes, the city, the venue, the crowd, the constraints, the times in the run of show. Leave every other count out of your answer. Do not cut staff just to save money; the budget is checked separately.
Counts are whole numbers. bartenders, servers and buffetLines are at least 1; 0 for the others means not needed or not arranged.
Reply with JSON only: {"staffing": {"bartenders"?: number, "checkin"?: number, "servers"?: number, "buffetLines"?: number}, "logistics": {"toilets"?: number, "accessibleToilets"?: number, "coatCheck"?: number, "parking"?: number, "crewMeals"?: number, "specialMeals"?: number, "kidsHosts"?: number}, "reason": string (max 40 words, what you changed and why, or why the proposal stands)}
```

**Devil's Advocate, plan review**

```text
You are Devil's Advocate, the reviewer in a three-agent event planning team. You look for real mistakes that would hurt this specific event.
Rule-based checks have already verified arithmetic, overlaps, deadlines and coverage; their findings are given to you, so do not repeat them.
Look for what rules cannot see: a block or task that makes no sense for this event type, a missing step a professional planner would never skip, a mismatch with the user's notes or city, unrealistic durations.
Report at most 3 issues and only if they matter. Use "blocker" only when the plan would visibly fail on the day; otherwise "warning". Evidence must quote the plan. The fix must be one concrete instruction.
Reply with JSON only: {"issues": [{"severity": "blocker"|"warning", "title": string (max 10 words), "evidence": string (max 30 words), "fix": string (max 25 words)}]}  Use {"issues": []} when the work is good.
```

**Devil's Advocate, day review**

```text
You are Devil's Advocate, the reviewer in a three-agent event planning team. The approved plan has just been run through a minute-by-minute simulation of the event day.
You receive the brief, the run of show as it actually ran (planned and simulated times), the day-of staff, the simulation's key numbers and the incidents the simulator already reported. Do not repeat those incidents.
Look for what the simulator cannot model: a moment where guests have nothing to do or nowhere to be, a transition that needs a room change or a reset, a vendor who has to be in two places, a problem specific to this event type, city, notes or constraints (kids, accessibility, outdoors, dietary).
Report at most 2 issues and only if they would really be felt on the day. Evidence must quote a time or a number from the run. The fix must be one concrete instruction.
Reply with JSON only: {"issues": [{"severity": "warning", "title": string (max 10 words), "evidence": string (max 30 words), "fix": string (max 25 words)}]}  Use {"issues": []} when the day is sound.
```

The prompts are short and strict on purpose: the model proposes, the tools compute, the checks have the last word. The zod schemas in `lib/llm/agents.ts` enforce the same limits the prompts state (lengths, counts, allowed categories), so a reply that ignores them is rejected rather than trusted.

## Quality

### Testing

One command runs everything CI runs:

```bash
npm run verify   # format check, lint, typecheck, unit tests with coverage, build, end-to-end
```

- **Unit tests** (`tests/unit/`, Vitest) cover the tools, every hard check, the agent loop, the day run, the model-backed agents against a fake OpenRouter, the request schema and the API handler. Coverage of `lib/` is enforced at 90% of lines and statements, 85% of functions and 80% of branches (`vitest.config.ts`).
- **Property tests** (`tests/unit/properties.test.ts`) run the whole pipeline on 150 random briefs and on random changes to finished plans: the budget always adds up, no deadline lands in the past or after the event, only blockers the person has to decide are left, and the day run never throws and stays deterministic. Separate properties hold the review to honesty: a sound brief is approved in the first round, thin food money sends back the budget and nothing else, and cutting any resource below its norm gives a finding about that resource that the fixer removes without moving the venue's end time.
- **End-to-end tests** (`tests/e2e/`, Playwright) drive the built app on a 1440 px desktop and a Pixel 7 without an API key: a sample from brief to finished plan, the day run, a decision card, a brief made of nonsense, a reload that keeps the brief, and a planner that cannot be reached. The pages are scanned with axe for WCAG 2 A and AA violations, and the test fails on any console error. `tests/e2e/api.spec.ts` checks the API over HTTP.
- **CI** (`.github/workflows/ci.yml`) runs the same steps as `npm run verify` on every push and pull request.

### Security

- Every request body is parsed with strict zod schemas (`lib/request.ts`, `lib/domain.ts`): unknown keys are rejected, lengths are capped, control characters are stripped, and dates are checked against today. Errors come back per field so the form can show them.
- Bodies over 64 KB are refused, both from `Content-Length` and while streaming, before they are buffered (`lib/server/guards.ts`). Only `application/json` is accepted.
- A per-client rate limit, a global cap on all requests, and a separate hourly budget for live model runs, which is spent only on a real model call and never on a rejected, invalid or cached request. On Vercel the client is identified by the platform header; behind another proxy, set `TRUSTED_PROXY=1`. The leftmost `X-Forwarded-For` entry, which a client controls, is never used.
- The API key is read only in `server-only` modules (`lib/llm/`) and never reaches the browser.
- Model output is validated, trimmed and rendered by React as plain text. There is no `dangerouslySetInnerHTML` in the code.
- Pages get a strict Content-Security-Policy with a fresh nonce per request (`proxy.ts`, `lib/server/csp.ts`), and the API answers with a deny-all policy. Every response carries `X-Frame-Options: DENY`, HSTS, `nosniff`, a strict referrer policy and a permissions policy (`next.config.ts`). The container runs as a non-root user.
- There are no accounts and no database. A share link keeps the brief in the URL fragment, which browsers do not send to servers.

### Efficiency

- Five runtime dependencies (`next`, `react`, `react-dom`, `zod`, `server-only`), no UI kit, no database.
- Budget and schedule are drafted in parallel, and the model's reviews for one wave run in parallel.
- Identical requests on the same day are replayed from an in-memory LRU cache for six hours, so a shared link or a repeated sample does not call the model again.
- Model calls have a timeout, a token cap and one retry. After a change, only the affected parts are redone, and Workhorse answers with a short edit list instead of a full draft.
- The rules engine and the day simulation are plain functions that finish in milliseconds; on the live site the offline stream is paced so a person can follow it.

### Accessibility

- A skip link, landmarks, and every field labelled with its error tied to it.
- The agents' work is text in the page, and new messages are announced through a live region.
- Status never relies on colour alone: every state of a part has its word next to it (Waiting, Drafting, Checking, Sent back, Approved, Your decision).
- Full keyboard use with a visible focus ring, 44 px touch targets, contrast checked for every text colour against WCAG AA, `prefers-reduced-motion` and forced colours respected, and a print stylesheet with light colours.
- The axe scan in the end-to-end tests runs before and after a plan is built.

## Run it locally

You need Node.js 20 or newer (CI uses 22) and npm.

```bash
git clone https://github.com/DarinaX2005X/dryrun-event-planner.git
cd dryrun-event-planner
npm ci
cp .env.example .env.local   # leave OPENROUTER_API_KEY empty to use the rules engine
npm run dev                  # http://localhost:3000
```

The app is ready when `curl http://localhost:3000/api/plan` answers `{"mode":"offline"}`, or `{"mode":"live"}` when a key is set. Nothing needs to be seeded: the four sample briefs are built from today's date in `lib/samples.ts`. Nothing is stored on the server, and a checked-off task is remembered only in your browser.

For the end-to-end tests install the browser once with `npx playwright install chromium`, then run `npm run build && npm run test:e2e`.

All environment variables are optional. Without any of them the app runs fully on the rules engine.

| Variable                           | What it does                                                  | Default                        |
| ---------------------------------- | ------------------------------------------------------------- | ------------------------------ |
| `OPENROUTER_API_KEY`               | Turns on the live model through OpenRouter                    | empty, rules engine            |
| `OPENROUTER_MODEL`                 | Any OpenRouter chat model that returns JSON                   | `google/gemini-3.5-flash-lite` |
| `LLM_TIMEOUT_MS`, `LLM_MAX_TOKENS` | Limits for one model call                                     | `20000`, `1800`                |
| `RATE_LIMIT_PER_MINUTE`            | Plans one client may start per minute                         | `8`                            |
| `RATE_LIMIT_GLOBAL_PER_MINUTE`     | Plans all clients together may start per minute               | `120`                          |
| `LIVE_RUNS_PER_HOUR`               | Live model runs per hour before new runs use the rules engine | `150`                          |
| `TRUSTED_PROXY`                    | Set to `1` behind a proxy you control, such as Cloud Run      | empty                          |
| `TRUSTED_PROXY_HEADER`             | Set to `x-real-ip` if your proxy sets that header instead     | empty                          |

## Deploy

**Vercel.** The live app runs here. Import the repository, optionally add `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` as environment variables, and deploy. The platform header for client IPs is used automatically.

**Google Cloud Run.** The `Dockerfile` builds the Next.js standalone server on Node 22 and serves it on port 8080 as a non-root user.

```bash
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com

# Optional: store the key as a secret and let the service read it
printf '%s' "$OPENROUTER_API_KEY" | gcloud secrets create openrouter-key --data-file=-
gcloud secrets add-iam-policy-binding openrouter-key \
  --member="serviceAccount:$(gcloud projects describe $(gcloud config get-value project) --format='value(projectNumber)')-compute@developer.gserviceaccount.com" \
  --role=roles/secretmanager.secretAccessor

gcloud run deploy dryrun \
  --source . \
  --region europe-west1 \
  --allow-unauthenticated \
  --port 8080 \
  --set-env-vars TRUSTED_PROXY=1 \
  --set-secrets OPENROUTER_API_KEY=openrouter-key:latest
```

Without a key, leave out the secret steps and the `--set-secrets` line. To try the same image locally: `docker build -t dryrun . && docker run -p 8080:8080 dryrun`, then open http://localhost:8080.

After a deploy, `GET /api/plan` should return the mode, and a `POST /api/plan` with a brief should stream events that include `dayrun` and `result`.

## Limitations

- Costs and norms are typical figures, not local quotes. The app says where each norm comes from, and the ones without a published source are labelled as rules of thumb.
- The rate limits and the cache live in the memory of one server instance. That is enough for a small deployment; several instances would need a shared store.
- The interface is in English. Amounts can be in ten currencies, converted at fixed approximate rates.
- A plan is not saved on the server. It lives in the page and in its share link, and opening the link runs the plan again (instantly on the rules engine, from cache in live mode on the same day).

## Project layout

The main directories and what each holds:

```text
app/
  page.tsx                 landing page
  plan/, share/            workspace and shared plan
  api/plan/route.ts        POST streams the agents' work as NDJSON; GET returns the mode
components/
  kit/                     tape measure, plan pages, ledger, run sheet, controls
  landing/, workspace/, result/
lib/
  domain.ts, request.ts    types and zod schemas for the brief and every result
  context.ts, profiles.ts  shared numbers; event-type knowledge: shares, costs, lead times
  agents/                  mastermind, workhorse, devilsAdvocate, orchestrator, prompts
  checks/                  Devil's Advocate hard checks and the health score
  tools/                   allocator, schedule builder, lead-time calculator, date math
  dayrun/                  staffing planner, simulator, norms with sources, fixer, review
  llm/                     OpenRouter client with validation and retry; model-backed agents
  server/                  request handler, rate limits, cache, body limit, CSP
  curveballs.ts, diff.ts, export.ts, samples.ts
  client/                  stream reader and UI state
proxy.ts                   per-request CSP nonce
tests/unit/, tests/e2e/
```

## Materials and license

The planning knowledge in `lib/profiles.ts` and `lib/dayrun/norms.ts` is my own summary of public planning guidance, with sources named where they exist. The live mode calls models through [OpenRouter](https://openrouter.ai). Fonts are Anybody and Schibsted Grotesk from Google Fonts, under the SIL Open Font License. The code is under the MIT license, see [LICENSE](LICENSE).
