import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../..");
const CLI = path.join(REPO, "scripts/batch-score.mjs");
const fixtures = JSON.parse(fs.readFileSync(path.join(HERE, "fixtures.json"), "utf8"));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "legah-cli-"));

function toCsv(headers, rows) {
  const cell = (value) => {
    const text = value === null || value === undefined ? "" : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [headers.join(","), ...rows.map((row) => row.map(cell).join(","))].join("\n");
}

test("CLI scores a CSV and writes one result row per input row", async () => {
  const headers = Object.keys(fixtures[0].input);
  const rows = fixtures.map((fixture) =>
    headers.map((header) => fixture.input[header] ?? "")
  );
  const input = path.join(tmp, "students.csv");
  const output = path.join(tmp, "scores.csv");
  fs.writeFileSync(input, toCsv(headers, rows));

  await run("node", [CLI, input, "-o", output, "--quiet"], { cwd: REPO });

  const lines = fs.readFileSync(output, "utf8").trim().split("\n");
  assert.equal(lines.length, fixtures.length + 1, "header + one row per student");
  assert.equal(lines[0], "label,risk_score,band,raw_score,clipped,status,errors");

  const scores = lines.slice(1).map((line) => line.split(",")[1]);
  for (const [index, fixture] of fixtures.entries()) {
    const expected = Math.min(100, Math.max(0, fixture.expectedRaw)).toFixed(2);
    assert.equal(Number(scores[index]).toFixed(2), expected);
  }
});

test("CLI exits non-zero and flags rows it cannot score", async () => {
  const input = path.join(tmp, "bad.csv");
  fs.writeFileSync(
    input,
    toCsv(["student_id", "semester_gpa", "courses_failed"], [
      ["OK-1", "3.1", "1"],
      ["BAD-1", "999", "1"]
    ])
  );
  const output = path.join(tmp, "bad-out.csv");

  await assert.rejects(
    run("node", [CLI, input, "-o", output, "--quiet"], { cwd: REPO }),
    (error) => error.code === 1
  );

  const lines = fs.readFileSync(output, "utf8").trim().split("\n");
  assert.equal(lines.length, 3);
  assert.match(lines[2], /failed/, "the out-of-range row is marked failed");
  assert.match(lines[2], /semester_gpa/);
});

test("CLI reports a clear error when no columns match", async () => {
  const input = path.join(tmp, "nope.csv");
  fs.writeFileSync(input, toCsv(["alpha", "beta"], [["1", "2"]]));

  await assert.rejects(
    run("node", [CLI, input, "--quiet"], { cwd: REPO }),
    (error) => /none of the 2 columns matched/.test(error.stderr)
  );
});
