"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Agent, AgentSign, Brand, Button, Call, DeskLine, ModePlate, Page, callFor, money } from "@/components/kit";
import { changeRequest, localToday, streamPlan, type PlanRequestBody } from "@/lib/client/api";
import { initialRun, reduceRun, type RunState } from "@/lib/client/runState";
import type { AgentName, Draft, EventInputDraft, ItemId, PlanResult, TraceEvent } from "@/lib/domain";
import { formatDay } from "@/lib/tools/dates";
import { BriefForm } from "./BriefForm";
import { EVENT_LABEL, formFromDraft, parseStoredForm, sampleForm, serverErrors, validateBrief, type BriefForm as Form, type FieldErrors } from "./brief";
import { DayRunView } from "./DayRunView";
import { PART_NAME, PartPage } from "./PlanPages";
import { PlanSheet } from "@/components/result";
import type { Curveball } from "@/lib/agents/mastermind";
import "./workspace.css";

const STORE = "dryrun.brief";
const noSubscribe = () => () => undefined;
type Focus = ItemId | "day" | "result";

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
  const [run, setRun] = useState<RunState>(initialRun);
  const [input, setInput] = useState<EventInputDraft>();
  const [first, setFirst] = useState<Partial<Record<ItemId, Draft>>>({});
  const [focus, setFocus] = useState<Focus>("budget");
  const [serverMode, setServerMode] = useState<"live" | "offline">();
  const [view, setView] = useState<"brief" | "work">("brief");
  const [before, setBefore] = useState<PlanResult>();
  const [changeError, setChangeError] = useState<string>();
  const busy = useRef(false);
  const ctrl = useRef<AbortController | null>(null);
  const deskEnd = useRef<HTMLOListElement>(null);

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

  const onEvent = useCallback((ev: TraceEvent) => {
    setRun((s) => reduceRun(s, ev));
    if (ev.t === "draft") setFirst((f) => (f[ev.itemId] ? f : { ...f, [ev.itemId]: ev.draft }));
    // The page in front is the one the last check sent back, so the return stays in view while it is fixed.
    if (ev.t === "item" && (ev.state === "sent_back" || ev.state === "escalated")) setFocus(ev.id);
    if (ev.t === "dayrun") setFocus("day");
    if (ev.t === "result") setFocus("result");
  }, []);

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
      setFocus("budget");
      setRun({ ...initialRun, status: "running" });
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
    [onEvent],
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

  const running = run.status === "running";
  const mode = run.mode ?? serverMode;
  const brief = run.brief;
  const shownInput = run.result?.input ?? input;
  const workingAgent = running ? lastAgent(run) : undefined;
  const fixer = run.lines.filter((l) => l.tool === "Day-run fixer").map((l) => l.text);

  return (
    <main className="ws" id="main">
      <header className="ws-top">
        <Brand href="/" />
        <div className="ws-top__event">
          <h1 className="ws-title display">{view === "work" && shownInput ? eventName(shownInput) : "Plan your event"}</h1>
          {view === "work" && shownInput && (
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
        <div className="ws-actions">
          {view === "work" && (
            <Button variant="secondary" onClick={editBrief}>
              Change the brief
            </Button>
          )}
          {mode && <ModePlate mode={mode} detail={mode === "live" ? (run.model ?? undefined) : "rules engine, no key needed"} />}
        </div>
      </header>

      <div className="scene">
        <aside className="desk scene__desk ws-desk" aria-label="The agents">
          {view === "brief" ? (
            <>
              <p className="ws-desk__title">Who works on your plan</p>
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
              <div className="scene__agents">
                {(["mastermind", "workhorse", "devil"] as const).map((a) => (
                  <Agent key={a} agent={a} live={workingAgent === a} showRole={false} />
                ))}
              </div>
              <ol aria-live="polite" aria-label="What the agents did" ref={deskEnd}>
                {run.lines.map((l) => (
                  <DeskLine key={l.id} agent={l.agent} tool={l.tool} hold={l.verdict?.outcome === "sent_back" || l.dayVerdict?.outcome === "sent_back"}>
                    {l.text}
                  </DeskLine>
                ))}
                {running && run.lines.length === 0 && <DeskLine agent="mastermind">Reading the brief.</DeskLine>}
              </ol>
            </>
          )}
        </aside>

        <div className="stage ws-stage">
          {view === "brief" ? (
            <div className="ws-brief">
              <BriefForm form={form} sample={sample} errors={errors} alert={alert} pending={running} onField={onField} onSample={onSample} onSubmit={submit} />
              <WaitingPages />
            </div>
          ) : (
            <>
              {run.status === "error" && (
                <div className="ws-decide" role="alert">
                  <Call kind="hold" word="The run stopped" />
                  <p>{run.error}</p>
                  <div className="ws-actions">
                    <Button onClick={() => input && void start({ input })}>Run it again</Button>
                    <Button variant="secondary" onClick={editBrief}>
                      Change the brief
                    </Button>
                  </div>
                </div>
              )}

              {/* While the run finishes the question shows here; the finished plan carries it with its options. */}
              {!run.result &&
                run.escalations.map((e) => (
                  <section className="ws-decide" key={e.question} aria-labelledby={`decide-${e.itemId}`}>
                    <Call kind="yours" word="Needs your decision" />
                    <h2 className="ws-decide__q display" id={`decide-${e.itemId}`}>
                      {e.question}
                    </h2>
                    <p className="ws-lead">{e.detail}</p>
                    <ul className="ws-decide__opts" aria-label="Your options">
                      {e.options.map((o) => (
                        <li className="ws-job__meta" key={o.label}>
                          {o.label}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}

              {changeError && (
                <p className="ws-alert" role="alert">
                  <span aria-hidden="true">!</span>
                  {changeError}
                </p>
              )}

              {run.result && (
                <PlanSheet result={run.result} before={before} onCurveball={onCurveball} changing={running} onRestore={before ? onRestore : undefined} />
              )}

              {(run.lines.length > 0 || running) && (
                <div className={run.result ? "ws-record" : "ws-stage"}>
                  {run.result && <h2 className="ws-title display">How the agents checked it</h2>}
                  {brief ? <Board run={run} /> : <p className="ws-lead">Mastermind is reading the brief and splitting it into parts.</p>}

                  {run.dayRuns.length > 0 && <DayRunView runs={run.dayRuns} fixer={fixer} finished={!running} />}

                  {brief && shownInput && (
                    <div className="ws-pages">
                      {(() => {
                        const main: ItemId = focus === "budget" || focus === "schedule" || focus === "checklist" ? focus : "budget";
                        const order: ItemId[] = [main, ...(["budget", "schedule", "checklist"] as ItemId[]).filter((x) => x !== main)];
                        const props = { run, today: brief.context.today, budget: shownInput.budget, currency: shownInput.currency };
                        const items = order.map((id) => brief.items.find((i) => i.id === id)).filter((x) => !!x);
                        return (
                          <>
                            <div className="scene__main">{items[0] && <PartPage item={items[0]} first={first[items[0].id]} {...props} />}</div>
                            <div className="scene__side">
                              {items.slice(1).map((it) => (
                                <PartPage key={it.id} item={it} first={first[it.id]} compact {...props} />
                              ))}
                            </div>
                          </>
                        );
                      })()}
                    </div>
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

/** Mastermind's board: each part with who does it, with what, what it waits for and where it stands. */
function Board({ run }: { run: RunState }) {
  const brief = run.brief!;
  return (
    <section className="ws-board" aria-labelledby="board-title">
      <div className="ws-board__head">
        <AgentSign agent="mastermind" />
        <h2 className="ws-h2" id="board-title">
          Mastermind&apos;s board
        </h2>
      </div>
      <ol className="ws-board__rows">
        {brief.items.map((item) => {
          const st = run.states[item.id] ?? { state: "queued" as const, round: 0 };
          const live = st.state === "in_progress" || st.state === "in_review";
          return (
            <li className={`ws-job${live ? " ws-job--live" : ""}`} key={item.id}>
              <span className="ws-job__title">{PART_NAME[item.id]}</span>
              <Call kind={callFor(st.state)} word={st.state === "sent_back" ? `Sent back in round ${st.round}` : undefined} />
              <span className="ws-job__meta">Workhorse with the {item.tool.toLowerCase()}</span>
              <span className="ws-job__meta ws-job__meta--quiet">
                {item.dependsOn.length ? `Waits for the ${item.dependsOn.map((d) => PART_NAME[d].toLowerCase()).join(" and ")}` : "Starts right away"}
                {st.round > 0 ? `, round ${st.round}` : ""}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Before a run: the three pages the agents will fill, as empty places on the stage. */
function WaitingPages() {
  return (
    <div className="ws-waiting" aria-hidden="true">
      {(["budget", "schedule", "checklist"] as ItemId[]).map((id) => (
        <Page key={id} title={PART_NAME[id]} state="queued" />
      ))}
    </div>
  );
}
