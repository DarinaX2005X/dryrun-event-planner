"use client";

import { useEffect, useRef, type FormEvent } from "react";
import { Button, Choice, SelectField, TextArea, TextField, Toggles } from "@/components/kit";
import { CURRENCIES, EVENT_TYPES, type Currency, type EventType } from "@/lib/domain";
import { SAMPLES } from "@/lib/samples";
import { CURRENCY_LABEL, EVENT_LABEL, dayInWords, tidyTime, type BriefForm as Form, type FieldErrors, type FieldKey } from "./brief";

type ConstraintKey = "dietary" | "accessibility" | "kids" | "outdoor";

const CONSTRAINTS: { value: ConstraintKey; label: string }[] = [
  { value: "dietary", label: "Dietary needs" },
  { value: "accessibility", label: "Step-free access" },
  { value: "kids", label: "Children coming" },
  { value: "outdoor", label: "Outdoors" },
];

/**
 * The brief stands where the main part will lie once the run starts: what the event is, the three figures
 * every part is measured against (money, guests, date), what to plan around, and the one action that starts it.
 */
export function BriefForm({
  form,
  today,
  sample,
  errors,
  alert,
  pending,
  onField,
  onSample,
  onSubmit,
}: {
  form: Form;
  /** The person's today, for saying how far off the picked date is. */
  today: string;
  sample: string;
  errors: FieldErrors;
  alert?: string;
  pending: boolean;
  onField: <K extends keyof Form>(key: K, value: Form[K]) => void;
  onSample: (id: string) => void;
  onSubmit: () => void;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };
  const text = (key: FieldKey & keyof Form) => ({
    name: key,
    value: form[key] as string,
    error: errors[key],
    onChange: (e: { target: { value: string } }) => onField(key, e.target.value),
  });
  const foot = useRef<HTMLDivElement>(null);
  const fieldErrors = Object.values(errors).some(Boolean);
  // When the planner could not start, its answer stands beside the button that was pressed, with everything typed still in place.
  useEffect(() => {
    if (alert && !fieldErrors) foot.current?.scrollIntoView({ block: "center" });
  }, [alert, fieldErrors]);
  const picked = CONSTRAINTS.filter((c) => form[c.value]).map((c) => c.value);
  const onToggles = (next: string[]) => {
    // One box changes per click: find it and pass it on, so the stored draft follows every click.
    const changed = CONSTRAINTS.find((c) => next.includes(c.value) !== form[c.value]);
    if (changed) onField(changed.value, next.includes(changed.value));
  };

  return (
    <form className="ws-form" onSubmit={submit} noValidate aria-label="Your event">
      <p className="ws-lead">
        Three agents split it into a budget, the schedule of the day and a checklist from today, check every number and then run the day minute by minute.
      </p>

      <Choice legend="Start from an example" name="sample" value={sample} onChange={onSample} options={SAMPLES.map((s) => ({ value: s.id, label: s.label }))} />

      <div className="ws-form__rule" aria-hidden="true" />

      <Choice
        legend="What are you planning"
        name="eventType"
        value={form.eventType}
        onChange={(v) => onField("eventType", v as EventType)}
        options={EVENT_TYPES.map((t) => ({ value: t, label: EVENT_LABEL[t] }))}
        error={errors.eventType}
      />

      <TextField label="Name it" placeholder="Maya turns 30" maxLength={80} autoComplete="off" {...text("title")} />

      <div className="ws-figures">
        <div className="ws-money">
          <TextField
            label="Budget"
            figure
            inputMode="numeric"
            autoComplete="off"
            required
            help="Everything you can spend, taxes and tips included."
            {...text("budget")}
          />
          <SelectField label="Currency" name="currency" value={form.currency} onChange={(e) => onField("currency", e.target.value as Currency)}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}, {CURRENCY_LABEL[c]}
              </option>
            ))}
          </SelectField>
        </div>
        <TextField label="Guests" figure inputMode="numeric" autoComplete="off" required help="Count everyone who eats, children too." {...text("guests")} />
        <TextField label="Date" type="date" figure required help={dayInWords(form.date, today)} {...text("date")} />
        <TextField
          label="Guests arrive at"
          figure
          inputMode="numeric"
          autoComplete="off"
          placeholder="18:30"
          maxLength={5}
          required
          help="24-hour clock, like 18:30."
          {...text("startTime")}
          onBlur={(e) => {
            const tidy = tidyTime(e.target.value);
            if (tidy !== e.target.value) onField("startTime", tidy);
          }}
        />
        <TextField label="City" placeholder="Optional" maxLength={60} autoComplete="address-level2" {...text("city")} />
      </div>

      <Toggles legend="Anything to plan around" name="constraints" options={CONSTRAINTS} values={picked} onChange={onToggles} />

      <TextArea
        label="Notes for the agents"
        name="notes"
        maxLength={400}
        rows={3}
        placeholder="Optional. For example: ceremony in the garden, dinner inside."
        value={form.notes}
        onChange={(e) => onField("notes", e.target.value)}
      />

      <div className="ws-form__foot" ref={foot}>
        {alert && (
          <p className="ws-alert" role="alert">
            <span aria-hidden="true">!</span>
            {alert}
          </p>
        )}
        <Button type="submit" wide pending={pending}>
          {pending ? "Starting the dry run" : "Start the dry run"}
        </Button>
      </div>
    </form>
  );
}
