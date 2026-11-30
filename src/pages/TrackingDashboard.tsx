import { useEffect, useMemo, useRef, useState } from "react";
import Navigation from "@/components/Navigation";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";

/* ============================================================
 * TRACKING OPERATIVO — SIMULACIÓN CONTROLADA
 * 100% frontend. Sin backend, sin fetch, sin persistencia.
 * ============================================================ */

type PointStatus = "pendiente" | "en_atencion" | "completado";
type RouteStatus = "programada" | "en_curso" | "pausada" | "finalizada";

interface SimPoint {
  id: string;
  nombre: string;
  material?: string;
  contacto?: string;
  telefono?: string;
  direccion?: string;
  municipio?: string;
  lat: number;
  lng: number;
  status: PointStatus;
}

interface SimRoute {
  id: string;
  nombre: string;
  operador: string;
  status: RouteStatus;
  points: SimPoint[];
  trail: { lat: number; lng: number }[];
  op_lat: number;
  op_lng: number;
}

const MUNICIPIOS_QRO = [
  "Querétaro",
  "El Marqués",
  "Corregidora",
  "San Juan del Río",
  "Pedro Escobedo",
  "Colón",
  "Huimilpan",
];

const CLIENTES_CATALOGO = [
  { nombre: "Recicladora EcoQro", lat: 20.5931, lng: -100.3927, municipio: "Querétaro" },
  { nombre: "Plásticos Industriales del Bajío", lat: 20.6500, lng: -100.4100, municipio: "Querétaro" },
  { nombre: "Reprocesos Sustentables QRO", lat: 20.5500, lng: -100.3500, municipio: "Corregidora" },
  { nombre: "Centro de Acopio El Marqués", lat: 20.7100, lng: -100.2900, municipio: "El Marqués" },
  { nombre: "Reciclados Técnicos Querétaro", lat: 20.5800, lng: -100.4400, municipio: "Querétaro" },
];

const ROUTE_DEFS: Array<{ id: string; nombre: string; operador: string; base: { lat: number; lng: number } }> = [
  { id: "RC-QRO", nombre: "Ruta Centro QRO", operador: "Juan Pérez",  base: { lat: 20.5888, lng: -100.3899 } },
  { id: "RN-QRO", nombre: "Ruta Norte QRO",  operador: "María López", base: { lat: 20.7000, lng: -100.3500 } },
  { id: "RS-QRO", nombre: "Ruta Sur QRO",    operador: "Carlos Ruiz", base: { lat: 20.4500, lng: -100.3800 } },
];

const initialRoutes = (): SimRoute[] =>
  ROUTE_DEFS.map((r) => ({
    id: r.id,
    nombre: r.nombre,
    operador: r.operador,
    status: "programada",
    points: [],
    trail: [],
    op_lat: r.base.lat,
    op_lng: r.base.lng,
  }));

// Nearest neighbor sequencing
function nearestNeighborOrder(start: { lat: number; lng: number }, pts: SimPoint[]): SimPoint[] {
  const remaining = [...pts];
  const ordered: SimPoint[] = [];
  let cur = start;
  while (remaining.length) {
    let bestIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = Math.hypot(remaining[i].lat - cur.lat, remaining[i].lng - cur.lng);
      if (d < bestD) { bestD = d; bestIdx = i; }
    }
    const next = remaining.splice(bestIdx, 1)[0];
    ordered.push(next);
    cur = { lat: next.lat, lng: next.lng };
  }
  return ordered;
}

