"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Agent, AgentSign, Brand, Button, Call, DeskLine, ModePlate, callFor, money } from "@/components/kit";
import { changeRequest, localToday, streamPlan, type PlanRequestBody } from "@/lib/client/api";
import { initialRun, reduceRun, type RunState } from "@/lib/client/runState";
import type { AgentName, Draft, EventInputDraft, ItemId, PlanResult, TraceEvent } from "@/lib/domain";
import { formatDay } from "@/lib/tools/dates";
import { BriefForm } from "./BriefForm";
import { EVENT_LABEL, formFromDraft, parseStoredForm, sampleForm, serverErrors, validateBrief, type BriefForm as Form, type FieldErrors } from "./brief";
import { CheckRounds } from "./CheckRounds";
import { DayRunView } from "./DayRunView";
import { PART_NAME, PartPage, WaitingPage } from "./PlanPages";
import { PlanSheet } from "@/components/result";
import type { Curveball } from "@/lib/agents/mastermind";
import "./workspace.css";

const STORE = "dryrun.brief";
const PARTS: ItemId[] = ["budget", "schedule", "checklist"];
const noSubscribe = () => () => undefined;

/** The run and which part lies large on the bench move together, so the main part follows every event. */
interface Bench {
  run: RunState;
  main: ItemId;
  /** The person brought this part forward from Mastermind's board; only a new return takes its place. */
  pinned: boolean;
}

/**
 * How much a part asks for the eye now: a return (sent back, waiting on you, or being redone after one)
 * comes first, then the part being checked, then the part being drafted.
 */
function urgency(run: RunState, id: ItemId): number {
  const st = run.states[id];
  if (!st) return 0;
  if (!run.result && run.escalations.some((e) => e.itemId === id)) return 3;
  if (st.state === "sent_back" || st.state === "escalated") return 3;
  if ((st.state === "in_progress" || st.state === "in_review") && st.round > 1) return 3;
  if (st.state === "in_review") return 2;
  if (st.state === "in_progress") return 1;
  return 0;
}

/** Keeps the main part unless another one asks for the eye more; a new return always comes forward. */
function pickMain(bench: Bench, run: RunState): Pick<Bench, "main" | "pinned"> {
  const best = PARTS.reduce((a, b) => (urgency(run, b) > urgency(run, a) ? b : a), bench.main);
  const now = urgency(run, bench.main);
  const top = urgency(run, best);
  if (bench.pinned) {
    const newReturn = top === 3 && best !== bench.main && urgency(run, best) > now;
    return newReturn ? { main: best, pinned: false } : { main: bench.main, pinned: true };
  }
  return { main: top > now ? best : bench.main, pinned: false };
}

