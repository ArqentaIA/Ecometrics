import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useTrackingStore } from "@/stores/useTrackingStore";
import { toast } from "@/hooks/use-toast";

const TrackingOperator = () => {
  const [params] = useSearchParams();
  const ruta_id = params.get("ruta_id") ?? "R-001";
  const token = params.get("token") ?? "";

  const route = useTrackingStore((s) => s.routes.find((r) => r.id === ruta_id));
  const startRoute = useTrackingStore((s) => s.startRoute);
  const finishRoute = useTrackingStore((s) => s.finishRoute);
  const pushLocation = useTrackingStore((s) => s.pushLocation);
  const setPointStatus = useTrackingStore((s) => s.setPointStatus);
  const setEvidence = useTrackingStore((s) => s.setEvidence);

  const intervalRef = useRef<number | null>(null);
  const [simIndex, setSimIndex] = useState(0);

  const currentPoint = useMemo(
    () => route?.points.find((p) => p.status !== "completado"),
    [route],
  );

  // Mock GPS: walk from previous toward currentPoint, every 5s for demo (real spec: 60s)
  useEffect(() => {
    if (!route || route.status !== "en_transito" && route.status !== "en_proceso") return;
    if (!currentPoint) return;

    const startLat = route.current_lat ?? route.points[0].lat - 0.01;
    const startLng = route.current_lng ?? route.points[0].lng - 0.01;

    intervalRef.current = window.setInterval(() => {
      setSimIndex((i) => i + 1);
      const last = useTrackingStore.getState().routes.find((r) => r.id === ruta_id);
      const lat0 = last?.current_lat ?? startLat;
      const lng0 = last?.current_lng ?? startLng;
      const dx = currentPoint.lat - lat0;
      const dy = currentPoint.lng - lng0;
      const step = 0.18;
      pushLocation(ruta_id, {
        lat: lat0 + dx * step + (Math.random() - 0.5) * 0.0008,
        lng: lng0 + dy * step + (Math.random() - 0.5) * 0.0008,
        timestamp: Date.now(),
      });
    }, 5000);
    return () => {
      if (intervalRef.current) window.clearInterval(intervalRef.current);
    };
  }, [route?.status, currentPoint?.id, ruta_id]);

  if (!route) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="text-center">
          <p className="text-lg font-semibold">Ruta no encontrada</p>
          <p className="text-sm text-muted-foreground mt-1">ruta_id: {ruta_id}</p>
        </div>
      </div>
    );
  }

  const lastUpdateMin = route.last_update
    ? Math.max(0, Math.round((Date.now() - route.last_update) / 60000))
    : null;

  const statusLabel = {
    programada: "Programada",
    en_transito: "En tránsito",
    en_proceso: "En proceso",
    finalizada: "Finalizada",
  }[route.status];
  const statusCls = {
    programada: "irm-tag-neutral",
    en_transito: "irm-tag-info",
    en_proceso: "irm-tag-warn",
    finalizada: "irm-tag-ok",
  }[route.status];
  const POINT: Record<string, { label: string; cls: string }> = {
    pendiente: { label: "Pendiente", cls: "irm-tag-neutral" },
    en_atencion: { label: "En atención", cls: "irm-tag-warn" },
    completado: { label: "Completada", cls: "irm-tag-ok" },
  };

  return (
    <div className="min-h-screen">
      <div className="h-1.5 bg-nav" />
      <main className="max-w-md mx-auto px-4 pb-10">
        <header className="pt-5 pb-4">
          <p className="irm-eyebrow mb-1">IRM Circular Intelligence · Tracking</p>
          <h1 className="text-[26px] leading-tight font-semibold">{route.nombre}</h1>
          <p className="text-sm text-muted-foreground mt-1">Operador: {route.operador}</p>
          <span className="irm-tag irm-tag-warn mt-2">Modo demostración</span>
        </header>

        <section className="irm-panel mb-4">
          <dl className="irm-dl">
            <div><dt>Estado</dt><dd><span className={`irm-tag ${statusCls}`}>{statusLabel}</span></dd></div>
            <div>
              <dt>Última posición</dt>
              <dd className="!font-medium">{lastUpdateMin !== null ? `hace ${lastUpdateMin} min (demostración)` : "Sin posición registrada"}</dd>
            </div>
          </dl>
        </section>

        {route.status === "programada" && (
          <button
            className="irm-btn irm-btn-primary w-full !min-h-[52px] text-base"
            onClick={() => {
              startRoute(route.id);
              pushLocation(route.id, {
                lat: route.points[0].lat - 0.008,
                lng: route.points[0].lng - 0.008,
                timestamp: Date.now(),
              });
              toast({ title: "Ruta iniciada", description: "Posición de demostración activa." });
            }}
          >
            Iniciar ruta
          </button>
        )}

        {(route.status === "en_transito" || route.status === "en_proceso") && (
          <div className="space-y-3">
            <section className="irm-panel p-4">
              <p className="irm-label">Próxima parada</p>
              {currentPoint ? (
                <>
                  <p className="text-lg font-semibold">{currentPoint.nombre}</p>
                  <p className="text-xs text-muted-foreground">{currentPoint.centro_id} · {currentPoint.lat.toFixed(4)}, {currentPoint.lng.toFixed(4)}</p>

                  <div className="grid grid-cols-1 gap-2 mt-4">
                    {currentPoint.status === "pendiente" && (
                      <button
                        className="irm-btn irm-btn-primary !min-h-[48px]"
                        onClick={() => {
                          setPointStatus(route.id, currentPoint.id, "en_atencion");
                          toast({ title: "Llegada registrada" });
                        }}
                      >
                        Registrar llegada
                      </button>
                    )}
                    {currentPoint.status === "en_atencion" && (
                      <>
                        <button
                          className="irm-btn irm-btn-secondary !min-h-[48px]"
                          onClick={() => {
                            setEvidence(route.id, currentPoint.id, `mock://photo-${Date.now()}.jpg`);
                            toast({ title: "Evidencia marcada", description: "Demostración: no se sube ningún archivo." });
                          }}
                        >
                          {currentPoint.evidencia_url ? "Evidencia marcada" : "Marcar evidencia"}
                        </button>
                        <button
                          className="irm-btn irm-btn-primary !min-h-[48px]"
                          disabled={!currentPoint.evidencia_url}
                          onClick={() => {
                            setPointStatus(route.id, currentPoint.id, "completado");
                            toast({ title: "Parada completada" });
                          }}
                        >
                          Completar parada
                        </button>
                        {!currentPoint.evidencia_url && (
                          <p className="text-xs text-warning font-medium">Marque la evidencia para poder completar la parada.</p>
                        )}
                      </>
                    )}
                  </div>
                </>
              ) : (
                <p className="text-sm">Todas las paradas están completadas.</p>
              )}
            </section>

            <button
              className="irm-btn irm-btn-danger w-full !min-h-[48px]"
              onClick={() => {
                finishRoute(route.id);
                toast({ title: "Ruta finalizada" });
              }}
            >
              Finalizar ruta
            </button>
          </div>
        )}

        {route.status === "finalizada" && (
          <div className="irm-alert irm-alert-ok">
            <p className="font-semibold">Ruta finalizada</p>
            <p className="text-sm mt-0.5">
              {route.points.filter((p) => p.status === "completado").length} de {route.points.length} paradas completadas
            </p>
          </div>
        )}

        <section className="irm-panel mt-5">
          <div className="irm-panel-head"><h2 className="irm-panel-title">Plan de paradas</h2><span className="text-sm text-muted-foreground tabular-nums">{route.points.length}</span></div>
          <ol>
            {route.points.map((p, idx) => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-3 border-b border-rule last:border-b-0">
                <span className="shrink-0 w-7 h-7 flex items-center justify-center border border-foreground text-sm font-semibold tabular-nums" aria-hidden="true">{idx + 1}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{p.nombre}</p>
                  <p className="text-xs text-muted-foreground">{p.centro_id}</p>
                </div>
                <span className={`irm-tag ${POINT[p.status]?.cls ?? "irm-tag-neutral"}`}>{POINT[p.status]?.label ?? p.status}</span>
              </li>
            ))}
          </ol>
        </section>

        <p className="text-center text-xs text-muted-foreground mt-5">Ruta {route.id}{token ? " · acceso por enlace" : ""}</p>
      </main>
    </div>
  );
};

export default TrackingOperator;
