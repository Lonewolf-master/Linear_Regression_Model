/**
 * Builds the submitted payload from the schema defaults/fallbacks so every
 * request carries all 33 inputs, and formats numerics for display.
 */

export function defaultsFromSchema(fields) {
  const values = {};
  for (const field of fields) {
    if (field.type === "select") {
      values[field.name] = field.options?.[0] ?? "";
    } else if (field.default !== undefined) {
      values[field.name] = field.default;
    } else if (field.fallback !== undefined && field.fallback !== null) {
      values[field.name] = field.fallback;
    } else {
      values[field.name] = 0;
    }
  }
  return values;
}

/** Strips empty strings so the API imputes those fields instead of failing. */
export function toPayload(values) {
  const payload = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === "" || value === null || value === undefined) continue;
    payload[key] = value;
  }
  return payload;
}

export function formatNumber(value) {
  if (value === null || value === undefined || value === "") return "—";
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(number);
}

export function prettyName(name) {
  return name
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase())
    .replace(/Fcfa/g, "FCFA")
    .replace(/Gpa/g, "GPA")
    .replace(/Pct /g, "% ");
}
