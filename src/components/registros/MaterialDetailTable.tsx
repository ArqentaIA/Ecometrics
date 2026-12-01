import { useState, useMemo, useCallback } from "react";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import { supabase } from "@/integrations/supabase/client";
import { formatKPI, esPorPieza } from "@/lib/calculationEngine";
import { canExportRole } from "@/hooks/useUserRole";
import { generateFolio, generateDatasetId, certifyContent, HASH_VERSION, deriveSignature, buildCanonicalDataset } from "@/lib/reportCertification";
import { Button } from "@/components/ui/button";
import { materialToneClass } from "@/lib/materialTone";
import CertificationBlock from "@/components/CertificationBlock";
import type { AggregatedEntry } from "@/lib/materialEntries";
import type { CalculatedCapture, Totales } from "@/lib/captureCalc";

interface Props {
  materialEntries: AggregatedEntry[];
  confirmedCaptures: CalculatedCapture[];
  totals: Totales;
  dashYear: number;
  selectedMonths: number[] | null;
  clienteFilter: string | null;
  loaded: boolean;
  error: string | null;
}

export default function MaterialDetailTable({ materialEntries, confirmedCaptures, totals, dashYear, selectedMonths, clienteFilter, loaded, error }: Props) {
  const { user, userRole } = useEcoMetrics();
  const canExport = canExportRole(userRole);
  const confirmedEntries = useMemo(() => materialEntries.filter(e => e.isConfirmed && e.kg > 0), [materialEntries]);
  const [soloMovimiento, setSoloMovimiento] = useState(true);
  const [verDetalle, setVerDetalle] = useState(true);
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [exporting, setExporting] = useState(false);
  const [lastCert, setLastCert] = useState<{
    folio: string; firma: string; hash: string; datasetId: string;
    fechaEmision: string; totalRegistros: number;
  } | null>(null);

  // Flag: at least one confirmed material has valid agua factor
  const hasAnyAgua = useMemo(() =>
    materialEntries.some(e => e.kpis.uses_agua && e.kpis.factor_agua != null && e.kpis.impacto_valido),
    [materialEntries]
  );

  const sortedEntries = useMemo(() => {
    const entries = soloMovimiento ? materialEntries.filter(e => e.kg > 0) : [...materialEntries];
    if (!sortCol) return entries;
    return entries.sort((a, b) => {
      let va: number, vb: number;
      if (sortCol === "kg") { va = a.kg; vb = b.kg; }
      else if (sortCol === "arboles") { va = a.kpis.arboles; vb = b.kpis.arboles; }
      else if (sortCol === "co2") { va = a.kpis.co2; vb = b.kpis.co2; }
      else if (sortCol === "energia") { va = a.kpis.energia; vb = b.kpis.energia; }
      else if (sortCol === "agua") { va = a.kpis.agua; vb = b.kpis.agua; }
      else if (sortCol === "neto") { va = a.kpis.kg_netos; vb = b.kpis.kg_netos; }
      else if (sortCol === "valor") { va = a.kpis.economic_impact; vb = b.kpis.economic_impact; }
      else { va = 0; vb = 0; }
      return sortDir === "asc" ? va - vb : vb - va;
    });
  }, [materialEntries, sortCol, sortDir, soloMovimiento]);

  const toggleSort = (col: string) => {
    if (sortCol === col) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortCol(col); setSortDir("desc"); }
  };

  const exportCSV = useCallback(async () => {
    setExporting(true);
    try {
      const datasetToExport = confirmedEntries;

      if (datasetToExport.length === 0) {
        alert("No hay datos confirmados para exportar en el periodo seleccionado.");
        return;
      }

      // ── Certificación digital ──
      const now = new Date();
      const timestamp = now.toISOString();
      const folio = generateFolio(now);
      const datasetId = generateDatasetId(now);
      const canonicalDataset = buildCanonicalDataset(confirmedCaptures);
      const parametros = {
        year: dashYear,
        months: selectedMonths ?? "all",
        filtro_cliente: clienteFilter ?? "todos",
        estado: "confirmadas",
      };

      const { contenido, hash } = await certifyContent({
        folio, tipoReporte: "dashboard_export",
        parametros, datasetRows: canonicalDataset, totales: { ...totals }, timestamp,
      });
      const firma = deriveSignature(hash, folio);

      // Registrar en BD
      // Si la emisión no queda registrada, no se entrega el archivo como emitido
      if (!user) { alert("Sesión no válida: no se puede registrar la exportación."); return; }
      const { error: insertErr } = await (supabase.from("report_audit_log") as any).insert({
        folio, hash_sha256: hash, firma_digital: firma,
        dataset_id: datasetId, tipo_reporte: "dashboard_export",
        usuario_id: user.id, fecha_generacion: timestamp,
        parametros_json: parametros, total_registros: confirmedCaptures.length,
        contenido_canonico: contenido, hash_version: HASH_VERSION,
      });
      if (insertErr) {
        console.error("CERT_ERROR", insertErr);
        alert(`No se pudo registrar la exportación (${insertErr.message}). El archivo no se generó.`);
        return;
      }

      setLastCert({ folio, firma, hash, datasetId, fechaEmision: timestamp, totalRegistros: confirmedCaptures.length });

      // ── CSV ──
      const headers = [
        "Material", "Codigo", "Familia", "Unidad",
        "Cantidad", "Rendimiento_Pct", "KG_Netos",
        "Precio_Unitario", "Valor_Economico",
        "CO2e_kg", "Energia_kWh", "Agua_L", "Arboles",
        "Proveedor", "Fecha_Confirmacion", "Estado",
        "Folio_Certificacion",
      ];

      const csvEscape = (v: string | number | null | undefined) => {
        if (v === null || v === undefined) return "";
        const s = String(v);
        return s.includes(",") || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
      };

      const rows = datasetToExport.map(e => {
        const isBattery = esPorPieza(e.material);
        const impactoValido = e.kpis.impacto_valido;
        const envCell = (usesFlag: boolean, value: number): string => {
          if (isBattery || !impactoValido || !usesFlag) return "";
          return value.toFixed(4);
        };
        // Precio medio de las operaciones que sí tienen precio; sin precio la celda queda vacía (no $0)
        const conPrecio = e.cantidadConPrecio ?? e.kg;
        const costPerKg = conPrecio > 0 ? (e.kpis.economic_impact / conPrecio).toFixed(2) : "";
        return [
          csvEscape(e.material.name), e.material.code, csvEscape(e.material.family),
          isBattery ? "pza" : "kg",
          e.kg.toFixed(2),
          isBattery ? "" : (e.kpis.yield_applied * 100).toFixed(2),
          isBattery ? "" : e.kpis.kg_netos.toFixed(2),
          costPerKg, e.kpis.economic_impact.toFixed(2),
          envCell(e.kpis.uses_co2, e.kpis.co2),
          envCell(e.kpis.uses_energia, e.kpis.energia),
          envCell(e.kpis.uses_agua, e.kpis.agua),
          envCell(e.kpis.uses_arboles, e.kpis.arboles),
          csvEscape((e as any).proveedor ?? ""),
          (e as any).confirmed_at ? new Date((e as any).confirmed_at).toISOString().split("T")[0] : "",
          "CONFIRMADO", folio,
        ];
      });

      const csv = [headers, ...rows].map(r => r.join(",")).join("\n");
      const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ecometrics-${dashYear}-${folio}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  }, [confirmedEntries, confirmedCaptures, totals, dashYear, selectedMonths, clienteFilter, user]);

  return (<>
      {/* Material Detail Table */}
      <section className="mb-6">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-heading text-lg font-bold tracking-tight">📋 Detalle Completo por Material</h2>
          {canExport && (
            <Button variant="outline" size="sm" onClick={exportCSV} disabled={exporting || !loaded}>{exporting ? "⏳" : "📤"} Exportar CSV</Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 mb-3">
          <Button variant="outline" size="sm" aria-expanded={verDetalle} onClick={() => setVerDetalle(v => !v)}>{verDetalle ? "Ocultar tabla" : "Ver tabla completa"}</Button>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={soloMovimiento} onChange={e => setSoloMovimiento(e.target.checked)} />Solo con movimiento</label>
        </div>
        {!loaded && <p role="status" className="text-sm text-muted-foreground mb-3">Cargando detalle por material…</p>}
        {error && <p role="alert" className="text-sm text-destructive mb-3">{error}</p>}
        {verDetalle && loaded && <div className="win-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                {/* Group header row */}
                <tr className="bg-nav text-nav-foreground border-b border-nav-foreground/20">
                  <th colSpan={3} className="px-3 py-1.5 text-center text-[10px] font-bold uppercase tracking-widest border-r border-nav-foreground/20">Identificación</th>
                  <th colSpan={4} className="px-3 py-1.5 text-center text-[10px] font-bold uppercase tracking-widest border-r border-nav-foreground/20" >
                    💰 Bloque Económico
                  </th>
                   <th colSpan={hasAnyAgua ? 4 : 3} className="px-3 py-1.5 text-center text-[10px] font-bold uppercase tracking-widest border-r border-nav-foreground/20" >
                     🌿 Bloque Ambiental
                   </th>
                  <th colSpan={1} className="px-3 py-1.5 text-center text-[10px] font-bold uppercase tracking-widest">Estado</th>
                </tr>
                <tr className="bg-nav text-nav-foreground">
                  {[
                    { key: "", label: "#" },
                    { key: "", label: "Material" },
                    { key: "", label: "Código" },
                    // Económico
                    { key: "kg", label: "Cantidad (kg / pzas)" },
                    { key: "", label: "Yield %" },
                    { key: "", label: "KG Netos" },
                    { key: "", label: "💰 Valor $" },
                    // Ambiental
                    { key: "co2", label: "♻️ CO₂e kg" },
                    { key: "energia", label: "⚡ Energía kWh" },
                    ...(hasAnyAgua ? [{ key: "agua", label: "💧 Agua L" }] : []),
                    { key: "arboles", label: "🌳 Árboles" },
                    // Estado
                    { key: "", label: "Estado" },
                  ].map(col => (
                    <th
                      key={col.label}
                      className={`px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider ${col.key ? "cursor-pointer hover:bg-nav-foreground/10 select-none" : ""}`}
                      onClick={() => col.key && toggleSort(col.key)}
                    >
                      {col.label}
                      {sortCol === col.key && <span className="ml-1 text-[10px]">{sortDir === "asc" ? "▲" : "▼"}</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sortedEntries.map((e, i) => {
                  const impactoValido = e.kpis.impacto_valido;
                  const isBattery = esPorPieza(e.material);
                  const renderEnv = (usesFlag: boolean, value: number, fmtKey: "co2" | "energia" | "agua" | "arboles") => {
                    if (isBattery) return <span className="text-muted-foreground text-[10px]">—</span>;
                    if (!impactoValido) return <span className="text-amber-500 text-[10px] font-medium" title="Validación metodológica pendiente">PENDIENTE</span>;
                    if (!usesFlag) return <span className="text-muted-foreground text-[10px]">—</span>;
                    if (value === 0 && e.kg === 0) return <span className="text-muted-foreground">—</span>;
                    return formatKPI(fmtKey, value);
                  };
                  return (
                    <tr
                      key={e.material.code}
                      className={`material-tint ${materialToneClass(i)} transition-colors duration-100 ${e.isConfirmed ? "border-l-[3px] border-l-primary" : ""}`}
                    >
                      <td className="px-3 py-2 text-muted-foreground">{e.material.display_order}</td>
                      <td className="px-3 py-2 font-medium">{e.material.name}</td>
                      <td className="px-3 py-2 text-muted-foreground text-xs">{e.material.code}</td>
                      {/* Bloque Económico */}
                      <td className="px-3 py-2 font-semibold">
                        {formatKPI("kg_brutos", e.kg)}{isBattery && e.kg > 0 ? " pzas" : ""}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground font-medium">
                        {isBattery ? "N/A" : `${((e.isConfirmed ? e.kpis.yield_applied : e.material.default_yield) * 100).toFixed(0)}%`}
                      </td>
                      <td className="px-3 py-2 font-medium text-muted-foreground/80">
                        {isBattery ? "N/A" : e.kpis.kg_netos > 0 ? formatKPI("kg_netos", e.kpis.kg_netos) : "—"}
                      </td>
                      <td className="px-3 py-2 font-semibold" >
                        {e.kpis.economic_impact > 0 ? `$${formatKPI("economic_impact", e.kpis.economic_impact)}` : "—"}
                      </td>
                      {/* Bloque Ambiental */}
                      <td className="px-3 py-2">{renderEnv(e.kpis.uses_co2, e.kpis.co2, "co2")}</td>
                      <td className="px-3 py-2">{renderEnv(e.kpis.uses_energia, e.kpis.energia, "energia")}</td>
                      {hasAnyAgua && <td className="px-3 py-2">{renderEnv(e.kpis.uses_agua, e.kpis.agua, "agua")}</td>}
                      <td className="px-3 py-2">{renderEnv(e.kpis.uses_arboles, e.kpis.arboles, "arboles")}</td>
                      {/* Estado */}
                      <td className="px-3 py-2">
                        {e.isConfirmed
                          ? <span className="text-xs text-primary font-medium">✓ Confirmado</span>
                          : e.kg > 0
                            ? <span className="text-xs text-amber-500 font-medium">⏳ Pendiente</span>
                            : <span className="text-xs text-muted-foreground">—</span>}
                      </td>
                    </tr>
                  );
                })}
                <tr className="bg-secondary font-bold" >
                  <td className="px-3 py-2.5" colSpan={3}>TOTALES (Confirmados)</td>
                  {/* Económico */}
                  <td className="px-3 py-2.5">{formatKPI("kg_brutos", totals.kgBrutos)} kg{totals.piezas > 0 && <span className="block text-xs">{totals.piezas.toLocaleString("es-MX")} pzas aparte</span>}</td>
                  <td className="px-3 py-2.5">—</td>
                  <td className="px-3 py-2.5">{formatKPI("kg_netos", totals.kgNetos)}</td>
                  <td className="px-3 py-2.5">${formatKPI("economic_impact", totals.economicImpact)}</td>
                  {/* Ambiental */}
                  <td className="px-3 py-2.5">{formatKPI("co2", totals.co2)}</td>
                  <td className="px-3 py-2.5">{formatKPI("energia", totals.energia)}</td>
                  {hasAnyAgua && <td className="px-3 py-2.5">{formatKPI("agua", totals.agua)}</td>}
                  <td className="px-3 py-2.5">{formatKPI("arboles", totals.arboles)}</td>
                  <td className="px-3 py-2.5">—</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>}
      </section>

      {/* Certification Block */}
      {lastCert && (
        <section className="mb-6">
          <CertificationBlock {...lastCert} />
        </section>
      )}

  </>);
}
