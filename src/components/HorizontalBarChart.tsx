import { useMemo } from "react";

interface BarData {
  name: string;
  value: number;
}

interface HorizontalBarChartProps {
  title: string;
  data: BarData[];
  gradient: [string, string];
}

const HorizontalBarChart = ({ title, data, gradient }: HorizontalBarChartProps) => {
  const sorted = useMemo(() => [...data].sort((a, b) => b.value - a.value), [data]);
  const maxVal = useMemo(() => Math.max(...sorted.map(d => d.value), 1), [sorted]);

  const barH = 16;
  const gap = 3;
  const labelW = 85;
  const chartW = 300;
  const totalH = sorted.length * (barH + gap);

  return (
    <div style={{ border: "1px solid #D4D4CF", padding: 16 }}>
      <h3 className="text-[12px] font-semibold mb-3">{title}</h3>
      <svg width="100%" viewBox={`0 0 ${labelW + chartW + 60} ${totalH + 10}`} className="overflow-visible">
        {sorted.map((d, i) => {
          const y = i * (barH + gap);
          const w = d.value > 0 ? (d.value / maxVal) * chartW * 0.9 : 0;
          return (
            <g key={d.name}>
              <text x={labelW - 4} y={y + barH / 2 + 4} textAnchor="end" fontSize="9" fill="#566166">
                {d.name}
              </text>
              {d.value > 0 ? (
                <>
                  <rect
                    x={labelW}
                    y={y + 1}
                    width={w}
                    height={barH - 2}
                                        fill={gradient[0]}
                  />
                  <text x={labelW + w + 4} y={y + barH / 2 + 4} fontSize="9" fontWeight="600" fill="#171D1F">
                    {d.value.toLocaleString("es-MX", { maximumFractionDigits: 1 })}
                  </text>
                </>
              ) : (
                <>
                  <rect x={labelW} y={y + 1} width={25} height={barH - 2} fill="rgba(0,0,0,0.06)" />
                  <text x={labelW + 29} y={y + barH / 2 + 4} fontSize="9" fill="#566166">Sin factor</text>
                </>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export default HorizontalBarChart;
