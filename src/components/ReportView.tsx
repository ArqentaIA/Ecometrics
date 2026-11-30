import { forwardRef } from "react";
import logoImrGris from "@/assets/logo-imr-gris.png";
import logoAC from "@/assets/logo-ac-recicladores.png";
import CertificationBlock from "@/components/CertificationBlock";
import HorizontalBarChart from "@/components/HorizontalBarChart";
import { formatKPI, esPorPieza } from "@/lib/calculationEngine";
import { materialToneClass } from "@/lib/materialTone";
import type { MaterialEntry } from "@/context/EcoMetricsContext";
import type { KPITotals } from "@/context/EcoMetricsContext";

export interface BreakdownRowView {
  unidad?: "kg" | "pza";
  materialName: string;
  materialCode: string;
  month: number;
  kgBrutos: number;
  kgNetos: number | null;
  co2: number | null;
  energia: number | null;
  agua: number | null;
  arboles: number | null;
  economic: number;
}

export interface BreakdownGroupView {
  clienteNombre: string;
  rows: BreakdownRowView[];
  totals: {
    kgBrutos: number;
    piezas: number;
    kgNetos: number;
    co2: number;
    energia: number;
    agua: number;
    arboles: number;
    economic: number;
  };
}

const MONTH_NAMES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

interface ReportViewProps {
  clientType: string;
  periodLabel: string;
  dashYear: number;
  totals: KPITotals;
  confirmedEntries: MaterialEntry[];
  breakdown?: BreakdownGroupView[] | null;
  filtersLabel?: string | null;
  recipient?: {
    empresa: string;
    direccion: string;
    rfc: string;
    atencion: string;
  } | null;
  cert: {
    folio: string;
    firma: string;
    hash: string;
    datasetId: string;
    fechaEmision: string;
    totalRegistros: number;
  } | null;
}


const KPIBlock = ({ label, value, unit, color }: { label: string; value: string; unit: string; color: string }) => (
  <div className="flex flex-col items-center p-3 rounded-lg" style={{ background: `${color}12`, border: `1px solid ${color}30` }}>
    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
    <span className="text-lg font-bold mt-0.5" style={{ color }}>{value}</span>
    <span className="text-[9px] text-muted-foreground">{unit}</span>
  </div>
);