export function Workspace({ sample: sampleParam }: { sample?: string }) {
  const [today] = useState(localToday);
  const [{ id: initialSample, form: initialForm }] = useState(() => sampleForm(sampleParam, today));
  // A draft from this tab survives a reload unless a sample link asked for something else.
  const stored = useSyncExternalStore(
    noSubscribe,
    () => (sampleParam ? null : window.sessionStorage.getItem(STORE)),
    () => null,
  );
  const storedForm = useMemo(() => parseStoredForm(stored), [stored]);
  const [edited, setForm] = useState<Form | null>(null);
  const [picked, setSample] = useState<string | null>(null);
  const form = edited ?? storedForm ?? initialForm;
  const sample = picked ?? (storedForm ? "" : initialSample);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<string>();
  const [bench, setBench] = useState<Bench>({ run: initialRun, main: "budget", pinned: false });
  const run = bench.run;
  const [input, setInput] = useState<EventInputDraft>();
  const [first, setFirst] = useState<Partial<Record<ItemId, Draft>>>({});
  const [serverMode, setServerMode] = useState<"live" | "offline">();
  const [view, setView] = useState<"brief" | "work">("brief");
  const [before, setBefore] = useState<PlanResult>();
  const [changeError, setChangeError] = useState<string>();
  const busy = useRef(false);
  const ctrl = useRef<AbortController | null>(null);
  const deskEnd = useRef<HTMLOListElement>(null);

  const setRun = useCallback((next: RunState | ((s: RunState) => RunState)) => {
    setBench((b) => {
      const r = typeof next === "function" ? next(b.run) : next;
      return { run: r, ...pickMain(b, r) };
    });
  }, []);

  useEffect(() => {
    let live = true;
    fetch("/api/plan", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { mode?: "live" | "offline" }) => live && j.mode && setServerMode(j.mode))
      .catch(() => undefined);
    return () => {
      live = false;
      ctrl.current?.abort();
    };
  }, []);

  useEffect(() => {
    const el = deskEnd.current;
    if (el?.parentElement) el.parentElement.scrollTop = el.parentElement.scrollHeight;
  }, [run.lines.length]);

  const onField = <K extends keyof Form>(key: K, value: Form[K]) => {
    const next = { ...form, [key]: value };
    setForm(next);
    window.sessionStorage.setItem(STORE, JSON.stringify(next));
    setErrors((e) => (e[key as keyof FieldErrors] ? { ...e, [key]: undefined } : e));
    setSample("");
  };

  const onSample = useCallback(
    (id: string) => {
      const next = sampleForm(id, today);
      setForm(next.form);
      setSample(next.id);
      setErrors({});
      setAlert(undefined);
      window.sessionStorage.setItem(STORE, JSON.stringify(next.form));
      window.history.replaceState(null, "", `/plan?sample=${next.id}`);
    },
    [today],
  );

  const onEvent = useCallback(
    (ev: TraceEvent) => {
      setRun((s) => reduceRun(s, ev));
      if (ev.t === "draft") setFirst((f) => (f[ev.itemId] ? f : { ...f, [ev.itemId]: ev.draft }));
    },
    [setRun],
  );

  const start = useCallback(
    async (body: PlanRequestBody, previous?: PlanResult) => {
      if (busy.current) return;
      busy.current = true;
      ctrl.current?.abort();
      const c = new AbortController();
      ctrl.current = c;
      setAlert(undefined);
      setChangeError(undefined);
      setInput(body.input);
      setFirst({});
      setBench({ run: { ...initialRun, status: "running" }, main: "budget", pinned: false });
      setView("work");
      window.scrollTo({ top: 0 });
      const out = await streamPlan(body, onEvent, c.signal);
      busy.current = false;
      if (out.ok || out.kind === "aborted") return;
      if (previous) {
        // A change that could not start leaves the plan as it was.
        setRun({ ...initialRun, status: "done", result: previous, brief: previous.brief });
        setBefore(undefined);
        setChangeError(`${out.error} Your plan is unchanged.`);
        return;
      }
      setRun(initialRun);
      setView("brief");
      setErrors(serverErrors(out.fields));
      setAlert(out.error);
    },
    [onEvent, setRun],
  );

  const submit = () => {
    if (busy.current) return;
    const { errors: found, draft } = validateBrief(form, today);
    setErrors(found);
    if (!draft) {
      setAlert("Some answers need a fix before the agents can start. Each one says what to change.");
      const firstKey = Object.keys(found)[0];
      window.requestAnimationFrame(() => (document.querySelector(`[name="${firstKey}"]`) as HTMLElement | null)?.focus());
      return;
    }
    setBefore(undefined);
    void start({ input: draft });
  };

  // A curveball or a decision re-plans in front of the person; the plan before it stays for the diff and Undo.
  const onCurveball = (ball: Curveball) => {
    const current = run.result;
    if (!current || busy.current) return;
    setBefore(current);
    void start(changeRequest(current, ball), current);
  };

  const onRestore = () => {
    if (!before) return;
    setRun((s) => ({ ...s, status: "done", result: before }));
    setBefore(undefined);
  };

  const editBrief = () => {
    ctrl.current?.abort();
    busy.current = false;
    if (run.result) {
      setForm(formFromDraft(run.result.input));
      setSample("");
    }
    setBefore(undefined);
    setView("brief");
    setRun(initialRun);
  };

  const bringForward = (id: ItemId) => setBench((b) => ({ ...b, main: id, pinned: true }));

  const running = run.status === "running";
  const mode = run.mode ?? serverMode;
  const brief = run.brief;
  const shownInput = run.result?.input ?? input;
  const workingAgent = running ? lastAgent(run) : undefined;
  const fixer = run.lines.filter((l) => l.tool === "Day-run fixer").map((l) => l.text);
  const asking = !run.result && run.escalations.length > 0;
  const hasDay = run.dayRuns.length > 0;

  const pages =
    brief && shownInput ? (
      <div className="scene__stage ws-bench">
        {(() => {
          const order: ItemId[] = [bench.main, ...PARTS.filter((x) => x !== bench.main)];
          const props = { run, context: brief.context, budget: shownInput.budget, currency: shownInput.currency, guests: shownInput.guests };
          const items = order.map((id) => brief.items.find((i) => i.id === id)).filter((x) => !!x);
          return (
            <>
              <div className="scene__main ws-bench__main">
                {items[0] && <PartPage key={items[0].id} item={items[0]} first={first[items[0].id]} {...props} />}
              </div>
              <div className="scene__side ws-bench__side">
                {items.slice(1).map((it) => (
                  <PartPage key={it.id} item={it} first={first[it.id]} compact {...props} />
                ))}
              </div>
            </>
          );
        })()}
      </div>
    ) : (
      <Waiting />
    );
  const day = hasDay ? <DayRunView runs={run.dayRuns} fixer={fixer} finished={!running} big={!run.result} /> : null;

  return (
    <main className="ws" id="main">
      <header className="ws-top">
        <Brand href="/" />
        <div className="ws-top__event">
          <h1 className="ws-title display">{view === "work" && shownInput ? eventName(shownInput) : "Plan your event"}</h1>
          {view === "work" && shownInput && !run.result && (
            <dl className="ws-facts">
              <div>
                <dt>Date</dt>
                <dd>{formatDay(shownInput.date)}</dd>
              </div>
              <div>
                <dt>Budget</dt>
                <dd>{money(shownInput.budget, shownInput.currency)}</dd>
              </div>
              <div>
                <dt>Guests</dt>
                <dd>{shownInput.guests}</dd>
              </div>
            </dl>
          )}
        </div>
        <div className="ws-top__actions">
          {view === "work" && (
            <Button variant="secondary" onClick={editBrief}>
              Change the brief
            </Button>
          )}
          {mode && <ModePlate mode={mode} detail={mode === "live" ? (run.model ?? undefined) : "rules engine, no key needed"} />}
        </div>
      </header>

      <div className="scene ws-scene">
        <aside className={`desk scene__desk ws-desk${view === "brief" ? " ws-desk--brief" : ""}`} aria-label="The agents">
          <div className="ws-desk__inner">
            {view === "brief" ? (
              <>
                <p className="desk__title">Who works on your plan</p>
                <div className="scene__agents">
                  <Agent agent="mastermind" />
                  <Agent agent="workhorse" />
                  <Agent agent="devil" />
                </div>
                <p className="ws-desk__lead">
                  Sums, dates and the run of the day are computed by code, so the numbers always add up.{" "}
                  {mode === "live" ? "A language model writes the parts and the criticism." : "The rules engine writes and checks every part."}
                </p>
              </>
            ) : (
              <>
                <div className="scene__agents ws-desk__agents">
                  {(["mastermind", "workhorse", "devil"] as const).map((a) => (
                    <Agent key={a} agent={a} live={workingAgent === a} showRole={false} />
                  ))}
                </div>
                {brief && <Board run={run} main={bench.main} onPick={bringForward} />}
                <div className="ws-desk__log" role="region" aria-label="Agents' log" tabIndex={0}>
                  <ol aria-live="polite" aria-label="What the agents did" ref={deskEnd}>
                    {run.lines.map((l) => (
                      <DeskLine key={l.id} agent={l.agent} tool={l.tool} hold={l.verdict?.outcome === "sent_back" || l.dayVerdict?.outcome === "sent_back"}>
                        {l.text}
                      </DeskLine>
                    ))}
                    {running && run.lines.length === 0 && <DeskLine agent="mastermind">Reading the brief.</DeskLine>}
                  </ol>
                </div>
              </>
            )}
          </div>
        </aside>

        <div className="stage ws-stage">
          {view === "brief" ? (
            <div className="scene__stage ws-bench">
              <div className="scene__main ws-bench__main">
                <BriefForm
                  form={form}
                  today={today}
                  sample={sample}
                  errors={errors}
                  alert={alert}
                  pending={running}
                  onField={onField}
                  onSample={onSample}
                  onSubmit={submit}
                />
              </div>
              <div className="scene__side ws-bench__side ws-bench__side--empty">
                {PARTS.map((id) => (
                  <WaitingPage key={id} id={id} />
                ))}
              </div>
            </div>
          ) : (
            <>
              {run.status === "error" && (
                <section className="ws-stop" role="alert" aria-label="The run stopped">
                  <Call kind="hold" word="The run stopped" />
                  <p className="ws-stop__text">{run.error}</p>
                  <div className="ws-stop__actions">
                    <Button onClick={() => input && void start({ input })}>Run it again</Button>
                    <Button variant="secondary" onClick={editBrief}>
                      Change the brief
                    </Button>
                  </div>
                </section>
              )}

              {changeError && (
                <p className="ws-alert" role="alert">
                  <span aria-hidden="true">!</span>
                  {changeError}
                </p>
              )}

              {run.result && (
                <PlanSheet
                  showTitle={false}
                  result={run.result}
                  before={before}
                  onCurveball={onCurveball}
                  changing={running}
                  onRestore={before ? onRestore : undefined}
                />
              )}

              {run.result ? (
                // The sheet above holds the parts; under it only what the sheet does not: the rounds of checks and the runs of the day.
                <section className="ws-record" aria-labelledby="record-title">
                  <h2 className="ws-title display" id="record-title">
                    How the agents checked it
                  </h2>
                  <CheckRounds result={run.result} />
                  {hasDay && <DayRunView runs={run.dayRuns} fixer={fixer} finished={!running} part />}
                </section>
              ) : (
                <div className="ws-work">
                  {asking ? (
                    <>
                      {pages}
                      {day}
                    </>
                  ) : (
                    <>
                      {day}
                      {pages}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}

function eventName(i: EventInputDraft): string {
  return i.title?.trim() || `${EVENT_LABEL[i.eventType]} for ${i.guests} guests`;
}

/** Who is working this moment: a part under review is Devil's Advocate's, a part in progress is Workhorse's. */
function lastAgent(run: RunState): AgentName {
  const states = Object.values(run.states).map((s) => s?.state);
  if (states.includes("in_review")) return "devil";
  if (states.includes("in_progress")) return "workhorse";
  return run.lines[run.lines.length - 1]?.agent ?? "mastermind";
}

/**
 * Mastermind's board on the desk: each part with who does it, with what, what it waits for and where it stands.
 * A row brings its part forward onto the bench.
 */
function Board({ run, main, onPick }: { run: RunState; main: ItemId; onPick: (id: ItemId) => void }) {
  const brief = run.brief!;
  return (
    <section className="ws-board" aria-labelledby="board-title">
      <div className="ws-board__head">
        <AgentSign agent="mastermind" />
        <h2 className="ws-board__title" id="board-title">
          Mastermind&apos;s board
        </h2>
      </div>
      <ul className="ws-board__rows">
        {brief.items.map((item) => {
          const st = run.states[item.id] ?? { state: "queued" as const, round: 0 };
          const asked = !run.result && run.escalations.some((e) => e.itemId === item.id);
          return (
            <li key={item.id}>
              <button type="button" className="ws-job" aria-pressed={main === item.id} onClick={() => onPick(item.id)}>
                <span className="ws-job__title">{PART_NAME[item.id]}</span>
                <Call
                  kind={asked ? "yours" : callFor(st.state)}
                  word={asked ? "Your decision" : st.state === "sent_back" ? `Sent back in round ${st.round}` : undefined}
                />
                <span className="ws-job__meta">
                  Workhorse with the {item.tool.toLowerCase()}.{" "}
                  {item.dependsOn.length ? `Waits for the ${item.dependsOn.map((d) => PART_NAME[d].toLowerCase()).join(" and ")}.` : "Starts right away."}
                  {st.round > 1 ? ` Round ${st.round}.` : ""}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Before Mastermind has split the brief: the bench with the three parts it will hold, the budget in front. */
function Waiting() {
  return (
    <div className="scene__stage ws-bench">
      <div className="scene__main ws-bench__main">
        <WaitingPage id="budget" />
      </div>
      <div className="scene__side ws-bench__side">
        <WaitingPage id="schedule" />
        <WaitingPage id="checklist" />
      </div>
    </div>
  );
}
