import express from "express";
import cors from "cors";

import { loadModel, scoreStudent, bandFor, RISK_BANDS, DEFAULT_MODEL_PATH } from "./model.js";
import { FIELDS, FIELD_GROUPS } from "./fields.js";
import { validateStudent, templateRow } from "./validation.js";

/**
 * Builds the Express app. Kept separate from server.js so tests can
 * import it without binding a port.
 */
export function createApp({ modelPath = DEFAULT_MODEL_PATH } = {}) {
  const config = loadModel(modelPath);

  const fieldMeta = new Map(FIELDS.map((field) => [field.name, field]));
  const MAX_BATCH_ROWS = 2000;
  const numericFields = new Set(config.numeric_features);
  const selectFields = new Set(config.categorical_features);

  if (numericFields.size + selectFields.size !== config.input_features.length) {
    throw new Error("fields.js no longer matches the model's input_features list.");
  }

  const app = express();
  app.disable("x-powered-by");
  app.use(cors());
  app.use(express.json({ limit: "2mb" }));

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

    // Unknown keys mean the client is talking to the wrong schema, which is a
    // malformed request (400) rather than a bad value (422).
    const unknown = Object.keys(student).filter((key) => !config.input_features.includes(key));
    if (unknown.length) {
      return res.status(400).json({
        error: "UNKNOWN_FIELDS",
        message: `Unknown field(s): ${unknown.join(", ")}. See GET /api/schema for the accepted list.`
      });
    }

    const errors = validateStudent(student, config, fieldMeta);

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

  /**
   * POST /api/predict/batch
   * body: { students: [ {...}, {...} ] }  (max 2000 rows)
   * Scores many students at once for CSV / Excel uploads. Rows that fail
   * validation are reported individually instead of failing the batch.
   */
  app.post("/api/predict/batch", (req, res) => {
    const students = req.body?.students ?? req.body;

    if (!Array.isArray(students)) {
      return res.status(400).json({
        error: "INVALID_BODY",
        message: "Send {\"students\": [{...}, {...}]}."
      });
    }

    if (students.length === 0) {
      return res.status(400).json({ error: "EMPTY_BATCH", message: "The upload contained no data rows." });
    }

    if (students.length > MAX_BATCH_ROWS) {
      return res.status(413).json({
        error: "BATCH_TOO_LARGE",
        message: `A batch is limited to ${MAX_BATCH_ROWS} rows; this one has ${students.length}.`
      });
    }

    const results = students.map((student, index) => {
      const errors = validateStudent(student, config, fieldMeta);
      if (errors.length) {
        return { index, ok: false, errors: errors.slice(0, 5) };
      }
      const scored = scoreStudent(student, config, fieldMeta);
      return {
        index,
        ok: true,
        riskScore: Number(scored.riskScore.toFixed(2)),
        rawScore: Number(scored.rawScore.toFixed(2)),
        clipped: scored.clipped,
        band: scored.band.key,
        bandLabel: scored.band.label,
        imputedFields: scored.imputedFields
      };
    });

    const ok = results.filter((row) => row.ok);
    const scores = ok.map((row) => row.riskScore);
    const bandCounts = {};
    for (const row of ok) bandCounts[row.band] = (bandCounts[row.band] ?? 0) + 1;

    res.json({
      count: results.length,
      succeeded: ok.length,
      failed: results.length - ok.length,
      results,
      summary: {
        averageRiskScore: ok.length ? Number((scores.reduce((a, b) => a + b, 0) / ok.length).toFixed(2)) : null,
        minRiskScore: ok.length ? Math.min(...scores) : null,
        maxRiskScore: ok.length ? Math.max(...scores) : null,
        bandCounts
      },
      model: {
        name: config.model_name,
        version: config.model_version,
        algorithm: config.algorithm,
        metrics: config.metrics
      }
    });
  });

  /**
   * GET /api/template.csv
   * A ready-to-fill CSV with the 33 accepted columns and one example row.
   */
  app.get("/api/template.csv", (_req, res) => {
    const example = templateRow(config, fieldMeta);
    const header = config.input_features.join(",");
    const values = config.input_features.map((feature) => {
      const value = String(example[feature] ?? "");
      return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
    });
    res.type("text/csv").attachment("legah-dropout-template.csv").send(`${header}\n${values.join(",")}\n`);
  });

  /** The accepted columns + allowed category values, for client-side mapping. */
  app.get("/api/template", (_req, res) => {
    res.json({
      columns: config.input_features,
      numeric: config.numeric_features,
      categorical: config.categorical_features,
      categories: config.categorical_mappings,
      ranges: Object.fromEntries(
        config.input_features.map((name) => {
          const meta = fieldMeta.get(name);
          return [name, { min: meta?.min ?? null, max: meta?.max ?? null, label: meta?.label ?? name }];
        })
      )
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
