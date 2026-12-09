const BAND_COLORS = {
  low: "#0f9d63",
  moderate: "#c98a00",
  high: "#e2641b",
  critical: "#c92a2a"
};

/** Animated semi-circular gauge for the 0–100 risk score. */
export default function Gauge({ score, band }) {
  const size = 260;
  const stroke = 20;
  const radius = (size - stroke) / 2;
  const centerX = size / 2;
  const centerY = size / 2;
  const circumference = Math.PI * radius; // half circle
  const clamped = Math.max(0, Math.min(100, Number(score) || 0));
  const filled = (clamped / 100) * circumference;
  const color = BAND_COLORS[band?.key] ?? "#4c6ef5";

  return (
    <div className="gauge" style={{ width: size }}>
      <svg width={size} height={centerY + 46} role="img" aria-label={`Risk score ${clamped} out of 100`}>
        <path
          d={`M ${stroke / 2} ${centerY} A ${radius} ${radius} 0 0 1 ${size - stroke / 2} ${centerY}`}
          fill="none"
          stroke="#e6e9f0"
          strokeWidth={stroke}
          strokeLinecap="round"
        />
        <path
          d={`M ${stroke / 2} ${centerY} A ${radius} ${radius} 0 0 1 ${size - stroke / 2} ${centerY}`}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${filled} ${circumference}`}
          style={{ transition: "stroke-dasharray 700ms cubic-bezier(.22,1,.36,1), stroke 300ms" }}
        />
        <text x={centerX} y={centerY - 34} textAnchor="middle" className="gauge-value" fill={color}>
          {clamped.toFixed(1)}
        </text>
        <text x={centerX} y={centerY - 10} textAnchor="middle" className="gauge-unit">
          out of 100
        </text>
        <text x={stroke / 2} y={centerY + 36} textAnchor="middle" className="gauge-scale">
          0
        </text>
        <text x={size - stroke / 2} y={centerY + 36} textAnchor="middle" className="gauge-scale">
          100
        </text>
      </svg>
    </div>
  );
}
