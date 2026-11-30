import { useState, useMemo, useCallback } from "react";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import { supabase } from "@/integrations/supabase/client";
import ReportModal from "@/components/ReportModal";
import { useDashboardFilter } from "@/hooks/useDashboardFilter";
import Navigation from "@/components/Navigation";
import PageHeader from "@/components/PageHeader";
import ShareModal from "@/components/ShareModal";
import { formatKPI, esPorPieza } from "@/lib/calculationEngine";
import { kgToTon } from "@/lib/captureCalc";
import { canExportRole } from "@/hooks/useUserRole";
import { useClientes } from "@/hooks/useClientes";
import { SIN_CLIENTE_ID, SIN_CLIENTE_LABEL } from "@/lib/reportBreakdown";
import {
  generateFolio, generateDatasetId, certifyContent, HASH_VERSION,
  deriveSignature, buildCanonicalDataset,
} from "@/lib/reportCertification";
import CertificationBlock from "@/components/CertificationBlock";


const MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

const Dashboard = () => {
  const { currentMonth, currentYear } = useEcoMetrics();

  const {
    dashYear, setDashYear,
    selectedMonths, toggleMonth, clearSelection, isAllMonths,
    clienteFilter, setClienteFilter, clienteIds,
    confirmedTotals: totals, yearTotals,
    distinctMaterialsCount, totalConfirmedRecords,
    materialEntries, confirmedEntries, monthlyEconomic, allMonthsEconomic,
    monthlyCo2, allMonthsCo2,
    monthlyEnergia, allMonthsEnergia,
    monthlyArboles, allMonthsArboles,
    monthlyAgua, allMonthsAgua,
    monthlyKgNetos, allMonthsKgNetos,
    loading, lastUpdated, refreshData, catalogLoading,
    error: queryError, hasLoaded, lastOperationAt, confirmedCaptures,
  } = useDashboardFilter();

  const [refreshing, setRefreshing] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [exporting, setExporting] = useState(false);
  const [lastCert, setLastCert] = useState<{
    folio: string; firma: string; hash: string; datasetId: string;
    fechaEmision: string; totalRegistros: number;
  } | null>(null);

  const { user, userRole } = useEcoMetrics();
  const canExport = canExportRole(userRole);
  const [soloMovimiento, setSoloMovimiento] = useState(false);
  const { clientes } = useClientes(!!user);
  const nombreCliente = useCallback(
    (id: string) => (id === SIN_CLIENTE_ID ? SIN_CLIENTE_LABEL : clientes.find(c => c.id === id)?.nombre ?? "Cliente no visible"),
    [clientes]
  );
  const clienteOptions = useMemo(
    () => clienteIds.map(id => ({ id, nombre: nombreCliente(id) })).sort((a, b) => a.nombre.localeCompare(b.nombre)),
    [clienteIds, nombreCliente]
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    try { await refreshData(); } finally { setRefreshing(false); }
  };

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
        // Precio medio ponderado de las operaciones del material
        const costPerKg = e.kg > 0 ? e.kpis.economic_impact / e.kg : 0;
        return [
          csvEscape(e.material.name), e.material.code, csvEscape(e.material.family),
          isBattery ? "pza" : "kg",
          e.kg.toFixed(2),
          isBattery ? "" : (e.kpis.yield_applied * 100).toFixed(2),
          isBattery ? "" : e.kpis.kg_netos.toFixed(2),
          Number(costPerKg).toFixed(2), e.kpis.economic_impact.toFixed(2),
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

  // Period label for display
  const periodLabel = isAllMonths
    ? `Acumulado ${dashYear}`
    : selectedMonths!.map(m => MONTHS[m - 1]).join(", ") + ` ${dashYear}`;

  const fechaHora = (d: Date) =>
    d.toLocaleString("es-MX", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

  // Participación de cada material sobre la masa bruta del periodo (solo materiales pesados)
  const share = (kg: number) => (totals.kgBrutos > 0 ? kg / totals.kgBrutos : 0);

  // Avisos de calidad de datos: solo condiciones reales del periodo consultado
  const avisos: { tipo: "warn" | "info" | "danger"; texto: string }[] = [];
  if (queryError) {
    avisos.push({
      tipo: "danger",
      texto: `Error de consulta: ${queryError}. ${hasLoaded ? "Se muestran los últimos datos obtenidos." : "No hay cifras que mostrar."}`,
    });
  }
  if (hasLoaded) {
    if (totals.preciosPendientes > 0) {
      avisos.push({ tipo: "warn", texto: `${totals.preciosPendientes} operaciones con precio pendiente: no suman al valor económico.` });
    }
    if (totals.factoresPendientes > 0) {
      avisos.push({ tipo: "warn", texto: `${totals.factoresPendientes} operaciones con factor ambiental pendiente: no suman al impacto estimado.` });
    }
    const sinValidar = materialEntries.filter(e => e.kg > 0 && !esPorPieza(e.material) && !e.kpis.impacto_valido);
    if (sinValidar.length > 0) {
      avisos.push({ tipo: "warn", texto: `Validación metodológica pendiente en: ${sinValidar.map(e => e.material.name).join(", ")}.` });
    }
    if (totals.piezas > 0) {
      avisos.push({ tipo: "info", texto: `${totals.piezas.toLocaleString("es-MX")} piezas registradas aparte; no suman masa, merma ni rendimiento.` });
    }
  }

  const maxMes = Math.max(0, ...allMonthsKgNetos.map(m => m.value));
  const dato = (texto: string) => (hasLoaded ? texto : "—");

  if (catalogLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center" role="status">
        <span className="text-muted-foreground">Cargando catálogo…</span>
      </div>
    );
  }

  const columnas: { key: string; label: string; num?: boolean }[] = [
    { key: "", label: "Material" },
    { key: "kg", label: "Bruto", num: true },
    { key: "", label: "% de masa bruta" },
    { key: "", label: "Rendimiento", num: true },
    { key: "neto", label: "Neto estimado", num: true },
    { key: "valor", label: "Valor (MXN)", num: true },
    { key: "co2", label: "CO₂e (kg)", num: true },
    { key: "energia", label: "Energía (kWh)", num: true },
    ...(hasAnyAgua ? [{ key: "agua", label: "Agua (L)", num: true }] : []),
    { key: "arboles", label: "Árboles", num: true },
    { key: "", label: "Estado" },
  ];

  return (
    <div className="min-h-screen">
      <Navigation />

      <main className="irm-page">
        <PageHeader
          module="Dashboard"
          title="Balance de materiales"
          context={
            <span role="status">
              {!hasLoaded && !queryError
                ? "Cargando datos…"
                : <>Consulta: {fechaHora(lastUpdated)}{lastOperationAt ? ` · Última operación registrada: ${fechaHora(lastOperationAt)}` : ""}</>}
            </span>
          }
          actions={
            <>
              <button onClick={handleRefresh} disabled={refreshing || loading} className="irm-btn irm-btn-secondary">
                {refreshing || loading ? "Actualizando…" : "Actualizar datos"}
              </button>
              {canExport ? (
                <button onClick={() => setReportOpen(true)} className="irm-btn irm-btn-primary">Preparar reporte</button>
              ) : (
                <span className="text-xs text-muted-foreground max-w-[220px]">
                  Preparar reporte: disponible para Administrador y Dirección.
                </span>
              )}
            </>
          }
        />

        {/* Contexto: periodo, cliente y alcance */}
        <section aria-label="Periodo y alcance" className="irm-panel mb-4">
          <div className="grid gap-x-8 gap-y-4 p-4 lg:grid-cols-[auto_1fr_1fr]">
            <div>
              <span className="irm-label">Periodo · {periodLabel}</span>
              <div className="flex flex-wrap items-center gap-2">
                <div className="irm-seg" role="group" aria-label="Año">
                  <button type="button" onClick={() => setDashYear(dashYear - 1)} aria-label="Año anterior">−</button>
                  <span className="px-3 flex items-center text-sm font-semibold tabular-nums border-r border-rule">{dashYear}</span>
                  <button type="button" onClick={() => setDashYear(dashYear + 1)} aria-label="Año siguiente">+</button>
                </div>
                <div className="irm-seg" role="group" aria-label="Meses del periodo">
                  <button type="button" aria-pressed={isAllMonths} onClick={clearSelection}>Año completo</button>
                  {MONTHS.map((m, i) => {
                    const monthNum = i + 1;
                    const isActive = !isAllMonths && (selectedMonths?.includes(monthNum) ?? false);
                    return (
                      <button key={m} type="button" aria-pressed={isActive} onClick={() => toggleMonth(monthNum)}>{m}</button>
                    );
                  })}
                </div>
              </div>
              <p className="irm-note mt-1.5">
                {isAllMonths ? "Se muestra el año completo. Elija uno o varios meses para acotar." : "Puede sumar más meses o volver a «Año completo»."}
              </p>
            </div>
            <div>
              <label className="irm-label" htmlFor="dash-cliente">Cliente</label>
              <select
                id="dash-cliente"
                value={clienteFilter ?? ""}
                onChange={e => setClienteFilter(e.target.value || null)}
                className="irm-select w-full max-w-[320px]"
              >
                <option value="">Todos los clientes visibles</option>
                {clienteOptions.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                {clienteFilter && !clienteOptions.some(c => c.id === clienteFilter) && (
                  <option value={clienteFilter}>{nombreCliente(clienteFilter)}</option>
                )}
              </select>
              <p className="irm-note mt-1.5">
                {clienteFilter ? "Todas las cifras de esta pantalla corresponden a este cliente." : "Elija un cliente para ver solo sus cifras."}
              </p>
            </div>
            <div>
              <span className="irm-label">Alcance</span>
              <p className="text-sm font-medium">Capturas confirmadas</p>
              <p className="irm-note mt-0.5">
                {hasLoaded
                  ? totalConfirmedRecords === 0
                    ? "Sin registros confirmados en este periodo."
                    : `${totalConfirmedRecords.toLocaleString("es-MX")} operaciones · ${distinctMaterialsCount} materiales`
                  : "—"}
              </p>
            </div>
          </div>
        </section>

        {/* Banda de mediciones */}
        <section aria-label="Mediciones del periodo" className={`irm-band mb-4 ${totals.piezas > 0 ? "md:grid-cols-4" : "md:grid-cols-3"}`}>
          <div className="irm-measure">
            <p className="irm-measure-label">Masa recuperada</p>
            <p className="irm-measure-value">{dato(formatKPI("kg_brutos", totals.kgBrutos))}<span className="irm-unit">kg</span></p>
            {!isAllMonths && <p className="irm-note mt-1">Acumulado {dashYear}: {dato(formatKPI("kg_brutos", yearTotals.kgBrutos))} kg</p>}
          </div>
          <div className="irm-measure">
            <p className="irm-measure-label">Neto estimado</p>
            <p className="irm-measure-value">{dato(formatKPI("kg_netos", totals.kgNetos))}<span className="irm-unit">kg</span></p>
            <p className="irm-note mt-1">
              Bruto × rendimiento aplicado
              {!isAllMonths && ` · Acumulado ${dashYear}: ${dato(formatKPI("kg_netos", yearTotals.kgNetos))} kg`}
            </p>
          </div>
          <div className="irm-measure">
            <p className="irm-measure-label">Valor económico registrado</p>
            <p className="irm-measure-value">{dato(`$${formatKPI("economic_impact", totals.economicImpact)}`)}<span className="irm-unit">MXN</span></p>
            <p className="irm-note mt-1">
              Cantidad × precio registrado
              {!isAllMonths && ` · Acumulado ${dashYear}: ${dato(`$${formatKPI("economic_impact", yearTotals.economicImpact)}`)} MXN`}
            </p>
          </div>
          {totals.piezas > 0 && (
            <div className="irm-measure">
              <p className="irm-measure-label">Piezas</p>
              <p className="irm-measure-value">{totals.piezas.toLocaleString("es-MX")}<span className="irm-unit">pza</span></p>
              <p className="irm-note mt-1">Fuera de los totales de masa</p>
            </div>
          )}
        </section>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px] items-start">
          {/* Detalle por material */}
          <section aria-labelledby="detalle-material" className="irm-panel min-w-0">
            <div className="irm-panel-head">
              <div>
                <h2 id="detalle-material" className="irm-panel-title">Detalle por material</h2>
                <p className="irm-note">{periodLabel}{clienteFilter ? ` · ${nombreCliente(clienteFilter)}` : ""} · capturas confirmadas · valores ambientales estimados</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-sm min-h-[32px] cursor-pointer">
                  <input type="checkbox" checked={soloMovimiento} onChange={e => setSoloMovimiento(e.target.checked)} />
                  Solo con movimiento
                </label>
                {canExport && (
                  <button onClick={exportCSV} disabled={exporting} className="irm-btn irm-btn-secondary irm-btn-sm">
                    {exporting ? "Exportando…" : "Exportar CSV"}
                  </button>
                )}
              </div>
            </div>
            {sortedEntries.length === 0 ? (
              <p className="irm-empty">Sin materiales con movimiento en {periodLabel}{clienteFilter ? ` para ${nombreCliente(clienteFilter)}` : ""}.</p>
            ) : (
            <div className="irm-table-wrap">
              <table className="irm-table" style={{ minWidth: 980 }}>
                <thead>
                  <tr>
                    {columnas.map(col => (
                      <th key={col.label} className={col.num ? "num" : ""} aria-sort={col.key && sortCol === col.key ? (sortDir === "asc" ? "ascending" : "descending") : undefined}>
                        {col.key ? (
                          <button type="button" onClick={() => toggleSort(col.key)} className="uppercase font-semibold tracking-[0.04em] hover:text-foreground">
                            {col.label}{sortCol === col.key ? (sortDir === "asc" ? " ▲" : " ▼") : ""}
                          </button>
                        ) : col.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sortedEntries.map(e => {
                    const impactoValido = e.kpis.impacto_valido;
                    const porPieza = esPorPieza(e.material);
                    const vacio = e.kg === 0;
                    const na = <span className="text-muted-foreground" title="No aplica">N/A</span>;
                    const sinDato = <span className="text-muted-foreground">—</span>;
                    const renderEnv = (usesFlag: boolean, value: number, fmtKey: "co2" | "energia" | "agua" | "arboles") => {
                      if (vacio) return sinDato;
                      if (porPieza || !usesFlag) return na;
                      if (!impactoValido) return <span className="text-warning font-medium" title="Validación metodológica pendiente">Pendiente</span>;
                      return formatKPI(fmtKey, value);
                    };
                    const pct = porPieza ? 0 : share(e.kg);
                    return (
                      <tr key={e.material.code} className={vacio ? "text-muted-foreground" : ""}>
                        <td>
                          <span className={vacio ? "" : "font-medium text-foreground"}>{e.material.name}</span>
                          <span className="block text-xs text-muted-foreground">{e.material.code}</span>
                        </td>
                        <td className="num font-semibold">
                          {vacio ? sinDato : <>{formatKPI("kg_brutos", e.kg)} <span className="font-normal text-muted-foreground">{porPieza ? "pza" : "kg"}</span></>}
                        </td>
                        <td style={{ minWidth: 120 }}>
                          {vacio ? sinDato : porPieza ? na : (
                            <div className="flex items-center gap-2">
                              <div className="irm-bar flex-1" aria-hidden="true"><span style={{ width: `${Math.min(100, pct * 100)}%` }} /></div>
                              <span className="text-xs tabular-nums w-11 text-right">{(pct * 100).toFixed(1)}%</span>
                            </div>
                          )}
                        </td>
                        <td className="num">
                          {porPieza ? na : `${((e.isConfirmed ? e.kpis.yield_applied : e.material.default_yield) * 100).toFixed(0)}%`}
                        </td>
                        <td className="num">
                          {porPieza ? na : vacio ? sinDato : <>{formatKPI("kg_netos", e.kpis.kg_netos)} <span className="text-muted-foreground">kg</span></>}
                        </td>
                        <td className="num">
                          {vacio ? sinDato : e.kpis.economic_impact > 0 ? `$${formatKPI("economic_impact", e.kpis.economic_impact)}` : sinDato}
                        </td>
                        <td className="num">{renderEnv(e.kpis.uses_co2, e.kpis.co2, "co2")}</td>
                        <td className="num">{renderEnv(e.kpis.uses_energia, e.kpis.energia, "energia")}</td>
                        {hasAnyAgua && <td className="num">{renderEnv(e.kpis.uses_agua, e.kpis.agua, "agua")}</td>}
                        <td className="num">{renderEnv(e.kpis.uses_arboles, e.kpis.arboles, "arboles")}</td>
                        <td>
                          {e.isConfirmed
                            ? <span className="irm-tag irm-tag-ok">Confirmado</span>
                            : e.kg > 0
                              ? <span className="irm-tag irm-tag-warn">Pendiente</span>
                              : <span className="text-xs">Sin registro</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total confirmado</td>
                    <td className="num">{formatKPI("kg_brutos", totals.kgBrutos)} <span className="font-normal text-muted-foreground">kg</span></td>
                    <td className="text-xs font-normal text-muted-foreground">Base: masa bruta del periodo</td>
                    <td className="num">{totals.rendimiento !== null ? `${(totals.rendimiento * 100).toFixed(1)}%` : "—"}</td>
                    <td className="num">{formatKPI("kg_netos", totals.kgNetos)} <span className="font-normal text-muted-foreground">kg</span></td>
                    <td className="num">${formatKPI("economic_impact", totals.economicImpact)}</td>
                    <td className="num">{formatKPI("co2", totals.co2)}</td>
                    <td className="num">{formatKPI("energia", totals.energia)}</td>
                    {hasAnyAgua && <td className="num">{formatKPI("agua", totals.agua)}</td>}
                    <td className="num">{formatKPI("arboles", totals.arboles)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
            )}
          </section>

          {/* Columna secundaria */}
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-1 min-w-0">
            <section aria-labelledby="impacto-ambiental" className="irm-panel">
              <div className="irm-panel-head">
                <h2 id="impacto-ambiental" className="irm-panel-title">Impacto ambiental estimado</h2>
                <span className="irm-tag irm-tag-neutral">Estimación</span>
              </div>
              <dl className="irm-dl">
                <div>
                  <dt>CO₂e evitado</dt>
                  <dd>
                    {dato(formatKPI("co2", totals.co2))} <span className="font-normal text-muted-foreground">kg</span>
                    <span className="block text-xs font-normal text-muted-foreground">
                      = {dato(kgToTon(totals.co2).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }))} t CO₂e
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>Energía ahorrada</dt>
                  <dd>{dato(formatKPI("energia", totals.energia))} <span className="font-normal text-muted-foreground">kWh</span></dd>
                </div>
                {hasAnyAgua && (
                  <div>
                    <dt>Agua conservada</dt>
                    <dd>{dato(formatKPI("agua", totals.agua))} <span className="font-normal text-muted-foreground">L</span></dd>
                  </div>
                )}
                <div>
                  <dt>Árboles preservados</dt>
                  <dd>{dato(formatKPI("arboles", totals.arboles))} <span className="font-normal text-muted-foreground">árboles</span></dd>
                </div>
              </dl>
              <p className="irm-note px-4 py-3 border-t border-rule">
                Calculado sobre el neto estimado con los factores aplicados a cada operación (EPA WARM v16 / GHG Protocol).
              </p>
            </section>

            <section aria-labelledby="balance-masa" className="irm-panel">
              <div className="irm-panel-head">
                <h2 id="balance-masa" className="irm-panel-title">Balance de masa y rendimiento</h2>
              </div>
              {hasLoaded && totals.kgBrutos > 0 && (
                <div className="px-4 pt-4">
                  <div className="flex h-3 border border-border" role="img"
                    aria-label={`Neto ${((totals.kgNetos / totals.kgBrutos) * 100).toFixed(1)}% y merma ${((totals.merma / totals.kgBrutos) * 100).toFixed(1)}% de la masa bruta`}>
                    <span className="bg-primary" style={{ width: `${(totals.kgNetos / totals.kgBrutos) * 100}%` }} />
                    <span className="bg-muted flex-1" />
                  </div>
                  <div className="flex justify-between text-xs text-muted-foreground mt-1">
                    <span>Neto {((totals.kgNetos / totals.kgBrutos) * 100).toFixed(1)}%</span>
                    <span>Merma {((totals.merma / totals.kgBrutos) * 100).toFixed(1)}%</span>
                  </div>
                </div>
              )}
              <dl className="irm-dl">
                <div><dt>Masa bruta</dt><dd>{dato(formatKPI("kg_brutos", totals.kgBrutos))} <span className="font-normal text-muted-foreground">kg</span></dd></div>
                <div><dt>Neto estimado</dt><dd>{dato(formatKPI("kg_netos", totals.kgNetos))} <span className="font-normal text-muted-foreground">kg</span></dd></div>
                <div><dt>Merma estimada</dt><dd>{dato(formatKPI("kg_netos", totals.merma))} <span className="font-normal text-muted-foreground">kg</span></dd></div>
                <div><dt>Rendimiento agregado</dt><dd>{hasLoaded && totals.rendimiento !== null ? `${(totals.rendimiento * 100).toFixed(2)}%` : "—"}</dd></div>
              </dl>
              {maxMes > 0 && (
                <div className="px-4 py-3 border-t border-rule">
                  <p className="irm-label">Neto estimado por mes · {dashYear} (kg)</p>
                  <div className="flex items-end gap-1 h-20" role="img" aria-label={`Neto estimado mensual de ${dashYear}`}>
                    {allMonthsKgNetos.map(m => {
                      const activo = isAllMonths || (selectedMonths?.includes(m.month) ?? false);
                      return (
                        <div key={m.month} className="flex-1 h-full flex items-end" title={`${MONTHS[m.month - 1]}: ${formatKPI("kg_netos", m.value)} kg`}>
                          <span className={`block w-full ${activo ? "bg-primary" : "bg-input"}`} style={{ height: `${(m.value / maxMes) * 100}%`, minHeight: m.value > 0 ? 2 : 0 }} />
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex gap-1 mt-1">
                    {MONTHS.map(m => <span key={m} className="flex-1 text-center text-[10px] text-muted-foreground">{m[0]}</span>)}
                  </div>
                </div>
              )}
            </section>

            <section aria-labelledby="avisos-datos" className="irm-panel md:col-span-2 xl:col-span-1">
              <div className="irm-panel-head">
                <h2 id="avisos-datos" className="irm-panel-title">Avisos de calidad de datos</h2>
                {hasLoaded && <span className="text-xs text-muted-foreground tabular-nums">{avisos.length}</span>}
              </div>
              {avisos.length === 0 ? (
                <p className="irm-empty !py-6">{hasLoaded ? "Sin avisos para este periodo." : "Cargando…"}</p>
              ) : (
                <ul className="p-3 space-y-2">
                  {avisos.map((a, i) => (
                    <li key={i} className={`irm-alert irm-alert-${a.tipo}`} role={a.tipo === "danger" ? "alert" : undefined}>{a.texto}</li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>

        {lastCert && (
          <section className="mt-4">
            <CertificationBlock {...lastCert} />
          </section>
        )}

        <footer className="mt-8 pt-4 border-t border-border text-xs text-muted-foreground space-y-1.5 max-w-5xl">
          <p>
            Neto estimado = masa bruta × rendimiento aplicado. Merma estimada = masa bruta − neto. Las piezas se presentan aparte y no suman kg.
          </p>
          <p>
            Los factores de conversión utilizados se basan en metodologías y referencias técnicas reconocidas internacionalmente, como el GHG Protocol, la EPA Waste Reduction Model (WARM) v16 (diciembre 2023) y literatura especializada del sector de reciclaje, lo que permite estimar de forma consistente y verificable los impactos ambientales asociados a la recuperación de materiales.
          </p>
        </footer>
      </main>

      {reportOpen && canExport && (
        <ReportModal
          onClose={() => setReportOpen(false)}
          periodLabel={periodLabel}
          dashYear={dashYear}
          selectedMonths={selectedMonths}
          totals={totals}
          confirmedEntries={confirmedEntries}
          initialClienteId={clienteFilter}
        />
      )}
      {shareOpen && <ShareModal onClose={() => setShareOpen(false)} />}
    </div>
  );
};

export default Dashboard;
