import { useState, useRef, useCallback, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import {
  generateFolio, generateDatasetId, certifyContent, HASH_VERSION,
  deriveSignature, buildCanonicalDataset,
} from "@/lib/reportCertification";
import { aggregate } from "@/lib/captureCalc";
import { buildMaterialEntries } from "@/lib/materialEntries";
import { esPorPieza } from "@/lib/calculationEngine";
import ReportView, { type BreakdownGroupView } from "@/components/ReportView";
import { useReportBreakdown, type BreakdownRow } from "@/hooks/useReportBreakdown";
import type { MaterialEntry, KPITotals } from "@/context/EcoMetricsContext";
import html2canvas from "html2canvas-pro";
import { jsPDF } from "jspdf";

const CLIENT_TYPES = [
  { value: "corporativo", label: "Corporativo / ESG" },
  { value: "regulatorio", label: "Regulatorio / Auditoría" },
  { value: "comercial", label: "Comercial / Proveedores" },
  { value: "interno", label: "Interno / Operativo" },
];

const MONTH_LABELS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

const ALL = "__ALL__";

interface ReportModalProps {
  onClose: () => void;
  periodLabel: string;
  dashYear: number;
  selectedMonths: number[] | null;
  totals: KPITotals;
  confirmedEntries: MaterialEntry[];
}

export interface ReportRecipient {
  empresa: string;
  direccion: string;
  rfc: string;
  atencion: string;
}

const RFC_RE = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/;

const ReportModal = ({ onClose, periodLabel, dashYear, selectedMonths, totals, confirmedEntries }: ReportModalProps) => {
  const { user, catalog } = useEcoMetrics();
  const [emitError, setEmitError] = useState<string | null>(null);
  const [clientType, setClientType] = useState("corporativo");
  const [step, setStep] = useState<"select" | "recipient" | "preview">("select");
  const [generating, setGenerating] = useState(false);
  const [recipient, setRecipient] = useState<ReportRecipient>({ empresa: "", direccion: "", rfc: "", atencion: "" });
  const [frozenRecipient, setFrozenRecipient] = useState<ReportRecipient | null>(null);
  const [cert, setCert] = useState<{
    folio: string; firma: string; hash: string; datasetId: string;
    fechaEmision: string; totalRegistros: number;
  } | null>(null);
  const reportRef = useRef<HTMLDivElement>(null);

  // ---- Filtros del reporte (heredan del dashboard, ajustables aquí) ----
  const { rows: allRows, loading: rowsLoading, loaded: rowsLoaded, error: rowsError } = useReportBreakdown(dashYear, true);
  const [fCliente, setFCliente] = useState<string>(ALL);
  const [fMaterial, setFMaterial] = useState<string>(ALL);
  const [fMes, setFMes] = useState<string>(
    selectedMonths && selectedMonths.length === 1 ? String(selectedMonths[0]) : ALL
  );

  // Base: hereda los meses seleccionados en el dashboard
  const baseRows = useMemo(
    () => (selectedMonths ? allRows.filter(r => selectedMonths.includes(r.month)) : allRows),
    [allRows, selectedMonths]
  );

  const clienteOptions = useMemo(() => {
    const map = new Map<string, string>();
    baseRows.forEach(r => map.set(r.clienteId, r.clienteNombre));
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [baseRows]);

  const materialOptions = useMemo(() => {
    const map = new Map<string, string>();
    baseRows
      .filter(r => fCliente === ALL || r.clienteId === fCliente)
      .forEach(r => map.set(r.materialCode, r.materialName));
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [baseRows, fCliente]);

  const mesOptions = useMemo(() => {
    const set = new Set<number>();
    baseRows
      .filter(r => (fCliente === ALL || r.clienteId === fCliente) && (fMaterial === ALL || r.materialCode === fMaterial))
      .forEach(r => set.add(r.month));
    return [...set].sort((a, b) => a - b);
  }, [baseRows, fCliente, fMaterial]);

  const filteredRows: BreakdownRow[] = useMemo(
    () =>
      baseRows.filter(
        r =>
          (fCliente === ALL || r.clienteId === fCliente) &&
          (fMaterial === ALL || r.materialCode === fMaterial) &&
          (fMes === ALL || r.month === Number(fMes))
      ),
    [baseRows, fCliente, fMaterial, fMes]
  );

  const filtersActive = fCliente !== ALL || fMaterial !== ALL || fMes !== ALL;
  const useBreakdown = rowsLoaded;

  const filtersLabel = useMemo(() => {
    const parts: string[] = [];
    parts.push(`Cliente: ${fCliente === ALL ? "Todos" : (clienteOptions.find(c => c[0] === fCliente)?.[1] ?? "—")}`);
    parts.push(`Material: ${fMaterial === ALL ? "Todos" : (materialOptions.find(m => m[0] === fMaterial)?.[1] ?? "—")}`);
    parts.push(`Mes: ${fMes === ALL ? "Todos" : MONTH_LABELS[Number(fMes) - 1]}`);
    return parts.join(" · ");
  }, [fCliente, fMaterial, fMes, clienteOptions, materialOptions]);

  // Agrupación cliente → (material, mes)
  const breakdown: BreakdownGroupView[] = useMemo(() => {
    const groups = new Map<string, BreakdownGroupView>();
    const agg = new Map<string, { g: string; row: BreakdownRow; kg: number; netos: number; co2: number; energia: number; agua: number; arboles: number; economic: number }>();

    filteredRows.forEach(r => {
      const key = `${r.clienteNombre}||${r.materialCode}||${r.month}`;
      const prev = agg.get(key);
      const isBattery = esPorPieza(r.material);
      const valid = r.kpis.impacto_valido;
      const item = prev ?? { g: r.clienteNombre, row: r, kg: 0, netos: 0, co2: 0, energia: 0, agua: 0, arboles: 0, economic: 0 };
      item.kg += r.kgBrutos;
      item.netos += r.kpis.kg_netos;
      if (valid && r.kpis.uses_co2) item.co2 += r.kpis.co2;
      if (valid && r.kpis.uses_energia) item.energia += r.kpis.energia;
      if (valid && r.kpis.uses_agua) item.agua += r.kpis.agua;
      if (valid && r.kpis.uses_arboles) item.arboles += r.kpis.arboles;
      item.economic += r.kpis.economic_impact;
      agg.set(key, item);
    });

    [...agg.values()]
      .sort((a, b) =>
        a.g.localeCompare(b.g) ||
        a.row.materialName.localeCompare(b.row.materialName) ||
        a.row.month - b.row.month
      )
      .forEach(item => {
        const r = item.row;
        const isBattery = esPorPieza(r.material);
        const valid = r.kpis.impacto_valido;
        let g = groups.get(item.g);
        if (!g) {
          g = { clienteNombre: item.g, rows: [], totals: { kgBrutos: 0, piezas: 0, kgNetos: 0, co2: 0, energia: 0, agua: 0, arboles: 0, economic: 0 } };
          groups.set(item.g, g);
        }
        g.rows.push({
          unidad: isBattery ? "pza" : "kg",
          materialName: r.materialName,
          materialCode: r.materialCode,
          month: r.month,
          kgBrutos: item.kg,
          kgNetos: isBattery ? null : item.netos,
          co2: valid && r.kpis.uses_co2 ? item.co2 : null,
          energia: valid && r.kpis.uses_energia ? item.energia : null,
          agua: valid && r.kpis.uses_agua ? item.agua : null,
          arboles: valid && r.kpis.uses_arboles ? item.arboles : null,
          economic: item.economic,
        });
        g.totals.kgBrutos += isBattery ? 0 : item.kg;
        g.totals.piezas += isBattery ? item.kg : 0;
        g.totals.kgNetos += item.netos;
        g.totals.co2 += item.co2;
        g.totals.energia += item.energia;
        g.totals.agua += item.agua;
        g.totals.arboles += item.arboles;
        g.totals.economic += item.economic;
      });

    return [...groups.values()];
  }, [filteredRows]);

  // Totales y entradas por material: siempre de las operaciones del alcance elegido.
  // Mientras la consulta no termina se usan los del tablero (mismo origen de datos).
  const filteredCaptures = useMemo(() => filteredRows.map(r => r.capture), [filteredRows]);

  const effectiveTotals: KPITotals = useMemo(
    () => (useBreakdown ? aggregate(filteredCaptures) : totals),
    [useBreakdown, filteredCaptures, totals]
  );

  const effectiveEntries: MaterialEntry[] = useMemo(
    () => (useBreakdown ? buildMaterialEntries(filteredCaptures, catalog, {}, false) : confirmedEntries),
    [useBreakdown, filteredCaptures, catalog, confirmedEntries]
  );

  const effectivePeriodLabel = fMes === ALL ? periodLabel : `${MONTH_LABELS[Number(fMes) - 1]} ${dashYear}`;





  const buildDestinatario = useCallback(() => {
    const anyRecipient =
      recipient.empresa.trim() || recipient.direccion.trim() ||
      recipient.rfc.trim() || recipient.atencion.trim();
    return clientType === "corporativo" && anyRecipient
      ? {
          empresa: recipient.empresa.trim() || "—",
          direccion: recipient.direccion.trim() || "—",
          rfc: recipient.rfc.trim().toUpperCase() || "—",
          atencion: recipient.atencion.trim() || "—",
        }
      : null;
  }, [recipient, clientType]);

  /** Vista previa: no asigna folio ni registra emisión. */
  const goToPreview = useCallback(() => {
    setCert(null);
    setEmitError(null);
    setFrozenRecipient(buildDestinatario());
    setStep("preview");
  }, [buildDestinatario]);

  /** Emisión: registra el contenido completo. Si el registro falla, no hay reporte emitido. */
  const emitReport = useCallback(async () => {
    if (!user) { setEmitError("Sesión no válida: no se puede emitir."); return; }
    setGenerating(true);
    setEmitError(null);
    try {
      const now = new Date();
      const timestamp = now.toISOString();
      const folio = generateFolio(now);
      const datasetId = generateDatasetId(now);
      const canonicalDataset = buildCanonicalDataset(filteredCaptures);
      const destinatario = frozenRecipient;
      const parametros = {
        year: dashYear,
        months: fMes === ALL ? (selectedMonths ?? "all") : [Number(fMes)],
        clientType,
        filtro_cliente: fCliente === ALL ? "todos" : fCliente,
        filtro_material: fMaterial === ALL ? "todos" : fMaterial,
        estado: "confirmadas",
        ...(destinatario ? { destinatario } : {}),
      };

      const { contenido, hash } = await certifyContent({
        folio, tipoReporte: "reporte_visual",
        parametros, datasetRows: canonicalDataset, totales: { ...effectiveTotals }, timestamp,
      });
      const firma = deriveSignature(hash, folio);

      const { error } = await (supabase.from("report_audit_log") as any).insert({
        folio, hash_sha256: hash, firma_digital: firma,
        dataset_id: datasetId, tipo_reporte: "reporte_visual",
        usuario_id: user.id, fecha_generacion: timestamp,
        parametros_json: parametros, total_registros: filteredCaptures.length,
        contenido_canonico: contenido, hash_version: HASH_VERSION,
      });
      if (error) {
        console.error("CERT_ERROR", error);
        setEmitError(`No se pudo registrar la emisión: ${error.message}. El reporte NO fue emitido.`);
        return;
      }

      setCert({ folio, firma, hash, datasetId, fechaEmision: timestamp, totalRegistros: filteredCaptures.length });
    } catch (e: any) {
      setEmitError(`No se pudo emitir el reporte: ${e?.message ?? "error desconocido"}.`);
    } finally {
      setGenerating(false);
    }
  }, [user, filteredCaptures, effectiveTotals, frozenRecipient, dashYear, selectedMonths, clientType, fCliente, fMaterial, fMes]);

  const handlePrimary = useCallback(() => {
    if (clientType === "corporativo") {
      setStep("recipient");
      return;
    }
    goToPreview();
  }, [clientType, goToPreview]);


  const exportPDF = useCallback(async () => {
    // Solo se descarga un reporte ya emitido
    if (!reportRef.current || !cert) return;
    setGenerating(true);
    try {
      const canvas = await html2canvas(reportRef.current, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
      });

      const imgW = canvas.width;
      const imgH = canvas.height;
      const pdfW = 210; // A4 mm
      const pdfH = (imgH * pdfW) / imgW;

      const pdf = new jsPDF({
        orientation: pdfH > 297 ? "portrait" : "portrait",
        unit: "mm",
        format: [pdfW, Math.max(pdfH, 297)],
      });

      const imgData = canvas.toDataURL("image/png");
      pdf.addImage(imgData, "PNG", 0, 0, pdfW, pdfH);

      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      const fecha = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
      const hora = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      pdf.save(`IRM Circular Intelligence-${fecha}-${hora}.pdf`);
    } finally {
      setGenerating(false);
    }
  }, [cert, dashYear]);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center sm:pt-8 sm:pb-8 overflow-y-auto win-overlay" role="dialog" aria-modal="true" aria-labelledby="rep-titulo">
      <div className="bg-card border border-border shadow-xl max-w-[980px] w-full sm:mx-4 overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-border">
          <div>
            <p className="irm-eyebrow">Reporte · {effectivePeriodLabel}</p>
            <h2 id="rep-titulo" className="text-lg font-semibold">
              {step === "select" ? "Preparar reporte" : step === "recipient" ? "Datos del destinatario" : cert ? "Reporte emitido" : "Vista previa y revisión"}
            </h2>
          </div>
          <button onClick={onClose} className="irm-btn irm-btn-ghost irm-btn-sm">Cerrar</button>
        </div>
        <ol className="grid grid-cols-2 sm:grid-cols-4 text-[13px] border-b border-border" aria-label="Etapas del reporte">
          {[
            { n: 1, t: "Alcance y tipo", on: step === "select", done: step !== "select" },
            { n: 2, t: "Destinatario", on: step === "recipient", done: step === "preview", skip: clientType !== "corporativo" },
            { n: 3, t: "Vista previa y revisión", on: step === "preview" && !cert, done: !!cert },
            { n: 4, t: "Emisión y descarga", on: !!cert, done: false },
          ].map(e => (
            <li key={e.n} aria-current={e.on ? "step" : undefined}
              className={`px-4 py-2 border-r border-rule last:border-r-0 ${e.on ? "bg-accent font-semibold shadow-[inset_0_-2px_0_hsl(var(--primary))]" : "text-muted-foreground"}`}>
              <span className="tabular-nums">{e.n}.</span> {e.t}
              <span className="block text-xs font-normal">{e.skip ? "No aplica a este tipo" : e.done ? "Completada" : e.on ? "En curso" : "Pendiente"}</span>
            </li>
          ))}
        </ol>

        {step === "select" ? (
          <div className="p-5 sm:p-6">
            <p className="text-sm text-muted-foreground mb-5">
              Seleccione el tipo de reporte y su alcance. La vista previa no emite ni registra el reporte.
            </p>

            <p className="irm-label">Tipo de reporte</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-6" role="group" aria-label="Tipo de reporte">
              {CLIENT_TYPES.map(ct => (
                <button
                  key={ct.value}
                  onClick={() => setClientType(ct.value)}
                  aria-pressed={clientType === ct.value}
                  className={`px-4 py-3 border text-left min-h-[44px] ${
                    clientType === ct.value
                      ? "border-primary bg-[hsl(var(--success-surface))] shadow-[inset_3px_0_0_hsl(var(--primary))]"
                      : "border-input hover:bg-accent"
                  }`}
                >
                  <span className="font-semibold text-sm">{ct.label}</span>
                  <span className="block text-xs text-muted-foreground">{clientType === ct.value ? "Seleccionado" : ct.value === "corporativo" ? "Incluye datos del destinatario" : "Sin datos de destinatario"}</span>
                </button>
              ))}
            </div>

            {/* Filtros del reporte */}
            <div className="mb-6">
              <p className="irm-label">
                Alcance del reporte {rowsLoading && <span className="font-normal normal-case">(cargando…)</span>}
              </p>
              <div className="grid gap-3 md:grid-cols-3">
                <div>
                  <label className="irm-label">Cliente</label>
                  <select
                    value={fCliente}
                    onChange={e => { setFCliente(e.target.value); setFMaterial(ALL); setFMes(ALL); }}
                    className="irm-input"
                  >
                    <option value={ALL}>Todos los clientes</option>
                    {clienteOptions.map(([id, nombre]) => (
                      <option key={id} value={id}>{nombre}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="irm-label">Material</label>
                  <select
                    value={fMaterial}
                    onChange={e => { setFMaterial(e.target.value); setFMes(ALL); }}
                    className="irm-input"
                  >
                    <option value={ALL}>Todos los materiales</option>
                    {materialOptions.map(([code, name]) => (
                      <option key={code} value={code}>{name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="irm-label">Mes</label>
                  <select
                    value={fMes}
                    onChange={e => setFMes(e.target.value)}
                    className="irm-input"
                  >
                    <option value={ALL}>Todos los meses</option>
                    {mesOptions.map(m => (
                      <option key={m} value={String(m)}>{MONTH_LABELS[m - 1]}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <dl className="grid sm:grid-cols-4 border border-border text-sm mb-6">
              {[
                ["Periodo", effectivePeriodLabel],
                ["Materiales", rowsLoaded ? String(effectiveEntries.length) : "—"],
                ["Capturas confirmadas", rowsLoaded ? String(filteredRows.length) : "—"],
                ["Metodología", "GHG Protocol · EPA WARM v16"],
              ].map(([l, v]) => (
                <div key={l} className="px-3 py-2 border-b sm:border-b-0 sm:border-r border-rule last:border-0">
                  <dt className="text-xs text-muted-foreground">{l}</dt>
                  <dd className="font-semibold tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
            {rowsError && <p className="irm-alert irm-alert-danger mb-4" role="alert">Error de consulta: {rowsError}</p>}
            {rowsLoaded && filteredRows.length === 0 && (
              <p className="irm-alert irm-alert-warn mb-4">No hay capturas confirmadas en este alcance: el reporte saldrá sin cifras.</p>
            )}

            <div className="flex justify-end gap-3">
              <button onClick={onClose} className="irm-btn irm-btn-secondary">Cancelar</button>
              <button
                onClick={handlePrimary}
                disabled={generating || !rowsLoaded}
                className="irm-btn irm-btn-primary"
              >
                {!rowsLoaded ? "Cargando datos…" : "Ver vista previa"}
              </button>
            </div>
          </div>
        ) : step === "recipient" ? (
          <div className="p-5 sm:p-6">
            <p className="text-sm text-muted-foreground mb-6">
              Capture los datos de la empresa a quien será dirigido el Reporte Corporativo / ESG.
              Puede dejar campos vacíos y continuar; los datos faltantes aparecerán como “—”.
            </p>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="md:col-span-2">
                <label className="irm-label">Nombre de la Empresa</label>
                <input
                  value={recipient.empresa}
                  onChange={e => setRecipient(r => ({ ...r, empresa: e.target.value }))}
                  placeholder="Ej. Industrias del Bajío S.A. de C.V."
                  className="irm-input"
                />
              </div>

              <div className="md:col-span-2">
                <label className="irm-label">Dirección</label>
                <textarea
                  value={recipient.direccion}
                  onChange={e => setRecipient(r => ({ ...r, direccion: e.target.value }))}
                  rows={3}
                  placeholder="Calle y número, colonia, ciudad, estado, C.P."
                  className="irm-input py-2 resize-y"
                />
              </div>

              <div>
                <label className="irm-label">RFC</label>
                <input
                  value={recipient.rfc}
                  onChange={e => setRecipient(r => ({ ...r, rfc: e.target.value.toUpperCase().replace(/\s+/g, "") }))}
                  onBlur={e => setRecipient(r => ({ ...r, rfc: e.target.value.trim().toUpperCase() }))}
                  maxLength={13}
                  placeholder="XAXX010101000"
                  className="irm-input font-mono uppercase"
                />
                {recipient.rfc.length > 0 && !RFC_RE.test(recipient.rfc.trim().toUpperCase()) && (
                  <p className="text-xs text-destructive font-medium mt-1">Formato de RFC inválido (12 o 13 caracteres).</p>
                )}
              </div>

              <div>
                <label className="irm-label">Atención (AT'N)</label>
                <input
                  value={recipient.atencion}
                  onChange={e => setRecipient(r => ({ ...r, atencion: e.target.value }))}
                  placeholder="Ing. Juan Pérez Martínez — Director de Sustentabilidad"
                  className="irm-input"
                />
              </div>
            </div>

            <div className="flex justify-between gap-3 mt-8">
              <button onClick={() => setStep("select")} className="irm-btn irm-btn-secondary">Cancelar</button>
              <button
                onClick={goToPreview}
                disabled={generating}
                className="irm-btn irm-btn-primary"
              >
                {generating ? "Preparando…" : "Continuar a vista previa"}
              </button>
            </div>
          </div>
        ) : (

          <div className="p-4">
            {/* Action bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4 px-2">
              <button onClick={() => { setCert(null); setStep("select"); }} className="irm-btn irm-btn-secondary irm-btn-sm">Volver al alcance</button>
              <div className="flex gap-2">
                {!cert ? (
                  <button
                    onClick={emitReport}
                    disabled={generating}
                    className="irm-btn irm-btn-primary"
                  >
                    {generating ? "Emitiendo…" : "Emitir reporte"}
                  </button>
                ) : (
                  <button
                    onClick={exportPDF}
                    disabled={generating}
                    className="irm-btn irm-btn-primary"
                  >
                    {generating ? "Generando PDF…" : "Descargar PDF"}
                  </button>
                )}
              </div>
            </div>

            <div className="mb-3 px-2" role="status">
              {cert ? (
                <p className="irm-alert irm-alert-ok">Reporte emitido y registrado · Folio <span className="font-mono">{cert.folio}</span>. Ya puede descargar el PDF.</p>
              ) : (
                <p className="irm-alert irm-alert-warn">Vista previa sin folio. Revise cifras y unidades; aún no se ha emitido ni registrado ningún reporte.</p>
              )}
              {emitError && <p className="irm-alert irm-alert-danger mt-2" role="alert">{emitError}</p>}
            </div>

            {/* Report preview with scroll */}
            <div className="border border-border overflow-auto max-h-[70vh] bg-white">
              <ReportView
                ref={reportRef}
                clientType={CLIENT_TYPES.find(c => c.value === clientType)?.label ?? clientType}
                periodLabel={effectivePeriodLabel}
                dashYear={dashYear}
                totals={effectiveTotals}
                confirmedEntries={effectiveEntries}
                cert={cert}
                recipient={frozenRecipient}
                breakdown={useBreakdown ? breakdown : null}
                filtersLabel={filtersLabel}
              />
            </div>

            <p className="irm-note text-center mt-3">
              Alcance → vista previa → emisión → descarga. El folio y el hash se asignan únicamente al emitir.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default ReportModal;