const TrackingDashboard = () => {
  const [routes, setRoutes] = useState<SimRoute[]>(initialRoutes);
  const [selectedId, setSelectedId] = useState<string>(ROUTE_DEFS[0].id);
  const [clienteSel, setClienteSel] = useState<string>("");
  const [modalOpen, setModalOpen] = useState(false);
  const [counter, setCounter] = useState(1);

  const route = routes.find((r) => r.id === selectedId)!;

  const updateRoute = (id: string, fn: (r: SimRoute) => SimRoute) =>
    setRoutes((rs) => rs.map((r) => (r.id === id ? fn(r) : r)));

  // ---- Simulación de movimiento del operador ----
  const tickRef = useRef<number | null>(null);
  useEffect(() => {
    if (route.status !== "en_curso") return;
    tickRef.current = window.setInterval(() => {
      setRoutes((rs) =>
        rs.map((r) => {
          if (r.id !== selectedId || r.status !== "en_curso") return r;
          // target = primer punto pendiente/en_atencion en orden
          const target = r.points.find((p) => p.status !== "completado");
          let nLat = r.op_lat;
          let nLng = r.op_lng;
          if (target) {
            const dx = target.lat - r.op_lat;
            const dy = target.lng - r.op_lng;
            nLat = r.op_lat + dx * 0.18 + (Math.random() - 0.5) * 0.0008;
            nLng = r.op_lng + dy * 0.18 + (Math.random() - 0.5) * 0.0008;
          }
          // Auto cambio a "en_atencion" si está cerca
          const points = r.points.map((p) => {
            if (p.status === "pendiente") {
              const d = Math.hypot(p.lat - nLat, p.lng - nLng);
              if (d < 0.003) return { ...p, status: "en_atencion" as PointStatus };
            }
            return p;
          });
          return {
            ...r,
            op_lat: nLat,
            op_lng: nLng,
            trail: [...r.trail, { lat: nLat, lng: nLng }].slice(-200),
            points,
          };
        }),
      );
    }, 5000);
    return () => {
      if (tickRef.current) window.clearInterval(tickRef.current);
    };
  }, [route.status, selectedId]);

  // ---- Acciones ----
  const addClienteFromCatalog = (nombre: string) => {
    const tpl = CLIENTES_CATALOGO.find((c) => c.nombre === nombre);
    if (!tpl) return;
    const id = `C-${String(counter).padStart(3, "0")}`;
    setCounter((c) => c + 1);
    updateRoute(selectedId, (r) => {
      const np: SimPoint = {
        id,
        nombre: tpl.nombre,
        lat: tpl.lat + (Math.random() - 0.5) * 0.01,
        lng: tpl.lng + (Math.random() - 0.5) * 0.01,
        municipio: tpl.municipio,
        status: "pendiente",
      };
      const ordered = nearestNeighborOrder({ lat: r.op_lat, lng: r.op_lng }, [...r.points, np]);
      return { ...r, points: ordered };
    });
    toast({ title: "Cliente agregado", description: `${tpl.nombre} (${id})` });
    setClienteSel("");
  };

  const addClienteManual = (data: Omit<SimPoint, "id" | "status">) => {
    const id = `C-${String(counter).padStart(3, "0")}`;
    setCounter((c) => c + 1);
    updateRoute(selectedId, (r) => {
      const np: SimPoint = { ...data, id, status: "pendiente" };
      const ordered = nearestNeighborOrder({ lat: r.op_lat, lng: r.op_lng }, [...r.points, np]);
      return { ...r, points: ordered };
    });
    toast({ title: "Cliente agregado", description: `${data.nombre} (${id})` });
  };

  const setRouteStatus = (st: RouteStatus) => updateRoute(selectedId, (r) => ({ ...r, status: st }));

  const completePoint = (pid: string) =>
    updateRoute(selectedId, (r) => ({
      ...r,
      points: r.points.map((p) => (p.id === pid ? { ...p, status: "completado" } : p)),
    }));

  const completed = route.points.filter((p) => p.status === "completado").length;
  const total = route.points.length;

  const ROUTE_STATUS: Record<RouteStatus, { label: string; cls: string }> = {
    programada: { label: "Programada", cls: "irm-tag-neutral" },
    en_curso: { label: "En curso", cls: "irm-tag-info" },
    pausada: { label: "Pausada", cls: "irm-tag-warn" },
    finalizada: { label: "Finalizada", cls: "irm-tag-ok" },
  };
  const POINT_STATUS: Record<PointStatus, { label: string; cls: string }> = {
    pendiente: { label: "Pendiente", cls: "irm-tag-neutral" },
    en_atencion: { label: "En atención", cls: "irm-tag-warn" },
    completado: { label: "Completada", cls: "irm-tag-ok" },
  };
  const motivoIniciar = route.points.length === 0
    ? "Agregue al menos una parada para iniciar la ruta."
    : route.status === "en_curso" ? "La ruta ya está en curso." : null;

  return (
    <div className="min-h-screen">
      <Navigation />
      <main className="irm-page">
        <PageHeader
          module="Tracking"
          title="Control de rutas"
          context={
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>Logística de recolección · Querétaro</span>
              <span className="irm-tag irm-tag-warn">Modo demostración</span>
            </span>
          }
        />
        <p className="irm-alert irm-alert-info mb-4">
          Las rutas, posiciones y paradas de esta pantalla son datos de demostración: no provienen de una señal GPS y no se guardan.
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[250px_minmax(0,1fr)_330px] gap-4 items-start">
          {/* Rutas */}
          <aside aria-labelledby="trk-rutas" className="irm-panel">
            <div className="irm-panel-head"><h2 id="trk-rutas" className="irm-panel-title">Rutas</h2><span className="text-sm text-muted-foreground tabular-nums">{routes.length}</span></div>
            <ul>
              {routes.map((r) => {
                const done = r.points.filter((p) => p.status === "completado").length;
                const isActive = r.id === selectedId;
                return (
                  <li key={r.id} className="border-b border-rule last:border-b-0">
                    <button
                      onClick={() => setSelectedId(r.id)}
                      aria-pressed={isActive}
                      className={`w-full text-left px-4 py-3 border-l-[3px] ${isActive ? "border-l-primary bg-accent" : "border-l-transparent hover:bg-accent/60"}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold">{r.nombre}</span>
                        <span className="text-xs text-muted-foreground font-mono">{r.id}</span>
                      </div>
                      <p className="text-[13px] text-muted-foreground mt-0.5">Operador: {r.operador}</p>
                      <div className="flex items-center justify-between gap-2 mt-2">
                        <span className={`irm-tag ${ROUTE_STATUS[r.status].cls}`}>{ROUTE_STATUS[r.status].label}</span>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {r.points.length === 0 ? "Sin paradas" : `${done} de ${r.points.length} paradas`}
                        </span>
                      </div>
                      {r.points.length > 0 && (
                        <div className="irm-bar mt-2" aria-hidden="true"><span style={{ width: `${(done / r.points.length) * 100}%` }} /></div>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          {/* Mapa */}
          <section aria-labelledby="trk-mapa" className="irm-panel min-w-0">
            <div className="irm-panel-head">
              <div>
                <h2 id="trk-mapa" className="irm-panel-title">{route.nombre}</h2>
                <p className="irm-note">
                  Operador: {route.operador} · {total === 0 ? "sin paradas" : `${completed} de ${total} paradas completadas`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  className="irm-btn irm-btn-primary irm-btn-sm"
                  disabled={motivoIniciar !== null}
                  onClick={() => { setRouteStatus("en_curso"); toast({ title: "Ruta iniciada", description: route.nombre }); }}
                >
                  {route.status === "pausada" ? "Reanudar ruta" : "Iniciar ruta"}
                </button>
                <button
                  className="irm-btn irm-btn-secondary irm-btn-sm"
                  disabled={route.status !== "en_curso"}
                  title={route.status !== "en_curso" ? "Solo se puede pausar una ruta en curso" : undefined}
                  onClick={() => { setRouteStatus("pausada"); toast({ title: "Ruta pausada", description: route.nombre }); }}
                >
                  Pausar
                </button>
                <button
                  className="irm-btn irm-btn-danger irm-btn-sm"
                  disabled={route.status === "finalizada" || route.status === "programada"}
                  title={route.status === "programada" ? "La ruta aún no se ha iniciado" : route.status === "finalizada" ? "La ruta ya está finalizada" : undefined}
                  onClick={() => { setRouteStatus("finalizada"); toast({ title: "Ruta finalizada", description: route.nombre }); }}
                >
                  Finalizar
                </button>
              </div>
            </div>
            {motivoIniciar && route.status !== "en_curso" && (
              <p className="text-xs text-warning font-medium px-4 py-2 border-b border-rule">{motivoIniciar}</p>
            )}
            <SimMap route={route} />
            <dl className="grid grid-cols-2 md:grid-cols-4 text-sm border-t border-border">
              {[
                ["Estado", ROUTE_STATUS[route.status].label],
                ["Posición (demostración)", `${route.op_lat.toFixed(4)}, ${route.op_lng.toFixed(4)}`],
                ["Señal", "Sin señal GPS conectada"],
                ["Actualización", route.status === "en_curso" ? "Cada 5 s mientras está en curso" : "Detenida"],
              ].map(([l, val]) => (
                <div key={l} className="px-4 py-2.5 border-r border-rule last:border-r-0">
                  <dt className="text-xs text-muted-foreground">{l}</dt>
                  <dd className="font-medium tabular-nums">{val}</dd>
                </div>
              ))}
            </dl>
          </section>

          {/* Plan de paradas */}
          <aside aria-labelledby="trk-paradas" className="irm-panel lg:col-span-2 xl:col-span-1">
            <div className="irm-panel-head">
              <h2 id="trk-paradas" className="irm-panel-title">Plan de paradas</h2>
              <span className="text-sm text-muted-foreground tabular-nums">{total}</span>
            </div>
            <div className="p-4 border-b border-border space-y-2">
              <span className="irm-label">Agregar parada a {route.nombre}</span>
              <Select value={clienteSel} onValueChange={(v) => { setClienteSel(v); addClienteFromCatalog(v); }}>
                <SelectTrigger aria-label="Cliente del catálogo"><SelectValue placeholder="Elegir cliente del catálogo…" /></SelectTrigger>
                <SelectContent>
                  {CLIENTES_CATALOGO.map((c) => (
                    <SelectItem key={c.nombre} value={c.nombre}>{c.nombre}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <button onClick={() => setModalOpen(true)} className="irm-btn irm-btn-secondary w-full">Agregar cliente nuevo</button>
            </div>
            {route.points.length === 0 ? (
              <p className="irm-empty">Esta ruta no tiene paradas. Agregue un cliente para planearla.</p>
            ) : (
              <ol className="md:grid md:grid-cols-2 xl:block">
                {route.points.map((p, idx) => (
                  <li key={p.id} className="flex gap-3 px-4 py-3 border-b border-rule">
                    <span className="shrink-0 w-7 h-7 flex items-center justify-center border border-foreground text-sm font-semibold tabular-nums" aria-hidden="true">{idx + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{p.nombre}</p>
                      <p className="text-xs text-muted-foreground">
                        {p.id} · {p.municipio ?? "Municipio no registrado"}{p.material ? ` · ${p.material}` : ""}
                      </p>
                      {(p.direccion || p.contacto || p.telefono) && (
                        <p className="text-xs text-muted-foreground">{[p.direccion, p.contacto, p.telefono].filter(Boolean).join(" · ")}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-2 mt-2">
                        <span className={`irm-tag ${POINT_STATUS[p.status].cls}`}>{POINT_STATUS[p.status].label}</span>
                        {p.status !== "completado" && (
                          <button className="irm-btn irm-btn-secondary irm-btn-sm" onClick={() => completePoint(p.id)}>Marcar completada</button>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </aside>
        </div>
      </main>

      {/* Modal Agregar Cliente */}
      <AddClienteModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        onSave={addClienteManual}
      />
    </div>
  );
};

/* ============================================================
 * Mapa SVG simulado
 * ============================================================ */
const SimMap = ({ route }: { route: SimRoute }) => {
  const { points, trail, op_lat, op_lng } = route;

  const { project, viewBox, linePath, trailPath } = useMemo(() => {
    const allLats = [op_lat, ...points.map((p) => p.lat), ...trail.map((t) => t.lat)];
    const allLngs = [op_lng, ...points.map((p) => p.lng), ...trail.map((t) => t.lng)];
    const minLat = Math.min(...allLats) - 0.02;
    const maxLat = Math.max(...allLats) + 0.02;
    const minLng = Math.min(...allLngs) - 0.02;
    const maxLng = Math.max(...allLngs) + 0.02;
    const W = 1000, H = 600;
    const proj = (lat: number, lng: number) => ({
      x: ((lng - minLng) / (maxLng - minLng || 1)) * W,
      y: H - ((lat - minLat) / (maxLat - minLat || 1)) * H,
    });
    const linePath = points
      .map((p, i) => {
        const { x, y } = proj(p.lat, p.lng);
        return `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(" ");
    const trailPath = trail
      .map((t, i) => {
        const { x, y } = proj(t.lat, t.lng);
        return `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(" ");
    return { project: proj, viewBox: `0 0 ${W} ${H}`, linePath, trailPath };
  }, [points, trail, op_lat, op_lng]);

  return (
    <div className="relative overflow-hidden bg-muted" style={{ height: "clamp(340px, 56vh, 620px)" }}>
      {/* Mapa real por zona (OpenStreetMap embed centrado en el promedio de puntos) */}
      {(() => {
        const centerLat = points.length ? points.reduce((s, p) => s + p.lat, 0) / points.length : op_lat;
        const centerLng = points.length ? points.reduce((s, p) => s + p.lng, 0) / points.length : op_lng;
        // Span ajustable según ruta: rutas más amplias usan mayor span
        const span = route.id === "RC-QRO" ? 0.05 : 0.09;
        const minLng = centerLng - span;
        const maxLng = centerLng + span;
        const minLat = centerLat - span * 0.6;
        const maxLat = centerLat + span * 0.6;
        const bbox = `${minLng.toFixed(5)},${minLat.toFixed(5)},${maxLng.toFixed(5)},${maxLat.toFixed(5)}`;
        return (
          <iframe
            key={route.id}
            title={`Mapa ${route.nombre}`}
            src={`https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik`}
            className="absolute inset-0 w-full h-full pointer-events-none border-0"
            style={{ filter: "grayscale(1) contrast(0.92)" }}
            loading="lazy"
          />
        );
      })()}
      {/* Velo claro para legibilidad de la capa SVG superior */}
      <div className="absolute inset-0 bg-white/30 pointer-events-none" />
      <svg className="relative w-full h-full" viewBox={viewBox} preserveAspectRatio="xMidYMid meet">

        {/* Línea de ruta optimizada */}
        {points.length > 1 && (
          <path d={linePath} fill="none" stroke="#2F5542" strokeWidth="3" strokeDasharray="8 6" />
        )}
        {/* Trayectoria del operador */}
        {trail.length > 1 && (
          <path d={trailPath} fill="none" stroke="#1F4E8C" strokeWidth="3" />
        )}

        {/* Puntos cliente */}
        {points.map((p, idx) => {
          const { x, y } = project(p.lat, p.lng);
          const color = p.status === "completado" ? "#2F5542" : p.status === "en_atencion" ? "#855400" : "#566166";
          return (
            <g key={p.id}>
              <title>{`${idx + 1}. ${p.nombre} (${p.id})`}</title>
              <rect x={x - 12} y={y - 12} width="24" height="24" fill={color} stroke="white" strokeWidth="2" />
              <text x={x} y={y + 5} textAnchor="middle" fontSize="14" fontWeight="700" fill="white">{idx + 1}</text>
              <text x={x} y={y - 18} textAnchor="middle" fontSize="13" fontWeight="600" fill="#171D1F" stroke="white" strokeWidth="3" paintOrder="stroke">
                {p.nombre}
              </text>
            </g>
          );
        })}

        {/* Posición del operador (demostración) */}
        {(() => {
          const { x, y } = project(op_lat, op_lng);
          return (
            <g>
              <title>Posición del operador (demostración)</title>
              <circle cx={x} cy={y} r="11" fill="#1F4E8C" stroke="white" strokeWidth="3" />
              <circle cx={x} cy={y} r="3.5" fill="white" />
            </g>
          );
        })()}
      </svg>

      <div className="absolute bottom-0 left-0 bg-card border-t border-r border-border px-3 py-2 text-xs">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: "#1F4E8C" }} /> Operador</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5" style={{ background: "#566166" }} /> Pendiente</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5" style={{ background: "#855400" }} /> En atención</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5" style={{ background: "#2F5542" }} /> Completada</span>
          <span className="text-muted-foreground">Los números indican el orden de parada</span>
        </div>
      </div>
    </div>
  );
};

/* ============================================================
 * Modal: Agregar Cliente
 * ============================================================ */
const AddClienteModal = ({
  open,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSave: (data: Omit<SimPoint, "id" | "status">) => void;
}) => {
  const [nombre, setNombre] = useState("");
  const [material, setMaterial] = useState("");
  const [contacto, setContacto] = useState("");
  const [telefono, setTelefono] = useState("");
  const [direccion, setDireccion] = useState("");
  const [municipio, setMunicipio] = useState("Querétaro");
  const [lat, setLat] = useState("20.5888");
  const [lng, setLng] = useState("-100.3899");

  const reset = () => {
    setNombre(""); setMaterial(""); setContacto(""); setTelefono("");
    setDireccion(""); setMunicipio("Querétaro");
    setLat("20.5888"); setLng("-100.3899");
  };

  const handleSave = () => {
    if (!nombre.trim()) {
      toast({ title: "Nombre requerido", variant: "destructive" });
      return;
    }
    onSave({
      nombre: nombre.trim(),
      material: material.trim() || undefined,
      contacto: contacto.trim() || undefined,
      telefono: telefono.trim() || undefined,
      direccion: direccion.trim() || undefined,
      municipio,
      lat: parseFloat(lat) || 20.5888,
      lng: parseFloat(lng) || -100.3899,
    });
    reset();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Agregar cliente a la ruta</DialogTitle>
          <p className="text-xs text-muted-foreground">Modo demostración: la parada no se guarda al salir de la pantalla.</p>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <label className="irm-label">Nombre empresa</label>
            <Input value={nombre} onChange={(e) => setNombre(e.target.value)} />
          </div>
          <div>
            <label className="irm-label">Tipo de material</label>
            <Input value={material} onChange={(e) => setMaterial(e.target.value)} placeholder="PET, HDPE, Cartón..." />
          </div>
          <div>
            <label className="irm-label">Contacto</label>
            <Input value={contacto} onChange={(e) => setContacto(e.target.value)} />
          </div>
          <div>
            <label className="irm-label">Teléfono</label>
            <Input value={telefono} onChange={(e) => setTelefono(e.target.value)} />
          </div>
          <div>
            <label className="irm-label">Municipio</label>
            <Select value={municipio} onValueChange={setMunicipio}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {MUNICIPIOS_QRO.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-2">
            <label className="irm-label">Dirección</label>
            <Input value={direccion} onChange={(e) => setDireccion(e.target.value)} />
          </div>
          <div>
            <label className="irm-label">Latitud</label>
            <Input value={lat} onChange={(e) => setLat(e.target.value)} />
          </div>
          <div>
            <label className="irm-label">Longitud</label>
            <Input value={lng} onChange={(e) => setLng(e.target.value)} />
          </div>
          <div className="col-span-2">
            <label className="irm-label">Estado</label>
            <Input value="Querétaro" disabled />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={handleSave}>Agregar a la ruta</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default TrackingDashboard;
