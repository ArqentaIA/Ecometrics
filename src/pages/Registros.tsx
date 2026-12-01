import { useEffect, useState, useMemo, useCallback, Fragment } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { fetchYearRange, yearOptions } from "@/lib/capturesRepo";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import {
  useRegistrosStore, estadoDe, idsPosiblesDuplicados,
  type EstadoRegistro,
} from "@/stores/useRegistrosStore";
import { useClientes } from "@/hooks/useClientes";
import acLogo from "@/assets/logo-ac-recicladores.png";
import logoImrGris from "@/assets/logo-imr-gris.png";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import MaterialDetailTable from "@/components/registros/MaterialDetailTable";
import { buildMaterialEntries } from "@/lib/materialEntries";
import { SIN_CLIENTE_ID } from "@/lib/reportBreakdown";
import { aggregate, kgToTon } from "@/lib/captureCalc";
import Navigation from "@/components/Navigation";
import { toast } from "@/hooks/use-toast";
import { formatKPI } from "@/lib/calculationEngine";
import { materialToneClass } from "@/lib/materialTone";

const MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

const ESTADOS: { value: EstadoRegistro; label: string }[] = [
  { value: "confirmado", label: "Confirmadas" },
  { value: "pendiente", label: "Pendientes" },
  { value: "anulado", label: "Anuladas" },
];
const SIN_CLIENTE = "sin";

const POR_PAGINA = 25;

