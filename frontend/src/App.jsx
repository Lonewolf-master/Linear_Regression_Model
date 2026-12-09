import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getSchema, predict } from "./api.js";
import { defaultsFromSchema, toPayload } from "./format.js";
import Field from "./components/Field.jsx";
import Gauge from "./components/Gauge.jsx";
import ResultPanel from "./components/ResultPanel.jsx";
import UploadPanel from "./components/UploadPanel.jsx";

const HISTORY_KEY = "legah.risk.history";

function readHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]");
  } catch {
    return [];
  }
}

export default function App() {
  const [schema, setSchema] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [values, setValues] = useState({});
  const [activeGroup, setActiveGroup] = useState("all");
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const [showExplain, setShowExplain] = useState(true);
  const [history, setHistory] = useState(readHistory);
  const [mode, setMode] = useState("single");
  const [batchRun, setBatchRun] = useState(null);
  const templateCache = useRef(null);

  // Load the form definition from the API (options come from the fitted encoder).
  useEffect(() => {
    let cancelled = false;
    getSchema()
      .then((data) => {
        if (cancelled) return;
        setSchema(data);
        setValues(defaultsFromSchema(data.fields));
      })
      .catch((err) => !cancelled && setLoadError(err.message));
    return () => {
      cancelled = true;
    };
  }, []);

  const fields = schema?.fields ?? [];
  const groups = useMemo(() => {
    const list = (schema?.groups ?? []).filter((group) =>
      fields.some((field) => field.group === group.id)
    );
    return [{ id: "all", title: "All fields" }, ...list];
  }, [schema, fields]);

  const visibleGroups =
    activeGroup === "all" ? groups.filter((group) => group.id !== "all") : groups.filter((g) => g.id === activeGroup);

  const setValue = useCallback((name, value) => {
    setValues((current) => ({ ...current, [name]: value }));
  }, []);

  const resetField = useCallback(
    (name) => {
      const field = fields.find((item) => item.name === name);
      if (!field) return;
      setValue(name, field.default ?? field.fallback ?? 0);
    },
    [fields, setValue]
  );

  const resetAll = useCallback(() => {
    if (schema) setValues(defaultsFromSchema(schema.fields));
    setResult(null);
    setError(null);
    setErrors([]);
  }, [schema]);

  /** Loads an uploaded row into the single-student form and switches view. */
  const useRowInForm = useCallback(
    (student) => {
      setValues((current) => {
        const next = { ...current };
        for (const [key, value] of Object.entries(student)) {
          next[key] = value === "" ? next[key] : value;
        }
        return next;
      });
      setMode("single");
      setResult(null);
      setError(null);
      setErrors([]);
    },
    []
  );

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setErrors([]);
    try {
      const response = await predict(toPayload(values));
      setResult(response);
      setHistory((current) => {
        const next = [
          {
            id: `${Date.now()}`,
            at: new Date().toISOString(),
            riskScore: response.riskScore,
            band: response.band.label,
            bandKey: response.band.key
          },
          ...current
        ].slice(0, 8);
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
        return next;
      });
      window.setTimeout(() => {
        document.getElementById("result-anchor")?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
    } catch (err) {
      setError(err.message);
      setErrors(err.details ?? []);
      setResult(null);
    } finally {
      setBusy(false);
    }
  };

  if (loadError) {
    return (
      <div className="app">
        <div className="fatal">
          <h1>Prediction API unavailable</h1>
          <p>{loadError}</p>
          <pre>cd backend &amp;&amp; npm start</pre>
        </div>
      </div>
    );
  }

  if (!schema) {
    return (
      <div className="app loading">
        <div className="spinner" aria-label="Loading model" />
        <p>Loading model schema…</p>
      </div>
    );
  }

  const metrics = schema.model.metrics;

  return (
    <div className="app">
      <header className="hero">
        <div>
          <p className="eyebrow">LEGah · Higher Institute of Technology</p>
          <h1>Student dropout risk estimator</h1>
          <p className="sub">
            Enter a student&apos;s admission details and first-semester records. The model returns a
            dropout risk score from 0 to 100 at the{" "}
            <strong>{schema.model.predictionPoint.toLowerCase()}</strong>.
          </p>
        </div>
        <aside className="model-card">
          <p className="eyebrow">Model</p>
          <h2>{schema.model.algorithm}</h2>
          <dl>
            <div>
              <dt>Test R²</dt>
              <dd>{metrics.r2.toFixed(3)}</dd>
            </div>
            <div>
              <dt>MAE</dt>
              <dd>{metrics.mae.toFixed(1)} pts</dd>
            </div>
            <div>
              <dt>RMSE</dt>
              <dd>{metrics.rmse.toFixed(1)} pts</dd>
            </div>
            <div>
              <dt>Inputs</dt>
              <dd>{fields.length}</dd>
            </div>
          </dl>
          <p className="tiny">
            Trained on 12,000 first-semester student records. Average error ≈{" "}
            {metrics.mae.toFixed(0)} points.
          </p>
        </aside>
      </header>

      <div className="mode-switch" role="tablist" aria-label="Input mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "single"}
          className={mode === "single" ? "tab active" : "tab"}
          onClick={() => setMode("single")}
        >
          Single student
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "bulk"}
          className={mode === "bulk" ? "tab active" : "tab"}
          onClick={() => setMode("bulk")}
        >
          Bulk upload (CSV / Excel)
        </button>
      </div>

      {mode === "bulk" && (
        <div className="bulk-layout">
          <UploadPanel
            fields={fields}
            onUseRow={useRowInForm}
            onBatchResult={setBatchRun}
            templateCache={templateCache}
          />
          {batchRun && (
            <div className="card bulk-summary">
              <h3>Latest upload</h3>
              <p className="tiny">
                {batchRun.fileName} · {batchRun.succeeded} of {batchRun.count} rows scored
              </p>
              <dl className="model-card-dl">
                <div>
                  <dt>Cohort average</dt>
                  <dd>{batchRun.summary.averageRiskScore ?? "—"}</dd>
                </div>
                <div>
                  <dt>Highest</dt>
                  <dd>{batchRun.summary.maxRiskScore ?? "—"}</dd>
                </div>
              </dl>
              <p className="tiny">
                {batchRun.summary.bandCounts.critical ?? 0} critical ·{" "}
                {batchRun.summary.bandCounts.high ?? 0} high-risk students in this file.
              </p>
            </div>
          )}
        </div>
      )}

      {mode === "single" && (
      <form onSubmit={submit} className="layout">
        <div className="form-column">
          <nav className="tabs" aria-label="Field groups">
            {groups.map((group) => (
              <button
                key={group.id}
                type="button"
                className={activeGroup === group.id ? "tab active" : "tab"}
                onClick={() => setActiveGroup(group.id)}
              >
                {group.title}
              </button>
            ))}
          </nav>

          {visibleGroups.map((group) => (
            <section key={group.id} className="card group">
              <header>
                <h3>{group.title}</h3>
                {group.description && <p>{group.description}</p>}
              </header>
              <div className="grid">
                {fields
                  .filter((field) => field.group === group.id)
                  .map((field) => (
                    <Field
                      key={field.name}
                      field={field}
                      value={values[field.name]}
                      onChange={setValue}
                      onReset={resetField}
                    />
                  ))}
              </div>
            </section>
          ))}
        </div>

        <aside className="side-column">
          <div className="card sticky">
            <div className="actions">
              <button type="submit" className="primary" disabled={busy}>
                {busy ? "Scoring…" : "Predict risk score"}
              </button>
              <button type="button" className="secondary" onClick={resetAll} disabled={busy}>
                Reset all
              </button>
            </div>

            {error && (
              <div className="alert" role="alert">
                <strong>{error}</strong>
                {errors.length > 0 && (
                  <ul>
                    {errors.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div id="result-anchor">
              {result ? (
                <>
                  <Gauge score={result.riskScore} band={result.band} />
                  <ResultPanel
                    result={result}
                    showExplain={showExplain}
                    onExplainToggle={() => setShowExplain((value) => !value)}
                  />
                </>
              ) : (
                <div className="placeholder">
                  <p>Fill in what you know and press predict.</p>
                  <p className="tiny">
                    Blank numeric fields are imputed with training medians; blank dropdowns with the
                    most frequent value. Fields are pre-filled with typical values to get you started.
                  </p>
                </div>
              )}
            </div>
          </div>

          {history.length > 0 && (
            <div className="card history">
              <header>
                <h3>Recent scores</h3>
                <button type="button" className="link" onClick={() => { setHistory([]); localStorage.removeItem(HISTORY_KEY); }}>
                  clear
                </button>
              </header>
              <ul>
                {history.map((entry) => (
                  <li key={entry.id}>
                    <span className={`dot dot-${entry.bandKey}`} />
                    <span className="hist-score">{entry.riskScore.toFixed(1)}</span>
                    <span className="hist-band">{entry.band}</span>
                    <time dateTime={entry.at}>
                      {new Date(entry.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </time>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="disclaimer tiny">
            Decision support only. The score is a linear estimate with roughly ±
            {metrics.mae.toFixed(0)}-point average error and is not a verdict on any student.
          </p>
        </aside>
      </form>
      )}
    </div>
  );
}
