"use client";

import { useId } from "react";
import { CURRENCIES, EVENT_TYPES, type EventInputDraft } from "@/lib/domain";
import { PROFILES } from "@/lib/profiles";
import { SAMPLES } from "@/lib/samples";

export interface FormValues {
  eventType: EventInputDraft["eventType"];
  title: string;
  date: string;
  startTime: string;
  budget: string;
  currency: EventInputDraft["currency"];
  guests: string;
  city: string;
  notes: string;
  dietary: boolean;
  accessibility: boolean;
  kids: boolean;
  outdoor: boolean;
}

export function toValues(d: EventInputDraft): FormValues {
  return {
    eventType: d.eventType,
    title: d.title ?? "",
    date: d.date,
    startTime: d.startTime,
    budget: String(d.budget),
    currency: d.currency,
    guests: String(d.guests),
    city: d.city ?? "",
    notes: d.notes ?? "",
    dietary: d.constraints?.dietary ?? false,
    accessibility: d.constraints?.accessibility ?? false,
    kids: d.constraints?.kids ?? false,
    outdoor: d.constraints?.outdoor ?? false,
  };
}

export function toDraft(v: FormValues): EventInputDraft {
  return {
    eventType: v.eventType,
    title: v.title,
    date: v.date,
    startTime: v.startTime,
    budget: Number(v.budget.replace(/[,\s]/g, "")),
    currency: v.currency,
    guests: Number(v.guests.replace(/[,\s]/g, "")),
    city: v.city,
    notes: v.notes,
    constraints: { dietary: v.dietary, accessibility: v.accessibility, kids: v.kids, outdoor: v.outdoor },
  };
}

const CONSTRAINTS: { key: "dietary" | "accessibility" | "kids" | "outdoor"; label: string }[] = [
  { key: "dietary", label: "Dietary needs" },
  { key: "accessibility", label: "Accessibility" },
  { key: "kids", label: "Kids coming" },
  { key: "outdoor", label: "Outdoors" },
];

interface Props {
  values: FormValues;
  onChange: (v: FormValues) => void;
  onSubmit: () => void;
  onSample: (id: string) => void;
  busy: boolean;
  errors: Record<string, string>;
  today: string;
}

export function BriefForm({ values, onChange, onSubmit, onSample, busy, errors, today }: Props) {
  const id = useId();
  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => onChange({ ...values, [key]: value });
  const err = (path: string) => errors[`input.${path}`];
  const field = (name: string) => ({
    id: `${id}-${name}`,
    "aria-invalid": err(name) ? true : undefined,
    "aria-describedby": err(name) ? `${id}-${name}-err` : undefined,
  });
  const errorText = (name: string) =>
    err(name) ? (
      <span className="field-error" id={`${id}-${name}-err`}>
        {err(name)}
      </span>
    ) : null;

  return (
    <form
      className="brief"
      id="brief"
      aria-labelledby={`${id}-title`}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      noValidate
    >
      <div className="brief-head">
        <h2 id={`${id}-title`}>The brief</h2>
        <div className="samples" role="group" aria-label="Fill the brief with a sample event">
          {SAMPLES.map((s) => (
            <button key={s.id} type="button" className="sample" onClick={() => onSample(s.id)} disabled={busy}>
              <span className="sample-label">{s.label}</span>
              <span className="sample-hint">{s.hint}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid">
        <label className="f f-type" htmlFor={`${id}-eventType`}>
          <span>Event type</span>
          <select {...field("eventType")} value={values.eventType} onChange={(e) => set("eventType", e.target.value as FormValues["eventType"])}>
            {EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {PROFILES[t].label}
              </option>
            ))}
          </select>
        </label>
        <label className="f f-title" htmlFor={`${id}-title-input`}>
          <span>Name (optional)</span>
          <input
            id={`${id}-title-input`}
            value={values.title}
            maxLength={80}
            placeholder="Priya and Sam's wedding"
            onChange={(e) => set("title", e.target.value)}
            autoComplete="off"
          />
        </label>
        <label className="f" htmlFor={`${id}-date`}>
          <span>Date</span>
          <input {...field("date")} type="date" required min={today} value={values.date} onChange={(e) => set("date", e.target.value)} />
          {errorText("date")}
        </label>
        <label className="f" htmlFor={`${id}-startTime`}>
          <span>Guests arrive at</span>
          <input {...field("startTime")} type="time" required value={values.startTime} onChange={(e) => set("startTime", e.target.value)} />
          {errorText("startTime")}
        </label>
        <div className="f f-money">
          <label htmlFor={`${id}-budget`}>Total budget</label>
          <div className="money">
            <input {...field("budget")} inputMode="numeric" required value={values.budget} onChange={(e) => set("budget", e.target.value)} autoComplete="off" />
            <select aria-label="Currency" value={values.currency} onChange={(e) => set("currency", e.target.value as FormValues["currency"])}>
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          {errorText("budget")}
        </div>
        <label className="f" htmlFor={`${id}-guests`}>
          <span>Guests</span>
          <input {...field("guests")} inputMode="numeric" required value={values.guests} onChange={(e) => set("guests", e.target.value)} autoComplete="off" />
          {errorText("guests")}
        </label>
        <label className="f f-city" htmlFor={`${id}-city`}>
          <span>City (optional)</span>
          <input id={`${id}-city`} value={values.city} maxLength={60} onChange={(e) => set("city", e.target.value)} autoComplete="address-level2" />
        </label>
        <fieldset className="f f-constraints">
          <legend>Anything the plan must handle</legend>
          <div className="checks">
            {CONSTRAINTS.map((c) => (
              <label key={c.key} className="check">
                <input type="checkbox" checked={values[c.key]} onChange={(e) => set(c.key, e.target.checked)} />
                <span>{c.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="f f-notes" htmlFor={`${id}-notes`}>
          <span>Notes for the agents (optional)</span>
          <textarea
            id={`${id}-notes`}
            value={values.notes}
            maxLength={400}
            rows={2}
            placeholder="Ceremony in the garden, grandparents need seats near the front"
            onChange={(e) => set("notes", e.target.value)}
          />
        </label>
      </div>

      <button type="submit" className="go" disabled={busy}>
        {busy ? "The agents are working" : "Plan this event"}
      </button>
      {errors.form ? (
        <p className="form-error" role="alert">
          {errors.form}
        </p>
      ) : null}
    </form>
  );
}
