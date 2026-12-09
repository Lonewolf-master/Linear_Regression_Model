import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createApp } from "../src/app.js";
import { loadModel, scoreStudent, bandFor } from "../src/model.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const fixtures = JSON.parse(fs.readFileSync(path.join(HERE, "fixtures.json"), "utf8"));
const config = loadModel();

/** Boots the app on an ephemeral port and returns a fetch helper. */
async function withServer(run) {
  const app = createApp();
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("scorer reproduces the sklearn predictions recorded in fixtures.json", () => {
  for (const { input, expectedRaw } of fixtures) {
    const result = scoreStudent(input, config);
    assert.ok(
      Math.abs(result.rawScore - expectedRaw) < 1e-6,
      `expected ${expectedRaw}, got ${result.rawScore} for ${JSON.stringify(input).slice(0, 80)}`
    );
  }
});

test("the encoded vector has exactly as many values as there are coefficients", () => {
  const result = scoreStudent(fixtures[0].input, config);
  assert.equal(result.transformedFeatureCount, config.coefficients.length);
});

test("risk score is clipped to 0-100 while rawScore keeps the true value", () => {
  const { expectedRaw, input } = fixtures.find((f) => f.expectedRaw < 0);
  const result = scoreStudent(input, config);
  assert.ok(result.rawScore < 0, "fixture should be a negative raw score");
  assert.equal(result.riskScore, 0);
  assert.equal(result.clipped, true);
  assert.equal(expectedRaw < 0, true);
});

test("missing fields are imputed and reported", () => {
  const result = scoreStudent({}, config);
  assert.equal(result.imputedFields.length, config.input_features.length);
  assert.ok(Number.isFinite(result.rawScore));
});

test("bandFor respects every boundary", () => {
  assert.equal(bandFor(0).key, "low");
  assert.equal(bandFor(24.99).key, "low");
  assert.equal(bandFor(25).key, "moderate");
  assert.equal(bandFor(50).key, "high");
  assert.equal(bandFor(75).key, "critical");
  assert.equal(bandFor(100).key, "critical");
  assert.equal(bandFor(-40).key, "low");
});

test("GET /api/schema returns 33 fields, 8 selects and the model metrics", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/schema`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.fields.length, 33);
    assert.equal(body.fields.filter((f) => f.type === "select").length, 8);
    assert.equal(body.fields.filter((f) => f.type === "select").every((f) => f.options.length > 1), true);
    assert.ok(body.model.metrics.r2 > 0 && body.model.metrics.r2 < 1);
  });
});

test("POST /api/predict scores a valid student", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/predict`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ student: fixtures[0].input })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.riskScore, Number(Math.min(100, Math.max(0, fixtures[0].expectedRaw)).toFixed(2)));
    assert.ok(body.band.key);
    assert.ok(Array.isArray(body.topContributors));
    assert.ok(body.topContributors.length <= 8);
  });
});

test("POST /api/predict accepts a bare body without the student wrapper", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/predict`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ semester_gpa: 0.4, courses_failed: 7 })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.riskScore > 50, `expected a high score, got ${body.riskScore}`);
  });
});

test("POST /api/predict rejects unknown fields", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/predict`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ student: { does_not_exist: 1 } })
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, "UNKNOWN_FIELDS");
  });
});

test("POST /api/predict rejects out-of-range numbers and bad categories", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/predict`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ student: { age_at_entry: 99, gender: "UNKNOWN" } })
    });
    assert.equal(res.status, 422);
    const body = await res.json();
    assert.equal(body.error, "VALIDATION_FAILED");
    assert.equal(body.details.length, 2);
  });
});

test("POST /api/predict rejects a non-object body", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/predict`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify([1, 2, 3])
    });
    assert.equal(res.status, 400);
  });
});

test("GET /api/template.csv returns a header row plus one example row", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/template.csv`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/csv/);
    const text = await res.text();
    const lines = text.trim().split("\n");
    assert.equal(lines.length, 2);
    const headers = lines[0].split(",");
    assert.equal(headers.length, 33);
    assert.ok(headers.includes("semester_gpa"));
    // Semicolon-free, so Excel in any locale opens it as 33 columns.
    assert.equal(lines[1].split(",").length, 33);
  });
});

test("GET /api/template lists columns, categories and ranges", async () => {
  await withServer(async (base) => {
    const body = await (await fetch(`${base}/api/template`)).json();
    assert.equal(body.columns.length, 33);
    assert.equal(body.categorical.length, 8);
    assert.deepEqual(body.categories.gender, ["FEMALE", "MALE"]);
    assert.equal(body.ranges.age_at_entry.min, 16);
  });
});

test("POST /api/predict/batch scores good rows and reports bad ones", async () => {
  await withServer(async (base) => {
    const students = [
      fixtures[0].input,
      { semester_gpa: 0.4, courses_failed: 7 },
      { semester_gpa: 99 } // out of range
    ];
    const res = await fetch(`${base}/api/predict/batch`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ students })
    });
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.count, 3);
    assert.equal(body.succeeded, 2);
    assert.equal(body.failed, 1);

    const bad = body.results.find((row) => !row.ok);
    assert.equal(bad.index, 2);
    assert.match(bad.errors[0], /semester_gpa/);

    const good = body.results[0];
    assert.equal(
      good.riskScore,
      Number(Math.min(100, Math.max(0, fixtures[0].expectedRaw)).toFixed(2))
    );
    assert.ok(body.summary.averageRiskScore > 0);
    assert.equal(
      body.summary.bandCounts[good.band] >= 1,
      true,
      "band counts should include the scored row"
    );
  });
});

test("POST /api/predict/batch rejects an empty batch and a non-array body", async () => {
  await withServer(async (base) => {
    const empty = await fetch(`${base}/api/predict/batch`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ students: [] })
    });
    assert.equal(empty.status, 400);

    const notArray = await fetch(`${base}/api/predict/batch`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ students: { a: 1 } })
    });
    assert.equal(notArray.status, 400);
  });
});

test("batch of 12 uploaded rows matches single-prediction scores", async () => {
  await withServer(async (base) => {
    const students = fixtures.map((fixture) => fixture.input);
    const body = await (
      await fetch(`${base}/api/predict/batch`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ students })
      })
    ).json();

    for (const [index, fixture] of fixtures.entries()) {
      const single = scoreStudent(fixture.input, config);
      assert.equal(body.results[index].rawScore, Number(single.rawScore.toFixed(2)));
    }
  });
});
