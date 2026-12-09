"use client";

import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { useId } from "react";

type Variant = "primary" | "secondary" | "quiet";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  /** Stretch to the container: use for the main action of any container narrower than 400 px. */
  wide?: boolean;
  /** Shows a running lamp, keeps the label, blocks repeat presses. */
  pending?: boolean;
}

/** Buttons name the real operation with a verb. No arrows, no icons for decoration. */
export function Button({ variant = "primary", wide, pending, className, children, onClick, ...rest }: ButtonProps) {
  const cls = ["btn", `btn--${variant}`, wide && "btn--wide", className].filter(Boolean).join(" ");
  return (
    <button
      type="button"
      {...rest}
      className={cls}
      aria-busy={pending || undefined}
      aria-disabled={pending || rest["aria-disabled"] || undefined}
      onClick={pending ? (e) => e.preventDefault() : onClick}
    >
      {pending && <span className="btn__lamp" aria-hidden="true" />}
      {children}
    </button>
  );
}

interface FieldShell {
  label: string;
  help?: ReactNode;
  error?: string;
  /** Display voice for amounts, guest counts and dates. */
  figure?: boolean;
}

export function TextField({ label, help, error, figure, id, className, ...rest }: FieldShell & InputHTMLAttributes<HTMLInputElement>) {
  const auto = useId();
  const fid = id ?? auto;
  const helpId = help ? `${fid}-help` : undefined;
  const errId = error ? `${fid}-err` : undefined;
  return (
    <div className={["field", className].filter(Boolean).join(" ")}>
      <label className="field__label" htmlFor={fid}>
        {label}
      </label>
      <input
        id={fid}
        className={`field__control${figure ? " field__control--figure" : ""}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={[errId, helpId].filter(Boolean).join(" ") || undefined}
        {...rest}
      />
      {error && (
        <p className="field__error" id={errId}>
          <span aria-hidden="true">!</span>
          {error}
        </p>
      )}
      {help && (
        <p className="field__help" id={helpId}>
          {help}
        </p>
      )}
    </div>
  );
}

export function SelectField({ label, help, error, id, className, children, ...rest }: FieldShell & SelectHTMLAttributes<HTMLSelectElement>) {
  const auto = useId();
  const fid = id ?? auto;
  const helpId = help ? `${fid}-help` : undefined;
  const errId = error ? `${fid}-err` : undefined;
  return (
    <div className={["field", className].filter(Boolean).join(" ")}>
      <label className="field__label" htmlFor={fid}>
        {label}
      </label>
      <select
        id={fid}
        className="field__control"
        aria-invalid={error ? true : undefined}
        aria-describedby={[errId, helpId].filter(Boolean).join(" ") || undefined}
        {...rest}
      >
        {children}
      </select>
      {error && (
        <p className="field__error" id={errId}>
          <span aria-hidden="true">!</span>
          {error}
        </p>
      )}
      {help && (
        <p className="field__help" id={helpId}>
          {help}
        </p>
      )}
    </div>
  );
}

/** Several lines of free text (notes to the brief). Same shell as TextField; keeps what was typed. */
export function TextArea({ label, help, error, id, className, rows = 4, ...rest }: FieldShell & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const auto = useId();
  const fid = id ?? auto;
  const helpId = help ? `${fid}-help` : undefined;
  const errId = error ? `${fid}-err` : undefined;
  return (
    <div className={["field", className].filter(Boolean).join(" ")}>
      <label className="field__label" htmlFor={fid}>
        {label}
      </label>
      <textarea
        id={fid}
        rows={rows}
        className="field__control"
        aria-invalid={error ? true : undefined}
        aria-describedby={[errId, helpId].filter(Boolean).join(" ") || undefined}
        {...rest}
      />
      {error && (
        <p className="field__error" id={errId}>
          <span aria-hidden="true">!</span>
          {error}
        </p>
      )}
      {help && (
        <p className="field__help" id={helpId}>
          {help}
        </p>
      )}
    </div>
  );
}

/**
 * Any-of-many on the dark: the event's constraints (diet, access, children, outdoors).
 * Native checkboxes styled as the Choice faces; a picked one gets the blade under it and a tick.
 */
export function Toggles({
  legend,
  name,
  options,
  values,
  defaultValues,
  onChange,
}: {
  legend: string;
  name: string;
  options: ChoiceOption[];
  values?: string[];
  defaultValues?: string[];
  onChange?: (values: string[]) => void;
}) {
  return (
    <fieldset className="choice choice--many">
      <legend className="field__label" style={{ marginBottom: "var(--s-2)", width: "100%" }}>
        {legend}
      </legend>
      {options.map((o) => (
        <label key={o.value} className="choice__opt">
          <input
            type="checkbox"
            name={name}
            value={o.value}
            checked={values === undefined ? undefined : values.includes(o.value)}
            defaultChecked={defaultValues === undefined ? undefined : defaultValues.includes(o.value)}
            onChange={onChange && values ? (e) => onChange(e.target.checked ? [...values, o.value] : values.filter((v) => v !== o.value)) : undefined}
            readOnly={!onChange && values !== undefined}
          />
          <span className="choice__face">
            <span className="choice__mark" aria-hidden="true" />
            {o.label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export interface ChoiceOption {
  value: string;
  label: string;
}

/** One-of-many with a visible group label (event type, scenario, currency). Native radios, styled. */
export function Choice({
  legend,
  name,
  options,
  value,
  defaultValue,
  onChange,
  error,
}: {
  legend: string;
  name: string;
  options: ChoiceOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** What is wrong with the choice, said beside it like a field's error; the options get the red contour. */
  error?: string;
}) {
  const errId = `${useId()}-err`;
  return (
    <fieldset className={`choice${error ? " choice--error" : ""}`} aria-describedby={error ? errId : undefined}>
      <legend className="field__label" style={{ marginBottom: "var(--s-2)", width: "100%" }}>
        {legend}
      </legend>
      {options.map((o) => (
        <label key={o.value} className="choice__opt">
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={value === undefined ? undefined : value === o.value}
            defaultChecked={defaultValue === undefined ? undefined : defaultValue === o.value}
            onChange={onChange ? () => onChange(o.value) : undefined}
            readOnly={!onChange && value !== undefined}
          />
          <span className="choice__face">
            <span className="choice__mark" aria-hidden="true" />
            {o.label}
          </span>
        </label>
      ))}
      {error && (
        <p className="field__error choice__error" id={errId}>
          <span aria-hidden="true">!</span>
          {error}
        </p>
      )}
    </fieldset>
  );
}
