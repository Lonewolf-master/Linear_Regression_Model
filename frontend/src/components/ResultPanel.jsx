const BAND_CLASS = {
  low: "badge-low",
  moderate: "badge-moderate",
  high: "badge-high",
  critical: "badge-critical"
};

/** Shows the band, the raw-vs-clipped note and the biggest score drivers. */
export default function ResultPanel({ result, onExplainToggle, showExplain }) {
  const { riskScore, rawScore, clipped, band, topContributors, imputedFields, model } = result;
  const maxPoints = Math.max(...topContributors.map((item) => Math.abs(item.points)), 1);

  return (
    <section className="result" aria-live="polite">
      <header className="result-head">
        <div>
          <p className="eyebrow">Predicted dropout risk</p>
          <h2>
            <span className={`badge ${BAND_CLASS[band.key] ?? ""}`}>{band.label}</span>
          </h2>
          <p className="band-hint">{band.hint}</p>
        </div>
        <button type="button" className="ghost-btn" onClick={onExplainToggle}>
          {showExplain ? "Hide" : "Show"} drivers
        </button>
      </header>

      <dl className="result-stats">
        <div>
          <dt>Risk score</dt>
          <dd>{riskScore.toFixed(2)}</dd>
        </div>
        <div>
          <dt>Raw linear output</dt>
          <dd>{rawScore.toFixed(2)}</dd>
        </div>
        <div>
          <dt>Band range</dt>
          <dd>
            {band.min}–{band.max}
          </dd>
        </div>
      </dl>

      {clipped && (
        <p className="note note-warn">
          The raw model output ({rawScore.toFixed(2)}) falls outside the 0–100 scale, so the score
          is clamped. Clamping only affects display; the underlying linear model is unchanged.
        </p>
      )}

      {imputedFields.length > 0 && (
        <p className="note">
          {imputedFields.length} field{imputedFields.length === 1 ? "" : "s"} left blank were filled
          with training statistics: {imputedFields.slice(0, 6).join(", ")}
          {imputedFields.length > 6 ? ` +${imputedFields.length - 6} more` : ""}.
        </p>
      )}

      {showExplain && (
        <div className="drivers">
          <h3>Largest contributions to this score</h3>
          <p className="field-help">
            Each bar is that feature&apos;s encoded value multiplied by its model coefficient —
            positive pushes risk up, negative pulls it down. Relative to the model&apos;s reference
            categories, not a causal effect.
          </p>
          <ul>
            {topContributors.map((item) => {
              const positive = item.points >= 0;
              return (
                <li key={item.feature}>
                  <span className="driver-name">{item.label}</span>
                  <span className="driver-track">
                    <span
                      className={`driver-bar ${positive ? "up" : "down"}`}
                      style={{ width: `${(Math.abs(item.points) / maxPoints) * 100}%` }}
                    />
                  </span>
                  <span className={`driver-value ${positive ? "up" : "down"}`}>
                    {positive ? "+" : ""}
                    {item.points.toFixed(2)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <footer className="result-foot">
        {model.name} v{model.version} · {model.algorithm} · test R² {model.metrics.r2.toFixed(3)} ·
        MAE {model.metrics.mae.toFixed(1)} points
      </footer>
    </section>
  );
}
