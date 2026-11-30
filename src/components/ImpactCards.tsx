import { type CalculatedKPIs, formatKPI } from "@/lib/calculationEngine";

interface ImpactCardsProps {
  kpis: CalculatedKPIs;
  kgNetos: number;
}

const CARD_CONFIG = [
  { key: "co2" as const, usesKey: "uses_co2" as const, factorKey: "factor_co2" as const, label: "CO₂e evitado", unit: "kg CO₂e", fmtKey: "co2" as const },
  { key: "energia" as const, usesKey: "uses_energia" as const, factorKey: "factor_energia" as const, label: "Energía ahorrada", unit: "kWh", fmtKey: "energia" as const },
  { key: "agua" as const, usesKey: "uses_agua" as const, factorKey: "factor_agua" as const, label: "Agua conservada", unit: "L", fmtKey: "agua" as const },
  { key: "arboles" as const, usesKey: "uses_arboles" as const, factorKey: "factor_arboles" as const, label: "Árboles preservados", unit: "árboles equiv.", fmtKey: "arboles" as const },
] as const;

/** Impacto ambiental estimado de una fila, sobre su neto estimado. */
const ImpactCards = ({ kpis, kgNetos }: ImpactCardsProps) => {
  if (!kpis.impacto_valido) {
    return (
      <div className="irm-alert irm-alert-warn">
        Impacto ambiental no disponible: validación metodológica pendiente. El material participa en volumen e importe.
      </div>
    );
  }

  // Solo indicadores habilitados y con factor válido
  const visibles = CARD_CONFIG.filter(c => kpis[c.usesKey] && kpis[c.factorKey] != null && !(kpis[c.key] === 0 && kgNetos === 0));
  if (visibles.length === 0) return null;

  return (
    <div>
      <div className="flex flex-wrap border border-border bg-card">
        {visibles.map(c => (
          <div key={c.key} className="flex-1 min-w-[150px] px-3 py-2 border-r border-rule last:border-r-0">
            <p className="text-xs font-semibold text-muted-foreground">{c.label}</p>
            <p className="text-base font-semibold tabular-nums">
              {formatKPI(c.fmtKey, kpis[c.key])} <span className="text-xs font-normal text-muted-foreground">{c.unit}</span>
            </p>
          </div>
        ))}
      </div>
      <p className="irm-note mt-1">
        Estimación sobre el neto estimado{kpis.factor_version ? ` · factores versión ${kpis.factor_version}` : ""}.
      </p>
    </div>
  );
};

export default ImpactCards;
