# Linear_Regression_Model

Model to determine why students drop out of school — with a full web application
on top of the exported model.

A student's details are entered in a React form, posted to an Express API, scored
by the trained Linear Regression model, and returned as a **dropout risk score
from 0 to 100**.

```
frontend/  React 18 + Vite        form, gauge, score drivers
backend/   Node + Express         /api/schema, /api/predict, /api/health
artifacts/ legah_dropout_model.json   exported model (intercept + 63 coefficients)
legah_prediction_model.ipynb      training notebook
legah_prepared_dataset.csv        12,000 students / 40,681 semester records
```

## Quick start

```bash
npm run install:all   # install backend + frontend dependencies
npm run dev           # API on :4000, web on :5173
```

Open http://localhost:5173, fill in the form and press **Predict risk score**.

Run the two halves separately if you prefer:

```bash
npm run dev:api       # http://0.0.0.0:4000
npm run dev:web       # http://0.0.0.0:5173  (proxies /api to :4000)
```

In production, build the static UI and serve it anywhere; point `VITE_API_URL`
at the API origin if it is not served from the same host.

```bash
npm run build         # -> frontend/dist
npm start             # API only
```

## How the scoring works

The notebook exports `artifacts/legah_dropout_model.json`, which contains the
intercept, the 63 encoded coefficients, the imputation values and the
OneHotEncoder category mappings. That file fully describes the fitted pipeline,
so the backend reproduces predictions **without** loading the `.joblib` pickle
(which is pinned to scikit-learn 1.7.2 and crashes on newer versions).

```js
score = intercept + Σ (coefficient_i × encoded_value_i)
```

Encoding order is exactly what `ColumnTransformer` produced at fit time:
the 25 numeric features first, then each categorical feature's categories minus
the dropped reference level (`OneHotEncoder(drop="first")`).

Agreement with scikit-learn was measured over training rows: **max difference
2.8e-14**. Eight such rows are frozen in `backend/test/fixtures.json` and the
test suite asserts the JavaScript scorer still matches them.

The raw linear output can fall outside 0–100 (about 13% of rows in the training
data do). The API returns both:

- `rawScore` — the unmodified linear output (may be negative or > 100)
- `riskScore` — clamped to 0–100 and used for the gauge, band and history

## API

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/health` | model name, version, metrics |
| GET | `/api/schema` | groups, 33 field definitions, dropdown options, risk bands |
| POST | `/api/predict` | score one student |
| GET | `/api/bands/:score` | look up the band for a score |

```bash
curl -X POST http://localhost:4000/api/predict \
  -H 'content-type: application/json' \
  -d '{"student": {"semester_gpa": 0.4, "courses_failed": 7, "portal_logins": 1}}'
```

```json
{
  "riskScore": 96.4,
  "rawScore": 96.4,
  "clipped": false,
  "band": { "key": "critical", "label": "Critical risk", "min": 75, "max": 100 },
  "imputedFields": ["age_at_entry", "entry_score_0_100", "..."],
  "topContributors": [{ "feature": "semester_gpa", "label": "Semester GPA", "points": 41.2 }]
}
```

`student` accepts any subset of the 33 inputs — blank fields are imputed with
training medians (numeric) or the most frequent category (categorical) and
reported in `imputedFields`. Unknown fields return `400`; out-of-range numbers
or unknown categories return `422` with `details`.

## Risk bands

| Band | Score | Suggested action |
|---|---|---|
| Low | 0–24.99 | Standard monitoring |
| Moderate | 25–49.99 | Check-in call |
| High | 50–74.99 | Assign an academic adviser |
| Critical | 75–100 | Immediate follow-up |

Bands live in `backend/src/model.js` (`RISK_BANDS`) and are served to the UI, so
they are edited in one place.

## Model notes

- Trained on the 12,000 first-semester records only (one row per student).
- Test R² **0.649**, MAE **13.7 points**, RMSE **18.7 points** on a 0–100 scale.
- 33 inputs → 63 encoded features; numeric median imputation + one-hot encoding.
- Predictions are only as good as ±13.7 points on average — treat the score as
  decision support, not a verdict on a student.

## Tests

```bash
npm test        # node --test, 11 tests
```

Covers: scorer parity with the saved sklearn predictions, encoded-vector length,
clamping behaviour, imputation reporting, band boundaries, and the API's
200/400/422 paths.

## Re-exporting the model

If you retrain in `legah_prediction_model.ipynb`, the export cell writes
`artifacts/legah_dropout_model.json`. Restart the API to pick up the new
coefficients — no code change needed. If you change the *feature list*, update
`backend/src/fields.js` (labels, ranges, groups) and the server will refuse to
start if it has drifted from `input_features`.
