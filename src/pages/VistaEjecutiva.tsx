import { useMemo, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import Navigation from "@/components/Navigation";
import ExecutiveContent from "@/components/ejecutiva/ExecutiveContent";
import ExecutiveReportModal from "@/components/ejecutiva/ExecutiveReportModal";
import acLogo from "@/assets/logo-ac-recicladores.png";
import logoImrGris from "@/assets/logo-imr-gris.png";
import { canExportRole } from "@/hooks/useUserRole";
import { useClientes } from "@/hooks/useClientes";
import { useExecutiveData } from "@/hooks/useExecutiveData";
import { aggregate, calculateCaptures } from "@/lib/captureCalc";
import { fetchYearRange, yearOptions } from "@/lib/capturesRepo";
import { SIN_CLIENTE_ID, SIN_CLIENTE_LABEL } from "@/lib/reportBreakdown";
import { MONTHS_SHORT, SECTION_KEYS, buildExecutiveSummary, periodLabel } from "@/lib/executiveSummary";

const parseMonths = (raw: string | null): number[] | null => {
  if (!raw) return null;
  const list = [...new Set(raw.split(",").map(Number).filter(m => Number.isInteger(m) && m >= 1 && m <= 12))].sort((a, b) => a - b);
  return list.length > 0 ? list : null;
};

const VistaEjecutiva = () => {
  const { user, userRole, catalog } = useEcoMetrics();
  const allowed = canExportRole(userRole);
  const [params, setParams] = useSearchParams();
  const [reportOpen, setReportOpen] = useState(false);

  const thisYear = new Date().getFullYear();
  const yearParam = Number(params.get("anio"));
  const year = Number.isInteger(yearParam) && yearParam > 2000 ? yearParam : thisYear;
  const months = parseMonths(params.get("meses"));
  const clienteId = params.get("cliente");

  const setParam = (key: string, value: string | null) =>
    setParams(prev => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value); else next.delete(key);
      return next;
    }, { replace: true });
  const toggleMonth = (m: number) => {
    const next = months?.includes(m) ? months.filter(x => x !== m) : [...(months ?? []), m].sort((a, b) => a - b);
    setParam("meses", next.length > 0 ? next.join(",") : null);
  };

  const { clientes, loading: clientesLoading } = useClientes(!!user && allowed);
  const { data: yearRange } = useQuery({ queryKey: ["capture-year-range"], queryFn: fetchYearRange, enabled: allowed });
  const years = yearOptions(yearRange?.min ?? null, yearRange?.max ?? null, thisYear, year);
  const { current, previous, loading, error, refetch } = useExecutiveData(year, !!user && allowed);

  const materialNames = useMemo(() => {
    const map: Record<string, string> = {};
    catalog.forEach(m => { map[m.code] = m.name; });
    return map;
  }, [catalog]);

  /** Operaciones del año por cliente, para orientar la elección */
  const opsPorCliente = useMemo(() => {
    const map = new Map<string, number>();
    current.forEach(c => { const k = c.cliente_id ?? SIN_CLIENTE_ID; map.set(k, (map.get(k) ?? 0) + 1); });
    return map;
  }, [current]);

  const opciones = useMemo(() => {
    const list = clientes.map(c => ({ id: c.id, nombre: c.nombre }));
    if (opsPorCliente.has(SIN_CLIENTE_ID)) list.push({ id: SIN_CLIENTE_ID, nombre: SIN_CLIENTE_LABEL });
    return list;
  }, [clientes, opsPorCliente]);

  const cliente = clientes.find(c => c.id === clienteId) ?? null;
  const clienteNombre = clienteId === SIN_CLIENTE_ID ? SIN_CLIENTE_LABEL : cliente?.nombre ?? null;
  const delCliente = (c: { cliente_id: string | null }) =>
    clienteId === SIN_CLIENTE_ID ? c.cliente_id === null : c.cliente_id === clienteId;

  const clienteCurrent = useMemo(() => calculateCaptures(current.filter(delCliente)), [current, clienteId]); // eslint-disable-line react-hooks/exhaustive-deps
  const clientePrevious = useMemo(() => calculateCaptures(previous.filter(delCliente)), [previous, clienteId]); // eslint-disable-line react-hooks/exhaustive-deps

  const summary = useMemo(() => {
    const enPeriodo = (c: { facts: { month: number } }) => !months || months.includes(c.facts.month);
    return buildExecutiveSummary({
      captures: clienteCurrent.filter(enPeriodo),
      prevTotals: aggregate(clientePrevious.filter(enPeriodo)),
      year, months, corte: new Date(), materialNames,
    });
  }, [clienteCurrent, clientePrevious, year, params.get("meses"), materialNames]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!userRole) {
    return <div className="min-h-screen flex items-center justify-center" role="status"><span className="text-muted-foreground">Cargando su cuenta…</span></div>;
  }
  if (!allowed) return <Navigate to="/" replace />;

  const puedeGenerar = !!clienteNombre && summary.totals.operaciones > 0;
  const botonReporte = (
    <button onClick={() => setReportOpen(true)} disabled={!puedeGenerar}
      className="win-btn-standard text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed px-5 py-2.5">
      📄 Generar reporte{clienteNombre ? ` de ${clienteNombre}` : ""}
    </button>
  );

  return (
    <div className="min-h-screen">
      <Navigation />

      <section className="relative overflow-hidden" style={{
        background: "linear-gradient(135deg, hsl(120 30% 82% / 0.5), hsl(90 25% 86% / 0.5))",
        borderBottom: "1px solid rgba(0,0,0,0.04)",
      }}>
        <div className="max-w-7xl mx-auto px-5 py-5 flex flex-wrap items-center gap-x-6 gap-y-3">
          <img src={logoImrGris} alt="IRM Circular Intelligence" className="h-16 sm:h-20 w-auto object-contain" />
          <div className="flex-1 min-w-[200px]">
            <p className="irm-eyebrow">Vista ejecutiva</p>
            <h1 className="font-heading text-[24px] sm:text-[28px] font-bold tracking-tight leading-tight break-words">
              {clienteNombre ?? "Resultados por cliente"}
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              {clienteNombre
                ? `Período: ${periodLabel(year, months)} · Fecha de corte: ${new Date().toLocaleDateString("es-MX", { day: "2-digit", month: "long", year: "numeric" })}`
                : "Elija un cliente para ver sus resultados y preparar su reporte."}
            </p>
          </div>
          <img src={acLogo} alt="Asociación de Recicladores del Estado de Querétaro A.C." className="h-14 sm:h-16 w-auto object-contain" />
        </div>
      </section>

      <div className="bg-filter-bar text-filter-bar-foreground">
        <div className="max-w-7xl mx-auto px-5 py-3 flex flex-wrap items-center gap-3">
          <label htmlFor="ej-cliente" className="text-xs font-semibold uppercase tracking-wide">Cliente</label>
          <select id="ej-cliente" value={clienteId ?? ""} onChange={e => setParam("cliente", e.target.value || null)} className="win-select max-w-full sm:max-w-[320px] font-semibold">
            <option value="">{clientesLoading ? "Cargando clientes…" : "Seleccione un cliente…"}</option>
            {opciones.map(c => {
              const n = opsPorCliente.get(c.id) ?? 0;
              return <option key={c.id} value={c.id}>{c.nombre} — {n === 0 ? `sin operaciones en ${year}` : `${n} ${n === 1 ? "operación" : "operaciones"}`}</option>;
            })}
          </select>
          <label htmlFor="ej-anio" className="text-xs font-semibold uppercase tracking-wide">Año</label>
          <select id="ej-anio" value={year} onChange={e => setParam("anio", e.target.value)} className="win-select">
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <div className="flex flex-wrap gap-0.5 bg-filter-bar-foreground/10 rounded-lg p-0.5">
            <button onClick={() => setParam("meses", null)} aria-pressed={months === null}
              className={`px-3 py-1.5 rounded-md text-xs font-medium ${months === null ? "bg-primary text-primary-foreground shadow-sm" : "text-filter-bar-foreground/70 hover:bg-filter-bar-foreground/15"}`}>
              Año completo
            </button>
            {MONTHS_SHORT.map((m, i) => {
              const on = months?.includes(i + 1) ?? false;
              return (
                <button key={m} onClick={() => toggleMonth(i + 1)} aria-pressed={on}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium ${on ? "bg-primary text-primary-foreground shadow-sm" : "text-filter-bar-foreground/70 hover:bg-filter-bar-foreground/15"}`}>
                  {m}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 sm:px-5 py-5">
        {error ? (
          <div className="irm-alert irm-alert-danger" role="alert">
            No se pudieron consultar las operaciones: {error.message}.{" "}
            <button onClick={refetch} className="underline font-semibold">Reintentar</button>
          </div>
        ) : !clienteId ? (
          <div className="irm-panel">
            <div className="px-6 py-12 text-center">
              <p className="text-lg font-semibold">Seleccione un cliente para comenzar</p>
              <p className="irm-note mt-2 max-w-xl mx-auto">
                Verá su resultado principal, los indicadores prioritarios, la evolución mensual, una conclusión basada en sus datos y la evidencia que la respalda. Desde aquí podrá generar su reporte personalizado.
              </p>
            </div>
          </div>
        ) : !clienteNombre ? (
          <div className="irm-alert irm-alert-warn" role="status">
            {clientesLoading ? "Cargando cliente…" : "El cliente indicado no está disponible. Elija otro en la lista."}
          </div>
        ) : loading ? (
          <div className="irm-panel"><p className="irm-empty" role="status">Cargando operaciones de {clienteNombre}…</p></div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <p className="irm-note">Solo operaciones confirmadas. Las cifras se calculan con los valores aplicados a cada operación.</p>
              {botonReporte}
            </div>
            <ExecutiveContent
              summary={summary}
              clienteNombre={clienteNombre}
              sections={[...SECTION_KEYS]}
              footerAction={<>{botonReporte}<span className="irm-note">El reporte emitido lleva folio y huella de integridad verificables.</span></>}
            />
          </>
        )}
      </main>

      {reportOpen && clienteId && clienteNombre && (
        <ExecutiveReportModal
          clienteId={clienteId}
          clienteNombre={clienteNombre}
          empresaSugerida={cliente?.razon_social || clienteNombre}
          contactoSugerido={cliente?.contacto}
          year={year}
          years={years}
          onYearChange={y => setParam("anio", String(y))}
          initialMonths={months}
          current={clienteCurrent}
          previous={clientePrevious}
          materialNames={materialNames}
          loading={loading}
          onClose={() => setReportOpen(false)}
        />
      )}
    </div>
  );
};

export default VistaEjecutiva;
