# Dry Run

**Event planning with three AI agents that check each other's work.**

Live: https://dryrun-event-planner.vercel.app

You enter the event type, the date, the budget and the number of guests. Mastermind splits the job into a budget, a run of show and a checklist and decides what depends on what. Workhorse drafts each piece, using real tools for the numbers: an allocator that makes the budget add up exactly, a schedule builder for clock times and a calculator for deadlines. Devil's Advocate checks every piece against the brief and sends it back with evidence ("the lines add up to USD 22,890 but the budget is USD 24,000"; "6 tasks are already overdue") until it holds. You get a plan you can tick off, export to your calendar and stress-test by throwing a curveball at it.

**Chosen vertical:** Event Manager AI.

![Mastermind's task board and the agents' conversation on the left; on the right, Devil's Advocate's latest objections and Workhorse's drafts under review](docs/agents-at-work.png)

## What you can do with it

- **Plan from four fields.** Event type, date, budget with currency, guest count. City, notes and constraints (dietary needs, accessibility, kids, outdoors) are optional. Four sample briefs fill the form in one click.
- **Watch the agents work.** The trace streams in live: Mastermind's task board with each item moving through _queued → drafting → in review → sent back → approved_, every message the agents exchange, the tool Workhorse used, and each verdict with the failed check, the numbers behind it and the fix it asks for.
- **See the drafts under review.** While the loop runs, the plan sheet shows Workhorse's current drafts (budget lines and their total, the run of show with overlaps marked, the checklist with overdue tasks marked) next to Devil's Advocate's latest objections.
- **See what the review changed.** The plan shows Devil's Advocate's corrections in red pen: the first-draft amount, time or deadline struck through next to the final one, and lines added in review.
- **Ask "Why?" on any line.** Every budget line, schedule block and task records which agent decided it and why.
- **Decide what the agents cannot.** When the money cannot cover food and a venue for everyone, or the date is too close for normal bookings, the plan stops and asks you: raise the budget, invite fewer people, move the date or keep it lean. One click re-plans with your choice.
- **Throw a curveball.** Budget cut by 20%, 15 more guests, rain in the forecast, the date moving two weeks earlier, the caterer cancelling. Mastermind re-opens only the items the change touches, the loop runs again, and a "What changed" list shows the difference.
- **Take it with you.** Calendar file (.ics) with every deadline, Markdown, print, and a share link that carries the brief in the URL fragment (no database, nothing stored on the server).
- **Plan health.** A score from the open problems and risks after the final review, with each risk listed in plain words.

## How it works

```mermaid
flowchart TD
    U[Brief: type, date, budget, guests, constraints] --> M
    M[Mastermind<br/>derives shared numbers: days left, pace,<br/>budget per guest, food floor<br/>writes the task graph] --> G{{Task graph}}
    G --> B[Budget split<br/>tool: allocator]
    G --> S[Run of show<br/>tool: schedule builder]
    B --> C[Checklist<br/>tool: lead-time calculator<br/>waits for the budget]
    B & S & C --> D[Devil's Advocate<br/>hard checks + model critique]
    D -->|approved| P[Plan]
    D -->|sent back with evidence and fix requests| W[Workhorse revises]
    W --> D
    D -->|failed twice| R[Mastermind re-splits or re-assigns<br/>model → rules engine,<br/>budget → drop optional lines]
    R --> W
    D -->|cannot be fixed by agents<br/>or round 3 reached| E[Needs your decision]
    E -->|your choice| M
    P -->|curveball| M
```

1. **Mastermind** (`lib/agents/mastermind.ts`) reads the brief and computes the numbers every agent shares: days until the event and the resulting pace (comfortable, tight, rushed, last minute), budget per guest and its tier for this event type, the minimum food spend per guest, the venue minimum. It writes the decisions it took from them (for example "42 days to go; a wedding usually books its venue 150 days ahead, so long bookings will be compressed") and a task graph. Each work item has an id, an owner, inputs, dependencies, the tool to use and acceptance criteria. Budget and schedule have no dependencies and run in parallel; the checklist depends on the budget because every paid line needs a booking task. It also assigns roles: a host and a helper for a small party, event, logistics, program and finance leads for a big one.
2. **Workhorse** (`lib/agents/workhorse.ts`, `lib/llm/agents.ts`) executes the graph wave by wave, independent items in parallel. In live mode the language model proposes the content (which categories and in what proportion, which blocks and how long, which tasks and how many days ahead) and the tools turn it into exact numbers:
   - `lib/tools/allocator.ts` splits a whole-number total with floors, caps and largest-remainder rounding, so the lines always add up exactly;
   - `lib/tools/scheduleBuilder.ts` lays blocks end to end from the start time, adds setup and wrap-up and shortens the program if it would run past midnight;
   - `lib/tools/checklistBuilder.ts` turns lead times into due dates and, when the event is close, compresses long lead times into the days that are left, keeping their order and marking them as rush;
   - `lib/tools/dates.ts` does all date math in whole UTC days.
3. **Devil's Advocate** (`lib/agents/devilsAdvocate.ts`, `lib/checks/index.ts`) reviews each item against the whole plan so far. Hard checks are pure functions: lines sum exactly to the budget, no category over its ceiling (venue 45%, food 55%, others 25%), contingency at least 5% (10% after a cancellation), food per guest above the floor for the event type, constraint lines present, blocks in order without overlaps, a meal block when food is paid for, a kids' track and a weather call when needed, no deadline in the past or on the event day, every task owned, every paid budget line booked by some task, dietary needs collected. In live mode the model adds up to three judgement calls a rule cannot make (for example "rooftop setup needs more time"). Every verdict carries the check, the evidence in numbers and a concrete fix request.
4. **The loop** (`lib/agents/orchestrator.ts`) runs at most three rounds. A blocker sends the item back with the fix requests. An item that fails twice is re-split by Mastermind: in live mode it moves from the model to the rules engine; for a budget the rules engine already failed, optional lines are dropped to protect food and the venue. From the second round the model can only add warnings, so the loop always ends. Problems the agents cannot solve (not enough money for food and a venue, bookings squeezed below their realistic minimum) become a "Needs your decision" card instead of being hidden.
5. **Streaming.** `POST /api/plan` streams the trace as newline-delimited JSON; the page folds each event into the board, the conversation and finally the plan (`lib/client/runState.ts`).

### Live AI and the offline engine

With `OPENROUTER_API_KEY` set, the agents run on a language model through OpenRouter (default `google/gemini-3.5-flash-lite`, configurable with `OPENROUTER_MODEL`). Each reply must be one JSON object, is validated with zod and retried once; any failure hands the item to the rules engine for that step, and the trace says so.

Without a key, or past the hourly live budget, the same pipeline runs on the built-in rules engine. Its first drafts follow the event-type template the way a junior planner would: template budget shares with each line rounded on its own and no contingency yet, the venue's usual slot times kept even when your start time differs, textbook lead times even when the date is close. That gives Devil's Advocate real mistakes to catch, and the revisions then use the same tools as live mode. The header says which mode is active.

## Context drives the plan

The same form gives very different plans:

| Input            | What changes                                                                                                                                                         |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Event type       | Budget shares, food and venue cost per guest, run of show, lead times (a wedding books its venue ~150 days ahead, a birthday ~45)                                    |
| Days left        | Pace; long lead times compressed into the remaining days and marked rush; warnings when a booking is squeezed below its realistic minimum; an offer to move the date |
| Budget per guest | Lean, typical or generous tier; food floor enforced; optional lines dropped when money is short; a decision card when food and a venue cannot be covered             |
| Guest count      | Setup time, roles (host and helper or leads), staff and transport lines for big crowds                                                                               |
| Dietary needs    | Collection task with RSVPs, labelled dishes at the meal                                                                                                              |
| Accessibility    | Access and interpreter line, step-free entrance staffed, reserved seating                                                                                            |
| Kids             | Kids' corner line and host, a parallel kids' track, a warning when the day runs late                                                                                 |
| Outdoors         | Tent and rain backup line, weather call before setup, forecast task two days out                                                                                     |

## Assumptions

- Costs are typical mid-market figures per event type, kept in USD and converted with fixed approximate exchange rates (`lib/profiles.ts`). They are a starting split, not quotes.
- Lead times are typical for each event type; the "realistic minimum" is the shortest booking window that usually still works.
- All dates are calendar days. The browser sends its own date so deadlines do not shift with time zones; the server accepts it only within one day of its own.
- An event must be at least one day ahead and at most three years away.
- One event day, setup on the same day, finishing before midnight.

## Prompts

The agents' system prompts live in [`lib/agents/prompts.ts`](lib/agents/prompts.ts). They are short and strict on purpose: the model proposes, tools compute, rules check.

<details>
<summary>Mastermind</summary>

```text
You are Mastermind, the lead planner in a three-agent event planning team.
You receive an event brief and the task graph the planning rules already produced (budget split, run of show, checklist).
Your job: write a two-sentence summary of the plan's strategy for this specific event, and add up to three planning decisions that the rules missed, based on the event type, city, notes, guest count, budget per guest and days left.
Each decision must be concrete and actionable for this event, not generic advice.
Reply with JSON only: {"summary": string, "decisions": [{"topic": string (max 4 words), "text": string (max 40 words)}]}
```

</details>

<details>
<summary>Workhorse: budget</summary>

```text
You are Workhorse, the planner who does the work. Task: propose a budget split for the event.
You do NOT calculate final amounts. You give each category a weight (percent of the total, numbers only); a budget allocator tool turns the weights into exact amounts that add up to the total.
Allowed categories: venue, catering, decor, entertainment, photo, av, staffing, attire, stationery, transport, favors, kids, accessibility, weather, contingency.
Rules: always include contingency (at least 5, at least 10 if a vendor cancelled). Venue at most 45, catering at most 55, any other category at most 25. Include kids, accessibility or weather when the brief's constraints ask for them. Food per guest must reach the minimum given in the context. Use only categories this event really needs.
If you receive fix requests from Devil's Advocate, apply every one of them. On a RE-PLAN message, answer with the edit list it asks for instead of a full answer.
Reply with JSON only: {"lines": [{"category": string, "weight": number, "note": string (max 12 words), "reason": string (max 25 words)}]}
```

</details>

<details>
<summary>Workhorse: run of show</summary>

```text
You are Workhorse, the planner who does the work. Task: propose the run of show for the event day, from the moment guests arrive.
You do NOT calculate clock times. You list the blocks in order with a duration in minutes; a schedule builder tool places them end to end from the start time and adds setup before and wrap-up after.
Block kinds: guests, meal, program. Add one block of kind "kids" if kids are coming (it runs in parallel with the adult program) and one block of kind "weather" if the event is outdoors (the rain decision made before setup).
Rules: include a meal block if food is paid for; keep the whole program under 9 hours; durations in multiples of 5 minutes; owners are roles like Host, MC, Caterer, DJ.
If you receive fix requests from Devil's Advocate, apply every one of them. On a RE-PLAN message, answer with the edit list it asks for instead of a full answer.
Reply with JSON only: {"blocks": [{"title": string (max 6 words), "minutes": number, "kind": "guests"|"meal"|"program"|"kids"|"weather", "owner": string, "note": string (max 14 words), "reason": string (max 20 words)}]}
```

</details>

<details>
<summary>Workhorse: checklist</summary>

```text
You are Workhorse, the planner who does the work. Task: propose the preparation checklist.
You do NOT calculate dates. Give each task a lead time in days before the event; a lead-time calculator tool turns lead times into due dates and compresses them when the event is close.
Every paid budget category (except contingency) needs a task that books or orders it, with that category. Use category "dietary" for collecting dietary needs, "general" for everything else.
Owner must be one of: lead, logistics, program, finance.
If you receive fix requests from Devil's Advocate, apply every one of them. On a RE-PLAN message, answer with the edit list it asks for instead of a full answer. Between 8 and 18 tasks.
Reply with JSON only: {"tasks": [{"title": string (max 10 words, starts with a verb), "category": string, "leadDays": number, "owner": "lead"|"logistics"|"program"|"finance", "reason": string (max 20 words)}]}
```

</details>

<details>
<summary>Devil's Advocate</summary>

```text
You are Devil's Advocate, the reviewer in a three-agent event planning team. You look for real mistakes that would hurt this specific event.
Rule-based checks have already verified arithmetic, overlaps, deadlines and coverage; their findings are given to you, so do not repeat them.
Look for what rules cannot see: a block or task that makes no sense for this event type, a missing step a professional planner would never skip, a mismatch with the user's notes or city, unrealistic durations.
Report at most 3 issues and only if they matter. Use "blocker" only when the plan would visibly fail on the day; otherwise "warning". Evidence must quote the plan. The fix must be one concrete instruction.
Reply with JSON only: {"issues": [{"severity": "blocker"|"warning", "title": string (max 10 words), "evidence": string (max 30 words), "fix": string (max 25 words)}]}  Use {"issues": []} when the work is good.
```

</details>

Each user message is a compact JSON brief (event, dates, days left, pace, budget per guest, food floor, constraints, notes), the model's previous answer when revising, and the numbered fix requests from Devil's Advocate. After a curveball, Workhorse does not redraw the item: it receives its approved answer and replies with an edit list (`remove`, `update`, `add`), and code applies it, so everything the change does not touch stays exactly as it was.

**Build brief.** The product was built from this brief: "Build and deploy a web app where the user enters the event type, date, budget and number of guests, and three AI agents create a schedule, budget split and checklist. Mastermind breaks down and assigns the task, Workhorse completes each step, Devil's Advocate checks for mistakes and sends work back. Make the back-and-forth visible, give Devil's Advocate deterministic checks with numeric evidence on top of a model critique, let Workhorse use real tools for money, times and dates, let the user throw changes at a finished plan, and keep the app fully working without an API key."

## Project layout

```
app/
  api/plan/route.ts      POST: streams the agents' trace as NDJSON
  layout.tsx, page.tsx   page shell, metadata
components/              BriefForm, AgentDesk (task board + conversation), DraftPreview, PlanSheet
  plan/                  ScheduleView, BudgetView, ChecklistView, decisions, risks, curveballs, export
proxy.ts                 per-request CSP nonce
lib/
  domain.ts              types and zod schemas for the brief and every artefact
  context.ts             shared numbers derived from the brief
  profiles.ts            event-type knowledge: shares, cost bands, lead times, run-of-show templates
  agents/                mastermind, workhorse, devilsAdvocate, orchestrator (the loop), prompts
  checks/                Devil's Advocate hard checks and the health score
  tools/                 allocator, schedule builder, lead-time calculator, date math
  llm/                   OpenRouter client with JSON validation and retries; model-backed agents
  server/                request handler, rate limits, cache, body size guard
  curveballs.ts, diff.ts, export.ts, request.ts, samples.ts
  client/runState.ts     stream reader and UI state reducer
tests/unit/              vitest: tools, checks, pipeline, curveballs, schema, API, client, LLM client
tests/e2e/               Playwright: full flow and axe accessibility scan, desktop and mobile
```

## Quality

**Testing.** `npm test` runs the unit tests (`npm run test:coverage` adds coverage with enforced thresholds; currently about 98% of lines in `lib/`), including property tests over 150 random briefs and 40 random curveballs: the allocator always sums exactly, deadlines are never in the past or after the event, each check fires with the right evidence, the loop sends first drafts back and converges, items fail over from the model to the tools, unchanged items survive a curveball untouched, the API validates, rate-limits, caps body size and replays from cache. `npm run test:e2e` drives the real app on desktop and mobile and runs an axe WCAG 2 A/AA scan before and after a plan is built. CI (`.github/workflows/ci.yml`) runs lint, typecheck, unit tests, build and the end-to-end suite.

**Security.**

- Every request body is parsed with strict zod schemas (unknown keys rejected, lengths capped, control characters stripped); dates are validated against today.
- Bodies over 64 KB are refused from `Content-Length` and while streaming, before they are buffered.
- Per-client rate limit plus a global cap; a separate hourly budget for live model runs, spent only on a real model call (never on rejected, invalid or cached requests). On Vercel the client is identified by the platform header; behind another proxy set `TRUSTED_PROXY=1` (see `.env.example`). Without either, per-client limiting is best effort, the server logs a warning on the first request, and the global cap still applies.
- The API key stays on the server (`server-only` modules); the browser never sees it.
- Model output is validated, trimmed and rendered as plain text by React; there is no `dangerouslySetInnerHTML` anywhere.
- A strict Content-Security-Policy with a fresh nonce per page request (`proxy.ts`): no inline script runs without it. The API answers with a deny-all policy. Every response also carries `X-Frame-Options: DENY`, HSTS, `nosniff`, a strict referrer policy and a permissions policy.
- Share links keep the brief in the URL fragment, which browsers do not send to servers.

**Efficiency.** Four runtime dependencies (next, react, react-dom, zod) and no UI kit; one CSS file. Independent items run in parallel and the model's reviews for a wave run in parallel. Identical requests on the same day are replayed from an in-memory cache. Model calls have a timeout, a token cap and one retry.

**Accessibility.** Landmarks and a skip link, every input labelled with inline errors tied to it, a live region that announces the agents' messages, visible focus, keyboard-only use, contrast checked by axe, charts backed by a real table, red-pen marks that use `del` and `ins` (meaning does not rely on colour), and `prefers-reduced-motion` respected.

## Run it locally

```bash
npm install
cp .env.example .env.local   # add OPENROUTER_API_KEY for live mode, or leave it empty
npm run dev                  # http://localhost:3000
npm test                     # unit tests
npx playwright install chromium && npm run build && npm run test:e2e
```

## Deploy

**Vercel.** Import the repository, add `OPENROUTER_API_KEY` as an environment variable (optional), deploy.

**Google Cloud Run.** The Dockerfile builds the Next.js standalone server on port 8080.

```bash
gcloud run deploy dryrun \
  --source . \
  --region europe-west1 \
  --allow-unauthenticated \
  --set-env-vars TRUSTED_PROXY=1 \
  --set-secrets OPENROUTER_API_KEY=openrouter-key:latest
```

## License

MIT
