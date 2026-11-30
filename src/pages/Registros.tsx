import { useEffect, useState, useMemo, useCallback, Fragment } from "react";
import { useSearchParams } from "react-router-dom";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import {
  useRegistrosStore, estadoDe, totalesConfirmados, idsPosiblesDuplicados,
  type EstadoRegistro,
} from "@/stores/useRegistrosStore";
import { useClientes } from "@/hooks/useClientes";
import PageHeader from "@/components/PageHeader";
import { kgToTon } from "@/lib/captureCalc";
import Navigation from "@/components/Navigation";
import { toast } from "@/hooks/use-toast";
import { formatKPI } from "@/lib/calculationEngine";

const MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

const ESTADOS: { value: EstadoRegistro; label: string }[] = [
  { value: "confirmado", label: "Confirmados" },
  { value: "pendiente", label: "Pendientes de confirmar" },
  { value: "anulado", label: "Anulados" },
];

const POR_PAGINA = 25;

const Registros = () => {
  const { user, catalog, userRole } = useEcoMetrics();
  const {
    operaciones, loading, loaded, error, undoStack, lastQueryAt,
    cargarRegistros, anularRegistro, recuperarRegistro, confirmarRegistro,
  } = useRegistrosStore();

  const [dashYear, setDashYear] = useState(new Date().getFullYear());
  // Búsqueda, filtros y página viven en la dirección para poder compartir la consulta
  const [params, setParams] = useSearchParams();
  const estadoParam = params.get("estado");
  const estado: EstadoRegistro = estadoParam === "pendiente" || estadoParam === "anulado" ? estadoParam : "confirmado";
  const q = params.get("q") ?? "";
  const mes = params.get("mes") ?? "";
  const setParam = (key: string, value: string) =>
    setParams(prev => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value); else next.delete(key);
      if (key !== "p") next.delete("p");
      return next;
    }, { replace: true });
  const [detalleId, setDetalleId] = useState<string | null>(null);
  const { clientes } = useClientes(!!user);
  const nombreCliente = useCallback(
    (id: string | null) => (id ? clientes.find(c => c.id === id)?.nombre ?? "Cliente no visible" : "Sin cliente asignado"),
    [clientes]
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);

  const isGlobalRole = userRole === "admin" || userRole === "administrador" || userRole === "direccion";

  useEffect(() => {
    if (user && catalog.length > 0) {
      cargarRegistros(dashYear, isGlobalRole, user.id);
    }
  }, [user, catalog, dashYear, isGlobalRole, cargarRegistros]);

  // Total del periodo: todas las operaciones confirmadas del año, sin importar cuántas filas se muestren
  const kpis = useMemo(() => totalesConfirmados(operaciones), [operaciones]);
  const encontrados = useMemo(() => {
    const texto = q.trim().toLowerCase();
    return operaciones.filter(o => {
      const f = o.facts;
      if (estadoDe(f) !== estado) return false;
      if (mes && f.month !== Number(mes)) return false;
      if (!texto) return true;
      return [f.folio, f.material_name, f.material_code, f.proveedor, nombreCliente(f.cliente_id)]
        .some(v => (v ?? "").toLowerCase().includes(texto));
    });
  }, [operaciones, estado, mes, q, nombreCliente]);
  const paginas = Math.max(1, Math.ceil(encontrados.length / POR_PAGINA));
  const pagina = Math.min(paginas, Math.max(1, Number(params.get("p")) || 1));
  const desde = (pagina - 1) * POR_PAGINA;
  const registros = useMemo(() => encontrados.slice(desde, desde + POR_PAGINA), [encontrados, desde]);
  const duplicados = useMemo(() => idsPosiblesDuplicados(operaciones), [operaciones]);
  const gruposDuplicados = useMemo(() => new Set(duplicados.values()).size, [duplicados]);
  const lastOperationAt = useMemo(() => {
    let max = 0;
    operaciones.forEach(o => { const t = Date.parse(o.facts.created_at); if (t > max) max = t; });
    return max ? new Date(max) : null;
  }, [operaciones]);

  const run = useCallback(async (id: string, fn: () => Promise<{ error: string | null }>, okTitle: string, okDesc?: string) => {
    setBusyId(id);
    const { error } = await fn();
    setBusyId(null);
    if (error) toast({ title: "No se aplicó el cambio", description: error, variant: "destructive" });
    else toast({ title: okTitle, description: okDesc });
  }, []);

  const handleAnular = useCallback((id: string) => {
    if (!window.confirm("¿Anular esta operación? Se conserva con su folio y datos originales, y puede recuperarse.")) return;
    run(id, () => anularRegistro(id), "Operación anulada", "Sigue disponible en la vista Anulados.");
  }, [anularRegistro, run]);

  const handleRestore = useCallback(async () => {
    setRestoring(true);
    const { error } = await recuperarRegistro();
    setRestoring(false);
    if (error) {
      toast({ title: "Error al recuperar", description: error, variant: "destructive" });
    } else {
      toast({ title: "Operación recuperada", description: "Conserva su folio, cliente y datos originales." });
    }
  }, [recuperarRegistro]);

  const dato = (text: string) => (loaded ? text : "—");
  const fmt2 = (n: number) => n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fechaHora = (iso: string | null) => (iso ? new Date(iso).toLocaleString("es-MX", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—");
  const estadoTag: Record<EstadoRegistro, { cls: string; label: string }> = {
    confirmado: { cls: "irm-tag-ok", label: "Confirmado" },
    pendiente: { cls: "irm-tag-warn", label: "Pendiente" },
    anulado: { cls: "irm-tag-danger", label: "Anulado" },
  };
  const factor = (usa: boolean, f: number | null) => (!usa ? "No aplica" : f === null ? "Pendiente" : String(f));

  return (
    <div className="min-h-screen">
      <Navigation />

      <main className="irm-page">
        <PageHeader
          module="Registros"
          title="Operaciones registradas"
          context={
            <>
              Periodo {dashYear} · Alcance: {isGlobalRole ? "todos los usuarios visibles" : "mis capturas"}
              <span className="block text-xs mt-0.5">
                {lastQueryAt ? `Consulta: ${lastQueryAt.toLocaleString("es-MX")}` : "Sin consulta completada"}
                {lastOperationAt ? ` · Última operación registrada: ${lastOperationAt.toLocaleString("es-MX")}` : ""}
              </span>
            </>
          }
          actions={undoStack.length > 0 && (
            <button className="irm-btn irm-btn-secondary" onClick={handleRestore} disabled={restoring}>
              {restoring ? "Recuperando…" : `Deshacer última anulación (${undoStack.length})`}
            </button>
          )}
        />

        {/* Total del periodo: todas las operaciones confirmadas del año */}
        <section aria-label={`Total confirmado de ${dashYear}`} className="mb-4">
          <div className="irm-band md:grid-cols-3">
            <div className="irm-measure">
              <p className="irm-measure-label">Masa recuperada · {dashYear}</p>
              <p className="irm-measure-value">{dato(formatKPI("kg_brutos", kpis.kgBrutos))}<span className="irm-unit">kg</span></p>
              <p className="irm-note mt-1">{kpis.piezas > 0 ? `+ ${kpis.piezas.toLocaleString("es-MX")} pza, fuera de la masa` : "Solo materiales pesados"}</p>
            </div>
            <div className="irm-measure">
              <p className="irm-measure-label">Neto estimado</p>
              <p className="irm-measure-value">{dato(formatKPI("kg_netos", kpis.kgNetos))}<span className="irm-unit">kg</span></p>
              <p className="irm-note mt-1">
                {loaded && kpis.rendimiento !== null
                  ? `Merma ${formatKPI("kg_netos", kpis.merma)} kg · rendimiento agregado ${(kpis.rendimiento * 100).toFixed(2)}%`
                  : "Bruto × rendimiento aplicado"}
              </p>
            </div>
            <div className="irm-measure">
              <p className="irm-measure-label">Valor económico registrado</p>
              <p className="irm-measure-value">{dato(`$${formatKPI("economic_impact", kpis.economicImpact)}`)}<span className="irm-unit">MXN</span></p>
              <p className="irm-note mt-1">{kpis.preciosPendientes > 0 ? `${kpis.preciosPendientes} operaciones con precio pendiente` : "Cantidad × precio"}</p>
            </div>
          </div>
          <dl className="irm-panel border-t-0 grid grid-cols-2 lg:grid-cols-5 text-sm">
            {[
              ["Operaciones confirmadas", dato(kpis.operaciones.toLocaleString("es-MX")), ""],
              ["CO₂e evitado (estimado)", dato(formatKPI("co2", kpis.co2)), `kg · ${dato(fmt2(kgToTon(kpis.co2)))} t`],
              ["Energía ahorrada (estimado)", dato(formatKPI("energia", kpis.energia)), "kWh"],
              ["Agua conservada (estimado)", dato(formatKPI("agua", kpis.agua)), "L"],
              ["Árboles preservados (estimado)", dato(formatKPI("arboles", kpis.arboles)), "árboles"],
            ].map(([l, val, u]) => (
              <div key={l} className="px-4 py-2.5 border-r border-b lg:border-b-0 border-rule last:border-r-0">
                <dt className="text-xs text-muted-foreground">{l}</dt>
                <dd className="font-semibold tabular-nums">{val} <span className="font-normal text-muted-foreground text-xs">{u}</span></dd>
              </div>
            ))}
          </dl>
          <p className="irm-note mt-1.5">Estos totales suman todas las operaciones confirmadas de {dashYear}; no dependen de los filtros ni de las filas visibles.</p>
        </section>

        {error && (
          <div className="irm-alert irm-alert-danger mb-4" role="alert">
            Error de consulta: {error}. {loaded ? "Se muestran los últimos datos obtenidos." : "No hay cifras que mostrar."}
          </div>
        )}

        {gruposDuplicados > 0 && (
          <div className="irm-alert irm-alert-warn mb-4">
            {duplicados.size} operaciones confirmadas coinciden entre sí en {gruposDuplicados} grupo(s): mismo cliente, material, cantidad, precio, proveedor y momento de guardado.
            Están marcadas como “Posible coincidencia” para su revisión; no se eliminó ninguna.
          </div>
        )}

        <section aria-labelledby="reg-tabla" className="irm-panel">
          <div className="irm-panel-head !items-end">
            <h2 id="reg-tabla" className="sr-only">Consulta de operaciones</h2>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="irm-label" htmlFor="reg-buscar">Buscar</label>
                <input id="reg-buscar" type="search" value={q} onChange={e => setParam("q", e.target.value)}
                  placeholder="Folio, material, cliente o proveedor" className="irm-input w-64 max-w-full" />
              </div>
              <div>
                <label className="irm-label" htmlFor="reg-estado">Estado</label>
                <select id="reg-estado" value={estado} onChange={e => setParam("estado", e.target.value)} className="irm-select">
                  {ESTADOS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <label className="irm-label" htmlFor="reg-mes">Mes</label>
                <select id="reg-mes" value={mes} onChange={e => setParam("mes", e.target.value)} className="irm-select">
                  <option value="">Todos</option>
                  {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                </select>
              </div>
              <div>
                <label className="irm-label" htmlFor="reg-anio">Año</label>
                <select id="reg-anio" value={dashYear} onChange={e => setDashYear(Number(e.target.value))} className="irm-select">
                  {[2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
            </div>
            <p className="text-sm text-muted-foreground tabular-nums" role="status">
              {loaded ? `${encontrados.length.toLocaleString("es-MX")} encontradas · filas ${encontrados.length === 0 ? 0 : desde + 1}–${Math.min(desde + POR_PAGINA, encontrados.length)}` : "Cargando…"}
            </p>
          </div>

          {loading && !loaded ? (
            <p className="irm-empty" role="status">Cargando registros…</p>
          ) : !loaded ? (
            <p className="irm-empty">No hay datos que mostrar.</p>
          ) : registros.length === 0 ? (
            <p className="irm-empty">
              Sin operaciones en estado “{estadoTag[estado].label.toLowerCase()}” en {dashYear}{mes ? ` · ${MONTHS[Number(mes) - 1]}` : ""}{q ? ` que coincidan con “${q}”` : ""}.
            </p>
          ) : (
            <div className="irm-table-wrap">
              <table className="irm-table irm-table-stack" style={{ minWidth: 1100 }}>
                <thead>
                  <tr>
                    <th>Folio</th>
                    <th>Cliente</th>
                    <th>Fecha · periodo</th>
                    <th>Material</th>
                    <th className="num">Cantidad</th>
                    <th className="num">Precio</th>
                    <th className="num">Importe (MXN)</th>
                    <th>Estado</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {registros.map(({ facts: r, calc }) => {
                    const u = r.unidad === "pza" ? "pza" : "kg";
                    const abierto = detalleId === r.id;
                    return (
                      <Fragment key={r.id}>
                        <tr>
                          <td data-label="Folio" className="font-mono text-xs" title={r.id}>{r.folio ?? "Sin folio"}</td>
                          <td data-label="Cliente">{nombreCliente(r.cliente_id)}</td>
                          <td data-label="Fecha · periodo" className="whitespace-nowrap">
                            {new Date(r.created_at).toLocaleDateString("es-MX")}
                            <span className="block text-xs text-muted-foreground">{MONTHS[r.month - 1] ?? r.month} {r.year}</span>
                          </td>
                          <td data-label="Material">
                            <span className="font-medium">{r.material_name ?? r.material_code}</span>
                            {duplicados.has(r.id) && (
                              <span className="irm-tag irm-tag-warn ml-2" title="Coincide con otra operación; revisar su origen">
                                Posible coincidencia #{duplicados.get(r.id)}
                              </span>
                            )}
                            <span className="block text-xs text-muted-foreground">{r.proveedor ?? "Sin proveedor"}</span>
                          </td>
                          <td data-label="Cantidad" className="num font-semibold">
                            {r.cantidad.toLocaleString("es-MX", { maximumFractionDigits: 3 })} <span className="font-normal text-muted-foreground">{u}</span>
                          </td>
                          <td data-label="Precio" className="num">
                            {calc.estadoPrecio === "pendiente"
                              ? <span className="text-warning font-medium">Pendiente</span>
                              : <>${fmt2(r.precio ?? 0)}<span className="text-muted-foreground">/{u}</span></>}
                          </td>
                          <td data-label="Importe (MXN)" className="num font-semibold">
                            {calc.estadoPrecio === "pendiente" ? <span className="text-muted-foreground font-normal">—</span> : `$${fmt2(calc.valorEconomico)}`}
                          </td>
                          <td data-label="Estado"><span className={`irm-tag ${estadoTag[estado].cls}`}>{estadoTag[estado].label}</span></td>
                          <td data-label="">
                            <div className="flex flex-wrap gap-1.5">
                              <button type="button" className="irm-btn irm-btn-ghost irm-btn-sm" aria-expanded={abierto}
                                onClick={() => setDetalleId(abierto ? null : r.id)}>
                                {abierto ? "Ocultar" : "Detalle"}
                              </button>
                              {estado === "pendiente" && (
                                <button className="irm-btn irm-btn-primary irm-btn-sm" disabled={busyId === r.id}
                                  onClick={() => run(r.id, () => confirmarRegistro(r.id), "Operación confirmada", "Se confirmó la misma operación; no se creó otra fila.")}>
                                  Confirmar
                                </button>
                              )}
                              {estado === "anulado" ? (
                                <button className="irm-btn irm-btn-secondary irm-btn-sm" disabled={busyId === r.id}
                                  onClick={() => run(r.id, () => recuperarRegistro(r.id), "Operación recuperada", "Conserva su folio, cliente y datos originales.")}>
                                  Recuperar
                                </button>
                              ) : (
                                <button className="irm-btn irm-btn-danger irm-btn-sm" onClick={() => handleAnular(r.id)} disabled={busyId === r.id}>
                                  {busyId === r.id ? "Aplicando…" : "Anular"}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {abierto && (
                          <tr>
                            <td colSpan={9} data-label="" className="!block md:!table-cell bg-accent/50 !text-left">
                              <dl className="grid gap-x-8 gap-y-2 sm:grid-cols-2 lg:grid-cols-4 text-[13px] w-full">
                                {[
                                  ["Identificador", r.id],
                                  ["Origen", r.capture_origin ?? "No registrado"],
                                  ["Registrada", fechaHora(r.created_at)],
                                  ["Confirmada", fechaHora(r.confirmed_at)],
                                  ...(r.anulado_at ? [["Anulada", fechaHora(r.anulado_at)]] : []),
                                  ["Familia", r.family ?? "—"],
                                  ["Rendimiento aplicado", r.unidad === "pza" ? "No aplica" : r.yield_applied === null ? "Pendiente" : `${(r.yield_applied * 100).toFixed(2)}%`],
                                  ["Neto estimado", r.unidad === "pza" ? "No aplica" : `${fmt2(calc.kgNetos)} kg`],
                                  ["Versión de factores", r.factor_version === null ? "No registrada" : String(r.factor_version)],
                                  ["Factor CO₂e", factor(r.uses_co2, r.factor_co2)],
                                  ["Factor energía", factor(r.uses_energia, r.factor_energia)],
                                  ["Factor agua", factor(r.uses_agua, r.factor_agua)],
                                  ["Factor árboles", factor(r.uses_arboles, r.factor_arboles)],
                                ].map(([l, val]) => (
                                  <div key={l}>
                                    <dt className="text-xs text-muted-foreground">{l}</dt>
                                    <dd className="font-medium break-all">{val}</dd>
                                  </div>
                                ))}
                              </dl>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {loaded && encontrados.length > POR_PAGINA && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-border">
              <button className="irm-btn irm-btn-secondary irm-btn-sm" disabled={pagina <= 1} onClick={() => setParam("p", String(pagina - 1))}>Anterior</button>
              <span className="text-sm tabular-nums">Página {pagina} de {paginas}</span>
              <button className="irm-btn irm-btn-secondary irm-btn-sm" disabled={pagina >= paginas} onClick={() => setParam("p", String(pagina + 1))}>Siguiente</button>
            </div>
          )}
        </section>
      </main>
    </div>
  );
};

export default Registros;
