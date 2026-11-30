const MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const compact = new Intl.NumberFormat("es-MX", { notation: "compact", maximumFractionDigits: 1 });

interface MonthColumnsProps {
  data: { month: number; value: number }[];
  /** Meses del periodo consultado; null = año completo */
  selected: number[] | null;
  /** Texto para lectores de pantalla y para el detalle de cada columna */
  label: string;
  unit: string;
  /** Prefijo de la cifra, p. ej. "$" */
  prefix?: string;
  /** Sobre fondo oscuro */
  dark?: boolean;
  /** Variable CSS de color de la serie, p. ej. "--kpi-value" */
  colorVar?: string;
  height?: number;
  /** Sin cifras ni nombres de mes: miniatura dentro de un indicador */
  mini?: boolean;
}

/** Columnas mensuales. Los meses fuera del periodo consultado se muestran atenuados. */
const MonthColumns = ({ data, selected, label, unit, prefix = "", dark, colorVar = "--primary", height = 150, mini }: MonthColumnsProps) => {
  const max = Math.max(0, ...data.map(d => d.value));
  const activo = (m: number) => selected === null || selected.includes(m);
  const resumen = data.filter(d => d.value > 0).map(d => `${MONTHS[d.month - 1]} ${prefix}${compact.format(d.value)} ${unit}`).join(", ");

  return (
    <div role="img" aria-label={`${label}: ${resumen || "sin datos"}`}>
      <div className={`flex items-end ${mini ? "gap-[3px]" : "gap-1.5 sm:gap-2"}`} style={{ height }}>
        {data.map(d => {
          const h = max > 0 ? (d.value / max) * 100 : 0;
          const on = activo(d.month);
          return (
            <div key={d.month} className="flex-1 h-full flex flex-col justify-end items-center min-w-0"
              title={`${MONTHS[d.month - 1]}: ${prefix}${d.value.toLocaleString("es-MX", { maximumFractionDigits: 2 })} ${unit}`}>
              {!mini && d.value > 0 && (
                <span className={`text-[11px] leading-none mb-1 tabular-nums whitespace-nowrap ${on ? "font-semibold" : "opacity-60"}`}>
                  {prefix}{compact.format(d.value)}
                </span>
              )}
              <span
                className="block w-full"
                style={{
                  height: `${h}%`,
                  minHeight: d.value > 0 ? 3 : 1,
                  background: d.value > 0
                    ? `hsl(var(${colorVar}) / ${on ? 1 : 0.3})`
                    : dark ? "hsl(var(--nav-foreground) / 0.18)" : "hsl(var(--border))",
                }}
              />
            </div>
          );
        })}
      </div>
      {!mini && (
        <div className="flex gap-1.5 sm:gap-2 mt-2">
          {data.map(d => (
            <span key={d.month} className={`flex-1 text-center text-[11px] ${activo(d.month) ? "font-semibold" : "opacity-60"}`}>
              {MONTHS[d.month - 1]}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

export default MonthColumns;
