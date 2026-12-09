#!/usr/bin/env node
/**
 * Batch-score a whole CSV / Excel file from the terminal — no server, no row limit.
 *
 *   node scripts/batch-score.mjs legah_prepared_dataset.csv
 *   node scripts/batch-score.mjs students.xlsx -o risk.csv --label-col student_id
 *
 * Uses the same parser, column auto-mapper and scorer as the web app, so scores
 * match the UI exactly. Only the first sheet of a workbook is read.
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import { loadModel, scoreStudent } from "../backend/src/model.js";
import { FIELDS } from "../backend/src/fields.js";
import { validateStudent } from "../backend/src/validation.js";
import {
  parseTableFile,
  autoMapColumns,
  buildStudents,
  findLabelColumn
} from "../frontend/src/lib/parseTable.js";
import { toCsv } from "../frontend/src/lib/download.js";

const USAGE = `Usage: node scripts/batch-score.mjs <file.csv|file.xlsx> [options]

Options:
  -o, --out <file>          Output CSV (default: <input name>-risk-scores.csv)
      --label-col <column>  Column to copy through as the row label
                            (default: auto-detected student id / name)
      --limit <n>           Score only the first n rows
      --quiet               Only print the summary
  -h, --help                Show this help

Notes:
  * The file must have headers in the first row; extra columns are ignored.
  * Blank cells are imputed with the model's training statistics.
  * Rows with invalid values are reported and skipped, not scored.
`;

function parseArgs(argv) {
  const options = { input: null, out: null, labelCol: null, limit: Infinity, quiet: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") return { help: true };
    if (arg === "-o" || arg === "--out") options.out = argv[++i];
    else if (arg === "--label-col") options.labelCol = argv[++i];
    else if (arg === "--limit") options.limit = Number(argv[++i]);
    else if (arg === "--quiet") options.quiet = true;
    else if (!options.input) options.input = arg;
    else throw new Error(`Unexpected argument: ${arg}`);
  }
  if (!options.input) throw new Error("No input file given.");
  return options;
}

/** Wraps a path so the browser-oriented parser can read it in Node. */
function fileLike(filePath) {
  const buffer = fs.readFileSync(filePath);
  return {
    name: path.basename(filePath),
    size: buffer.length,
    arrayBuffer: async () =>
      buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
  };
}

function formatValue(value) {
  return value === null || value === undefined ? "" : String(value);
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`error: ${error.message}\n\n${USAGE}`);
    process.exit(2);
  }
  if (options.help) {
    console.log(USAGE);
    return;
  }

  const startedAt = Date.now();
  const config = loadModel();
  const fieldMeta = new Map(FIELDS.map((field) => [field.name, field]));

  // No upload cap locally; the 20 MB limit only exists for browser uploads.
  const parsed = await parseTableFile(fileLike(options.input), {
    maxBytes: Infinity,
    maxRows: Number.isFinite(options.limit) ? options.limit : 0
  });
  const rows = Number.isFinite(options.limit) ? parsed.rows.slice(0, options.limit) : parsed.rows;

  const { mapping, unmatched, ignored } = autoMapColumns(parsed.columns, FIELDS);
  const students = buildStudents(rows, mapping);
  const labelColumn = options.labelCol ?? findLabelColumn(parsed.columns);

  if (Object.keys(mapping).length === 0) {
    console.error(
      `error: none of the ${parsed.columns.length} columns matched a model field.\n` +
        `Expected names like: ${config.input_features.slice(0, 6).join(", ")}, ...`
    );
    process.exit(1);
  }

  const results = [];
  const written = [];

  for (const [index, student] of students.entries()) {
    const errors = validateStudent(student, config, fieldMeta);
    const label = formatValue(rows[index]?.[labelColumn]) || `Row ${index + 1}`;

    if (errors.length) {
      results.push({ ok: false, index, label, errors });
      written.push({
        label,
        risk_score: "",
        band: "",
        raw_score: "",
        clipped: "",
        status: "failed",
        errors: errors.join("; ")
      });
      continue;
    }

    const scored = scoreStudent(student, config, fieldMeta);
    results.push({ ok: true, index, label, ...scored });
    written.push({
      label,
      risk_score: scored.riskScore.toFixed(2),
      band: scored.band.label,
      raw_score: scored.rawScore.toFixed(2),
      clipped: String(scored.clipped),
      status: "scored",
      errors: ""
    });
  }

  const ok = results.filter((row) => row.ok);
  const scores = ok.map((row) => row.riskScore);
  const bandCounts = {};
  for (const row of ok) bandCounts[row.band.key] = (bandCounts[row.band.key] ?? 0) + 1;

  const outPath = options.out ?? `${path.basename(options.input, path.extname(options.input))}-risk-scores.csv`;
  fs.writeFileSync(
    path.resolve(outPath),
    toCsv(["label", "risk_score", "band", "raw_score", "clipped", "status", "errors"], written)
  );

  if (!options.quiet) {
    console.log(`\nFile          ${options.input} (${parsed.sheetName})`);
    console.log(`Columns       ${Object.keys(mapping).length}/${config.input_features.length} mapped`);
    if (unmatched.length) console.log(`Unmapped      ${unmatched.join(", ")}  (imputed)`);
    if (ignored.length) console.log(`Ignored cols  ${ignored.slice(0, 8).join(", ")}${ignored.length > 8 ? ` +${ignored.length - 8}` : ""}`);
    console.log(`Label column  ${labelColumn ?? "—"}`);

    if (ok.length) {
      const top = [...ok].sort((a, b) => b.riskScore - a.riskScore).slice(0, 5);
      console.log(`\nHighest risk:`);
      for (const row of top) {
        console.log(`  ${row.label.padEnd(18)} ${row.riskScore.toFixed(2).padStart(6)}  ${row.band.label}`);
      }
    }
  }

  console.log(`\nRows          ${results.length}`);
  console.log(`Scored        ${ok.length}`);
  console.log(`Failed        ${results.length - ok.length}`);
  if (ok.length) {
    const average = scores.reduce((a, b) => a + b, 0) / scores.length;
    console.log(`Average       ${average.toFixed(2)}`);
    console.log(`Range         ${Math.min(...scores).toFixed(2)} – ${Math.max(...scores).toFixed(2)}`);
    console.log(
      `Bands         ${Object.entries(bandCounts)
        .map(([band, count]) => `${band} ${count}`)
        .join(" · ")}`
    );
  }
  console.log(`Output        ${path.resolve(outPath)}`);
  console.log(`Elapsed       ${((Date.now() - startedAt) / 1000).toFixed(2)}s\n`);

  if (results.length - ok.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`\nerror: ${error.message}\n`);
  process.exit(1);
});
