import { useId } from "react";

import { formatNumber } from "../format.js";

/**
 * One labelled control for a model input.
 * Supports number inputs (with unit + slider), select dropdowns and boolean toggles.
 */
export default function Field({ field, value, onChange, onReset }) {
  const inputId = useId();

  if (field.type === "select") {
    return (
      <label className="field" htmlFor={inputId}>
        <span className="field-label">{field.label}</span>
        <select
          id={inputId}
          value={value ?? ""}
          onChange={(event) => onChange(field.name, event.target.value)}
        >
          {(field.options ?? []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
        {field.help && <span className="field-help">{field.help}</span>}
      </label>
    );
  }

  if (field.type === "toggle") {
    const checked = Number(value) === 1;
    return (
      <div className="field">
        <span className="field-label">{field.label}</span>
        <div className="toggle-row">
          <button
            type="button"
            role="switch"
            aria-checked={checked}
            className={`toggle ${checked ? "on" : ""}`}
            onClick={() => onChange(field.name, checked ? 0 : 1)}
          >
            <span className="knob" />
          </button>
          <span className="toggle-text">{checked ? "Yes" : "No"}</span>
        </div>
        {field.help && <span className="field-help">{field.help}</span>}
      </div>
    );
  }

  // numeric
  const numeric = value === "" || value === null ? "" : Number(value);
  const hasSlider =
    typeof field.min === "number" &&
    typeof field.max === "number" &&
    field.max - field.min <= 500;

  return (
    <div className="field">
      <label className="field-label" htmlFor={inputId}>
        {field.label}
        {field.unit && <span className="field-unit">{field.unit}</span>}
      </label>
      <div className="number-row">
        <input
          id={inputId}
          type="number"
          inputMode="decimal"
          value={numeric}
          min={field.min}
          max={field.max}
          step={field.step ?? "any"}
          onChange={(event) => {
            const raw = event.target.value;
            onChange(field.name, raw === "" ? "" : Number(raw));
          }}
        />
        <button
          type="button"
          className="reset-btn"
          title={`Reset to ${formatNumber(field.default ?? field.fallback)}`}
          onClick={() => onReset(field.name)}
        >
          reset
        </button>
      </div>
      {hasSlider && (
        <input
          className="slider"
          type="range"
          aria-label={`${field.label} slider`}
          min={field.min}
          max={field.max}
          step={field.step ?? 1}
          value={Number.isFinite(numeric) ? numeric : field.min}
          onChange={(event) => onChange(field.name, Number(event.target.value))}
        />
      )}
      {field.help && <span className="field-help">{field.help}</span>}
    </div>
  );
}
