import { useState, useCallback, useRef, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useEcoMetrics, isAlreadySaved } from "@/context/EcoMetricsContext";
import { buildCaptureSnapshot } from "@/lib/calculationEngine";
import { parseAndValidateTemplate, generateRejectionReport, type RejectedRow } from "@/lib/excelValidator";
import { buildImportPreview, previewTotals, type PreviewRow } from "@/lib/importPreview";
import { fetchCaptures } from "@/lib/capturesRepo";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

const MONTHS = [
  "Enero","Febrero","Marzo","Abril","Mayo","Junio",
  "Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre",
];

const CLIENT_TO_PROVEEDOR: Record<string, string> = {
  Primario: "Rec. Primario",
  Privado: "Rec. Privado",
  Comercial: "Rec. Comercial",
  Industrial: "Rec. Industrial",
  Otros: "Otros",
};

type Step = "idle" | "preview" | "draft" | "done";

interface Batch {
  rows: PreviewRow[];
  rejected: RejectedRow[];
  month: number;
  year: number;
  clienteId: string;
  clienteNombre: string;
  fileName: string;
}

const money = (v: number) => v.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Circuito de importación: archivo → validación → vista previa → revisión de
 * incidencias → guardar borrador → confirmar ese mismo borrador.
 * Nada se escribe antes de la vista previa y nunca se borran borradores anteriores.
 */
