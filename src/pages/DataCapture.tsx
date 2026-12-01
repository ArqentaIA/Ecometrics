import { useState, useCallback, useRef, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "@/hooks/use-toast";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import Navigation from "@/components/Navigation";
import HeaderLogos from "@/components/HeaderLogos";
import ImpactCards from "@/components/ImpactCards";
import ExcelUploadProcessor from "@/components/ExcelUploadProcessor";
import NuevoClienteModal from "@/components/NuevoClienteModal";
import { useClientes, type NuevoClienteInput } from "@/hooks/useClientes";
import { formatKPI, esPorPieza } from "@/lib/calculationEngine";
import { materialToneClass } from "@/lib/materialTone";
import { ordenarPorFrecuencia } from "@/lib/capturaOrden";
import { useMaterialesFrecuentes } from "@/hooks/useMaterialesFrecuentes";

const AYUDA_KEY = "irm-captura-ayuda";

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
        className="win-input !w-32 !min-h-[44px] text-right text-base font-semibold tabular-nums disabled:cursor-not-allowed"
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
  // «¿Todo viene del mismo proveedor?»: sí = un solo selector; no = selector en cada material
  const [mismoProv, setMismoProv] = useState(true);
  const [priceOpen, setPriceOpen] = useState<Record<string, boolean>>({});
  // Ayuda breve: visible la primera vez; la preferencia es del navegador, no un dato del sistema
  const [ayuda, setAyuda] = useState(() => {
    try { return localStorage.getItem(AYUDA_KEY) !== "oculta"; } catch { return true; }
  });
  const ocultarAyudaSiempre = () => {
    try { localStorage.setItem(AYUDA_KEY, "oculta"); } catch { /* sin almacenamiento: solo se cierra */ }
    setAyuda(false);
  };
  const frecuencia = useMaterialesFrecuentes(selectedClienteId);
  // Resultado del último guardado, con el alcance para consultarlo en Registros
  const [ultimoGuardado, setUltimoGuardado] = useState<{ n: number; hora: string; enlace: string } | null>(null);
  // La búsqueda de material vive en la dirección
  const [params, setParams] = useSearchParams();
  const buscar = params.get("q") ?? "";
  const soloCapturados = params.get("solo") === "1";
  const setFiltros = (f: { q?: string; solo?: boolean }) =>
    setParams(prev => {
      const next = new URLSearchParams(prev);
      if (f.q !== undefined) { if (f.q) next.set("q", f.q); else next.delete("q"); }
      if (f.solo !== undefined) { if (f.solo) next.set("solo", "1"); else next.delete("solo"); }
      return next;
    }, { replace: true });

  // Cambiar de cliente o periodo abre otro alcance: no se arrastran estados de otra operación
  useEffect(() => {
    setCaptureStates({});
    setRowErrors({});
    setUltimoGuardado(null);
    setPriceOpen({});
  }, [captureScopeKey]);

  const getState = (code: string): CaptureState =>
    captureStates[code] ?? { confirmed: false, pending: false, timestamp: null, feedbackVisible: false };

  const handleKgChange = useCallback((code: string, kg: number) => {
    setMaterialKg(code, kg);
    if (kg > 0 && provGeneral && (mismoProv || !proveedorMap[code])) setProveedor(code, provGeneral);
    setCaptureStates(prev => ({
      ...prev,
      [code]: { ...prev[code], confirmed: false, pending: kg > 0, timestamp: prev[code]?.timestamp ?? null, feedbackVisible: false },
    }));
  }, [setMaterialKg, setProveedor, provGeneral, proveedorMap, mismoProv]);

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
    if (!kg) return "Escriba el peso";
    if (st.confirmed && !st.pending) return null;
    if (!selectedClienteId) return "Falta el cliente";
    if (!proveedorMap[code]) return "Falta el proveedor";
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
        // Los campos se limpian al guardar: se vuelve a la lista completa para ver las filas guardadas
        setFiltros({ solo: false });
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

  const cambiarMismoProv = (si: boolean) => {
    setMismoProv(si);
    if (si && provGeneral) aplicarProveedor(provGeneral);
  };

  const texto = buscar.trim().toLowerCase();
  const { orden: ordenadas, frecuentes } = ordenarPorFrecuencia(materialEntries, e => e.material.code, frecuencia);
  const visibles = ordenadas.filter(e => {
    if (texto && !(e.material.name.toLowerCase().includes(texto) || e.material.code.toLowerCase().includes(texto))) return false;
    if (soloCapturados && !(e.kg > 0)) return false;
    return true;
  });
  const conCantidad = materialEntries.filter(e => e.kg > 0).length;

  const fmt2 = (n: number) => n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sinCliente = !selectedClienteId;

  const enfocar = (id: string) => {
    window.setTimeout(() => {
      const el = document.getElementById(id);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      (el as HTMLElement).focus({ preventScroll: true });
    }, 60);
  };

  /** Lo que falta para poder guardar todo, dicho en una frase y con el lugar exacto donde se corrige */
  const falta: { texto: string; ir?: () => void } | null = (() => {
    if (borradores.length === 0 || listas.length === borradores.length) return null;
    if (sinCliente) return { texto: "Falta elegir el cliente (paso 1).", ir: () => enfocar("cap-cliente") };
    if (!puedeConfirmar) return { texto: `Su rol (${roleLabel}) no permite guardar capturas.` };
    if (rev.sinProveedor > 0) {
      if (mismoProv) return { texto: "Falta elegir el proveedor (paso 2).", ir: () => enfocar("cap-proveedor") };
      const primera = borradores.find(e => !proveedorMap[e.material.code]);
      return {
        texto: `Falta el proveedor en ${rev.sinProveedor} ${rev.sinProveedor === 1 ? "material" : "materiales"}.`,
        ir: primera ? () => { setFiltros({ q: "", solo: false }); enfocar(`prov-${primera.material.code}`); } : undefined,
      };
    }
    return null;
  })();

  const vaciar = () => {
    if (window.confirm("¿Vaciar todos los pesos escritos que aún no se han guardado?\n\nLas operaciones ya guardadas no se modifican.")) clearAll();
  };

  const paso = (n: number, titulo: string, detalle?: string) => (
    <div className="flex items-center gap-3 mb-3">
      <span aria-hidden="true" className="w-7 h-7 shrink-0 rounded-full bg-primary text-primary-foreground text-sm font-bold flex items-center justify-center">{n}</span>
      <div className="min-w-0">
        <h2 className="font-heading text-base font-bold leading-tight"><span className="sr-only">Paso {n}: </span>{titulo}</h2>
        {detalle && <p className="text-xs text-muted-foreground">{detalle}</p>}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen">
      <Navigation />

      {/* Header */}
      <div className="max-w-6xl mx-auto px-5 pt-6 pb-2">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-4">
          <Link to="/" className="hover:text-foreground">Inicio</Link>
          <span className="opacity-40">›</span>
          <span>Captura de Datos</span>
          <span className="opacity-40">›</span>
          <span className="text-foreground font-medium">{MONTHS[currentMonth]} {currentYear}</span>
        </div>
        <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-heading text-2xl font-bold tracking-tight">Captura de Datos</h1>
            <button type="button" onClick={() => setAyuda(v => !v)} aria-expanded={ayuda} className="win-btn-standard text-xs px-3">
              ¿Cómo capturo?
            </button>
          </div>
          <HeaderLogos />
        </div>
      </div>

      {/* Ayuda breve */}
      {ayuda && (
        <div className="max-w-6xl mx-auto px-5 mb-5">
          <div className="irm-alert irm-alert-info rounded-lg p-4" role="note" aria-label="Cómo capturar">
            <ol className="text-sm space-y-1 list-decimal list-inside">
              <li>Elija el <strong>cliente</strong> y el <strong>mes</strong> al que corresponde el material.</li>
              <li>Escriba el <strong>peso</strong> solo en los materiales que recibió; los demás se dejan vacíos.</li>
              <li>Revise el resumen de abajo y presione <strong>Guardar captura</strong>.</li>
            </ol>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => setAyuda(false)} className="win-btn-standard text-xs px-3">Entendido</button>
              <button type="button" onClick={ocultarAyudaSiempre} className="win-btn-subtle text-xs px-3">No volver a mostrar</button>
            </div>
          </div>
        </div>
      )}

      {/* Paso 1: cliente y período */}
      <div className="max-w-6xl mx-auto px-5 mb-5">
        <section className="rounded-xl border border-border bg-card p-4" aria-label="Paso 1: cliente y período">
          {paso(1, "¿De quién y de cuándo?", "El cliente y el mes al que corresponde el material.")}
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <label htmlFor="cap-cliente" className="block text-xs font-semibold mb-1">Cliente</label>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  id="cap-cliente"
                  value={selectedClienteId ?? ""}
                  onChange={e => setSelectedClienteId(e.target.value || null)}
                  className="win-input text-sm min-w-0 flex-1 basis-56"
                >
                  <option value="">{clientesLoading ? "Cargando clientes…" : "— Seleccione un cliente —"}</option>
                  {clientes.map(c => (
                    <option key={c.id} value={c.id}>{c.nombre}</option>
                  ))}
                </select>
                {canCreate && (
                  <button type="button" onClick={() => setShowNuevoCliente(true)} className="win-btn-standard text-xs px-3">
                    + Nuevo cliente
                  </button>
                )}
              </div>
            </div>
            <div>
              <span className="block text-xs font-semibold mb-1">Mes y año</span>
              <div className="flex items-center gap-3 flex-wrap">
                <div className="flex flex-wrap gap-0.5 bg-secondary rounded-lg p-0.5" role="group" aria-label="Mes">
                  {MONTHS.map((m, i) => (
                    <button
                      key={m}
                      onClick={() => setCurrentMonth(i)}
                      aria-pressed={i === currentMonth}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-all duration-150 ${
                        i === currentMonth
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground hover:bg-card/50"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-0.5 bg-secondary rounded-lg p-0.5" role="group" aria-label="Año">
                  <button onClick={() => setCurrentYear(currentYear - 1)} aria-label="Año anterior"
                    className="win-btn-subtle px-2 py-1 text-xs rounded-md">−</button>
                  <span className="px-3 py-1 text-sm font-semibold">{currentYear}</span>
                  <button onClick={() => setCurrentYear(currentYear + 1)} aria-label="Año siguiente"
                    className="win-btn-subtle px-2 py-1 text-xs rounded-md">+</button>
                </div>
              </div>
            </div>
          </div>
          <p className="mt-3 text-sm" role="status">
            {clienteActivo ? (
              <>Registrando para <strong className="text-primary">{clienteActivo.nombre}</strong> · <strong>{MONTHS[currentMonth]} {currentYear}</strong></>
            ) : (
              <span className="text-muted-foreground">Elija el cliente para comenzar.</span>
            )}
          </p>
        </section>
      </div>

      <NuevoClienteModal
        open={showNuevoCliente}
        onClose={() => setShowNuevoCliente(false)}
        onCreate={handleCreateCliente}
      />

      {/* Tabs */}
      <div className="max-w-6xl mx-auto px-5 mb-5">
        <div className="flex gap-0 border-b border-border">
          {["📋 Captura por Material", "📂 Subir Excel / CSV"].map((t, i) => (
            <button
              key={t}
              onClick={() => setActiveTab(i)}
              className={`relative pb-3 px-4 text-sm transition-all duration-150 ${
                activeTab === i ? "text-foreground font-semibold" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t}
              {activeTab === i && (
                <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-6 h-[3px] bg-primary rounded-t-full" />
              )}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 0 ? (
        <div className="max-w-6xl mx-auto px-5 pb-8">
          <section aria-label="Paso 2: materiales recibidos">
            {paso(2, "¿Qué se recibió?", "Escriba el peso solo en los materiales recibidos.")}

            {/* Un solo proveedor claro */}
            <div className="rounded-lg border border-border bg-card p-3 mb-3 flex flex-wrap items-center gap-x-5 gap-y-2">
              <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <legend className="float-left mr-4 text-sm font-semibold">¿Todo viene del mismo proveedor?</legend>
                <label className="inline-flex items-center gap-1.5 text-sm cursor-pointer">
                  <input type="radio" name="cap-mismo-prov" checked={mismoProv} onChange={() => cambiarMismoProv(true)} /> Sí
                </label>
                <label className="inline-flex items-center gap-1.5 text-sm cursor-pointer">
                  <input type="radio" name="cap-mismo-prov" checked={!mismoProv} onChange={() => cambiarMismoProv(false)} /> No, elegir en cada material
                </label>
              </fieldset>
              {mismoProv && (
                <div className="flex items-center gap-2">
                  <label htmlFor="cap-proveedor" className="text-sm">Proveedor</label>
                  <select id="cap-proveedor" value={provGeneral} onChange={e => aplicarProveedor(e.target.value)} className="win-select">
                    <option value="">— Elija el proveedor —</option>
                    {PROVEEDORES.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3">
              <input
                type="search" aria-label="Buscar material" value={buscar}
                onChange={e => setFiltros({ q: e.target.value })}
                placeholder="Escriba el material que busca…"
                className="win-input !min-h-[42px] flex-1 basis-64 max-w-md"
              />
              <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
                <input type="checkbox" checked={soloCapturados} onChange={e => setFiltros({ solo: e.target.checked })} />
                Ver solo los que llevo capturados ({conCantidad})
              </label>
            </div>

            {sinCliente && (
              <div className="irm-alert irm-alert-info rounded-lg p-3 mb-3 text-sm flex flex-wrap items-center gap-3" role="status">
                <span>Elija el cliente en el paso 1 para habilitar los materiales.</span>
                <button type="button" onClick={() => enfocar("cap-cliente")} className="win-btn-standard text-xs px-3">Ir al paso 1</button>
              </div>
            )}

            <div className={`space-y-2 ${sinCliente ? "opacity-60" : ""}`}>
              {visibles.length === 0 && (
                <p className="win-card p-4 text-sm text-muted-foreground">
                  {soloCapturados && conCantidad === 0
                    ? "Todavía no ha escrito ningún peso. Quite la marca «Ver solo los que llevo capturados» para ver todos los materiales."
                    : "Ningún material coincide con la búsqueda."}
                </p>
              )}
              {visibles.map((entry, idx) => {
                const code = entry.material.code;
                const state = getState(code);
                const isBattery = esPorPieza(entry.material);
                const unidad = isBattery ? "pza" : "kg";
                const precioFila = costPerKgMap[code] ?? null;
                const guardada = state.confirmed && !state.pending;
                const motivo = entry.kg > 0 && !guardada ? motivoBloqueo(code, entry.kg) : null;
                const bloqueada = (entry.isConfirmed && !permissions.canReopenCapture) || sinCliente;
                const habitual = precioFila !== null && precioFila === (entry.material.default_cost_per_kg ?? null);
                const detalle = !!openImpact[code];

                return (
                  <div
                    key={`${captureScopeKey}|${code}`}
                    className={`win-card material-tint ${materialToneClass(idx)} p-4 transition-all duration-150 ${
                      entry.isConfirmed || state.confirmed
                        ? "border-l-[3px] border-l-primary shadow-[0_2px_12px_-2px_hsl(var(--primary)/0.25)] bg-primary/[0.03]"
                        : ""
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                      <div className="material-number w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold shrink-0">
                        {idx + 1}
                      </div>

                      <div className="min-w-[170px] flex-1 basis-44">
                        <label htmlFor={`kg-${code}`} className="block text-base font-semibold leading-tight text-foreground">{entry.material.name}</label>
                        <div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-2">
                          <span>{code}</span>
                          {frecuentes.has(code) && <span className="irm-tag irm-tag-ok">Frecuente</span>}
                        </div>
                      </div>

                      {/* PESO — único dato obligatorio */}
                      <div className="flex items-center gap-2 shrink-0">
                        <KgInput
                          materialCode={code}
                          defaultValue={entry.kg}
                          isBattery={isBattery}
                          disabled={bloqueada}
                          onChange={handleKgChange}
                        />
                        <span className="text-sm text-muted-foreground font-medium w-10">{isBattery ? "piezas" : "kg"}</span>
                      </div>

                      {/* Precio: ya viene cargado; se cambia solo si hace falta */}
                      <div className="shrink-0 text-xs min-w-[150px]">
                        {permissions.canEditPrice && priceOpen[code] ? (
                          <label className="flex items-center gap-2">
                            <span className="text-muted-foreground">Precio $/{unidad}</span>
                            <CostInput materialCode={code} defaultValue={precioFila} onCommit={(c, val) => setCostPerKg(c, val)} />
                          </label>
                        ) : (
                          <div>
                            <span className="text-muted-foreground">{precioFila === null ? "Sin precio" : habitual ? "Precio habitual " : "Precio "}</span>
                            {precioFila !== null && <span className="font-semibold tabular-nums">${precioFila.toFixed(2)}/{unidad}</span>}
                            {permissions.canEditPrice && (
                              <button
                                type="button"
                                onClick={() => setPriceOpen(prev => ({ ...prev, [code]: true }))}
                                className="ml-2 underline underline-offset-2 text-primary font-medium"
                                aria-label={`${precioFila === null ? "Agregar" : "Cambiar"} precio de ${entry.material.name}`}
                              >
                                {precioFila === null ? "agregar" : "cambiar"}
                              </button>
                            )}
                          </div>
                        )}
                        {entry.kg > 0 && (
                          <div className="mt-0.5 tabular-nums">
                            {precioFila === null
                              ? <span className="text-warning">Sin valor económico</span>
                              : <span className="font-semibold">= ${formatKPI("economic_impact", entry.kpis.economic_impact)} MXN</span>}
                          </div>
                        )}
                      </div>

                      {!mismoProv && (
                        <select
                          id={`prov-${code}`}
                          aria-label={`Proveedor de ${entry.material.name}`}
                          value={proveedorMap[code] ?? ""}
                          onChange={e => setProveedor(code, e.target.value)}
                          disabled={bloqueada}
                          className="win-input !w-40 text-xs"
                        >
                          <option value="">Proveedor…</option>
                          {PROVEEDORES.map(p => <option key={p} value={p}>{p}</option>)}
                        </select>
                      )}

                      <div className="ml-auto flex flex-wrap items-center gap-3">
                        {guardada ? (
                          <span className="win-badge win-badge-success">
                            Guardada ✓{state.timestamp ? ` ${state.timestamp.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}` : ""}
                          </span>
                        ) : entry.kg > 0 ? (
                          <span className={`win-badge ${motivo ? "win-badge-warning" : "win-badge-info"}`}>{motivo ?? "Lista para guardar"}</span>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => setOpenImpact(prev => ({ ...prev, [code]: !prev[code] }))}
                          aria-expanded={detalle}
                          className="text-xs font-medium underline underline-offset-2 text-muted-foreground hover:text-foreground whitespace-nowrap"
                          aria-label={`${detalle ? "Ocultar" : "Ver"} detalle de ${entry.material.name}`}
                        >
                          {detalle ? "Ocultar detalle" : "Ver detalle"}
                        </button>
                      </div>
                    </div>

                    {rowErrors[code] && (
                      <div className="mt-2 ml-12 text-xs text-destructive font-medium" role="alert">
                        No se guardó: {rowErrors[code]}
                      </div>
                    )}

                    {detalle && (
                      <div className="mt-3 ml-12 text-xs text-muted-foreground space-y-1">
                        {mismoProv && entry.kg > 0 && proveedorMap[code] && <p>Proveedor: <span className="font-medium text-foreground">{proveedorMap[code]}</span></p>}
                        {isBattery ? (
                          <p>Este material se registra por pieza: no suma kg ni rendimiento. Valor = piezas × precio por pieza.</p>
                        ) : (
                          <>
                            <p>
                              Rendimiento <span className="font-medium">{(entry.material.default_yield * 100).toFixed(0)} %</span>
                              {" → "}se recuperan aprox. <span className="font-semibold text-foreground">{formatKPI("kg_netos", entry.kpis.kg_netos)} kg</span>
                              <span className="ml-1">(pérdida típica: {entry.material.yield_loss_reason})</span>
                            </p>
                            <p>El impacto ambiental se estima sobre los kg recuperados; el valor económico, sobre el peso capturado.</p>
                            {entry.kg > 0 && <ImpactCards kpis={entry.kpis} kgNetos={entry.kpis.kg_netos} />}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
              <p className="text-xs text-muted-foreground leading-relaxed max-w-3xl">
                <span className="font-semibold text-foreground">Metodología: </span>
                Los factores de conversión utilizados se basan en metodologías y referencias técnicas reconocidas internacionalmente, como el GHG Protocol, la EPA Waste Reduction Model (WARM) v16 (diciembre 2023) y literatura especializada del sector de reciclaje. Indicadores calculados sobre kg netos recuperados (kg capturados × rendimiento del material).
              </p>
              {borradores.length > 0 && (
                <button type="button" onClick={vaciar} className="win-btn-subtle text-xs px-3 text-muted-foreground">Vaciar lo no guardado</button>
              )}
            </div>
          </section>

          {/* Paso 3: acción única, siempre a la vista */}
          <section
            aria-label="Paso 3: revise y guarde"
            className="sticky bottom-0 z-40 mt-4 bg-card border border-border border-t-2 border-t-primary px-4 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2"
          >
            <div className="flex items-start gap-3 min-w-0">
              <span aria-hidden="true" className="w-7 h-7 shrink-0 rounded-full bg-primary text-primary-foreground text-sm font-bold flex items-center justify-center">3</span>
              <div className="text-sm min-w-0" role="status">
                <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Revise y guarde</p>
                {borradores.length > 0 ? (
                  <>
                    <p className="font-semibold tabular-nums">
                      {clienteActivo ? `${clienteActivo.nombre} · ` : ""}{MONTHS[currentMonth]} {currentYear}
                      {` · ${borradores.length} ${borradores.length === 1 ? "material" : "materiales"}`}
                      {rev.bruto > 0 && ` · ${fmt2(rev.bruto)} kg`}
                      {rev.piezas > 0 && ` · ${rev.piezas.toLocaleString("es-MX")} pza`}
                      {` · $${fmt2(rev.importe)} MXN`}
                    </p>
                    {falta ? (
                      <p className="text-warning font-medium flex flex-wrap items-center gap-2">
                        <span>{falta.texto}</span>
                        {falta.ir && <button type="button" onClick={falta.ir} className="win-btn-standard text-xs px-3 !min-h-[28px]">Ir a corregir</button>}
                      </p>
                    ) : (
                      <p className="text-muted-foreground">Todo listo. Cada material se guarda como una operación nueva.</p>
                    )}
                  </>
                ) : ultimoGuardado ? (
                  <p>
                    <span className="font-semibold">{ultimoGuardado.n} {ultimoGuardado.n === 1 ? "captura guardada" : "capturas guardadas"} a las {ultimoGuardado.hora}.</span>{" "}
                    <Link to={ultimoGuardado.enlace} className="underline underline-offset-2 font-medium text-primary">Ver en Registros</Link>
                  </p>
                ) : (
                  <p className="text-muted-foreground">
                    {sinCliente ? "Elija el cliente (paso 1) para comenzar." : "Escriba el peso de al menos un material (paso 2)."}
                  </p>
                )}
              </div>
            </div>
            <button
              onClick={confirmarListas}
              disabled={listas.length === 0 || confirmandoTodas}
              className="win-btn-accent !min-h-[44px] px-6 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {confirmandoTodas ? "Guardando…" : listas.length > 0 ? `Guardar captura (${listas.length})` : "Guardar captura"}
            </button>
          </section>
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
