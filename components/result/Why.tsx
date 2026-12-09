"use client";

import { useId, useState } from "react";
import { AGENT, AgentSign } from "@/components/kit";
import type { Why as WhyData } from "@/lib/domain";

/**
 * "Why?" beside a line of the plan: which agent set it and for what reason.
 * Opens in place under the line, never as a popover over the page.
 */
export function Why({ why, subject, extra }: { why: WhyData; subject: string; extra?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className={`rs-why${open ? " rs-why--open" : ""}`}>
      <button type="button" className="rs-why__btn" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        {open ? "Hide why" : "Why?"}
        <span className="sr-only"> {subject}</span>
      </button>
      <span className="rs-why__body" id={id} hidden={!open}>
        <span className="rs-why__who">
          <AgentSign agent={why.agent} />
          {AGENT[why.agent].name}
        </span>
        <span className="rs-why__reason">{why.reason}</span>
        {extra}
      </span>
    </span>
  );
}