const ReportView = forwardRef<HTMLDivElement, ReportViewProps>(
  ({ clientType, periodLabel, dashYear, totals, confirmedEntries, recipient, cert, breakdown, filtersLabel }, ref) => {
    const now = cert ? new Date(cert.fechaEmision) : new Date();

    // Flag: at least one confirmed material has valid agua factor
    const hasAnyAgua = confirmedEntries.some(e =>
      e.kpis.uses_agua && e.kpis.factor_agua != null && e.kpis.impacto_valido
    );

    const renderEnv = (e: MaterialEntry, usesFlag: boolean, value: number) => {
      const isBattery = esPorPieza(e.material);
      const impactoValido = e.kpis.impacto_valido;
      if (isBattery) return "—";
      if (!impactoValido) return "PENDIENTE";
      if (!usesFlag) return "—";
      if (value === 0 && e.kg === 0) return "—";
      return value.toLocaleString("es-MX", { maximumFractionDigits: 2 });
    };

    return (
      <div
        ref={ref}
        className="bg-white text-foreground"
        style={{ width: 900, fontFamily: "'Inter', 'Segoe UI', sans-serif", fontSize: 12 }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-8 py-5" style={{ background: "linear-gradient(135deg, #e8f5e9, #f1f8e9)", borderBottom: "2px solid #4CAF50" }}>
          <div className="flex items-center gap-4">
            <img src={logoImrGris} alt="IRM Circular Intelligence" className="h-14 w-auto" />
            <img src={logoAC} alt="Asociación de Recicladores del Estado de Querétaro A.C." className="h-16 w-auto" />
            <div>
              <h1 className="text-[16px] font-bold tracking-tight uppercase text-gray-800">IRM Circular Intelligence</h1>
              <p className="text-[11px] text-gray-500 mt-0.5">{periodLabel}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-[10px] text-gray-500">{cert ? "Fecha de emisión" : "Fecha de vista previa"}</p>
            <p className="text-[12px] font-semibold text-gray-700">{now.toLocaleDateString("es-MX", { day: "2-digit", month: "long", year: "numeric" })}</p>
            <p className="text-[10px] text-gray-400 mt-0.5">Tipo: {clientType}</p>
            {cert
              ? <p className="text-[10px] font-mono text-gray-400 mt-0.5">Folio: {cert.folio}</p>
              : <p className="text-[10px] font-bold text-amber-600 mt-0.5">VISTA PREVIA — NO EMITIDO</p>}
          </div>
        </div>

        {/* Destinatario (solo Corporativo / ESG) */}
        {recipient && (
          <div className="px-8 pt-5">
            <div className="rounded-lg px-5 py-4" style={{ background: "#F7FAF7", borderLeft: "3px solid #4CAF50", border: "1px solid #E3EDE3" }}>
              <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-gray-500 mb-1.5">DESTINATARIO</p>
              <p className="text-[13px] font-bold text-gray-800 uppercase leading-tight">{recipient.empresa}</p>
              <p className="text-[10px] text-gray-600 mt-0.5 whitespace-pre-line leading-snug">{recipient.direccion}</p>
              <div className="flex flex-wrap gap-x-8 gap-y-1 mt-2">
                <p className="text-[10px] text-gray-700"><span className="font-semibold">RFC:</span> <span className="font-mono">{recipient.rfc}</span></p>
                <p className="text-[10px] text-gray-700"><span className="font-semibold">Atención:</span> {recipient.atencion}</p>
              </div>
            </div>
          </div>
        )}

        {/* KPI Summary */}

        <div className="px-8 py-5">
          <h2 className="text-[13px] font-bold uppercase tracking-wider text-gray-700 mb-3">Indicadores Clave de Impacto</h2>
          <div className="grid grid-cols-6 gap-3">
            <KPIBlock label="Material Recuperado" value={formatKPI("kg_netos", totals.kgNetos)} unit="kg netos estimados" color="#4CAF50" />
            <KPIBlock label="CO₂ Evitado" value={formatKPI("co2", totals.co2)} unit="kg CO₂e" color="#EF4444" />
            <KPIBlock label="Energía Ahorrada" value={formatKPI("energia", totals.energia)} unit="kWh" color="#F59E0B" />
            {hasAnyAgua && <KPIBlock label="Agua Conservada" value={formatKPI("agua", totals.agua)} unit="litros" color="#3B82F6" />}
            <KPIBlock label="Árboles Equivalentes" value={formatKPI("arboles", totals.arboles)} unit="árboles" color="#16A34A" />
            <KPIBlock label="Valor Económico Registrado" value={`$${formatKPI("economic_impact", totals.economicImpact)}`} unit="MXN" color="#9333EA" />
          </div>
        </div>

        <p className="px-8 -mt-2 pb-3 text-[9px] text-gray-500 leading-snug">
          Periodo: {periodLabel}{filtersLabel ? ` · ${filtersLabel}` : ""} · Solo capturas confirmadas · Valores estimados: peso neto = peso bruto × rendimiento aplicado; indicadores ambientales = kg netos × factor aplicado a cada operación (EPA WARM v16 / GHG Protocol).
          {(totals.piezas ?? 0) > 0 ? ` · Además ${(totals.piezas ?? 0).toLocaleString("es-MX")} piezas, que no suman kg.` : ""}
          {" "}“—” = no aplica · “PENDIENTE” = factor por validar.
        </p>

        {/* Charts */}
        <div className="px-8 pb-4 grid grid-cols-2 gap-4">
          <HorizontalBarChart
            title="Top Materiales por CO₂ Evitado (kg)"
            data={confirmedEntries.filter(e => e.kpis.co2 > 0).sort((a, b) => b.kpis.co2 - a.kpis.co2).slice(0, 8).map(e => ({ name: e.material.name.substring(0, 18), value: e.kpis.co2 }))}
            gradient={["#EF4444", "#F87171"]}
          />
          <HorizontalBarChart
            title="Top Materiales por Volumen (kg)"
            data={confirmedEntries.filter(e => !esPorPieza(e.material)).sort((a, b) => b.kg - a.kg).slice(0, 8).map(e => ({ name: e.material.name.substring(0, 18), value: e.kg }))}
            gradient={["#4CAF50", "#81C784"]}
          />
        </div>

        {/* Data Table */}
        <div className="px-8 pb-4">
          <h2 className="text-[13px] font-bold uppercase tracking-wider text-gray-700 mb-2">Detalle por Material</h2>
          <table className="w-full text-[10px] border-collapse">
            <thead>
              <tr style={{ background: "#2E7D32", color: "white" }}>
                <th className="px-2 py-1.5 text-left font-semibold">#</th>
                <th className="px-2 py-1.5 text-left font-semibold">Material</th>
                <th className="px-2 py-1.5 text-left font-semibold">Código</th>
                <th className="px-2 py-1.5 text-right font-semibold">Cantidad</th>
                <th className="px-2 py-1.5 text-right font-semibold">Rendimiento</th>
                <th className="px-2 py-1.5 text-right font-semibold">KG Netos</th>
                <th className="px-2 py-1.5 text-right font-semibold">CO₂e (kg)</th>
                <th className="px-2 py-1.5 text-right font-semibold">Energía (kWh)</th>
                {hasAnyAgua && <th className="px-2 py-1.5 text-right font-semibold">Agua (L)</th>}
                <th className="px-2 py-1.5 text-right font-semibold">Árboles</th>
              </tr>
            </thead>
            <tbody>
              {confirmedEntries.map((e, i) => {
                const isBattery = esPorPieza(e.material);
                return (
                  <tr key={e.material.code} className={`material-tint ${materialToneClass(e.material.code)}`}>
                    <td className="px-2 py-1 text-gray-400">{i + 1}</td>
                    <td className="px-2 py-1 font-medium">{e.material.name}</td>
                    <td className="px-2 py-1 text-gray-500">{e.material.code}</td>
                    <td className="px-2 py-1 text-right font-semibold">{e.kg.toLocaleString("es-MX", { maximumFractionDigits: 1 })}{isBattery ? " pzas" : " kg"}</td>
                    <td className="px-2 py-1 text-right text-gray-500">{isBattery ? "N/A" : `${(e.kpis.yield_applied * 100).toFixed(0)}%`}</td>
                    <td className="px-2 py-1 text-right">{isBattery ? "N/A" : e.kpis.kg_netos.toLocaleString("es-MX", { maximumFractionDigits: 1 })}</td>
                    <td className="px-2 py-1 text-right">{renderEnv(e, e.kpis.uses_co2, e.kpis.co2)}</td>
                    <td className="px-2 py-1 text-right">{renderEnv(e, e.kpis.uses_energia, e.kpis.energia)}</td>
                    {hasAnyAgua && <td className="px-2 py-1 text-right">{renderEnv(e, e.kpis.uses_agua, e.kpis.agua)}</td>}
                    <td className="px-2 py-1 text-right">{renderEnv(e, e.kpis.uses_arboles, e.kpis.arboles)}</td>
                  </tr>
                );
              })}
              <tr style={{ background: "#E8F5E9" }} className="font-bold">
                <td className="px-2 py-1.5" colSpan={3}>TOTALES (kg; piezas aparte)</td>
                <td className="px-2 py-1.5 text-right">{totals.kgBrutos.toLocaleString("es-MX", { maximumFractionDigits: 1 })} kg</td>
                <td className="px-2 py-1.5 text-right">—</td>
                <td className="px-2 py-1.5 text-right">{totals.kgNetos.toLocaleString("es-MX", { maximumFractionDigits: 1 })}</td>
                <td className="px-2 py-1.5 text-right">{totals.co2.toLocaleString("es-MX", { maximumFractionDigits: 1 })}</td>
                <td className="px-2 py-1.5 text-right">{totals.energia.toLocaleString("es-MX", { maximumFractionDigits: 1 })}</td>
                {hasAnyAgua && <td className="px-2 py-1.5 text-right">{totals.agua.toLocaleString("es-MX", { maximumFractionDigits: 1 })}</td>}
                <td className="px-2 py-1.5 text-right">{totals.arboles.toLocaleString("es-MX", { maximumFractionDigits: 1 })}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Desglose por Cliente / Material / Mes */}
        {breakdown && breakdown.length > 0 && (
          <div className="px-8 pb-4">
            <h2 className="text-[13px] font-bold uppercase tracking-wider text-gray-700 mb-1">Desglose por Cliente, Material y Mes</h2>
            {filtersLabel && <p className="text-[9px] text-gray-500 mb-2">Filtros: {filtersLabel}</p>}
            {breakdown.map(g => (
              <div key={g.clienteNombre} className="mb-4" style={{ breakInside: "avoid" }}>
                <p className="text-[11px] font-bold text-gray-800 uppercase px-2 py-1 rounded-t" style={{ background: "#E8F5E9" }}>
                  {g.clienteNombre}
                </p>
                <table className="w-full text-[10px] border-collapse">
                  <thead>
                    <tr style={{ background: "#F1F8E9", color: "#2E7D32" }}>
                      <th className="px-2 py-1 text-left font-semibold">Material</th>
                      <th className="px-2 py-1 text-left font-semibold">Mes</th>
                      <th className="px-2 py-1 text-right font-semibold">Cantidad</th>
                      <th className="px-2 py-1 text-right font-semibold">KG Netos</th>
                      <th className="px-2 py-1 text-right font-semibold">CO₂e</th>
                      <th className="px-2 py-1 text-right font-semibold">Energía</th>
                      <th className="px-2 py-1 text-right font-semibold">Agua</th>
                      <th className="px-2 py-1 text-right font-semibold">Árboles</th>
                      <th className="px-2 py-1 text-right font-semibold">MXN</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.rows.map((r, i) => {
                      const num = (v: number | null) =>
                        v == null ? "—" : v.toLocaleString("es-MX", { maximumFractionDigits: 2 });
                      return (
                        <tr key={`${r.materialCode}-${r.month}-${i}`} className={`material-tint ${materialToneClass(r.materialCode)}`}>
                          <td className="px-2 py-1 font-medium">{r.materialName}</td>
                          <td className="px-2 py-1 text-gray-500">{MONTH_NAMES[r.month - 1] ?? r.month}</td>
                          <td className="px-2 py-1 text-right font-semibold">{r.kgBrutos.toLocaleString("es-MX", { maximumFractionDigits: 2 })} {r.unidad === "pza" ? "pzas" : "kg"}</td>
                          <td className="px-2 py-1 text-right">{num(r.kgNetos)}</td>
                          <td className="px-2 py-1 text-right">{num(r.co2)}</td>
                          <td className="px-2 py-1 text-right">{num(r.energia)}</td>
                          <td className="px-2 py-1 text-right">{num(r.agua)}</td>
                          <td className="px-2 py-1 text-right">{num(r.arboles)}</td>
                          <td className="px-2 py-1 text-right">${r.economic.toLocaleString("es-MX", { maximumFractionDigits: 2 })}</td>
                        </tr>
                      );
                    })}
                    <tr className="font-bold" style={{ background: "#EEF7EE" }}>
                      <td className="px-2 py-1" colSpan={2}>Subtotal</td>
                      <td className="px-2 py-1 text-right">{g.totals.kgBrutos.toLocaleString("es-MX", { maximumFractionDigits: 2 })} kg{g.totals.piezas > 0 ? ` + ${g.totals.piezas.toLocaleString("es-MX")} pzas` : ""}</td>
                      <td className="px-2 py-1 text-right">{g.totals.kgNetos.toLocaleString("es-MX", { maximumFractionDigits: 2 })}</td>
                      <td className="px-2 py-1 text-right">{g.totals.co2.toLocaleString("es-MX", { maximumFractionDigits: 2 })}</td>
                      <td className="px-2 py-1 text-right">{g.totals.energia.toLocaleString("es-MX", { maximumFractionDigits: 2 })}</td>
                      <td className="px-2 py-1 text-right">{g.totals.agua.toLocaleString("es-MX", { maximumFractionDigits: 2 })}</td>
                      <td className="px-2 py-1 text-right">{g.totals.arboles.toLocaleString("es-MX", { maximumFractionDigits: 2 })}</td>
                      <td className="px-2 py-1 text-right">${g.totals.economic.toLocaleString("es-MX", { maximumFractionDigits: 2 })}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        )}

        {/* Certification Block */}
        {cert && (
          <div className="px-8 pb-4">
            <CertificationBlock {...cert} />
          </div>
        )}
      </div>
    );
  }
);

ReportView.displayName = "ReportView";
export default ReportView;
