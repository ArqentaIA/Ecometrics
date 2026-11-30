import type { ReactNode } from "react";
import MonthlyTrend from "@/components/dashboard/MonthlyTrend";

interface KpiCardProps {
  label: string;
  value: string;
  unit: string;
  /** Equivalencia o aclaración breve bajo la cifra */
  detail?: string;
  icon: ReactNode;
  /** Variable CSS de color del indicador, p. ej. "--kpi-co2" */
  colorVar: string;
  series: { month: number; value: number }[];
  selected: number[] | null;
  prefix?: string;
}

/** Indicador clave: icono, cifra grande, unidad y su comportamiento mensual. */
const KpiCard = ({ label, value, unit, detail, icon, colorVar, series, selected, prefix }: KpiCardProps) => (
  <article className="irm-kpi" style={{ ["--k" as string]: `var(${colorVar})` }}>
    <div className="flex items-center gap-3">
      <span className="irm-kpi-icon" aria-hidden="true">{icon}</span>
      <h3 className="text-sm font-semibold leading-tight">{label}</h3>
    </div>
    <p className="irm-kpi-value mt-3">
      {prefix}{value}
    </p>
    <p className="text-xs text-muted-foreground mt-1">{unit}</p>
    <div className="mt-3">
      <MonthlyTrend data={series} selected={selected} label={`${label} por mes`} unit={unit} colorVar={colorVar} mini />
      {detail && <p className="text-xs text-muted-foreground mt-2">{detail}</p>}
    </div>
  </article>
);

export default KpiCard;
