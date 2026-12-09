/**
 * Input validation shared by the single and batch prediction routes.
 */

/** Numeric fields, validated against the data ranges in fields.js. */
export function validateStudent(student, config, fieldMeta) {
  const errors = [];

  if (!student || typeof student !== "object" || Array.isArray(student)) {
    return ["Each row must be an object of field values."];
  }

  const unknown = Object.keys(student).filter((key) => !config.input_features.includes(key));
  if (unknown.length) {
    errors.push(`Unknown field(s): ${unknown.join(", ")}.`);
  }

  for (const feature of config.numeric_features) {
    const raw = student[feature];
    if (raw === undefined || raw === null || raw === "") continue;
    const value = Number(raw);
    if (!Number.isFinite(value)) {
      errors.push(`${feature} must be a number (got ${JSON.stringify(raw)}).`);
      continue;
    }
    const meta = fieldMeta.get(feature);
    if (meta?.min !== undefined && value < meta.min) {
      errors.push(`${feature} must be at least ${meta.min} (got ${value}).`);
    }
    if (meta?.max !== undefined && value > meta.max) {
      errors.push(`${feature} must be at most ${meta.max} (got ${value}).`);
    }
  }

  for (const feature of config.categorical_features) {
    const raw = student[feature];
    if (raw === undefined || raw === null || String(raw).trim() === "") continue;
    const value = String(raw).trim();
    if (!config.categorical_mappings[feature].includes(value)) {
      errors.push(
        `${feature} must be one of: ${config.categorical_mappings[feature].join(" | ")}.`
      );
    }
  }

  return errors;
}

/** Collects the unique-value options for the template CSV. */
export function templateRow(config, fieldMeta) {
  const row = {};
  for (const feature of config.numeric_features) {
    const meta = fieldMeta.get(feature);
    row[feature] = meta?.default ?? config.numeric_imputation[feature];
  }
  for (const feature of config.categorical_features) {
    const options = config.categorical_mappings[feature];
    row[feature] = options.find((value) => value !== config.dropped_categories[feature]) ?? options[0];
  }
  return row;
}
