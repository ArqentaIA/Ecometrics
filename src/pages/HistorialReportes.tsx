import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import Navigation from "@/components/Navigation";
import acLogo from "@/assets/logo-ac-recicladores.png";
import logoImrGris from "@/assets/logo-imr-gris.png";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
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
  const sePuedeAbrir = (r: ReporteRow) => (r.tipo_reporte === "reporte_visual" || r.tipo_reporte === "resumen_ejecutivo") && (r.hash_version ?? 1) >= 2;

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
    resumen_ejecutivo: "Resumen ejecutivo",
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
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-xl font-bold text-foreground">Historial de Reportes</h2>
            <p className="text-sm text-muted-foreground">
              Últimos 100 reportes generados y certificados
            </p>
          </div>
          {canExport && <Button onClick={() => setPreparing(true)}>Preparar reporte</Button>}
          <input
            aria-label="Buscar folio o destinatario"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Buscar folio o destinatario..."
            className="h-9 w-64 rounded-md border border-input bg-background px-3 text-sm"
          />
        </div>

        {error && (
          <div className="rounded-md bg-destructive/10 border border-destructive/20 p-3 text-sm text-destructive">
            {error}
          </div>
        )}

        <Card>
          <CardContent className="p-0">
            {loading ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
                Cargando historial...
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
                Aún no hay reportes generados.
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Folio</TableHead>
                    <TableHead>Fecha de emisión</TableHead>
                    <TableHead>Destinatario</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead className="text-right">Registros</TableHead>
                    <TableHead>Hash</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map(r => (
                    <TableRow key={r.id}>
                      <TableCell className="font-mono text-xs font-semibold">{r.folio}</TableCell>
                      <TableCell className="text-sm">{fmtFecha(r.fecha_generacion)}</TableCell>
                      <TableCell className="text-sm">{destinatario(r.parametros_json)}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{r.tipo_reporte}</TableCell>
                      <TableCell className="text-sm text-right">{r.total_registros}</TableCell>
                      <TableCell className="font-mono text-[11px] text-muted-foreground">
                        {r.hash_sha256.slice(0, 12)}…
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {canExport && sePuedeAbrir(r) && <Button size="sm" onClick={() => setAbierto(r.folio)}>Abrir</Button>}
                        <Button variant="ghost" size="sm" onClick={() => copiar(r.folio, "Folio")}>Copiar folio</Button>
                        <Button variant="outline" size="sm" asChild>
                          <Link to={`/verificar?folio=${encodeURIComponent(r.folio)}`}>Verificar</Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
      {preparing && canExport && <ReportModal onClose={() => { setPreparing(false); setReload(n => n + 1); }} periodLabel={`Acumulado ${new Date().getFullYear()}`} dashYear={new Date().getFullYear()} selectedMonths={null} />}
      {abierto && canExport && <ReportReopenModal folio={abierto} onClose={() => setAbierto(null)} />}
    </div>
  );
};

export default HistorialReportes;