export default function ExcelUploadProcessor({ clienteNombre }: { clienteNombre: string | null }) {
  const {
    catalog, versionedFactors, currentMonth, currentYear,
    user, loadCaptures, userRole, selectedClienteId,
  } = useEcoMetrics();

  const [dragOver, setDragOver] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("idle");
  const [batch, setBatch] = useState<Batch | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const included = useMemo(() => (batch?.rows ?? []).filter(r => !excluded.has(r.id)), [batch, excluded]);
  const totals = useMemo(() => previewTotals(included), [included]);

  const reset = () => { setStep("idle"); setBatch(null); setExcluded(new Set()); setSavedIds([]); setErrorMsg(null); };

  const downloadRejectionReport = useCallback(() => {
    if (!batch || batch.rejected.length === 0) return;
    const blob = generateRejectionReport(batch.rejected, batch.month, batch.year);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Rechazados_${MONTHS[batch.month - 1]}_${batch.year}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  }, [batch]);

  // Paso 1–2: leer y validar. No escribe nada.
  const processFile = useCallback(async (file: File) => {
    setErrorMsg(null);
    if (file.name.split(".").pop()?.toLowerCase() !== "xlsx") {
      setErrorMsg("Solo se aceptan archivos .xlsx generados desde la plantilla oficial.");
      return;
    }
    if (!user) { setErrorMsg("Debes iniciar sesión para importar datos."); return; }
    if (!selectedClienteId) { setErrorMsg("Selecciona un cliente antes de importar: todas las filas del archivo se asignarán a ese cliente."); return; }

    setProcessing(true);
    try {
      const parsed = parseAndValidateTemplate(await file.arrayBuffer());
      if (!parsed.valid) { setErrorMsg(parsed.error ?? "Archivo no reconocido como plantilla."); return; }

      const month = parsed.periodMonth!;
      const year = parsed.periodYear!;
      if (month !== currentMonth + 1 || year !== currentYear) {
        setErrorMsg(
          `El período de la plantilla (${MONTHS[month - 1]} ${year}) no coincide con el período seleccionado (${MONTHS[currentMonth]} ${currentYear}). ` +
          `Ajusta el período en la app o actualiza G2/H2 en la plantilla.`
        );
        return;
      }

      // Operaciones ya existentes del mismo cliente y periodo, para señalar repeticiones
      const existing = await fetchCaptures({ year, estado: "todas" });
      if (existing.error) { setErrorMsg(`No se pudo revisar repeticiones: ${existing.error}. No se importó nada.`); return; }

      const preview = buildImportPreview({
        accepted: parsed.accepted,
        rejected: parsed.rejected,
        catalog,
        existing: existing.data.filter(f => f.month === month && f.cliente_id === selectedClienteId && f.status !== "anulado"),
        proveedorOf: c => CLIENT_TO_PROVEEDOR[c] ?? c,
        newId: () => crypto.randomUUID(),
      });

      setBatch({
        rows: preview.aceptadas, rejected: preview.rechazadas, month, year,
        clienteId: selectedClienteId, clienteNombre: clienteNombre ?? "Cliente", fileName: file.name,
      });
      setExcluded(new Set());
      setSavedIds([]);
      setStep("preview");
    } catch (err: any) {
      setErrorMsg(`Error al procesar archivo: ${err.message}`);
    } finally {
      setProcessing(false);
    }
  }, [catalog, currentMonth, currentYear, user, selectedClienteId, clienteNombre]);

  // Paso 4: guardar el borrador (un solo envío: entra completo o no entra)
  const saveDraft = useCallback(async () => {
    if (!batch || !user || included.length === 0) return;
    setProcessing(true);
    setErrorMsg(null);
    try {
      const snapshots = included.map(r => ({
        ...buildCaptureSnapshot(r.material, r.cantidad, user.id, batch.month, batch.year, r.precio, versionedFactors[r.material.code] ?? null, { id: r.id }),
        cliente_id: batch.clienteId,
        proveedor: r.proveedor,
        capture_origin: "excel_upload",
        capture_role: userRole ?? "user",
        notes: r.notas || null,
        // Entra como pendiente: se confirma después, sobre estas mismas filas
        status: "pendiente",
        is_confirmed: false,
        confirmed_at: null,
        confirmed_by: null,
      }));
      const { error } = await supabase.from("material_captures").insert(snapshots as any[]);
      // 23505: este mismo borrador ya se había guardado (reintento) → no se duplica
      if (error && !isAlreadySaved(error)) {
        setErrorMsg(`No se guardó el borrador: ${error.message}. No se importó ninguna fila; puedes corregir y reintentar.`);
        return;
      }
      setSavedIds(included.map(r => r.id));
      setStep("draft");
      await loadCaptures();
    } finally {
      setProcessing(false);
    }
  }, [batch, user, included, versionedFactors, userRole, loadCaptures]);

  // Paso 5: confirmar exactamente el borrador importado
  const confirmDraft = useCallback(async () => {
    if (savedIds.length === 0 || !user) return;
    setProcessing(true);
    setErrorMsg(null);
    try {
      const { data, error } = await (supabase.from("material_captures") as any)
        .update({ is_confirmed: true, status: "validado", confirmed_at: new Date().toISOString(), confirmed_by: user.id })
        .in("id", savedIds)
        .eq("is_confirmed", false)
        .neq("status", "anulado")
        .select("id");
      if (error) { setErrorMsg(`No se confirmó el borrador: ${error.message}. Las filas siguen como pendientes.`); return; }
      if ((data?.length ?? 0) !== savedIds.length) {
        setErrorMsg(`Se confirmaron ${data?.length ?? 0} de ${savedIds.length} filas. Revisa las restantes en Registros → Pendientes.`);
      }
      setStep("done");
      await loadCaptures();
      window.dispatchEvent(new CustomEvent("capture-confirmed"));
    } finally {
      setProcessing(false);
    }
  }, [savedIds, user, loadCaptures]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) processFile(file);
  }, [processFile]);

  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processFile(file);
    e.target.value = "";
  }, [processFile]);

  const toggle = (id: string) => setExcluded(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  return (
    <div className="max-w-3xl">
      <input ref={fileInputRef} type="file" accept=".xlsx" className="hidden" onChange={handleFileSelect} />

      <ol className="irm-panel grid grid-cols-2 sm:grid-cols-5 text-[13px] mb-3" aria-label="Etapas de la importación">
        {["Archivo", "Validación", "Vista previa", "Incidencias", "Confirmación"].map((t, i) => (
          <li key={t} className="px-3 py-2 border-r border-rule last:border-r-0"><span className="tabular-nums text-muted-foreground">{i + 1}.</span> {t}</li>
        ))}
      </ol>
      <p className="text-sm text-muted-foreground mb-3">
        {" "}Cliente: <strong>{clienteNombre ?? "sin seleccionar"}</strong> · Periodo: <strong>{MONTHS[currentMonth]} {currentYear}</strong>.
        Nada se guarda antes de la vista previa.
      </p>

      <div
        role="button"
        tabIndex={0}
        aria-label="Seleccionar archivo Excel para importar"
        onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInputRef.current?.click(); } }}
        className={`border border-dashed h-40 flex flex-col items-center justify-center cursor-pointer bg-card ${
          dragOver ? "border-primary bg-[hsl(var(--success-surface))]" : "border-input hover:border-foreground"
        }`}
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
      >
        {processing && step === "idle" ? (
          <p className="text-sm text-muted-foreground">Validando archivo…</p>
        ) : (
          <>
            <p className="text-[15px] font-semibold">Seleccionar archivo Excel (.xlsx)</p>
            <p className="text-sm text-muted-foreground mt-1">o arrástrelo a esta zona</p>
          </>
        )}
      </div>

      {errorMsg && step === "idle" && (
        <div className="mt-4 irm-alert irm-alert-danger" role="alert">{errorMsg}</div>
      )}

      <div className="flex gap-3 mt-4">
        <a href="/Plantilla_Ecometrics_IRM.xlsx" download="Plantilla_Ecometrics_IRM.xlsx"
          className="irm-btn irm-btn-secondary no-underline">
          Descargar plantilla (.xlsx)
        </a>
      </div>

      <Dialog open={step !== "idle"} onOpenChange={open => { if (!open && !processing) reset(); }}>
        <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
          {batch && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {step === "preview" && "Vista previa de importación"}
                  {step === "draft" && "Borrador guardado — pendiente de confirmar"}
                  {step === "done" && "Importación confirmada"}
                </DialogTitle>
                <DialogDescription>
                  {batch.fileName} · {batch.clienteNombre} · {MONTHS[batch.month - 1]} {batch.year}
                  {step === "preview" && " · Aún no se ha guardado nada."}
                </DialogDescription>
              </DialogHeader>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm mt-2">
                <div className="irm-panel p-3"><div className="text-muted-foreground text-xs">Filas aceptadas</div><div className="font-semibold text-lg tabular-nums">{included.length} <span className="text-xs font-normal text-muted-foreground">de {batch.rows.length}</span></div></div>
                <div className="irm-panel p-3"><div className="text-muted-foreground text-xs">Filas rechazadas</div><div className="font-semibold text-lg tabular-nums">{batch.rejected.length}</div></div>
                <div className="irm-panel p-3"><div className="text-muted-foreground text-xs">Cantidad</div><div className="font-semibold text-lg tabular-nums">{totals.kg.toLocaleString("es-MX", { maximumFractionDigits: 3 })} kg</div>{totals.piezas > 0 && <div className="text-xs text-muted-foreground">+ {totals.piezas} piezas (aparte)</div>}</div>
                <div className="irm-panel p-3"><div className="text-muted-foreground text-xs">Importe</div><div className="font-semibold text-lg tabular-nums">${money(totals.importe)}</div>{totals.preciosPendientes > 0 && <div className="text-xs text-warning font-medium">{totals.preciosPendientes} con precio pendiente</div>}</div>
              </div>

              {batch.rows.length > 0 && (
                <div className="mt-3 irm-table-wrap border border-border">
                  <table className="irm-table" style={{ minWidth: 760 }}>
                    <thead>
                      <tr>
                        <th>Incluir</th><th>Fila</th><th>Material</th>
                        <th className="num">Cantidad</th><th className="num">Precio</th>
                        <th className="num">Importe</th><th>Proveedor</th><th>Incidencias</th>
                      </tr>
                    </thead>
                    <tbody>
                      {batch.rows.map(r => (
                        <tr key={r.id} className={`${excluded.has(r.id) ? "text-muted-foreground line-through decoration-1" : ""} ${r.posibleRepeticion ? "bg-warning-surface" : ""}`}>
                          <td><input type="checkbox" checked={!excluded.has(r.id)} disabled={step !== "preview"} onChange={() => toggle(r.id)} aria-label={`Incluir fila ${r.rowNum}`} /></td>
                          <td className="text-muted-foreground">{r.rowNum}</td>
                          <td className="font-medium">{r.material.name}</td>
                          <td className="num">{r.cantidad.toLocaleString("es-MX", { maximumFractionDigits: 3 })} {r.unidad === "pza" ? "pzas" : "kg"}</td>
                          <td className="num">{r.precio === null ? "Pendiente" : `$${money(r.precio)}`}</td>
                          <td className="num">{r.importe === null ? "—" : `$${money(r.importe)}`}</td>
                          <td>{r.proveedor}</td>
                          <td className="text-warning font-medium no-underline">{r.avisos.join(" · ") || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {batch.rejected.length > 0 && (
                <div className="mt-3 irm-alert irm-alert-warn">
                  <div className="text-sm font-semibold mb-2">{batch.rejected.length} fila(s) rechazada(s) — no se importarán</div>
                  <div className="space-y-1 max-h-32 overflow-y-auto">
                    {batch.rejected.map((r, i) => (
                      <div key={i} className="text-xs text-muted-foreground"><span className="font-medium">Fila {r.rowNum}:</span> {r.reason}</div>
                    ))}
                  </div>
                  <button onClick={downloadRejectionReport} className="mt-3 irm-btn irm-btn-secondary irm-btn-sm">Descargar reporte de rechazos (.xlsx)</button>
                </div>
              )}

              {step === "draft" && (
                <p className="mt-3 irm-alert irm-alert-warn">
                  {savedIds.length} operaciones guardadas como <strong>pendientes</strong>. Todavía no cuentan en el tablero ni en los reportes.
                  Si cierras ahora, las encuentras en Registros → Pendientes de confirmar.
                </p>
              )}
              {step === "done" && (
                <p className="mt-3 irm-alert irm-alert-ok">Se confirmaron las operaciones de este borrador. No se creó ninguna fila adicional.</p>
              )}
              {errorMsg && <p className="mt-3 irm-alert irm-alert-danger" role="alert">{errorMsg}</p>}

              <div className="flex justify-end gap-3 mt-4">
                <button onClick={reset} disabled={processing} className="irm-btn irm-btn-secondary">
                  {step === "preview" ? "Cancelar (no guardar)" : "Cerrar"}
                </button>
                {step === "preview" && (
                  <button onClick={saveDraft} disabled={processing || included.length === 0} className="irm-btn irm-btn-primary">
                    {processing ? "Guardando…" : `Guardar borrador (${included.length})`}
                  </button>
                )}
                {step === "draft" && (
                  <button onClick={confirmDraft} disabled={processing} className="irm-btn irm-btn-primary">
                    {processing ? "Confirmando…" : `Confirmar borrador (${savedIds.length})`}
                  </button>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