const Registros = () => {
  const { user, catalog, userRole, versionedFactors } = useEcoMetrics();
  const {
    operaciones, loading, loaded, error, undoStack, lastQueryAt,
    cargarRegistros, anularRegistro, recuperarRegistro, confirmarRegistro,
  } = useRegistrosStore();

  // Búsqueda, filtros, año y página viven en la dirección para poder compartir la consulta
  const [params, setParams] = useSearchParams();
  const anioActual = new Date().getFullYear();
  const dashYear = Number(params.get("anio")) || anioActual;
  const cliente = params.get("cliente") ?? "";
  const { data: yearRange } = useQuery({ queryKey: ["capture-year-range"], queryFn: fetchYearRange, enabled: !!user });
  const years = yearOptions(yearRange?.min ?? null, yearRange?.max ?? null, anioActual, dashYear);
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
  const [vista, setVista] = useState<"material" | "operacion">("material");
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

  // Coincidencias con búsqueda, mes y cliente, en cualquier estado: de aquí salen los conteos de las pestañas
  const coincidentes = useMemo(() => {
    const texto = q.trim().toLowerCase();
    return operaciones.filter(o => {
      const f = o.facts;
      if (mes && f.month !== Number(mes)) return false;
      if (cliente && (cliente === SIN_CLIENTE ? f.cliente_id !== null : f.cliente_id !== cliente)) return false;
      if (!texto) return true;
      return [f.folio, f.material_name, f.material_code, f.proveedor, nombreCliente(f.cliente_id)]
        .some(v => (v ?? "").toLowerCase().includes(texto));
    });
  }, [operaciones, mes, cliente, q, nombreCliente]);
  const capturasDetalle = useMemo(() => coincidentes.filter(o => estadoDe(o.facts) === "confirmado"), [coincidentes]);
  const totalesDetalle = useMemo(() => aggregate(capturasDetalle), [capturasDetalle]);
  // Las cifras superiores usan las mismas operaciones confirmadas que la tabla y el CSV (mes, cliente y búsqueda),
  // sin depender de la página mostrada
  const kpis = totalesDetalle;
  const hayFiltro = !!mes || !!cliente || !!q.trim();
  const materialesDetalle = useMemo(() => buildMaterialEntries(capturasDetalle, catalog, versionedFactors), [capturasDetalle, catalog, versionedFactors]);
  const conteo = useMemo(() => {
    const c: Record<EstadoRegistro, number> = { confirmado: 0, pendiente: 0, anulado: 0 };
    coincidentes.forEach(o => { c[estadoDe(o.facts)] += 1; });
    return c;
  }, [coincidentes]);
  const encontrados = useMemo(() => coincidentes.filter(o => estadoDe(o.facts) === estado), [coincidentes, estado]);
  // Clientes con operaciones en el año consultado
  const clientesDelAnio = useMemo(() => {
    const ids = new Set<string>();
    let sinCliente = false;
    operaciones.forEach(o => { if (o.facts.cliente_id) ids.add(o.facts.cliente_id); else sinCliente = true; });
    const lista = [...ids].map(id => ({ id, nombre: nombreCliente(id) })).sort((a, b) => a.nombre.localeCompare(b.nombre));
    return { lista, sinCliente };
  }, [operaciones, nombreCliente]);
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
    run(id, () => anularRegistro(id), "Operación anulada", "Sigue disponible en la pestaña Anuladas.");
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
  // Mientras no hay una consulta terminada no se presentan ceros como resultado
  const v = (text: string) => (loaded ? text : "…");
  const kpiCards = [
    { label: "Volumen total (kg)", value: v(formatKPI("kg_brutos", kpis.kgBrutos)), sub: kpis.piezas > 0 ? `+ ${kpis.piezas.toLocaleString("es-MX")} piezas (aparte)` : "solo materiales pesados", icon: "📦" },
    { label: "Valor económico registrado", value: v(`$${formatKPI("economic_impact", kpis.economicImpact)}`), sub: kpis.preciosPendientes > 0 ? `${kpis.preciosPendientes} con precio pendiente` : "cantidad × precio", icon: "💰" },
    { label: "CO₂e evitado (kg)", value: v(formatKPI("co2", kpis.co2)), sub: `= ${kgToTon(kpis.co2).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} t CO₂e`, icon: "🌿" },
    { label: "Energía ahorrada (kWh)", value: v(formatKPI("energia", kpis.energia)), sub: "estimado", icon: "⚡" },
    { label: "Agua conservada (L)", value: v(formatKPI("agua", kpis.agua)), sub: "estimado", icon: "💧" },
    { label: "Árboles preservados", value: v(formatKPI("arboles", kpis.arboles)), sub: "estimado", icon: "🌳" },
  ];

  return (
    <div className="min-h-screen">
      <Navigation />

      {/* Hero Banner */}
      <section className="relative overflow-hidden" style={{
        background: "linear-gradient(135deg, hsl(120 30% 82% / 0.5), hsl(90 25% 86% / 0.5))",
        borderBottom: "1px solid rgba(0,0,0,0.04)",
      }}>
        <div className="absolute inset-0 pointer-events-none">
          <img src={acLogo} alt="" className="absolute right-[196px] top-1/2 -translate-y-1/2 h-[85%] object-contain object-right" style={{ width: "22%", opacity: 0.95 }} />
          <div className="absolute inset-0" style={{ background: "linear-gradient(to right, hsl(120 30% 82%) 35%, hsl(120 30% 82% / 0.6) 50%, transparent 75%)" }} />
        </div>
        <div className="max-w-7xl mx-auto px-5 py-5 flex items-center gap-6 relative z-10">
          <img src={logoImrGris} alt="IRM Circular Intelligence" className="h-20 w-auto object-contain" />
          <div className="flex-1 text-center">
            <h1 className="font-heading text-[28px] font-bold text-foreground tracking-tight uppercase">IRM Circular Intelligence</h1>
          </div>

        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 py-6 space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-foreground font-[var(--font-heading)]">Registros</h1>
            <p className="text-sm text-muted-foreground">
              {hayFiltro ? `Con los filtros elegidos (${dashYear})` : `Total del periodo ${dashYear}`}: {loaded ? `${kpis.operaciones} operaciones confirmadas` : "cargando…"} · Alcance: {isGlobalRole ? "todos los usuarios visibles" : "mis capturas"}
            </p>
            <p className="text-xs text-muted-foreground">
              {lastQueryAt ? `Última consulta: ${lastQueryAt.toLocaleString("es-MX")}` : "Sin consulta completada"}
              {lastOperationAt ? ` · Última operación registrada: ${lastOperationAt.toLocaleString("es-MX")}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {undoStack.length > 0 && (
              <Button variant="outline" size="sm" onClick={handleRestore} disabled={restoring}>
                ↩ Deshacer ({undoStack.length})
              </Button>
            )}
            {vista === "operacion" && <select
              value={estado}
              onChange={e => setParam("estado", e.target.value === "confirmado" ? "" : e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              aria-label="Estado de las operaciones"
            >
              {ESTADOS.map(o => <option key={o.value} value={o.value}>{o.label} ({conteo[o.value]})</option>)}
            </select>}
            <select
              value={dashYear}
              onChange={e => setParam("anio", e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              {years.map(y => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input aria-label="Buscar registros" type="search" value={q} onChange={e => setParam("q", e.target.value)} placeholder="Folio, material, cliente o proveedor" className="win-input !w-72 max-w-full" />
          <select aria-label="Cliente" value={cliente} onChange={e => setParam("cliente", e.target.value)} className="win-select max-w-full">
            <option value="">Todos los clientes</option>
            {clientesDelAnio.lista.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            {clientesDelAnio.sinCliente && <option value={SIN_CLIENTE}>Sin cliente asignado</option>}
            {cliente && cliente !== SIN_CLIENTE && !clientesDelAnio.lista.some(c => c.id === cliente) && <option value={cliente}>{nombreCliente(cliente)}</option>}
          </select>
          <select aria-label="Mes" value={mes} onChange={e => setParam("mes", e.target.value)} className="win-select">
            <option value="">Todos los meses</option>{MONTHS.map((m,i) => <option key={m} value={i+1}>{m}</option>)}
          </select>
        </div>
        {/* KPI Cards */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {kpiCards.map(k => (
            <Card key={k.label} className="border-border/50">
              <CardContent className="p-3 text-center">
                <span className="text-lg">{k.icon}</span>
                <p className="text-xs text-muted-foreground mt-1 leading-tight">{k.label}</p>
                <p className="text-base font-bold text-foreground mt-0.5">{k.value}</p>
                <p className="text-[10px] text-muted-foreground leading-tight">{k.sub}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        <p className="text-[11px] text-muted-foreground">
          Las tarjetas suman todas las operaciones confirmadas de {dashYear}, no solo las filas mostradas. Indicadores ambientales estimados con el rendimiento y los factores aplicados a cada operación.
          {loaded && kpis.rendimiento !== null && ` Neto estimado ${formatKPI("kg_netos", kpis.kgNetos)} kg · merma estimada ${formatKPI("kg_netos", kpis.merma)} kg · rendimiento agregado ${(kpis.rendimiento * 100).toFixed(2)}%.`}
        </p>

        {/* Error */}
        {error && (
          <div className="rounded-md bg-destructive/10 border border-destructive/20 p-3 text-sm text-destructive" role="alert">
            Error de consulta: {error}. {loaded ? "Se muestran los últimos datos obtenidos." : "No hay cifras que mostrar."}
          </div>
        )}

        {gruposDuplicados > 0 && (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            ⚠ {duplicados.size} operaciones confirmadas coinciden entre sí en {gruposDuplicados} grupo(s) (mismo cliente, material, cantidad, precio, proveedor y momento de guardado).
            Están marcadas como “Posible duplicado” para su revisión; no se eliminó ninguna.
          </div>
        )}

        <div className="flex flex-wrap gap-2" aria-label="Vista de registros">
          <Button variant={vista === "material" ? "default" : "outline"} aria-pressed={vista === "material"} onClick={() => setVista("material")}>Por material</Button>
          <Button variant={vista === "operacion" ? "default" : "outline"} aria-pressed={vista === "operacion"} onClick={() => setVista("operacion")}>Por operación</Button>
        </div>
        {vista === "material" && <MaterialDetailTable
          materialEntries={materialesDetalle} confirmedCaptures={capturasDetalle} totals={totalesDetalle}
          dashYear={dashYear} selectedMonths={mes ? [Number(mes)] : null}
          clienteFilter={cliente === SIN_CLIENTE ? SIN_CLIENTE_ID : cliente || null}
          loaded={loaded} error={error}
        />}
        {vista === "operacion" && <>
        {/* Table */}
        <Card>
          <CardContent className="p-0">
            {loading && !loaded ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
                Cargando registros…
              </div>
            ) : registros.length === 0 ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
                Sin registros {ESTADOS.find(o => o.value === estado)?.label.toLowerCase()} en {dashYear}
              </div>
            ) : (
              <div className="overflow-auto max-h-[60vh]">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/30">
                      <TableHead className="text-xs font-semibold">Folio</TableHead>
                      <TableHead className="text-xs font-semibold">Cliente</TableHead>
                      <TableHead className="text-xs font-semibold">Material</TableHead>
                      <TableHead className="text-xs font-semibold">Familia</TableHead>
                      <TableHead className="text-xs font-semibold text-right">Cantidad</TableHead>
                      <TableHead className="text-xs font-semibold text-right">Precio unitario</TableHead>
                      <TableHead className="text-xs font-semibold text-right">Valor económico</TableHead>
                      <TableHead className="text-xs font-semibold">Proveedor</TableHead>
                      <TableHead className="text-xs font-semibold">Mes</TableHead>
                      <TableHead className="text-xs font-semibold">Fecha</TableHead>
                      <TableHead className="text-xs font-semibold">Hora</TableHead>
                      <TableHead className="text-xs font-semibold text-center">Acción</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {registros.map(({ facts: r, calc }, i) => (
                      <Fragment key={r.id}><TableRow className={`material-tint ${materialToneClass(i)} text-[13px]`}>
                        <TableCell className="py-2 font-mono text-xs text-muted-foreground" title={r.folio ?? r.id}>
                          {r.folio ?? "—"}
                        </TableCell>
                        <TableCell className="py-2">{nombreCliente(r.cliente_id)}</TableCell>
                        <TableCell className="py-2 font-medium">
                          {r.material_name ?? r.material_code}
                          {duplicados.has(r.id) && (
                            <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800" title="Coincide con otra operación; revisar su origen">
                              Posible duplicado #{duplicados.get(r.id)}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="py-2 text-muted-foreground">{r.family ?? "—"}</TableCell>
                        <TableCell className="py-2 text-right tabular-nums">
                          {r.cantidad.toLocaleString("es-MX", { maximumFractionDigits: 3 })} {r.unidad === "pza" ? "pzas" : "kg"}
                        </TableCell>
                        <TableCell className="py-2 text-right tabular-nums">
                          {calc.estadoPrecio === "pendiente"
                            ? <span className="text-amber-600">pendiente</span>
                            : `$${(r.precio ?? 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/${r.unidad === "pza" ? "pza" : "kg"}`}
                        </TableCell>
                        <TableCell className="py-2 text-right tabular-nums font-medium">
                          {calc.estadoPrecio === "pendiente"
                            ? "—"
                            : `$${calc.valorEconomico.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                        </TableCell>
                        <TableCell className="py-2">{r.proveedor ?? "—"}</TableCell>
                        <TableCell className="py-2">{MONTHS[(r.month - 1)] ?? r.month}</TableCell>
                        <TableCell className="py-2 text-xs text-muted-foreground">
                          {new Date(r.created_at).toLocaleDateString("es-MX")}
                        </TableCell>
                        <TableCell className="py-2 text-xs text-muted-foreground">
                          {new Date(r.created_at).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                        </TableCell>
                        <TableCell className="py-2 text-center whitespace-nowrap">
                          <Button variant="ghost" size="sm" onClick={() => setDetalleId(detalleId === r.id ? null : r.id)}>{detalleId === r.id ? "Ocultar" : "Detalle"}</Button>
                          {estado === "pendiente" && (
                            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={busyId === r.id}
                              onClick={() => run(r.id, () => confirmarRegistro(r.id), "Operación confirmada", "Se confirmó la misma operación; no se creó otra fila.")}>
                              ✓ Confirmar
                            </Button>
                          )}
                          {estado === "anulado" ? (
                            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={busyId === r.id}
                              onClick={() => run(r.id, () => recuperarRegistro(r.id), "Operación recuperada", "Conserva su folio, cliente y datos originales.")}>
                              ↩ Recuperar
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
                              onClick={() => handleAnular(r.id)}
                              disabled={busyId === r.id}
                            >
                              {busyId === r.id ? "..." : "🚫 Anular"}
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                      {detalleId === r.id && <TableRow><TableCell colSpan={12} className="bg-accent/40 text-xs">
                        <div className="flex flex-wrap gap-4">
                          <span>Rendimiento aplicado: {r.unidad === "pza" ? "No aplica" : r.yield_applied === null ? "Pendiente" : `${(r.yield_applied * 100).toFixed(2)}%`}</span>
                          <span>Neto estimado: {r.unidad === "pza" ? "No aplica" : `${fmt2(calc.kgNetos)} kg`}</span>
                          <span>Factor CO₂e: {factor(r.uses_co2, r.factor_co2)}</span><span>Factor energía: {factor(r.uses_energia, r.factor_energia)}</span>
                          <span>Factor agua: {factor(r.uses_agua, r.factor_agua)}</span><span>Factor árboles: {factor(r.uses_arboles, r.factor_arboles)}</span>
                          <span>Versión: {r.factor_version ?? "No registrada"}</span><span>Origen: {r.capture_origin ?? "No registrado"}</span>
                        </div>
                      </TableCell></TableRow>}
                      </Fragment>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        <p className="text-xs text-muted-foreground text-center">
          Registros encontrados: {encontrados.length} · Filas mostradas: {registros.length}

        </p>
        {encontrados.length > POR_PAGINA && <div className="flex items-center justify-center gap-4">
          <Button variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setParam("p", String(pagina - 1))}>Anterior</Button>
          <span className="text-sm">Página {pagina} de {paginas}</span>
          <Button variant="outline" size="sm" disabled={pagina >= paginas} onClick={() => setParam("p", String(pagina + 1))}>Siguiente</Button>
        </div>}
        </>}
      </div>
    </div>
  );
};

export default Registros;
