import { useState, useCallback, useRef, useEffect, Fragment } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "@/hooks/use-toast";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import Navigation from "@/components/Navigation";
import HeaderLogos from "@/components/HeaderLogos";
import { Button } from "@/components/ui/button";
import ImpactCards from "@/components/ImpactCards";
import ExcelUploadProcessor from "@/components/ExcelUploadProcessor";
import NuevoClienteModal from "@/components/NuevoClienteModal";
import { useClientes, type NuevoClienteInput } from "@/hooks/useClientes";
import { formatKPI, esPorPieza } from "@/lib/calculationEngine";
import { materialToneClass } from "@/lib/materialTone";

const MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const PROVEEDORES = ["Rec. Primario", "Rec. Privado", "Rec. Comercial", "Rec. Industrial", "Otros"];

interface CaptureState {
  confirmed: boolean;
  pending: boolean;
  timestamp: Date | null;
  feedbackVisible: boolean;
}

/** Small controlled input that keeps a local string so decimal points aren't lost */
const CostInput = ({ materialCode, defaultValue, onCommit }: {
  materialCode: string;
  /** null = precio pendiente (campo vacío); 0 = cero explícito */
  defaultValue: number | null;
  onCommit: (code: string, val: number | null) => void;
}) => {
  const fmt = (v: number | null) => (v === null ? "" : v.toFixed(2));
  const [raw, setRaw] = useState(() => fmt(defaultValue));
  const committed = useRef(defaultValue);

  // Sync if external value changes (e.g. clearAll)
  if (defaultValue !== committed.current && !document.activeElement?.closest(`[data-cost="${materialCode}"]`)) {
    committed.current = defaultValue;
    setRaw(fmt(defaultValue));
  }

  return (
    <div className="inline-flex items-center gap-1" data-cost={materialCode}>
      
      <input
        type="text"
        inputMode="decimal"
        value={raw}
        onChange={e => {
          const val = e.target.value;
          if (val === "" || /^\d*\.?\d{0,2}$/.test(val)) {
            setRaw(val);
            const num = parseFloat(val);
            if (!isNaN(num)) {
              committed.current = num;
              onCommit(materialCode, num);
            } else if (val === "") {
              // Vacío = precio pendiente (no es lo mismo que $0.00)
              committed.current = null;
              onCommit(materialCode, null);
            }
          }
        }}
        onBlur={() => {
          const num = parseFloat(raw);
          if (!isNaN(num) && num >= 0) {
            const formatted = num.toFixed(2);
            setRaw(formatted);
            committed.current = num;
            onCommit(materialCode, num);
          } else {
            setRaw("");
            committed.current = null;
            onCommit(materialCode, null);
          }
        }}
        className="win-input !w-24 !min-h-[34px] text-right font-medium tabular-nums"
        placeholder="Pendiente"
        aria-label="Precio por unidad en pesos"
      />
    </div>
  );
};

/**
 * Input para kg con soporte de gramos (3 decimales).
 * Ej: 200.020 = 200 kg + 20 g. Para baterías acepta solo enteros (piezas).
 */
const KgInput = ({ materialCode, defaultValue, isBattery, disabled, onChange }: {
  materialCode: string;
  defaultValue: number;
  isBattery: boolean;
  disabled: boolean;
  onChange: (code: string, val: number) => void;
}) => {
  const formatVal = (v: number) =>
    v > 0 ? (isBattery ? String(Math.round(v)) : v.toFixed(3).replace(/\.?0+$/, "")) : "";
  const [raw, setRaw] = useState(() => formatVal(defaultValue));
  const committed = useRef(defaultValue);

  // Sync if external value changes (e.g. clearAll / confirm)
  if (defaultValue !== committed.current && !document.activeElement?.closest(`[data-kg="${materialCode}"]`)) {
    committed.current = defaultValue;
    setRaw(formatVal(defaultValue));
  }

  const regex = isBattery ? /^\d*$/ : /^\d*\.?\d{0,3}$/;

  return (
    <div data-kg={materialCode} className="contents">
      <input
        type="text"
        inputMode={isBattery ? "numeric" : "decimal"}
        value={raw}
        disabled={disabled}
        onChange={e => {
          const val = e.target.value;
          if (val === "" || regex.test(val)) {
            setRaw(val);
            const num = parseFloat(val);
            if (!isNaN(num)) {
              committed.current = num;
              onChange(materialCode, num);
            } else if (val === "") {
              committed.current = 0;
              onChange(materialCode, 0);
            }
          }
        }}
        onBlur={() => {
          const num = parseFloat(raw);
          if (!isNaN(num) && num >= 0) {
            const formatted = isBattery ? String(Math.round(num)) : num.toFixed(3).replace(/\.?0+$/, "");
            setRaw(formatted);
            committed.current = isBattery ? Math.round(num) : num;
            onChange(materialCode, committed.current);
          } else {
            setRaw("");
            committed.current = 0;
            onChange(materialCode, 0);
          }
        }}
        id={`kg-${materialCode}`}
        className="win-input !w-28 !min-h-[34px] text-right font-semibold tabular-nums"
        placeholder={isBattery ? "0" : "0.000"}
      />
    </div>
  );
};

