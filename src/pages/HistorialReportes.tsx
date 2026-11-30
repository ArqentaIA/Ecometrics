import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import Navigation from "@/components/Navigation";
import PageHeader from "@/components/PageHeader";
import { toast } from "@/hooks/use-toast";
import ReportModal from "@/components/ReportModal";
import ReportReopenModal from "@/components/ReportReopenModal";
import { canExportRole } from "@/hooks/useUserRole";

interface ReporteRow {
  id: string;
  folio: string;
  hash_sha256: string;
  tipo_reporte: string;
  fecha_generacion: string;
  total_registros: number;
  parametros_json: any;
  hash_version: number | null;
}

const HistorialReportes = () => {
  const { user, userRole } = useEcoMetrics();
  const canExport = canExportRole(userRole);
  const [preparing, setPreparing] = useState(false);
  const [reload, setReload] = useState(0);
  // El reporte abierto vive en la dirección para poder compartir el enlace
  const [params, setParams] = useSearchParams();
  const abierto = params.get("abrir");
  const setAbierto = (folio: string | null) =>
    setParams(prev => {
      const next = new URLSearchParams(prev);
      if (folio) next.set("abrir", folio); else next.delete("abrir");
      return next;
    }, { replace: true });
  const [rows, setRows] = useState<ReporteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!user) return;
    let cancel = false;
    (async () => {
      setLoading(true);
      setError(null);
      const { data, error } = await supabase
        .from("report_audit_log")
        .select("id, folio, hash_sha256, tipo_reporte, fecha_generacion, total_registros, parametros_json, hash_version")
        .order("fecha_generacion", { ascending: false })
        .limit(100);
      if (cancel) return;
      if (error) setError(error.message);
      else setRows((data ?? []) as ReporteRow[]);
      setLoading(false);
    })();
    return () => { cancel = true; };
  }, [user, reload]);

  const destinatario = (p: any): string =>
    p?.destinatario?.empresa || p?.recipient?.company || p?.cliente || "—";
  /** Solo los reportes visuales que guardaron su contenido pueden abrirse de nuevo */
  const sePuedeAbrir = (r: ReporteRow) => r.tipo_reporte === "reporte_visual" && (r.hash_version ?? 1) >= 2;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(r =>
      r.folio.toLowerCase().includes(q) ||
      destinatario(r.parametros_json).toLowerCase().includes(q)
    );
  }, [rows, search]);

  const fmtFecha = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleString("es-MX", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  };


  const copiar = async (text: string, label: string) => {
    await navigator.clipboard.writeText(text);
    toast({ title: `${label} copiado` });
  };

  const TIPOS: Record<string, string> = {
    corporativo: "Corporativo / ESG",
    regulatorio: "Regulatorio / Auditoría",
    comercial: "Comercial / Proveedores",
    interno: "Interno / Operativo",
    dashboard_export: "Exportación CSV",
    reporte_visual: "Reporte visual",
  };
  const periodo = (p: any) => {
    const y = p?.year ?? p?.dashYear;
    const m = p?.months ?? p?.selectedMonths;
    if (!y) return "—";
    if (!m || m === "all" || (Array.isArray(m) && m.length === 0)) return `Año ${y}`;
    return Array.isArray(m) ? `${m.join(", ")} / ${y}` : `${m} / ${y}`;
  };

  return (
    <div className="min-h-screen">
      <Navigation />

      <main className="irm-page">
        <PageHeader
          module="Reportes"
          title="Historial de reportes emitidos"
          context="Últimos 100 reportes emitidos con folio y huella SHA-256. Las vistas previas no se registran."
          actions={canExport ? (
            <button type="button" onClick={() => setPreparing(true)} className="irm-btn irm-btn-primary">Preparar reporte</button>
          ) : (
            <span className="text-xs text-muted-foreground max-w-[240px]">Preparar y abrir reportes: disponible para Administrador y Dirección.</span>
          )}
        />

        <ol className="irm-panel grid sm:grid-cols-2 lg:grid-cols-4 mb-4 text-sm" aria-label="Etapas de un reporte">
          {[
            ["1", "Preparación", "Tipo, alcance, periodo y destinatario."],
            ["2", "Vista previa", "Sin folio; no se guarda."],
            ["3", "Revisión", "Cifras, unidades y metodología."],
            ["4", "Emisión", "Folio, huella y registro en este historial."],
          ].map(([n, t, d]) => (
            <li key={n} className="px-4 py-3 border-b lg:border-b-0 lg:border-r border-rule last:border-0">
              <span className="text-xs font-semibold text-muted-foreground tabular-nums">Etapa {n}</span>
              <p className="font-semibold">{t}</p>
              <p className="text-xs text-muted-foreground">{d}</p>
            </li>
          ))}
        </ol>

        {error && (
          <div className="irm-alert irm-alert-danger mb-4" role="alert">No se pudo consultar el historial: {error}</div>
        )}

        <section aria-labelledby="hist-tabla" className="irm-panel">
          <div className="irm-panel-head !items-end">
            <h2 id="hist-tabla" className="sr-only">Reportes emitidos</h2>
            <div>
              <label className="irm-label" htmlFor="hist-buscar">Buscar</label>
              <input
                id="hist-buscar"
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Folio o destinatario"
                className="irm-input w-72 max-w-full"
              />
            </div>
            <p className="text-sm text-muted-foreground tabular-nums" role="status">
              {loading ? "Cargando…" : `${filtered.length} de ${rows.length} reportes`}
            </p>
          </div>

          {loading ? (
            <p className="irm-empty" role="status">Cargando historial…</p>
          ) : error ? (
            <p className="irm-empty">No hay datos que mostrar.</p>
          ) : filtered.length === 0 ? (
            <p className="irm-empty">{rows.length === 0 ? "Aún no hay reportes emitidos." : `Ningún reporte coincide con “${search}”.`}</p>
          ) : (
            <div className="irm-table-wrap">
              <table className="irm-table irm-table-stack" style={{ minWidth: 980 }}>
                <thead>
                  <tr>
                    <th>Folio</th>
                    <th>Fecha de emisión</th>
                    <th>Tipo</th>
                    <th>Destinatario</th>
                    <th>Periodo</th>
                    <th className="num">Registros</th>
                    <th>Huella SHA-256</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(r => (
                    <tr key={r.id}>
                      <td data-label="Folio" className="font-mono text-xs font-medium">{r.folio}</td>
                      <td data-label="Fecha de emisión" className="whitespace-nowrap">{fmtFecha(r.fecha_generacion)}</td>
                      <td data-label="Tipo">{TIPOS[r.tipo_reporte] ?? r.tipo_reporte}</td>
                      <td data-label="Destinatario">{destinatario(r.parametros_json)}</td>
                      <td data-label="Periodo">{periodo(r.parametros_json)}</td>
                      <td data-label="Registros" className="num">{r.total_registros}</td>
                      <td data-label="Huella SHA-256" className="font-mono text-xs text-muted-foreground" title={r.hash_sha256}>
                        {r.hash_sha256.slice(0, 12)}…
                      </td>
                      <td data-label="">
                        <div className="flex flex-wrap gap-1.5">
                          {canExport && sePuedeAbrir(r) && (
                            <button className="irm-btn irm-btn-primary irm-btn-sm" onClick={() => setAbierto(r.folio)}>Abrir</button>
                          )}
                          <button className="irm-btn irm-btn-ghost irm-btn-sm" onClick={() => copiar(r.folio, "Folio")}>Copiar folio</button>
                          <Link className="irm-btn irm-btn-secondary irm-btn-sm" to={`/verificar?folio=${encodeURIComponent(r.folio)}`}>Verificar</Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {preparing && canExport && (
        <ReportModal
          onClose={() => { setPreparing(false); setReload(n => n + 1); }}
          periodLabel={`Acumulado ${new Date().getFullYear()}`}
          dashYear={new Date().getFullYear()}
          selectedMonths={null}
        />
      )}
      {abierto && canExport && <ReportReopenModal folio={abierto} onClose={() => setAbierto(null)} />}
    </div>
  );
};

export default HistorialReportes;
