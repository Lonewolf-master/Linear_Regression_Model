import { useCallback, useMemo, useRef, useState } from "react";

import { predictBatch, getTemplate } from "../api.js";
import {
  parseTableFile,
  autoMapColumns,
  buildStudents,
  findLabelColumn
} from "../lib/parseTable.js";
import { downloadBlob, toCsv } from "../lib/download.js";

const MAX_ROWS = 2000;

/** Column-mapping editor + batch scoring flow for CSV / Excel uploads. */
export default function UploadPanel({ fields, onUseRow, onBatchResult, templateCache }) {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [table, setTable] = useState(null);
  const [mapping, setMapping] = useState({});
  const [labelColumn, setLabelColumn] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [batch, setBatch] = useState(null);
  const [showMapping, setShowMapping] = useState(false);

  const fieldByName = useMemo(() => new Map(fields.map((field) => [field.name, field])), [fields]);

  const reset = () => {
    setFile(null);
    setTable(null);
    setMapping({});
    setLabelColumn(null);
    setBatch(null);
    setError(null);
    setNotice(null);
    setShowMapping(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  const handleFile = useCallback(
    async (selected) => {
      if (!selected) return;
      reset();
      setFile(selected);
      setBusy(true);
      try {
        const parsed = await parseTableFile(selected);
        if (parsed.rows.length > MAX_ROWS) {
          setNotice(
            `File has ${parsed.rows.length} rows; only the first ${MAX_ROWS} will be scanned (API limit).`
          );
        }
        const detected = autoMapColumns(parsed.columns, fields);
        setTable({ ...parsed, rows: parsed.rows.slice(0, MAX_ROWS) });
        setMapping(detected.mapping);
        setLabelColumn(findLabelColumn(parsed.columns));
        if (detected.unmatched.length === fields.length) {
          setError(
            "None of the columns matched a model field. Check the headers, or download the template below."
          );
        }
      } catch (err) {
        setError(err.message);
        setTable(null);
      } finally {
        setBusy(false);
      }
    },
    [fields]
  );

  const mappedCount = Object.values(mapping).filter(Boolean).length;
  const requiredMissing = fields.filter((field) => !mapping[field.name]).length;

  const updateMapping = (field, column) => {
    setMapping((current) => ({ ...current, [field]: column }));
  };

  const scoreBatch = async () => {
    setError(null);
    setBusy(true);
    try {
      const students = buildStudents(table.rows, mapping);
      const response = await predictBatch(students);
      const labels = table.rows.map((row, index) => {
        const raw = labelColumn ? row[labelColumn] : "";
        return String(raw ?? "").trim() || `Row ${index + 1}`;
      });
      setBatch({ ...response, labels });
      onBatchResult?.({ ...response, labels, fileName: file?.name });
    } catch (err) {
      setError(err.message);
      setBatch(null);
    } finally {
      setBusy(false);
    }
  };

  const exportResults = () => {
    if (!batch) return;
    const headers = [labelColumn ?? "row_label", "risk_score", "band", "raw_score", "clipped", "status", "errors"];
    const rows = table.rows.map((_row, index) => {
      const result = batch.results.find((item) => item.index === index);
      return {
        [labelColumn ?? "row_label"]: batch.labels[index],
        risk_score: result?.ok ? result.riskScore : "",
        band: result?.ok ? result.bandLabel : "",
        raw_score: result?.ok ? result.rawScore : "",
        clipped: result?.ok ? String(result.clipped) : "",
        status: result?.ok ? "scored" : "failed",
        errors: result?.ok ? "" : (result?.errors ?? []).join("; ")
      };
    });
    downloadBlob("legah-risk-scores.csv", toCsv(headers, rows));
  };

  const loadRowIntoForm = (index) => {
    const student = buildStudents([table.rows[index]], mapping)[0];
    onUseRow(student);
  };

  const downloadTemplate = async () => {
    try {
      if (templateCache.current) {
        downloadBlob("legah-dropout-template.csv", templateCache.current);
        return;
      }
      const response = await fetch("/api/template.csv");
      if (!response.ok) throw new Error("Template download failed.");
      const text = await response.text();
      templateCache.current = text;
      downloadBlob("legah-dropout-template.csv", text);
    } catch (err) {
      setError(err.message);
    }
  };

  const copyFieldList = async () => {
    try {
      await navigator.clipboard.writeText(fields.map((field) => field.name).join(","));
      setNotice("Column list copied to the clipboard.");
    } catch {
      setError("Clipboard access was blocked by the browser.");
    }
  };

  return (
    <section className="card upload">
      <header className="upload-head">
        <div>
          <h3>Bulk upload</h3>
          <p>
            Drop a CSV or Excel file with one student per row. Columns are matched to the model
            automatically; unmapped cells are imputed by the model.
          </p>
        </div>
        <div className="upload-tools">
          <button type="button" className="link" onClick={downloadTemplate}>
            Download template CSV
          </button>
          <button type="button" className="link" onClick={copyFieldList}>
            Copy column list
          </button>
        </div>
      </header>

      <div
        className={`dropzone ${dragging ? "dragging" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          handleFile(event.dataTransfer.files?.[0]);
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") inputRef.current?.click();
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.tsv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
          hidden
          onChange={(event) => handleFile(event.target.files?.[0])}
        />
        <span className="drop-icon" aria-hidden="true">
          ↑
        </span>
        <span className="drop-title">
          {busy && !table ? "Reading file…" : "Drop a .csv, .xlsx or .xls file here"}
        </span>
        <span className="tiny">or click to browse · up to 20 MB · 2,000 rows per run</span>
        {file && table && (
          <span className="file-pill">
            {file.name} · {table.rows.length} rows · {table.columns.length} columns
          </span>
        )}
      </div>

      {error && (
        <div className="alert" role="alert">
          <strong>{error}</strong>
        </div>
      )}
      {notice && <p className="note">{notice}</p>}

      {table && (
        <>
          <div className="mapping-summary">
            <span className={requiredMissing === 0 ? "ok-text" : "warn-text"}>
              {mappedCount} of {fields.length} model fields mapped
              {requiredMissing > 0 ? ` — ${requiredMissing} will be imputed` : ""}
            </span>
            <button type="button" className="ghost-btn" onClick={() => setShowMapping((value) => !value)}>
              {showMapping ? "Hide mapping" : "Adjust mapping"}
            </button>
          </div>

          <div className="preview-wrap">
            <table className="preview">
              <thead>
                <tr>
                  <th>#</th>
                  {table.columns.slice(0, 8).map((column) => (
                    <th key={column}>{column}</th>
                  ))}
                  {table.columns.length > 8 && <th>+{table.columns.length - 8} more</th>}
                </tr>
              </thead>
              <tbody>
                {table.rows.slice(0, 5).map((row, index) => (
                  <tr key={index}>
                    <td>{index + 1}</td>
                    {table.columns.slice(0, 8).map((column) => (
                      <td key={column}>{String(row[column] ?? "").slice(0, 18)}</td>
                    ))}
                    {table.columns.length > 8 && <td>…</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {showMapping && (
            <div className="mapping-grid">
              {fields.map((field) => (
                <label key={field.name} className="mapping-item">
                  <span className={mapping[field.name] ? "" : "unmapped"}>{field.label}</span>
                  <select
                    value={mapping[field.name] ?? ""}
                    onChange={(event) => updateMapping(field.name, event.target.value)}
                  >
                    <option value="">— impute —</option>
                    {table.columns.map((column) => (
                      <option key={column} value={column}>
                        {column}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}

          <div className="upload-actions">
            <button type="button" className="primary" onClick={scoreBatch} disabled={busy || mappedCount === 0}>
              {busy ? "Scoring…" : `Score ${table.rows.length} student${table.rows.length === 1 ? "" : "s"}`}
            </button>
            <button type="button" className="secondary" onClick={reset}>
              Clear
            </button>
          </div>
        </>
      )}

      {batch && (
        <div className="batch-result">
          <div className="batch-stats">
            <div>
              <span className="tiny">Rows scored</span>
              <strong>{batch.succeeded}</strong>
            </div>
            <div>
              <span className="tiny">Failed</span>
              <strong className={batch.failed ? "warn-text" : ""}>{batch.failed}</strong>
            </div>
            <div>
              <span className="tiny">Average score</span>
              <strong>{batch.summary.averageRiskScore ?? "—"}</strong>
            </div>
            <div>
              <span className="tiny">Range</span>
              <strong>
                {batch.summary.minRiskScore ?? "—"}–{batch.summary.maxRiskScore ?? "—"}
              </strong>
            </div>
          </div>

          <ul className="band-chips">
            {Object.entries(batch.summary.bandCounts).map(([band, count]) => (
              <li key={band} className={`chip chip-${band}`}>
                {count} {band}
              </li>
            ))}
          </ul>

          <div className="preview-wrap">
            <table className="preview results">
              <thead>
                <tr>
                  <th>{labelColumn ?? "Row"}</th>
                  <th>Score</th>
                  <th>Band</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {batch.results.slice(0, 50).map((row) => (
                  <tr key={row.index} className={row.ok ? "" : "row-failed"}>
                    <td>{batch.labels[row.index]}</td>
                    <td>{row.ok ? row.riskScore.toFixed(2) : "—"}</td>
                    <td>
                      {row.ok ? (
                        <span className={`badge sm badge-${row.band}`}>{row.bandLabel}</span>
                      ) : (
                        <span className="tiny">{row.errors[0]}</span>
                      )}
                    </td>
                    <td>
                      {row.ok && (
                        <button
                          type="button"
                          className="link"
                          onClick={() => loadRowIntoForm(row.index)}
                        >
                          open
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {batch.results.length > 50 && (
            <p className="tiny">Showing the first 50 rows. Export for the full list.</p>
          )}

          <div className="upload-actions">
            <button type="button" className="secondary" onClick={exportResults}>
              Download results CSV
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
