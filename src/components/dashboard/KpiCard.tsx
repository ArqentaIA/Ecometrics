import type { ReactNode } from "react";
import MonthColumns from "@/components/dashboard/MonthColumns";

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
    <p className="irm-kpi-value mt-4">
      {prefix}{value}<span className="irm-unit">{unit}</span>
    </p>
    <p className="text-[13px] text-muted-foreground mt-1 min-h-[20px]">{detail}</p>
    <div className="mt-4 pt-3 border-t border-rule">
      <MonthColumns data={series} selected={selected} label={`${label} por mes`} unit={unit} prefix={prefix} colorVar={colorVar} height={36} mini />
      <p className="text-[11px] text-muted-foreground mt-1.5">Por mes, enero a diciembre</p>
    </div>
  </article>
);

export default KpiCard;
