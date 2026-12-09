/**
 * Model loader + pure-Node scorer for the exported LEGah dropout model.
 *
 * The notebook exports artifacts/legah_dropout_model.json containing the
 * intercept, the 63 encoded coefficients, the imputation values and the
 * OneHotEncoder category mappings. That file is a complete description of the
 * fitted pipeline, so the backend can reproduce sklearn predictions exactly
 * without loading the .joblib pickle (which is version-locked to
 * scikit-learn 1.7.2).
 *
 * Verified offline: max |sklearn - this| = 2.8e-14 over a sample of the
 * training rows (see test/fixtures.json).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_MODEL_PATH = path.resolve(HERE, "../../artifacts/legah_dropout_model.json");

/** Risk bands used to label a score on the UI. Editable in one place. */
const RISK_BANDS = [
  { key: "low", label: "Low risk", min: 0, max: 25, hint: "On track. Standard monitoring only." },
  { key: "moderate", label: "Moderate risk", min: 25, max: 50, hint: "Watch closely. A check-in call is advised." },
  { key: "high", label: "High risk", min: 50, max: 75, hint: "Intervene now. Assign an academic adviser." },
  { key: "critical", label: "Critical risk", min: 75, max: 100, hint: "Immediate follow-up. Fee plan or counselling likely needed." }
];

export function bandFor(score) {
  const value = Math.min(100, Math.max(0, score));
  return RISK_BANDS.find((band) => value < band.max) ?? RISK_BANDS[RISK_BANDS.length - 1];
}

/**
 * Reads and validates the exported model configuration.
 * Throws with a readable message if the file is missing or malformed, so the
 * server fails at boot instead of on the first request.
 */
export function loadModel(modelPath = process.env.MODEL_PATH || DEFAULT_MODEL_PATH) {
  if (!fs.existsSync(modelPath)) {
    throw new Error(
      `Model config not found at ${modelPath}. Run the notebook to export artifacts/legah_dropout_model.json.`
    );
  }

  const config = JSON.parse(fs.readFileSync(modelPath, "utf8"));
  const required = [
    "numeric_features",
    "categorical_features",
    "numeric_imputation",
    "categorical_imputation",
    "categorical_mappings",
    "dropped_categories",
    "intercept",
    "coefficients",
    "encoded_feature_names"
  ];
  const missing = required.filter((key) => !(key in config));
  if (missing.length) {
    throw new Error(`Model config is missing keys: ${missing.join(", ")}`);
  }

  const nNumeric = config.numeric_features.length;
  const nEncodedCategorical = config.categorical_features.reduce(
    (total, feature) => total + config.categorical_mappings[feature].length - 1,
    0
  );
  if (config.coefficients.length !== nNumeric + nEncodedCategorical) {
    throw new Error(
      `Coefficient count (${config.coefficients.length}) does not match the ` +
        `${nNumeric} numeric + ${nEncodedCategorical} one-hot features.`
    );
  }
  if (config.encoded_feature_names.length !== config.coefficients.length) {
    throw new Error("encoded_feature_names and coefficients disagree in length.");
  }

  return config;
}

/** Human-readable label for an encoded feature name. */
function readableLabel(encodedName) {
  return encodedName
    .replace(/^numeric__/, "")
    .replace(/^categorical__/, "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

/**
 * Builds the 63-value encoded vector in exactly the order used at fit time:
 * all numeric features first, then each categorical feature's categories
 * minus the dropped reference level (OneHotEncoder(drop="first")).
 *
 * Returns { values, contributions } where contributions keep the source
 * feature for per-feature explanations.
 */
function encode(input, config) {
  const values = [];
  const contributions = [];
  const imputedFields = [];

  for (const feature of config.numeric_features) {
    const raw = input[feature];
    const missing = raw === undefined || raw === null || raw === "";
    const value = missing ? config.numeric_imputation[feature] : Number(raw);
    values.push(value);
    contributions.push({ feature, value, wasImputed: missing });
    if (missing) imputedFields.push(feature);
  }

  for (const feature of config.categorical_features) {
    const dropped = config.dropped_categories[feature];
    const raw = input[feature];
    const missing = raw === undefined || raw === null || String(raw).trim() === "";
    const value = missing
      ? config.categorical_imputation[feature]
      : String(raw).trim();
    if (missing) imputedFields.push(feature);

    for (const category of config.categorical_mappings[feature]) {
      if (category === dropped) continue;
      const indicator = value === category ? 1 : 0;
      values.push(indicator);
      contributions.push({ feature, value: indicator, wasImputed: false, category });
    }
  }

  return { values, contributions, imputedFields };
}

/**
 * Scores one student.
 *
 * @param {object} input  Raw feature values, keys = input_features from the config.
 * @param {object} config Model configuration returned by loadModel().
 * @param {Map<string,{label:string}>} [fieldMeta] Optional form metadata, used to
 *   give contributors a human label instead of the encoded column name.
 * @returns {{
 *   rawScore: number,
 *   riskScore: number,
 *   clipped: boolean,
 *   band: object,
 *   imputedFields: string[],
 *   contributors: Array<{feature: string, label: string, points: number}>,
 *   transformedFeatureCount: number
 * }}
 */
export function scoreStudent(input, config, fieldMeta) {
  const { values, contributions, imputedFields } = encode(input, config);

  const coefficientTotals = contributions.map((entry, index) => ({
    feature: entry.feature,
    label: readableLabel(config.encoded_feature_names[index]),
    points: config.coefficients[index] * values[index]
  }));

  const rawScore = config.coefficients.reduce(
    (total, coefficient, index) => total + coefficient * values[index],
    config.intercept
  );

  const riskScore = Math.min(100, Math.max(0, rawScore));

  // Aggregate per source feature (one-hot groups sum to a single contribution).
  const byFeature = new Map();
  for (const entry of coefficientTotals) {
    const current = byFeature.get(entry.feature) ?? { feature: entry.feature, points: 0 };
    current.points += entry.points;
    byFeature.set(entry.feature, current);
  }

  const contributors = [...byFeature.values()]
    .sort((a, b) => b.points - a.points)
    .map((entry) => ({
      feature: entry.feature,
      label: fieldMeta?.get(entry.feature)?.label ?? readableLabel(entry.feature),
      points: Number(entry.points.toFixed(3))
    }));

  return {
    rawScore,
    riskScore,
    clipped: rawScore !== riskScore,
    band: bandFor(riskScore),
    imputedFields,
    contributors,
    transformedFeatureCount: values.length
  };
}

export { RISK_BANDS, DEFAULT_MODEL_PATH };
