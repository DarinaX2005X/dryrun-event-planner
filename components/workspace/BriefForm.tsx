"use client";

import type { FormEvent } from "react";
import { Button, Choice, SelectField, TextField } from "@/components/kit";
import { CURRENCIES, EVENT_TYPES, type Currency, type EventType } from "@/lib/domain";
import { SAMPLES } from "@/lib/samples";
import { CURRENCY_LABEL, EVENT_LABEL, type BriefForm as Form, type FieldErrors, type FieldKey } from "./brief";

const CONSTRAINTS: { key: "dietary" | "accessibility" | "kids" | "outdoor"; label: string }[] = [
  { key: "dietary", label: "Dietary needs" },
  { key: "accessibility", label: "Step-free access" },
  { key: "kids", label: "Children coming" },
  { key: "outdoor", label: "Outdoors" },
];

export function BriefForm({
  form,
  sample,
  errors,
  alert,
  pending,
  onField,
  onSample,
  onSubmit,
}: {
  form: Form;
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

  return (
    <form className="ws-form" onSubmit={submit} noValidate aria-labelledby="brief-title">
      <div className="ws-form__head">
        <h2 className="ws-form__title display" id="brief-title">
          Your event
        </h2>
        <p className="ws-lead">
          Tell the agents what you are planning. They will split it into a budget, the schedule of the day and a checklist from today, check every number and
          then run the day hour by hour.
        </p>
      </div>

      <Choice
        legend="Start from an example"
        name="sample"
        value={sample}
        onChange={onSample}
        options={SAMPLES.map((s) => ({ value: s.id, label: s.label }))}
      />

      <div className="ws-grid">
        <SelectField
          label="What are you planning"
          name="eventType"
          value={form.eventType}
          error={errors.eventType}
          onChange={(e) => onField("eventType", e.target.value as EventType)}
        >
          <option value="">Choose a kind of event</option>
          {EVENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {EVENT_LABEL[t]}
            </option>
          ))}
        </SelectField>
        <TextField label="Name it" placeholder="Maya turns 30" maxLength={80} autoComplete="off" {...text("title")} />

        <TextField label="Date" type="date" figure required {...text("date")} />
        <TextField label="Guests arrive at" type="time" figure required {...text("startTime")} />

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

        <TextField label="City" placeholder="Optional" maxLength={60} autoComplete="address-level2" {...text("city")} />
        <fieldset className="ws-checks">
          <legend className="field__label" style={{ marginBottom: "var(--s-2)", width: "100%" }}>
            Anything to plan around
          </legend>
          {CONSTRAINTS.map((c) => (
            <label className="ws-check" key={c.key}>
              <input type="checkbox" checked={form[c.key]} onChange={(e) => onField(c.key, e.target.checked)} />
              {c.label}
            </label>
          ))}
        </fieldset>

        <div className="field ws-span">
          <label className="field__label" htmlFor="brief-notes">
            Notes for the agents
          </label>
          <textarea
            id="brief-notes"
            className="field__control ws-textarea"
            name="notes"
            maxLength={400}
            placeholder="Optional. For example: ceremony in the garden, dinner inside."
            value={form.notes}
            onChange={(e) => onField("notes", e.target.value)}
          />
        </div>
      </div>

      <div className="ws-form__foot">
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
