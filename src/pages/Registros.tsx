import { useEffect, useState, useMemo, useCallback } from "react";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import {
  useRegistrosStore, estadoDe, totalesConfirmados, idsPosiblesDuplicados,
  MAX_FILAS_MOSTRADAS, type EstadoRegistro,
} from "@/stores/useRegistrosStore";
import { kgToTon } from "@/lib/captureCalc";
import Navigation from "@/components/Navigation";
import HeaderLogos from "@/components/HeaderLogos";
import acLogo from "@/assets/logo-ac-recicladores.png";
import logoImrGris from "@/assets/logo-imr-gris.png";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { formatKPI } from "@/lib/calculationEngine";

const MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

const ESTADOS: { value: EstadoRegistro; label: string }[] = [
  { value: "confirmado", label: "Confirmados" },
  { value: "pendiente", label: "Pendientes de confirmar" },
  { value: "anulado", label: "Anulados" },
];

const Registros = () => {
  const { user, catalog, userRole } = useEcoMetrics();
  const {
    operaciones, loading, loaded, error, undoStack, lastQueryAt,
    cargarRegistros, anularRegistro, recuperarRegistro, confirmarRegistro,
  } = useRegistrosStore();

  const [dashYear, setDashYear] = useState(new Date().getFullYear());
  const [estado, setEstado] = useState<EstadoRegistro>("confirmado");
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
  const encontrados = useMemo(() => operaciones.filter(o => estadoDe(o.facts) === estado), [operaciones, estado]);
  const registros = useMemo(() => encontrados.slice(0, MAX_FILAS_MOSTRADAS), [encontrados]);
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
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-foreground font-[var(--font-heading)]">Registros</h1>
            <p className="text-sm text-muted-foreground">
              Total del periodo {dashYear}: {loaded ? `${kpis.operaciones} operaciones confirmadas` : "cargando…"} · Alcance: {isGlobalRole ? "todos los usuarios visibles" : "mis capturas"}
            </p>
            <p className="text-xs text-muted-foreground">
              {lastQueryAt ? `Última consulta: ${lastQueryAt.toLocaleString("es-MX")}` : "Sin consulta completada"}
              {lastOperationAt ? ` · Última operación registrada: ${lastOperationAt.toLocaleString("es-MX")}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-4">
            {undoStack.length > 0 && (
              <Button variant="outline" size="sm" onClick={handleRestore} disabled={restoring}>
                ↩ Deshacer ({undoStack.length})
              </Button>
            )}
            <select
              value={estado}
              onChange={e => setEstado(e.target.value as EstadoRegistro)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              aria-label="Estado de las operaciones"
            >
              {ESTADOS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <select
              value={dashYear}
              onChange={e => setDashYear(Number(e.target.value))}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              {[2024, 2025, 2026, 2027].map(y => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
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
                    {registros.map(({ facts: r, calc }) => (
                      <TableRow key={r.id} className="text-[13px]">
                        <TableCell className="py-2 font-mono text-xs text-muted-foreground" title={r.folio ?? r.id}>
                          {r.folio ?? "—"}
                        </TableCell>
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
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        <p className="text-xs text-muted-foreground text-center">
          Registros encontrados: {encontrados.length} · Filas mostradas: {registros.length}
          {encontrados.length > registros.length ? ` (las ${MAX_FILAS_MOSTRADAS} más recientes)` : ""}
        </p>
      </div>
    </div>
  );
};

export default Registros;
