import express from "express";
import cors from "cors";

import { loadModel, scoreStudent, bandFor, RISK_BANDS, DEFAULT_MODEL_PATH } from "./model.js";
import { FIELDS, FIELD_GROUPS } from "./fields.js";

/**
 * Builds the Express app. Kept separate from server.js so tests can
 * import it without binding a port.
 */
export function createApp({ modelPath = DEFAULT_MODEL_PATH } = {}) {
  const config = loadModel(modelPath);

  const fieldMeta = new Map(FIELDS.map((field) => [field.name, field]));
  const numericFields = new Set(config.numeric_features);
  const selectFields = new Set(config.categorical_features);

  if (numericFields.size + selectFields.size !== config.input_features.length) {
    throw new Error("fields.js no longer matches the model's input_features list.");
  }

  const app = express();
  app.disable("x-powered-by");
  app.use(cors());
  app.use(express.json({ limit: "100kb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      model: config.model_name,
      version: config.model_version,
      algorithm: config.algorithm,
      target: config.target,
      metrics: config.metrics,
      inputFeatureCount: config.input_features.length
    });
  });

  /** Everything the frontend needs to render the form. */
  app.get("/api/schema", (_req, res) => {
    const fields = config.input_features.map((name) => {
      const meta = fieldMeta.get(name) ?? {
        name,
        label: name,
        type: numericFields.has(name) ? "number" : "select"
      };
      return {
        ...meta,
        required: false,
        fallback: numericFields.has(name)
          ? config.numeric_imputation[name]
          : config.categorical_imputation[name],
        options: selectFields.has(name) ? config.categorical_mappings[name] : undefined
      };
    });

    res.json({
      model: {
        name: config.model_name,
        version: config.model_version,
        algorithm: config.algorithm,
        predictionPoint: config.prediction_point,
        target: config.target,
        targetMin: config.target_min,
        targetMax: config.target_max,
        metrics: config.metrics
      },
      groups: FIELD_GROUPS,
      fields,
      riskBands: RISK_BANDS
    });
  });

  /**
   * POST /api/predict
   * body: { student: { field: value, ... } }
   * Missing / blank fields are imputed with the training statistic and
   * reported back in `imputedFields`.
   */
  app.post("/api/predict", (req, res) => {
    const student = req.body?.student ?? req.body;

    if (!student || typeof student !== "object" || Array.isArray(student)) {
      return res.status(400).json({
        error: "INVALID_BODY",
        message: "Send a JSON object, e.g. {\"student\": {\"age_at_entry\": 20, ...}}."
      });
    }

    const unknown = Object.keys(student).filter((key) => !config.input_features.includes(key));
    if (unknown.length) {
      return res.status(400).json({
        error: "UNKNOWN_FIELDS",
        message: `Unknown field(s): ${unknown.join(", ")}. See GET /api/schema for the accepted list.`
      });
    }

    // Validate numeric fields that were supplied.
    const errors = [];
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

    // Validate categorical fields against the encoder's known categories.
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

    if (errors.length) {
      return res.status(422).json({ error: "VALIDATION_FAILED", message: "Some inputs are invalid.", details: errors });
    }

    const result = scoreStudent(student, config, fieldMeta);

    return res.json({
      riskScore: Number(result.riskScore.toFixed(2)),
      rawScore: Number(result.rawScore.toFixed(2)),
      clipped: result.clipped,
      band: result.band,
      imputedFields: result.imputedFields,
      topContributors: result.contributors.slice(0, 8),
      model: {
        name: config.model_name,
        version: config.model_version,
        algorithm: config.algorithm,
        predictionPoint: config.prediction_point,
        metrics: config.metrics
      }
    });
  });

  /** Convenience passthrough so a client can band an existing score. */
  app.get("/api/bands", (_req, res) => res.json({ riskBands: RISK_BANDS }));

  app.get("/api/bands/:score", (req, res) => {
    const score = Number(req.params.score);
    if (!Number.isFinite(score)) {
      return res.status(400).json({ error: "INVALID_SCORE", message: "Score must be numeric." });
    }
    res.json({ score, band: bandFor(score) });
  });

  app.use((req, res) => {
    res.status(404).json({ error: "NOT_FOUND", message: `No route for ${req.method} ${req.path}.` });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err?.type === "entity.parse.failed") {
      return res.status(400).json({ error: "INVALID_JSON", message: "Request body is not valid JSON." });
    }
    console.error(err);
    res.status(500).json({ error: "INTERNAL_ERROR", message: "Unexpected server error." });
  });

  return app;
}
