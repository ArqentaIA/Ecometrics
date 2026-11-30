import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import Navigation from "@/components/Navigation";
import PageHeader from "@/components/PageHeader";
import { toast } from "@/hooks/use-toast";

interface ReporteRow {
  id: string;
  folio: string;
  hash_sha256: string;
  tipo_reporte: string;
  fecha_generacion: string;
  total_registros: number;
  parametros_json: any;
}

const HistorialReportes = () => {
  const { user } = useEcoMetrics();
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
        .select("id, folio, hash_sha256, tipo_reporte, fecha_generacion, total_registros, parametros_json")
        .order("fecha_generacion", { ascending: false })
        .limit(100);
      if (cancel) return;
      if (error) setError(error.message);
      else setRows((data ?? []) as ReporteRow[]);
      setLoading(false);
    })();
    return () => { cancel = true; };
  }, [user]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(r =>
      r.folio.toLowerCase().includes(q) ||
      (r.parametros_json?.recipient?.company ?? "").toLowerCase().includes(q) ||
      (r.parametros_json?.cliente ?? "").toLowerCase().includes(q)
    );
  }, [rows, search]);

  const fmtFecha = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleString("es-MX", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  };

  const destinatario = (p: any) =>
    p?.recipient?.company || p?.cliente || "—";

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
          actions={
            <Link to="/dashboard" className="irm-btn irm-btn-primary">Preparar reporte en Dashboard</Link>
          }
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
    </div>
  );
};

export default HistorialReportes;
