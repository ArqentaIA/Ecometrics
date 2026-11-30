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
import KpiCard from "@/components/dashboard/KpiCard";
import MonthColumns from "@/components/dashboard/MonthColumns";
import MaterialRanking from "@/components/dashboard/MaterialRanking";
import MonthlyTrend from "@/components/dashboard/MonthlyTrend";
import { Button } from "@/components/ui/button";
import { Link } from "react-router-dom";
import { Banknote, Cloud, Droplets, TreePine, Zap, RefreshCw, Plus, FileText, Activity, Recycle } from "lucide-react";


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
  const [soloMovimiento, setSoloMovimiento] = useState(true);
  const [verDetalle, setVerDetalle] = useState(false);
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
    : (selectedMonths ?? []).map(m => MONTHS[m - 1]).join(", ") + ` ${dashYear}`;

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

  // Materiales pesados ordenados por masa recuperada (las piezas no participan)
  const porMasa = materialEntries
    .filter(e => e.kg > 0 && !esPorPieza(e.material))
    .sort((a, b) => b.kg - a.kg);
  const ranking = porMasa.slice(0, 8).map(e => ({ code: e.material.code, name: e.material.name, value: e.kg, share: share(e.kg) }));
  const sinDatos = hasLoaded && totalConfirmedRecords === 0;
  const pctNeto = totals.kgBrutos > 0 ? (totals.kgNetos / totals.kgBrutos) * 100 : 0;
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

      <main className="irm-page irm-dashboard">
        <PageHeader
          module="Panel ejecutivo"
          title="Indicadores clave de impacto"
          context={
            <span role="status">
              {!hasLoaded && !queryError
                ? "Cargando datos…"
                : <>Actualizado {fechaHora(lastUpdated)} · {clienteFilter ? nombreCliente(clienteFilter) : "Todos los clientes"}</>}
            </span>
          }
          actions={
            <>
              <Button variant="ghost" size="icon" onClick={handleRefresh} disabled={refreshing || loading} aria-label="Actualizar datos" title="Actualizar datos">
                <RefreshCw className={refreshing || loading ? "animate-spin" : ""} />
              </Button>
              <Button variant="outline" asChild><Link to="/capture"><Plus />Registrar materiales</Link></Button>
              {canExport && (
                <Button onClick={() => setReportOpen(true)}><FileText />Preparar reporte</Button>
              )}
            </>
          }
        />

        {/* Filtros: año, meses y cliente */}
        <section aria-label="Periodo y cliente" className="border-y border-rule mb-5 py-3 flex flex-wrap items-end gap-x-6 gap-y-3">
          <div>
            <span className="irm-label">Periodo</span>
            <div className="flex flex-wrap items-center gap-2">
              <div className="irm-seg" role="group" aria-label="Año">
                <Button variant="ghost" type="button" onClick={() => setDashYear(dashYear - 1)} aria-label="Año anterior">−</Button>
                <span className="px-3 flex items-center text-sm font-semibold tabular-nums border-r border-rule">{dashYear}</span>
                <Button variant="ghost" type="button" onClick={() => setDashYear(dashYear + 1)} aria-label="Año siguiente">+</Button>
              </div>
              <div className="irm-seg" role="group" aria-label="Meses del periodo">
                <Button variant="ghost" className="!h-9 !px-2.5" type="button" aria-pressed={isAllMonths} onClick={clearSelection}>Año completo</Button>
                {MONTHS.map((m, i) => {
                  const monthNum = i + 1;
                  const isActive = !isAllMonths && (selectedMonths?.includes(monthNum) ?? false);
                  return (
                    <Button variant="ghost" className="!h-9 !px-2.5" key={m} type="button" aria-pressed={isActive} onClick={() => toggleMonth(monthNum)}>{m}</Button>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="min-w-[220px] flex-1 max-w-[340px]">
            <label className="irm-label" htmlFor="dash-cliente">Cliente</label>
            <select
              id="dash-cliente"
              value={clienteFilter ?? ""}
              onChange={e => setClienteFilter(e.target.value || null)}
              className="irm-select w-full"
            >
              <option value="">Todos los clientes</option>
              {clienteOptions.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              {clienteFilter && !clienteOptions.some(c => c.id === clienteFilter) && (
                <option value={clienteFilter}>{nombreCliente(clienteFilter)}</option>
              )}
            </select>
          </div>
        </section>

        {avisos.filter(a => a.tipo === "danger").map((a, i) => (
          <p key={i} className="irm-alert irm-alert-danger mb-5" role="alert">{a.texto}</p>
        ))}

        {sinDatos ? (
          <section className="irm-hero px-6 py-12 text-center mb-5" aria-label="Sin datos">
            <p className="irm-hero-label">Sin capturas confirmadas</p>
            <p className="text-2xl font-semibold mt-3">No hay material registrado en {periodLabel}{clienteFilter ? ` para ${nombreCliente(clienteFilter)}` : ""}.</p>
            <p className="text-muted-foreground mt-2">Registre materiales o elija otro periodo para ver los indicadores.</p>
            <div className="flex flex-wrap justify-center gap-3 mt-6">
              <Link to="/capture" className="irm-btn irm-btn-primary !min-h-[44px] px-6">Registrar materiales</Link>
              {!isAllMonths && <Button variant="ghost" type="button" onClick={clearSelection} className="irm-btn irm-btn-secondary !min-h-[44px] px-6">Ver año completo</Button>}
            </div>
          </section>
        ) : (
          <>
            {/* Indicadores clave */}
            <section aria-label="Indicadores clave" className="irm-dashboard-kpis">
              <KpiCard
                label="Valor económico" prefix="$" value={dato(formatKPI("economic_impact", totals.economicImpact))} unit="MXN"
                detail={totals.preciosPendientes > 0 ? `${totals.preciosPendientes} operaciones sin precio` : undefined}
                icon={<Banknote size={22} />} colorVar="--kpi-value" series={allMonthsEconomic} selected={selectedMonths}
              />
              <KpiCard
                label="CO₂e evitado" value={dato(formatKPI("co2", totals.co2))} unit="kg"
                detail={`= ${dato(kgToTon(totals.co2).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }))} toneladas`}
                icon={<Cloud size={22} />} colorVar="--kpi-co2" series={allMonthsCo2} selected={selectedMonths}
              />
              <KpiCard
                label="Energía ahorrada" value={dato(formatKPI("energia", totals.energia))} unit="kWh"
                icon={<Zap size={22} />} colorVar="--kpi-energy" series={allMonthsEnergia} selected={selectedMonths}
              />
              {hasAnyAgua && (
                <KpiCard
                  label="Agua conservada" value={dato(formatKPI("agua", totals.agua))} unit="L"
                  icon={<Droplets size={22} />} colorVar="--kpi-water" series={allMonthsAgua} selected={selectedMonths}
                />
              )}
              <KpiCard
                label="Árboles preservados" value={dato(formatKPI("arboles", totals.arboles))} unit="árboles"
                icon={<TreePine size={22} />} colorVar="--kpi-trees" series={allMonthsArboles} selected={selectedMonths}
              />
            </section>

            {/* Balance del periodo y tendencia anual en unidades reales */}
            <div className="irm-dashboard-overview">
              <section aria-label="Material reincorporado a la industria" className="irm-dashboard-balance">
                <p className="irm-hero-label flex items-center gap-2"><Recycle size={18} />Material reincorporado</p>
                <p className="text-xs text-muted-foreground mt-2">{periodLabel}</p>
                <p className="irm-hero-value mt-4">{dato(formatKPI("kg_netos", totals.kgNetos))}</p>
                <p className="text-sm text-muted-foreground mt-1">kg netos estimados</p>
                <div className="flex items-baseline justify-between gap-3 mt-5 text-sm">
                  <span className="text-muted-foreground">Material recuperado</span>
                  <span className="font-semibold tabular-nums">{dato(formatKPI("kg_brutos", totals.kgBrutos))} kg</span>
                </div>
                {hasLoaded && totals.kgBrutos > 0 && (
                  <div className="mt-4">
                    <div className="flex justify-between gap-3 text-sm mb-2">
                      <span>Aprovechamiento</span><span className="text-primary font-semibold tabular-nums">{pctNeto.toFixed(1)}%</span>
                    </div>
                    <div className="flex h-2 bg-secondary" role="img" aria-label={`Aprovechamiento ${pctNeto.toFixed(1)}% de la masa recuperada`}>
                      <span className="bg-primary" style={{ width: `${pctNeto}%` }} />
                    </div>
                    <p className="text-xs text-muted-foreground mt-2">Merma estimada: {(100 - pctNeto).toFixed(1)}%</p>
                  </div>
                )}
                <dl className="flex flex-wrap gap-x-6 gap-y-3 border-t border-rule pt-4 mt-5">
                  <div><dd className="text-xl font-semibold tabular-nums">{dato(totalConfirmedRecords.toLocaleString("es-MX"))}</dd><dt className="text-xs text-muted-foreground">Operaciones</dt></div>
                  <div><dd className="text-xl font-semibold tabular-nums">{dato(String(distinctMaterialsCount))}</dd><dt className="text-xs text-muted-foreground">Materiales</dt></div>
                  {totals.piezas > 0 && <div><dd className="text-xl font-semibold tabular-nums">{totals.piezas.toLocaleString("es-MX")}</dd><dt className="text-xs text-muted-foreground">Piezas · aparte</dt></div>}
                </dl>
              </section>
              <section className="irm-panel min-w-0" aria-labelledby="graf-tendencia">
                <div className="irm-panel-head">
                  <h2 id="graf-tendencia" className="irm-panel-title flex items-center gap-2"><Activity size={18} className="text-primary" />Tendencia de reincorporación</h2>
                  <span className="text-xs text-muted-foreground">{dashYear} · kg netos</span>
                </div>
                <MonthlyTrend data={allMonthsKgNetos} selected={selectedMonths} label={`Material reincorporado por mes en ${dashYear}`} unit="kg netos" />
              </section>
            </div>

            {/* Gráficas */}
            <div className="grid gap-4 lg:grid-cols-2 mb-5 items-stretch">
              <section aria-labelledby="graf-materiales" className="irm-panel min-w-0">
                <div className="irm-panel-head">
                  <h2 id="graf-materiales" className="irm-panel-title">Materiales con mayor recuperación</h2>
                  <span className="text-[13px] text-muted-foreground">kg recuperados · {periodLabel}</span>
                </div>
                {ranking.length === 0
                  ? <p className="irm-empty">Sin materiales pesados en este periodo.</p>
                  : <MaterialRanking items={ranking} unit="kg" rest={Math.max(0, porMasa.length - ranking.length)} />}
              </section>
              <section aria-labelledby="graf-valor" className="irm-panel min-w-0">
                <div className="irm-panel-head">
                  <h2 id="graf-valor" className="irm-panel-title">Valor económico por mes</h2>
                  <span className="text-[13px] text-muted-foreground">MXN · {dashYear}</span>
                </div>
                <div className="px-5 py-5">
                  <MonthColumns data={allMonthsEconomic} selected={selectedMonths} label={`Valor económico por mes en ${dashYear}`} unit="MXN" prefix="$" colorVar="--kpi-value" height={210} />
                </div>
              </section>
            </div>

            {avisos.filter(a => a.tipo !== "danger").length > 0 && (
              <section aria-labelledby="avisos-datos" className="irm-panel mb-5">
                <div className="irm-panel-head">
                  <h2 id="avisos-datos" className="irm-panel-title">Datos por revisar</h2>
                </div>
                <ul className="p-3 space-y-2">
                  {avisos.filter(a => a.tipo !== "danger").map((a, i) => (
                    <li key={i} className={`irm-alert irm-alert-${a.tipo}`}>{a.texto}</li>
                  ))}
                </ul>
              </section>
            )}

            {/* Detalle por material: a petición */}
            <section aria-labelledby="detalle-material" className="irm-panel min-w-0">
              <div className="irm-panel-head">
                <h2 id="detalle-material" className="irm-panel-title">Detalle por material</h2>
                <div className="flex flex-wrap items-center gap-3">
                  {verDetalle && (
                    <label className="flex items-center gap-2 text-sm min-h-[32px] cursor-pointer">
                      <input type="checkbox" checked={soloMovimiento} onChange={e => setSoloMovimiento(e.target.checked)} />
                      Solo con movimiento
                    </label>
                  )}
                  {canExport && (
                    <Button variant="ghost" onClick={exportCSV} disabled={exporting} className="irm-btn irm-btn-secondary irm-btn-sm">
                      {exporting ? "Exportando…" : "Exportar CSV"}
                    </Button>
                  )}
                  <Button variant="ghost" type="button" aria-expanded={verDetalle} onClick={() => setVerDetalle(v => !v)} className="irm-btn irm-btn-secondary irm-btn-sm">
                    {verDetalle ? "Ocultar tabla" : "Ver tabla completa"}
                  </Button>
                </div>
              </div>
              {verDetalle && (
            <div className="irm-table-wrap">
              <table className="irm-table" style={{ minWidth: 980 }}>
                <thead>
                  <tr>
                    {columnas.map(col => (
                      <th key={col.label} className={col.num ? "num" : ""} aria-sort={col.key && sortCol === col.key ? (sortDir === "asc" ? "ascending" : "descending") : undefined}>
                        {col.key ? (
                          <Button variant="ghost" type="button" onClick={() => toggleSort(col.key)} className="uppercase font-semibold tracking-[0.04em] hover:text-foreground">
                            {col.label}{sortCol === col.key ? (sortDir === "asc" ? " ▲" : " ▼") : ""}
                          </Button>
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
          </>
        )}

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
