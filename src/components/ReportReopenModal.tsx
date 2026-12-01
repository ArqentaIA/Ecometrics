import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import ReportView from "@/components/ReportView";
import { CLIENT_TYPES } from "@/components/ReportModal";
import { aggregate } from "@/lib/captureCalc";
import { buildMaterialEntries } from "@/lib/materialEntries";
import {
  buildBreakdownGroups, capturesFromReportContent, toBreakdownRows, SIN_CLIENTE_ID, SIN_CLIENTE_LABEL,
} from "@/lib/reportBreakdown";
import { sha256Hex } from "@/lib/reportCertification";
import { downloadReportPdf } from "@/lib/reportPdf";
import type { CatalogMaterial } from "@/lib/calculationEngine";
import ExecutiveReportDoc from "@/components/ejecutiva/ExecutiveReportDoc";
import { EXEC_REPORT_TYPE, executiveFromReportContent } from "@/lib/executiveSummary";

const MONTH_LABELS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const MONTH_SHORT = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

interface Props {
  folio: string;
  onClose: () => void;
}

/**
 * Reabre un reporte emitido a partir de su contenido registrado.
 * No emite ni modifica nada: las cifras se calculan con los valores aplicados guardados.
 */
const ReportReopenModal = ({ folio, onClose }: Props) => {
  const { catalog } = useEcoMetrics();
  const reportRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ["report-reopen", folio],
    queryFn: async () => {
      const [rep, cli] = await Promise.all([
        (supabase.from("report_audit_log") as any)
          .select("folio, hash_sha256, firma_digital, dataset_id, tipo_reporte, fecha_generacion, total_registros, parametros_json, contenido_canonico")
          .eq("folio", folio).maybeSingle(),
        (supabase.from("clientes") as any).select("id, nombre"),
      ]);
      if (rep.error) throw new Error(rep.error.message);
      if (!rep.data) throw new Error("El reporte no es visible para su usuario.");
      const contenido: string | null = rep.data.contenido_canonico ?? null;
      const integro = contenido ? (await sha256Hex(contenido)) === rep.data.hash_sha256 : null;
      const names: Record<string, string> = {};
      ((cli.data ?? []) as { id: string; nombre: string }[]).forEach(c => { names[c.id] = c.nombre; });
      return { reporte: rep.data as Record<string, any>, contenido, integro, names };
    },
  });

  const view = useMemo(() => {
    if (!data?.contenido) return null;
    const catalogMap: Record<string, CatalogMaterial> = {};
    catalog.forEach(m => { catalogMap[m.code] = m; });
    const captures = capturesFromReportContent(data.contenido);
    const rows = toBreakdownRows(captures, catalogMap, data.names);
    const p = data.reporte.parametros_json ?? {};
    const year = Number(p.year) || new Date(data.reporte.fecha_generacion).getFullYear();
    const months: number[] | null = Array.isArray(p.months) && p.months.length > 0 ? p.months.map(Number) : null;
    const periodLabel = !months
      ? `Acumulado ${year}`
      : months.length === 1
        ? `${MONTH_LABELS[months[0] - 1]} ${year}`
        : `${months.map(m => MONTH_SHORT[m - 1]).join(", ")} ${year}`;
    const cliente = !p.filtro_cliente || p.filtro_cliente === "todos"
      ? "Todos"
      : p.filtro_cliente === SIN_CLIENTE_ID ? SIN_CLIENTE_LABEL : (data.names[p.filtro_cliente] ?? "Cliente");
    const material = !p.filtro_material || p.filtro_material === "todos"
      ? "Todos"
      : (catalogMap[p.filtro_material]?.name ?? p.filtro_material);
    return {
      year, periodLabel,
      clientType: CLIENT_TYPES.find(c => c.value === p.clientType)?.label ?? "Reporte",
      totals: aggregate(captures),
      entries: buildMaterialEntries(captures, catalog, {}, false),
      breakdown: buildBreakdownGroups(rows),
      filtersLabel: `Cliente: ${cliente} · Material: ${material} · Mes: ${months && months.length === 1 ? MONTH_LABELS[months[0] - 1] : "Todos"}`,
      recipient: p.destinatario ?? null,
      cert: {
        folio: data.reporte.folio, firma: data.reporte.firma_digital, hash: data.reporte.hash_sha256,
        datasetId: data.reporte.dataset_id, fechaEmision: data.reporte.fecha_generacion,
        totalRegistros: data.reporte.total_registros,
      },
    };
  }, [data, catalog]);

  /** Resumen ejecutivo emitido: se reconstruye solo desde su contenido registrado */
  const ejecutivo = useMemo(() => {
    if (!data?.contenido || data.reporte.tipo_reporte !== EXEC_REPORT_TYPE) return null;
    const names: Record<string, string> = {};
    catalog.forEach(m => { names[m.code] = m.name; });
    return executiveFromReportContent(data.contenido, names);
  }, [data, catalog]);

  const descargar = async () => {
    if (!reportRef.current) return;
    setDownloading(true);
    try { await downloadReportPdf(reportRef.current); } finally { setDownloading(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center sm:pt-8 sm:pb-8 overflow-y-auto win-overlay" role="dialog" aria-modal="true" aria-labelledby="reab-titulo">
      <div className="bg-card rounded-xl shadow-2xl max-w-[960px] w-full mx-4 overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-border">
          <div className="min-w-0">
            <p className="irm-eyebrow">Reporte emitido</p>
            <h2 id="reab-titulo" className="text-lg font-semibold font-mono break-all">{folio}</h2>
          </div>
          <div className="flex gap-2 shrink-0">
            {view && (
              <button onClick={descargar} disabled={downloading} className="irm-btn irm-btn-primary irm-btn-sm">
                {downloading ? "Generando PDF…" : "Descargar PDF"}
              </button>
            )}
            <button onClick={onClose} className="irm-btn irm-btn-secondary irm-btn-sm">Cerrar</button>
          </div>
        </div>

        <div className="p-4">
          {isLoading ? (
            <p className="irm-empty" role="status">Abriendo reporte…</p>
          ) : error ? (
            <p className="irm-alert irm-alert-danger" role="alert">No se pudo abrir el reporte: {(error as Error).message}</p>
          ) : !view ? (
            <p className="irm-alert irm-alert-warn">
              Este reporte se emitió antes de que la plataforma guardara su contenido, por lo que no puede abrirse de nuevo.
              Su folio y huella siguen disponibles en «Verificar».
            </p>
          ) : (
            <>
              <p className={`irm-alert mb-3 ${data?.integro ? "irm-alert-ok" : "irm-alert-danger"}`} role="status">
                {data?.integro
                  ? "Se muestra el contenido registrado al emitir. La huella SHA-256 coincide con la del registro."
                  : "El contenido registrado no coincide con la huella del reporte. No utilice esta copia."}
              </p>
              <div className="border border-border rounded-lg overflow-auto max-h-[70vh] bg-white">
                {ejecutivo ? (
                  <ExecutiveReportDoc ref={reportRef} {...ejecutivo} cert={view.cert} />
                ) : (
                <ReportView
                  ref={reportRef}
                  clientType={view.clientType}
                  periodLabel={view.periodLabel}
                  dashYear={view.year}
                  totals={view.totals}
                  confirmedEntries={view.entries}
                  cert={view.cert}
                  recipient={view.recipient}
                  breakdown={view.breakdown}
                  filtersLabel={view.filtersLabel}
                />
                )}
              </div>
              <p className="irm-note text-center mt-3">
                Abrir un reporte no lo vuelve a emitir: conserva su folio, fecha y huella. Los nombres de materiales y clientes son los vigentes.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default ReportReopenModal;
