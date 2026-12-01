import { useCallback, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import { aggregate, type CalculatedCapture } from "@/lib/captureCalc";
import {
  HASH_VERSION, buildCanonicalDataset, certifyContent, deriveSignature, generateDatasetId, generateFolio,
} from "@/lib/reportCertification";
import { downloadReportPdf } from "@/lib/reportPdf";
import {
  EXEC_REPORT_TYPE, MONTHS_SHORT, SECTION_KEYS, SECTION_LABELS, buildExecutiveSummary, defaultConclusionText,
  periodLabel, type ExecutiveRecipient, type SectionKey,
} from "@/lib/executiveSummary";
import ExecutiveReportDoc from "@/components/ejecutiva/ExecutiveReportDoc";

interface Props {
  clienteId: string;
  clienteNombre: string;
  /** Empresa sugerida para el destinatario (razón social o nombre del cliente) */
  empresaSugerida: string;
  contactoSugerido?: string | null;
  year: number;
  years: number[];
  onYearChange: (year: number) => void;
  initialMonths: number[] | null;
  /** Operaciones confirmadas del cliente en el año elegido y en el anterior */
  current: CalculatedCapture[];
  previous: CalculatedCapture[];
  materialNames: Record<string, string>;
  loading: boolean;
  onClose: () => void;
}

const fieldCls = "mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm";

/** Personalizar → vista previa → emitir → descargar el reporte ejecutivo de un cliente. */
const ExecutiveReportModal = ({
  clienteId, clienteNombre, empresaSugerida, contactoSugerido, year, years, onYearChange, initialMonths,
  current, previous, materialNames, loading, onClose,
}: Props) => {
  const { user } = useEcoMetrics();
  const reportRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<"personalizar" | "preview">("personalizar");
  const [months, setMonths] = useState<number[] | null>(initialMonths);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [sections, setSections] = useState<Set<SectionKey>>(new Set(SECTION_KEYS));
  const [conclusionEdit, setConclusionEdit] = useState<string | null>(null);
  const [recipient, setRecipient] = useState<ExecutiveRecipient>({
    empresa: empresaSugerida, nombre: contactoSugerido ?? "", cargo: "",
  });
  const [generating, setGenerating] = useState(false);
  const [emitError, setEmitError] = useState<string | null>(null);
  const [cert, setCert] = useState<{ folio: string; firma: string; hash: string; datasetId: string; fechaEmision: string; totalRegistros: number } | null>(null);

  const materialOptions = useMemo(() => {
    const map = new Map<string, string>();
    current.forEach(c => map.set(c.facts.material_code, materialNames[c.facts.material_code] ?? c.facts.material_name ?? c.facts.material_code));
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [current, materialNames]);

  const inScope = useCallback(
    (c: CalculatedCapture) => (!months || months.includes(c.facts.month)) && !excluded.has(c.facts.material_code),
    [months, excluded]
  );
  const captures = useMemo(() => current.filter(inScope), [current, inScope]);
  const prevTotals = useMemo(() => aggregate(previous.filter(inScope)), [previous, inScope]);
  const summary = useMemo(
    () => buildExecutiveSummary({ captures, prevTotals, year, months, corte: cert ? new Date(cert.fechaEmision) : new Date(), materialNames }),
    [captures, prevTotals, year, months, materialNames, cert]
  );
  const conclusion = conclusionEdit ?? defaultConclusionText(summary);
  const sectionList = SECTION_KEYS.filter(k => sections.has(k));
  const destinatario: ExecutiveRecipient | null = useMemo(() => {
    const d = { empresa: recipient.empresa.trim(), nombre: recipient.nombre.trim(), cargo: recipient.cargo.trim() };
    return d.empresa || d.nombre || d.cargo ? d : null;
  }, [recipient]);

  const toggleMonth = (m: number) => setMonths(prev => {
    if (!prev) return [m];
    const next = prev.includes(m) ? prev.filter(x => x !== m) : [...prev, m].sort((a, b) => a - b);
    return next.length === 0 ? null : next;
  });
  const toggleMaterial = (code: string) => setExcluded(prev => {
    const next = new Set(prev);
    next.has(code) ? next.delete(code) : next.add(code);
    return next;
  });
  const toggleSection = (k: SectionKey) => setSections(prev => {
    const next = new Set(prev);
    next.has(k) ? next.delete(k) : next.add(k);
    return next;
  });

  const problema = loading
    ? "Cargando operaciones…"
    : captures.length === 0
      ? "No hay operaciones confirmadas con este período y estos materiales."
      : sectionList.length === 0
        ? "Elija al menos una sección para el reporte."
        : null;

  /** Emisión: registra el contenido completo. Si el registro falla, no hay reporte emitido. */
  const emitir = useCallback(async () => {
    if (!user) { setEmitError("Sesión no válida: no se puede emitir."); return; }
    setGenerating(true);
    setEmitError(null);
    try {
      const now = new Date();
      const timestamp = now.toISOString();
      const folio = generateFolio(now);
      const datasetId = generateDatasetId(now);
      const totals = aggregate(captures);
      const parametros = {
        year,
        months: months ?? "all",
        clientType: "ejecutivo",
        filtro_cliente: clienteId,
        cliente_nombre: clienteNombre,
        materiales: excluded.size === 0 ? "todos" : materialOptions.map(m => m[0]).filter(c => !excluded.has(c)),
        secciones: sectionList,
        conclusion,
        estado: "confirmadas",
        ...(destinatario ? { destinatario } : {}),
      };
      const { contenido, hash } = await certifyContent({
        folio, tipoReporte: EXEC_REPORT_TYPE, parametros,
        datasetRows: buildCanonicalDataset(captures),
        totales: { ...totals, periodo_anterior: prevTotals.operaciones > 0 ? prevTotals : null },
        timestamp,
      });
      const firma = deriveSignature(hash, folio);
      const { error } = await (supabase.from("report_audit_log") as any).insert({
        folio, hash_sha256: hash, firma_digital: firma,
        dataset_id: datasetId, tipo_reporte: EXEC_REPORT_TYPE,
        usuario_id: user.id, fecha_generacion: timestamp,
        parametros_json: parametros, total_registros: captures.length,
        contenido_canonico: contenido, hash_version: HASH_VERSION,
      });
      if (error) {
        setEmitError(`No se pudo registrar la emisión: ${error.message}. El reporte NO fue emitido.`);
        return;
      }
      setCert({ folio, firma, hash, datasetId, fechaEmision: timestamp, totalRegistros: captures.length });
    } catch (e: any) {
      setEmitError(`No se pudo emitir el reporte: ${e?.message ?? "error desconocido"}.`);
    } finally {
      setGenerating(false);
    }
  }, [user, captures, prevTotals, year, months, clienteId, clienteNombre, excluded, materialOptions, sectionList, conclusion, destinatario]);

  const descargar = async () => {
    if (!reportRef.current || !cert) return;
    setGenerating(true);
    try { await downloadReportPdf(reportRef.current); } finally { setGenerating(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center sm:pt-8 sm:pb-8 overflow-y-auto win-overlay" role="dialog" aria-modal="true" aria-labelledby="ej-rep-titulo">
      <div className="bg-card rounded-xl shadow-2xl max-w-[980px] w-full mx-2 sm:mx-4 overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border">
          <div className="min-w-0">
            <p className="irm-eyebrow">{step === "personalizar" ? "Paso 1 de 2 · Personalizar" : cert ? "Reporte emitido" : "Paso 2 de 2 · Vista previa"}</p>
            <h2 id="ej-rep-titulo" className="font-heading text-lg font-bold break-words">Reporte de {clienteNombre}</h2>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="text-muted-foreground hover:text-foreground text-2xl leading-none px-2">&times;</button>
        </div>

        {step === "personalizar" ? (
          <div className="p-4 sm:p-6 space-y-6">
            <fieldset>
              <legend className="irm-panel-title mb-2">Período</legend>
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-sm text-muted-foreground" htmlFor="ej-rep-anio">Año</label>
                <select id="ej-rep-anio" value={year} onChange={e => { setExcluded(new Set()); setConclusionEdit(null); onYearChange(Number(e.target.value)); }} className="win-select">
                  {years.map(y => <option key={y} value={y}>{y}</option>)}
                </select>
                <button type="button" onClick={() => setMonths(null)} aria-pressed={months === null}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium border ${months === null ? "bg-primary text-primary-foreground border-primary" : "bg-background border-border hover:bg-accent"}`}>
                  Año completo
                </button>
                {MONTHS_SHORT.map((m, i) => {
                  const on = months?.includes(i + 1) ?? false;
                  return (
                    <button type="button" key={m} onClick={() => toggleMonth(i + 1)} aria-pressed={on}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium border ${on ? "bg-primary text-primary-foreground border-primary" : "bg-background border-border hover:bg-accent"}`}>
                      {m}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <fieldset>
              <legend className="irm-panel-title mb-2">Materiales a incluir</legend>
              {materialOptions.length === 0 ? (
                <p className="irm-note">{loading ? "Cargando materiales…" : `Sin operaciones confirmadas en ${year}.`}</p>
              ) : (
                <>
                  <div className="flex gap-2 mb-2">
                    <button type="button" className="win-btn-standard text-xs" onClick={() => setExcluded(new Set())}>Todos</button>
                    <button type="button" className="win-btn-standard text-xs" onClick={() => setExcluded(new Set(materialOptions.map(m => m[0])))}>Ninguno</button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-1.5">
                    {materialOptions.map(([code, name]) => (
                      <label key={code} className="flex items-center gap-2 text-sm min-w-0">
                        <input type="checkbox" checked={!excluded.has(code)} onChange={() => toggleMaterial(code)} className="h-4 w-4 accent-[hsl(var(--primary))]" />
                        <span className="break-words min-w-0">{name}</span>
                      </label>
                    ))}
                  </div>
                </>
              )}
            </fieldset>

            <fieldset>
              <legend className="irm-panel-title mb-2">Secciones del reporte</legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
                {SECTION_KEYS.map(k => (
                  <label key={k} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={sections.has(k)} onChange={() => toggleSection(k)} className="h-4 w-4 accent-[hsl(var(--primary))]" />
                    {SECTION_LABELS[k]}
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset disabled={!sections.has("conclusion")} className="disabled:opacity-50">
              <legend className="irm-panel-title mb-1">Conclusión y comentarios</legend>
              <p className="irm-note mb-2">Texto sugerido a partir de los datos. Puede ajustarlo; quedará registrado tal como lo deje.</p>
              <label htmlFor="ej-rep-conclusion" className="sr-only">Conclusión y comentarios</label>
              <textarea id="ej-rep-conclusion" rows={7} value={conclusion} onChange={e => setConclusionEdit(e.target.value)} className={`${fieldCls} resize-y`} />
              {conclusionEdit !== null && (
                <button type="button" className="win-btn-standard text-xs mt-2" onClick={() => setConclusionEdit(null)}>Restablecer texto sugerido</button>
              )}
            </fieldset>

            <fieldset>
              <legend className="irm-panel-title mb-1">Destinatario</legend>
              <p className="irm-note mb-2">Opcional. Los campos vacíos no aparecen en el reporte.</p>
              <div className="grid gap-3 md:grid-cols-3">
                <div>
                  <label htmlFor="ej-rep-nombre" className="text-xs font-semibold text-muted-foreground">Nombre</label>
                  <input id="ej-rep-nombre" value={recipient.nombre} onChange={e => setRecipient(r => ({ ...r, nombre: e.target.value }))} placeholder="Ing. Juan Pérez Martínez" maxLength={120} className={fieldCls} />
                </div>
                <div>
                  <label htmlFor="ej-rep-cargo" className="text-xs font-semibold text-muted-foreground">Cargo</label>
                  <input id="ej-rep-cargo" value={recipient.cargo} onChange={e => setRecipient(r => ({ ...r, cargo: e.target.value }))} placeholder="Director de Sustentabilidad" maxLength={120} className={fieldCls} />
                </div>
                <div>
                  <label htmlFor="ej-rep-empresa" className="text-xs font-semibold text-muted-foreground">Empresa</label>
                  <input id="ej-rep-empresa" value={recipient.empresa} onChange={e => setRecipient(r => ({ ...r, empresa: e.target.value }))} maxLength={160} className={fieldCls} />
                </div>
              </div>
            </fieldset>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
              <p className="text-sm" role="status">
                {problema
                  ? <span className="text-destructive font-medium">{problema}</span>
                  : <span className="text-muted-foreground">{periodLabel(year, months)} · {captures.length} operaciones · {summary.materiales.length} materiales</span>}
              </p>
              <div className="flex gap-2">
                <button onClick={onClose} className="win-btn-standard text-sm">Cancelar</button>
                <button onClick={() => { setCert(null); setEmitError(null); setStep("preview"); }} disabled={!!problema}
                  className="win-btn-standard text-sm bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
                  Ver vista previa
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3 px-1">
              {!cert
                ? <button onClick={() => setStep("personalizar")} className="win-btn-standard text-xs">← Volver a personalizar</button>
                : <span />}
              {!cert ? (
                <button onClick={emitir} disabled={generating} className="win-btn-standard text-sm bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
                  {generating ? "Emitiendo…" : "✅ Emitir reporte"}
                </button>
              ) : (
                <button onClick={descargar} disabled={generating} className="win-btn-standard text-sm bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
                  {generating ? "Generando PDF…" : "📥 Descargar PDF"}
                </button>
              )}
            </div>
            <div className="mb-3 px-1 text-xs" role="status">
              {cert
                ? <span className="text-primary font-semibold">Reporte emitido · Folio {cert.folio}. Ya puede descargar el PDF; también queda en Reportes.</span>
                : <span className="text-amber-600 font-semibold">VISTA PREVIA — sin folio. Aún no se ha emitido ni registrado ningún reporte.</span>}
              {emitError && <p className="text-destructive font-semibold mt-1" role="alert">{emitError}</p>}
            </div>
            <div className="border border-border rounded-lg overflow-auto max-h-[70vh] bg-white">
              <ExecutiveReportDoc ref={reportRef} summary={summary} clienteNombre={clienteNombre}
                sections={sectionList} conclusion={conclusion} recipient={destinatario} cert={cert} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ExecutiveReportModal;