const DataCapture = () => {
  const {
    materialEntries, setMaterialKg, setCostPerKg, costPerKgMap, clearAll,
    currentMonth, setCurrentMonth, currentYear, setCurrentYear,
    saveCapture, catalogLoading, catalog, permissions, roleLabel,
    proveedorMap, setProveedor,
    selectedClienteId, setSelectedClienteId, isLoggedIn, captureScopeKey,
  } = useEcoMetrics();

  const { clientes, loading: clientesLoading, canCreate, createCliente } = useClientes(isLoggedIn);
  const [showNuevoCliente, setShowNuevoCliente] = useState(false);
  const clienteActivo = clientes.find(c => c.id === selectedClienteId) ?? null;

  const handleCreateCliente = useCallback(async (input: NuevoClienteInput) => {
    const { cliente, error } = await createCliente(input);
    if (error) return { error };
    if (cliente) setSelectedClienteId(cliente.id);
    return { error: null };
  }, [createCliente, setSelectedClienteId]);

  const [activeTab, setActiveTab] = useState(0);
  const [openImpact, setOpenImpact] = useState<Record<string, boolean>>({});
  const [captureStates, setCaptureStates] = useState<Record<string, CaptureState>>({});

  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [confirmandoTodas, setConfirmandoTodas] = useState(false);
  // Proveedor general: se muestra elegido y se aplica a cada fila en la que se capture cantidad
  const [provGeneral, setProvGeneral] = useState("");
  // Resultado del último guardado, con el alcance para consultarlo en Registros
  const [ultimoGuardado, setUltimoGuardado] = useState<{ n: number; hora: string; enlace: string } | null>(null);
  // La búsqueda de material vive en la dirección
  const [params, setParams] = useSearchParams();
  const buscar = params.get("q") ?? "";
  const setBuscar = (v: string) =>
    setParams(prev => {
      const next = new URLSearchParams(prev);
      if (v) next.set("q", v); else next.delete("q");
      return next;
    }, { replace: true });

  // Cambiar de cliente o periodo abre otro alcance: no se arrastran estados de otra operación
  useEffect(() => {
    setCaptureStates({});
    setRowErrors({});
    setUltimoGuardado(null);
  }, [captureScopeKey]);

  const getState = (code: string): CaptureState =>
    captureStates[code] ?? { confirmed: false, pending: false, timestamp: null, feedbackVisible: false };

  const handleKgChange = useCallback((code: string, kg: number) => {
    setMaterialKg(code, kg);
    if (kg > 0 && provGeneral && !proveedorMap[code]) setProveedor(code, provGeneral);
    setCaptureStates(prev => ({
      ...prev,
      [code]: { ...prev[code], confirmed: false, pending: kg > 0, timestamp: prev[code]?.timestamp ?? null, feedbackVisible: false },
    }));
  }, [setMaterialKg, setProveedor, provGeneral, proveedorMap]);

  /** Guarda una fila como operación nueva. Devuelve true si quedó guardada. */
  const handleConfirm = useCallback(async (code: string): Promise<boolean> => {
    // Aviso anti-error: precio desproporcionado respecto al catálogo
    const mat = catalog.find(m => m.code === code);
    const precio = costPerKgMap[code] ?? 0;
    const unidad = mat && esPorPieza(mat) ? "pza" : "kg";
    const referencia = mat?.default_cost_per_kg ?? 0;
    const desproporcionado =
      precio > 0 && ((referencia > 0 && precio > referencia * 10) || (referencia === 0 && precio > 500));
    if (desproporcionado) {
      const kg = materialEntries.find(e => e.material.code === code)?.kg ?? 0;
      const ok = window.confirm(
        `Verifica el dato antes de guardar:\n\n` +
        `Cantidad: ${kg} ${unidad}\nPrecio por ${unidad}: $${precio.toFixed(2)}\nTotal: $${(kg * precio).toFixed(2)} MXN\n\n` +
        `El precio por ${unidad} es mucho mayor al de referencia ($${referencia.toFixed(2)}). ` +
        `¿Deseas continuar de todas formas?`
      );
      if (!ok) return false;
    }

    const result = await saveCapture(code);
    if (result.error) {
      // El error se muestra al operador y sus datos permanecen en pantalla para corregirlos
      setRowErrors(prev => ({ ...prev, [code]: result.error as string }));
      toast({ title: "No se guardó la captura", description: result.error, variant: "destructive" });
      return false;
    }
    setRowErrors(prev => { const n = { ...prev }; delete n[code]; return n; });
    const now = new Date();
    setCaptureStates(prev => ({
      ...prev,
      [code]: { confirmed: true, pending: false, timestamp: now, feedbackVisible: true },
    }));
    setTimeout(() => {
      setCaptureStates(prev => ({
        ...prev,
        [code]: { ...prev[code], feedbackVisible: false },
      }));
    }, 2000);
    return true;
  }, [saveCapture, catalog, costPerKgMap, materialEntries]);

  const formatTimestamp = (d: Date) => {
    const day = d.getDate().toString().padStart(2, "0");
    const monthName = MONTHS[d.getMonth()];
    const year = d.getFullYear();
    const hours = d.getHours();
    const mins = d.getMinutes().toString().padStart(2, "0");
    const ampm = hours >= 12 ? "PM" : "AM";
    const h12 = hours % 12 || 12;
    return { date: `${day} ${monthName} ${year}`, time: `${h12}:${mins} ${ampm}` };
  };

  if (catalogLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center" role="status">
        <span className="text-muted-foreground">Cargando catálogo de materiales…</span>
      </div>
    );
  }

  const puedeConfirmar = permissions.canConfirmCapture || permissions.canEditPrice;

  /** Requisito que falta para guardar una fila; null si puede confirmarse */
  const motivoBloqueo = (code: string, kg: number): string | null => {
    const st = getState(code);
    if (!kg) return "Capture una cantidad";
    if (st.confirmed && !st.pending) return null;
    if (!selectedClienteId) return "Falta seleccionar cliente";
    if (!proveedorMap[code]) return "Falta seleccionar proveedor";
    if (!puedeConfirmar) return "Su rol no permite guardar";
    return null;
  };

  // Revisión: filas con cantidad que aún no se han guardado
  const borradores = materialEntries.filter(e => e.kg > 0 && !(getState(e.material.code).confirmed && !getState(e.material.code).pending) && !(e.isConfirmed && !getState(e.material.code).pending));
  const listas = borradores.filter(e => motivoBloqueo(e.material.code, e.kg) === null);
  const guardadas = materialEntries.filter(e => { const s = getState(e.material.code); return s.confirmed && !s.pending; }).length;
  const rev = borradores.reduce((a, e) => {
    const pieza = esPorPieza(e.material);
    const precio = costPerKgMap[e.material.code] ?? null;
    if (pieza) a.piezas += e.kg; else { a.bruto += e.kg; a.neto += e.kpis.kg_netos; }
    if (precio === null) a.sinPrecio += 1; else a.importe += e.kpis.economic_impact;
    if (!proveedorMap[e.material.code]) a.sinProveedor += 1;
    return a;
  }, { bruto: 0, neto: 0, piezas: 0, importe: 0, sinPrecio: 0, sinProveedor: 0 });

  const confirmarListas = async () => {
    setConfirmandoTodas(true);
    const enlace = `/registros?${new URLSearchParams({
      ...(currentYear === new Date().getFullYear() ? {} : { anio: String(currentYear) }),
      mes: String(currentMonth + 1),
      ...(selectedClienteId ? { cliente: selectedClienteId } : {}),
    }).toString()}`;
    try {
      let n = 0;
      for (const e of listas) if (await handleConfirm(e.material.code)) n += 1;
      if (n > 0) {
        setUltimoGuardado({
          n, enlace,
          hora: new Date().toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" }),
        });
      }
    } finally {
      setConfirmandoTodas(false);
    }
  };

  /** El proveedor general queda elegido y se copia a las filas que ya tienen cantidad */
  const aplicarProveedor = (p: string) => {
    setProvGeneral(p);
    if (!p) return;
    materialEntries.forEach(e => { if (e.kg > 0) setProveedor(e.material.code, p); });
  };

  const texto = buscar.trim().toLowerCase();
  const visibles = texto
    ? materialEntries.filter(e => e.material.name.toLowerCase().includes(texto) || e.material.code.toLowerCase().includes(texto))
    : materialEntries;

  const estadoOperacion = borradores.length > 0
    ? { cls: "irm-tag-warn", texto: `Borrador · ${borradores.length} sin guardar` }
    : guardadas > 0
      ? { cls: "irm-tag-ok", texto: `${guardadas} guardadas en esta sesión` }
      : { cls: "irm-tag-neutral", texto: "Sin capturas en curso" };

  const fmt2 = (n: number) => n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const req = (ok: boolean, texto: string) => (
    <li className="flex items-start gap-2">
      <span aria-hidden="true" className={`mt-[3px] inline-block w-3 h-3 border ${ok ? "bg-primary border-primary" : "border-destructive"}`} />
      <span className={ok ? "" : "text-destructive font-medium"}>{texto}<span className="sr-only">{ok ? " (cumplido)" : " (pendiente)"}</span></span>
    </li>
  );

  return (
    <div className="min-h-screen">
      <Navigation />

      {/* Header */}
      <div className="max-w-6xl mx-auto px-5 pt-6 pb-2">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-4">
          <Link to="/" className="hover:text-foreground">Inicio</Link>
          <span className="opacity-40">›</span>
          <span className="hover:text-foreground cursor-pointer transition-colors">Captura de Datos</span>
          <span className="opacity-40">›</span>
          <span className="text-foreground font-medium">{MONTHS[currentMonth]} {currentYear}</span>
        </div>
        <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
          <h1 className="font-heading text-2xl font-bold tracking-tight">Captura de Datos</h1>
          <HeaderLogos />
        </div>
      </div>

      {/* Period Selector */}
      <div className="max-w-6xl mx-auto px-5 mb-5">
        <div className="flex items-center gap-5 flex-wrap">
          <div className="flex flex-wrap gap-0.5 bg-secondary rounded-lg p-0.5">
            {MONTHS.map((m, i) => (
              <button
                key={m}
                onClick={() => setCurrentMonth(i)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all duration-150 ${
                  i === currentMonth
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground hover:bg-card/50"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-0.5 bg-secondary rounded-lg p-0.5">
            <button onClick={() => setCurrentYear(currentYear - 1)}
              className="win-btn-subtle px-2 py-1 text-xs rounded-md">−</button>
            <span className="px-3 py-1 text-sm font-semibold">{currentYear}</span>
            <button onClick={() => setCurrentYear(currentYear + 1)}
              className="win-btn-subtle px-2 py-1 text-xs rounded-md">+</button>
          </div>
        </div>
      </div>

      {/* Cliente (Fase 2 — trazabilidad por cliente) */}
      <div className="max-w-6xl mx-auto px-5 mb-5">
        <div className="rounded-xl border border-border bg-card/60 backdrop-blur-sm p-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold">Cliente</span>
            <select
              value={selectedClienteId ?? ""}
              onChange={e => setSelectedClienteId(e.target.value || null)}
              className="win-input text-sm min-w-0 max-w-lg"
            >
              <option value="">{clientesLoading ? "Cargando clientes…" : "— Seleccione un cliente —"}</option>
              {clientes.map(c => (
                <option key={c.id} value={c.id}>{c.nombre}</option>
              ))}
            </select>
            {canCreate && (
              <button
                type="button"
                onClick={() => setShowNuevoCliente(true)}
                className="win-btn-standard text-xs px-3"
              >
                + Nuevo cliente
              </button>
            )}
          </div>
          <div className="mt-2 text-xs">
            {clienteActivo ? (
              <span className="text-primary font-semibold">Cliente activo: {clienteActivo.nombre}</span>
            ) : (
              <span className="text-destructive font-medium">
                Sin cliente seleccionado — no es posible confirmar capturas.
              </span>
            )}
          </div>
        </div>
      </div>

      <NuevoClienteModal
        open={showNuevoCliente}
        onClose={() => setShowNuevoCliente(false)}
        onCreate={handleCreateCliente}
      />

      <div className="max-w-6xl mx-auto px-5 mb-5 flex flex-wrap items-center gap-3">
        <label htmlFor="cap-proveedor" className="text-sm font-semibold">Proveedor general</label>
        <select id="cap-proveedor" value={provGeneral} onChange={e => aplicarProveedor(e.target.value)} className="win-select">
          <option value="">Elegir en cada fila</option>
          {PROVEEDORES.map(p => <option key={p} value={p}>{p}</option>)}
        </select>
      </div>

      {/* Tabs */}
      <div className="max-w-6xl mx-auto px-5 mb-6">
        <div className="flex gap-0 border-b border-border">
          {["📋 Captura por Material", "📂 Subir Excel / CSV"].map((t, i) => {
            const disabled = false;
            return (
              <button
                key={t}
                onClick={() => { if (!disabled) setActiveTab(i); }}
                disabled={disabled}
                className={`relative pb-3 px-4 text-sm transition-all duration-150 ${
                  disabled
                    ? "text-muted-foreground/50 cursor-not-allowed"
                    : activeTab === i
                      ? "text-foreground font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t}
                {disabled && <span className="ml-1.5 text-[10px] align-middle">🚫</span>}
                {!disabled && activeTab === i && (
                  <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-6 h-[3px] bg-primary rounded-t-full" />
                )}
              </button>
            );
          })}
        </div>

      </div>

      {activeTab === 0 ? (
        <div className="max-w-6xl mx-auto px-5 pb-8">
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
              <span className="text-sm font-semibold text-foreground">Materiales</span>
              <input type="search" aria-label="Buscar material" value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar material" className="win-input !w-52" />
              <button onClick={clearAll} className="win-btn-standard text-xs px-3">Limpiar todo</button>
            </div>

            <div className="space-y-2 overflow-y-auto pr-1 hide-scrollbar">
              {visibles.map((entry, idx) => {
                const state = getState(entry.material.code);
                const ts = state.timestamp ? formatTimestamp(state.timestamp) : null;
                const isBattery = esPorPieza(entry.material);
                const precioFila = costPerKgMap[entry.material.code] ?? null;

                return (
                  <div
                    key={`${captureScopeKey}|${entry.material.code}`}
                    className={`win-card material-tint ${materialToneClass(entry.material.code)} p-4 transition-all duration-150 ${
                      entry.isConfirmed
                        ? "border-l-[3px] border-l-primary shadow-[0_2px_12px_-2px_hsl(var(--primary)/0.25)] bg-primary/[0.03]"
                        : state.confirmed
                          ? "border-l-[3px] border-l-primary shadow-[0_2px_12px_-2px_hsl(var(--primary)/0.25)] bg-primary/[0.03]"
                          : ""
                    }`}
                    style={{ animation: `fadeSlideUp 300ms ${idx * 30}ms both` }}
                  >
                    <div className="flex flex-wrap items-center gap-4">
                      <div className="material-number w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold shrink-0">
                        {idx + 1}
                      </div>

                      <div className="min-w-[160px]">
                        <div className="text-sm font-semibold leading-tight text-foreground">{entry.material.name}</div>
                        <div className="text-[11px] text-muted-foreground">{entry.material.code}</div>
                      </div>

                      {/* PESO — dato principal obligatorio */}
                      <div className="flex flex-col gap-0.5 shrink-0">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-primary">
                          {isBattery ? "Piezas *" : "Peso (kg) *"}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <KgInput
                            materialCode={entry.material.code}
                            defaultValue={entry.kg}
                            isBattery={isBattery}
                            disabled={entry.isConfirmed && !permissions.canReopenCapture}
                            onChange={handleKgChange}
                          />
                          <span className="text-xs text-muted-foreground font-medium">{isBattery ? "pzas" : "kg"}</span>
                        </div>
                      </div>

                      {/* MONTO — opcional, separado del peso */}
                      <div className="flex flex-col gap-0.5 shrink-0 pl-3 border-l border-border/60">
                        <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                          Precio {isBattery ? "$/pza" : "$/kg"} (opcional)
                        </span>
                        {permissions.canEditPrice ? (
                          <CostInput
                            materialCode={entry.material.code}
                            defaultValue={precioFila}
                            onCommit={(code, val) => setCostPerKg(code, val)}
                          />
                        ) : (
                          <span className="win-input !w-24 text-right font-semibold text-sm tabular-nums bg-muted/50 cursor-not-allowed opacity-75">
                            {precioFila === null ? "pendiente" : precioFila.toFixed(2)}
                          </span>
                        )}
                      </div>

                      {/* Proveedor selector */}
                      <select
                        value={proveedorMap[entry.material.code] ?? ""}
                        onChange={e => setProveedor(entry.material.code, e.target.value)}
                        disabled={entry.isConfirmed && !permissions.canReopenCapture}
                        className="win-input !w-36 text-xs"
                      >
                        <option value="">Proveedor…</option>
                        {PROVEEDORES.map(p => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>

                      {/* Economic impact calculated */}
                      {entry.kg > 0 && (
                        <div className="min-w-0 px-2 py-1 rounded-md bg-accent/50 text-xs font-semibold text-foreground break-words">
                          <span className="text-muted-foreground font-normal">
                            {entry.kg} {isBattery ? "pzas" : "kg"} × {precioFila === null ? "precio pendiente" : `$${precioFila.toFixed(2)}`} ={" "}
                          </span>
                          {precioFila === null
                            ? <span className="text-amber-600">sin valor económico</span>
                            : <>💰 ${formatKPI("economic_impact", entry.kpis.economic_impact)} <span className="text-muted-foreground font-normal">MXN</span></>}
                        </div>
                      )}

                      <span className={`win-badge ${state.confirmed && !state.pending ? "win-badge-success" : "win-badge-info"}`}>
                        {state.confirmed && !state.pending ? "Guardada ✓" : entry.kg > 0 ? motivoBloqueo(entry.material.code, entry.kg) ?? "Lista para guardar" : "Sin cantidad"}
                      </span>

                      <div className="shrink-0 min-w-[100px] text-right">
                        {ts ? (
                          <div className="text-[11px] leading-tight">
                            <div className="text-muted-foreground">Actualizado</div>
                            <div className="font-medium text-foreground">{ts.date}</div>
                            <div className="text-muted-foreground">{ts.time}</div>
                          </div>
                        ) : (
                          <div className="text-[11px] text-muted-foreground italic">Sin registro</div>
                        )}
                      </div>

                      {!isBattery && (
                        <button
                          onClick={() => setOpenImpact(prev => ({ ...prev, [entry.material.code]: !prev[entry.material.code] }))}
                          className="shrink-0 text-xs font-medium px-3 py-1.5 rounded-md border border-primary/20 bg-primary/5 text-primary hover:bg-primary/10 transition-colors whitespace-nowrap"
                        >
                          {openImpact[entry.material.code] ? "▲ Ocultar" : "🌿 Ver impacto"}
                        </button>
                      )}
                    </div>

                    {/* Yield info — from catalog (hidden for BATERIAS) */}
                    {!isBattery && (
                      <>
                        <div className="mt-1.5 ml-12 text-[11px] text-muted-foreground">
                          Yield: <span className="font-medium">{(entry.material.default_yield * 100).toFixed(0)}%</span>
                          {" → "}KG netos estimados: <span className="font-semibold text-foreground">{formatKPI("kg_netos", entry.kpis.kg_netos)} kg</span>
                          <span className="ml-2 italic">(pérdida típica: {entry.material.yield_loss_reason})</span>
                        </div>
                        <div className="mt-1 ml-12 text-[10px] text-muted-foreground/70 italic">
                          Indicadores ambientales calculados sobre kg netos estimados. El valor económico se calcula sobre kg brutos capturados.
                        </div>
                      </>
                    )}
                    {isBattery && (
                      <div className="mt-1.5 ml-12 text-[11px] text-muted-foreground italic">
                        🔋 Material por pieza — no suma kg, merma ni rendimiento. Valor = piezas × precio por pieza.
                      </div>
                    )}

                    {rowErrors[entry.material.code] && (
                      <div className="mt-2 ml-12 text-[11px] text-destructive font-medium" role="alert">
                        No se guardó: {rowErrors[entry.material.code]}
                      </div>
                    )}

                    {state.pending && (
                      <div className="mt-2 ml-12 text-[11px] text-amber-600 font-medium flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 inline-block" />
                        Pendiente de guardar
                      </div>
                    )}

                    {!isBattery && openImpact[entry.material.code] && (
                      <ImpactCards kpis={entry.kpis} kgNetos={entry.kpis.kg_netos} />
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-4 win-card p-4 border border-border">
              <p className="text-xs text-muted-foreground leading-relaxed">
                <span className="font-semibold text-foreground">Metodología: </span>
                Los factores de conversión utilizados se basan en metodologías y referencias técnicas reconocidas internacionalmente, como el GHG Protocol, la EPA Waste Reduction Model (WARM) v16 (diciembre 2023) y literatura especializada del sector de reciclaje. Indicadores calculados sobre kg netos recuperados (kg capturados × yield del material).
              </p>
            </div>
            {/* Acción única, siempre a la vista */}
            <div className="sticky bottom-0 z-40 bg-card border border-border border-t-2 border-t-primary px-4 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
              <div className="text-sm min-w-0" role="status">
                {borradores.length > 0 ? (
                  <>
                    <p className="font-semibold tabular-nums">
                      {borradores.length} {borradores.length === 1 ? "fila" : "filas"} sin guardar
                      {rev.bruto > 0 && ` · ${fmt2(rev.bruto)} kg`}
                      {rev.piezas > 0 && ` · ${rev.piezas.toLocaleString("es-MX")} pza`}
                      {` · $${fmt2(rev.importe)} MXN`}
                    </p>
                    <p className={listas.length < borradores.length ? "text-warning font-medium" : "text-muted-foreground"}>
                      {listas.length === borradores.length
                        ? `${clienteActivo?.nombre ?? ""} · ${MONTHS[currentMonth]} ${currentYear}. Cada fila se guarda como una operación nueva.`
                        : !selectedClienteId
                          ? "Falta seleccionar el cliente."
                          : !puedeConfirmar
                            ? `Su rol (${roleLabel}) no permite guardar capturas.`
                            : `Falta proveedor en ${rev.sinProveedor} ${rev.sinProveedor === 1 ? "fila" : "filas"}; esas se quedarán en pantalla.`}
                    </p>
                  </>
                ) : ultimoGuardado ? (
                  <p>
                    <span className="font-semibold">{ultimoGuardado.n} {ultimoGuardado.n === 1 ? "captura guardada" : "capturas guardadas"} a las {ultimoGuardado.hora}.</span>{" "}
                    <Link to={ultimoGuardado.enlace} className="underline underline-offset-2 font-medium text-primary">Ver en Registros</Link>
                  </p>
                ) : (
                  <p className="text-muted-foreground">Capture al menos una cantidad para poder guardar.</p>
                )}
              </div>
              <button
                onClick={confirmarListas}
                disabled={listas.length === 0 || confirmandoTodas}
                className="win-btn-accent !min-h-[44px] px-6"
              >
                {confirmandoTodas ? "Guardando…" : listas.length > 0 ? `Guardar captura (${listas.length})` : "Guardar captura"}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="max-w-6xl mx-auto px-5 pb-8">
          <ExcelUploadProcessor clienteNombre={clienteActivo?.nombre ?? null} />
        </div>
      )}

    </div>
  );
};

export default DataCapture;
