"use client";

import { useId } from "react";
import { Reason, type WhyLike } from "./Reason";

/**
 * A checklist task: the box at the left edge, title and owner, due date at the right edge
 * in the tape's numerals with how far it is from today. Rush tasks say so in red.
 * Render a list of these inside a <Page> as <ul>.
 */
export function TaskItem({
  title,
  who,
  due,
  left,
  rush,
  done,
  onToggle,
  why,
}: {
  title: string;
  who?: string;
  /** Short date, e.g. "Fri 11 Dec". */
  due: string;
  /** Distance from today in words, e.g. "in 2 days", "this week". */
  left: string;
  rush?: boolean;
  done?: boolean;
  onToggle?: (done: boolean) => void;
  /** "Why?" under the task: which agent set it and why this date. */
  why?: WhyLike;
}) {
  const id = useId();
  return (
    <li className={["task", rush && "task--rush", done && "task--done"].filter(Boolean).join(" ")}>
      <label className="task__box" htmlFor={id}>
        <input id={id} type="checkbox" checked={!!done} onChange={(e) => onToggle?.(e.target.checked)} readOnly={!onToggle} aria-describedby={`${id}-due`} />
        <span className="task__face" aria-hidden="true">
          <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2.5 7.5 5.5 10.5 11.5 3.5" />
          </svg>
        </span>
        <span className="sr-only">{title}</span>
      </label>
      <div className="task__main">
        <div className="task__title" aria-hidden="true">
          {title}
        </div>
        {who && (
          <div className="task__who" aria-hidden="true">
            {who}
          </div>
        )}
        {why && <Reason why={why} about={title} />}
      </div>
      <div className="task__due" id={`${id}-due`}>
        <span className="task__date display">{due}</span>
        <span className="task__left">
          {rush ? "Rush, " : ""}
          {left}
        </span>
        {who && <span className="sr-only">, {who}</span>}
      </div>
    </li>
  );
}
