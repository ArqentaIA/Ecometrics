import { useState } from "react";

const MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const compact = new Intl.NumberFormat("es-MX", { notation: "compact", maximumFractionDigits: 1 });

interface MonthlyTrendProps {
  data: { month: number; value: number }[];
  selected: number[] | null;
  label: string;
  unit: string;
  colorVar?: string;
  mini?: boolean;
}

/** A single measured series, in its own units; never indexed or mixed with another KPI. */
export default function MonthlyTrend({ data, selected, label, unit, colorVar = "--primary", mini = false }: MonthlyTrendProps) {
  const [hovered, setHovered] = useState<number | null>(null);
  const width = 720;
  const height = mini ? 64 : 250;
  const left = mini ? 2 : 64;
  const top = mini ? 4 : 16;
  const bottom = mini ? 60 : 218;
  const right = width - (mini ? 2 : 20);
  const max = Math.max(0, ...data.map(d => d.value));
  const ceiling = max > 0 ? max * 1.12 : 1;
  const points = data.map((d, i) => ({
    ...d,
    x: left + (i / Math.max(1, data.length - 1)) * (right - left),
    y: bottom - (d.value / ceiling) * (bottom - top),
  }));
  const line = points.map(p => `${p.x},${p.y}`).join(" ");
  const active = points.find(p => p.month === hovered);
  const summary = data.map(d => `${MONTHS[d.month - 1]}: ${d.value.toLocaleString("es-MX", { maximumFractionDigits: 2 })} ${unit}`).join("; ");

  return (
    <div className={mini ? "irm-sparkline" : "irm-trend"} style={{ ["--series" as string]: `var(${colorVar})` }}>
      {!mini && (
        <div className="irm-trend-readout" aria-live="polite">
          <span className="irm-series-key">{active ? MONTHS[active.month - 1] : "Enero – diciembre"}</span>
          <span className="tabular-nums">{active ? `${active.value.toLocaleString("es-MX", { maximumFractionDigits: 2 })} ${unit}` : unit}</span>
        </div>
      )}
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio={mini ? "none" : "xMidYMid meet"} role={mini ? "img" : "group"} aria-label={`${label}. ${summary}`}>
        {!mini && [0, 0.25, 0.5, 0.75, 1].map(t => {
          const y = bottom - t * (bottom - top);
          return <g key={t}>
            <line x1={left} y1={y} x2={right} y2={y} className="irm-chart-grid" />
            <text x={left - 12} y={y + 4} textAnchor="end" className="irm-chart-label">{compact.format(ceiling * t)}</text>
          </g>;
        })}
        {points.length > 0 && <polygon points={`${left},${bottom} ${line} ${points[points.length - 1]?.x ?? right},${bottom}`} className="irm-trend-fill" />}
        <polyline points={line} className="irm-trend-line" vectorEffect="non-scaling-stroke" />
        {!mini && points.map(p => (
          <g key={p.month}>
            <line x1={p.x} y1={top} x2={p.x} y2={bottom} className={hovered === p.month ? "irm-chart-cursor" : "irm-chart-grid irm-chart-vertical"} />
            <circle cx={p.x} cy={p.y} r={hovered === p.month ? 6 : 4} className={`irm-trend-point ${selected === null || selected.includes(p.month) ? "" : "opacity-30"}`} />
            <circle cx={p.x} cy={p.y} r={18} className="irm-chart-hit" tabIndex={0} role="img"
              aria-label={`${MONTHS[p.month - 1]}: ${p.value.toLocaleString("es-MX", { maximumFractionDigits: 2 })} ${unit}`}
              onMouseEnter={() => setHovered(p.month)} onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(p.month)} onBlur={() => setHovered(null)}>
              <title>{MONTHS[p.month - 1]}: {p.value.toLocaleString("es-MX", { maximumFractionDigits: 2 })} {unit}</title>
            </circle>
            <text x={p.x} y={height - 8} textAnchor="middle" className={`irm-chart-label ${selected !== null && !selected.includes(p.month) ? "opacity-40" : ""}`}>{MONTHS[p.month - 1]}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}