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
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-8 pb-8 overflow-y-auto" style={{ background: "rgba(0,0,0,0.6)" }}>
      <div className="bg-card rounded-xl shadow-2xl max-w-[960px] w-full mx-4 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 className="font-heading text-lg font-bold">
            {step === "select"
              ? "📄 Seleccionar y Generar Reporte"
              : step === "recipient"
                ? "🏢 Datos del destinatario"
                : "📄 Vista Previa del Reporte"}
          </h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground text-xl leading-none">&times;</button>
        </div>


        {step === "select" ? (
          <div className="p-8">
            <p className="text-sm text-muted-foreground mb-6">
              Paso 1 de 3 — Alcance. Seleccione el tipo de reporte y su alcance. La vista previa no emite ni registra el reporte.
            </p>

            <div className="grid grid-cols-2 gap-3 mb-8">
              {CLIENT_TYPES.map(ct => (
                <button
                  key={ct.value}
                  onClick={() => setClientType(ct.value)}
                  className={`p-4 rounded-lg border-2 text-left transition-all ${
                    clientType === ct.value
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-primary/40"
                  }`}
                >
                  <span className="font-semibold text-sm">{ct.label}</span>
                </button>
              ))}
            </div>

            {/* Filtros del reporte */}
            <div className="mb-6">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                Alcance del reporte {rowsLoading && <span className="font-normal normal-case">(cargando…)</span>}
              </p>
              <div className="grid gap-3 md:grid-cols-3">
                <div>
                  <label className="text-[11px] text-muted-foreground">Cliente</label>
                  <select
                    value={fCliente}
                    onChange={e => { setFCliente(e.target.value); setFMaterial(ALL); setFMes(ALL); }}
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  >
                    <option value={ALL}>Todos los clientes</option>
                    {clienteOptions.map(([id, nombre]) => (
                      <option key={id} value={id}>{nombre}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground">Material</label>
                  <select
                    value={fMaterial}
                    onChange={e => { setFMaterial(e.target.value); setFMes(ALL); }}
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  >
                    <option value={ALL}>Todos los materiales</option>
                    {materialOptions.map(([code, name]) => (
                      <option key={code} value={code}>{name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground">Mes</label>
                  <select
                    value={fMes}
                    onChange={e => setFMes(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  >
                    <option value={ALL}>Todos los meses</option>
                    {mesOptions.map(m => (
                      <option key={m} value={String(m)}>{MONTH_LABELS[m - 1]}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 text-[11px] text-muted-foreground mb-6 px-3 py-2 bg-muted/50 rounded-lg">
              <span>📊</span>
              <span>
                Período: <strong>{effectivePeriodLabel}</strong> • {effectiveEntries.length} materiales •{" "}
                {filteredRows.length} capturas confirmadas
                {rowsError ? <strong className="text-destructive"> • Error de consulta: {rowsError}</strong> : null}
              </span>
            </div>

            <div className="flex justify-end gap-3">
              <button onClick={onClose} className="win-btn-standard text-sm">Cancelar</button>
              <button
                onClick={handlePrimary}
                disabled={generating || !rowsLoaded}
                className="win-btn-standard text-sm bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {!rowsLoaded ? "Cargando datos…" : "Ver vista previa"}
              </button>
            </div>
          </div>
        ) : step === "recipient" ? (
          <div className="p-8">
            <p className="text-sm text-muted-foreground mb-6">
              Capture los datos de la empresa a quien será dirigido el Reporte Corporativo / ESG.
              Puede dejar campos vacíos y continuar; los datos faltantes aparecerán como “—”.
            </p>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="md:col-span-2">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Nombre de la Empresa</label>
                <input
                  value={recipient.empresa}
                  onChange={e => setRecipient(r => ({ ...r, empresa: e.target.value }))}
                  placeholder="Ej. Industrias del Bajío S.A. de C.V."
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                />
              </div>

              <div className="md:col-span-2">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Dirección</label>
                <textarea
                  value={recipient.direccion}
                  onChange={e => setRecipient(r => ({ ...r, direccion: e.target.value }))}
                  rows={3}
                  placeholder="Calle y número, colonia, ciudad, estado, C.P."
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm resize-y"
                />
              </div>

              <div>
                <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">RFC</label>
                <input
                  value={recipient.rfc}
                  onChange={e => setRecipient(r => ({ ...r, rfc: e.target.value.toUpperCase().replace(/\s+/g, "") }))}
                  onBlur={e => setRecipient(r => ({ ...r, rfc: e.target.value.trim().toUpperCase() }))}
                  maxLength={13}
                  placeholder="XAXX010101000"
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono uppercase"
                />
                {recipient.rfc.length > 0 && !RFC_RE.test(recipient.rfc.trim().toUpperCase()) && (
                  <p className="text-[11px] text-destructive mt-1">Formato de RFC inválido (12 o 13 caracteres).</p>
                )}
              </div>

              <div>
                <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Con AT'N</label>
                <input
                  value={recipient.atencion}
                  onChange={e => setRecipient(r => ({ ...r, atencion: e.target.value }))}
                  placeholder="Ing. Juan Pérez Martínez — Director de Sustentabilidad"
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-between gap-3 mt-8">
              <button onClick={() => setStep("select")} className="win-btn-standard text-sm">Cancelar</button>
              <button
                onClick={goToPreview}
                disabled={generating}
                className="win-btn-standard text-sm bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {generating ? "⏳ Generando..." : "Continuar a Vista Previa"}
              </button>
            </div>
          </div>
        ) : (

          <div className="p-4">
            {/* Action bar */}
            <div className="flex items-center justify-between mb-4 px-2">
              <button onClick={() => { setCert(null); setStep("select"); }} className="win-btn-standard text-xs">← Volver</button>
              <div className="flex gap-2">
                {!cert ? (
                  <button
                    onClick={emitReport}
                    disabled={generating}
                    className="win-btn-standard text-sm bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                  >
                    {generating ? "⏳ Emitiendo..." : "✅ Emitir reporte"}
                  </button>
                ) : (
                  <button
                    onClick={exportPDF}
                    disabled={generating}
                    className="win-btn-standard text-sm bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                  >
                    {generating ? "⏳ Generando PDF..." : "📥 Descargar PDF"}
                  </button>
                )}
              </div>
            </div>

            <div className="mb-3 px-2 text-xs" role="status">
              {cert ? (
                <span className="text-primary font-semibold">Reporte emitido · Folio {cert.folio}. Ya puede descargar el PDF.</span>
              ) : (
                <span className="text-amber-600 font-semibold">VISTA PREVIA — sin folio. Aún no se ha emitido ni registrado ningún reporte.</span>
              )}
              {emitError && <p className="text-destructive font-semibold mt-1" role="alert">{emitError}</p>}
            </div>

            {/* Report preview with scroll */}
            <div className="border border-border rounded-lg overflow-auto max-h-[70vh] bg-white">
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

            <p className="text-[10px] text-muted-foreground text-center mt-3">
              Alcance → vista previa → emisión → descarga. El folio y el hash se asignan únicamente al emitir.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default ReportModal;
