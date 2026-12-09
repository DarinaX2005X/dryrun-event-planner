"use client";

import { useState } from "react";
import type { ChecklistDraft } from "@/lib/domain";
import { daysBetween, formatDay } from "@/lib/tools/dates";
import { WhyNote } from "./WhyNote";

interface Props {
  checklist: ChecklistDraft;
  today: string;
  before?: ChecklistDraft;
  /** Key under which ticked tasks are kept in this browser. */
  storageKey: string;
}

function readDone(key: string): Record<string, boolean> {
  if (!key || typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}

/** Tasks with deadlines, owners and rush marks; ticks are saved in this browser only. */
export function ChecklistView({ checklist, today, before, storageKey }: Props) {
  const [store, setStore] = useState<{ key: string; map: Record<string, boolean> }>({ key: "", map: {} });
  if (store.key !== storageKey) setStore({ key: storageKey, map: readDone(storageKey) });
  const done = store.map;

  const toggle = (title: string) => {
    const next = { ...done, [title]: !done[title] };
    setStore({ key: storageKey, map: next });
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* private mode: keep it in memory */
    }
  };

  const doneCount = checklist.tasks.filter((t) => done[t.title]).length;

  return (
    <section className="part" aria-labelledby="checklist-title">
      <div className="part-head">
        <h3 id="checklist-title">Checklist</h3>
        <p className="part-count">
          {doneCount} of {checklist.tasks.length} done
        </p>
      </div>
      <ul className="tasks">
        {checklist.tasks.map((t) => {
          const o = before?.tasks.find((x) => x.title === t.title);
          const moved = o && o.due !== t.due;
          const added = before && !o;
          const left = daysBetween(today, t.due);
          return (
            <li key={t.id} className={`task ${done[t.title] ? "is-done" : ""}`}>
              <label className="task-check">
                <input type="checkbox" checked={Boolean(done[t.title])} onChange={() => toggle(t.title)} />
                <span className="task-title">
                  {t.title}
                  {added ? <ins className="pen-note">added in review</ins> : null}
                </span>
              </label>
              <p className="task-due">
                {moved ? <del>{formatDay(o.due, false)}</del> : null}
                <span>{formatDay(t.due, false)}</span>
                <span className="task-left">{left <= 0 ? "today" : `in ${left} day${left === 1 ? "" : "s"}`}</span>
              </p>
              <p className="task-owner">
                {t.owner}
                {t.rush ? <span className="rush">Rush</span> : null}
              </p>
              <WhyNote why={t.why} about={t.title} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
