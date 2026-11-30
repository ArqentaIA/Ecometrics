import { useState, useCallback, useRef, useEffect, Fragment } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "@/hooks/use-toast";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import Navigation from "@/components/Navigation";
import PageHeader from "@/components/PageHeader";
import ImpactCards from "@/components/ImpactCards";
import ExcelUploadProcessor from "@/components/ExcelUploadProcessor";
import NuevoClienteModal from "@/components/NuevoClienteModal";
import { useClientes, type NuevoClienteInput } from "@/hooks/useClientes";
import { formatKPI, esPorPieza } from "@/lib/calculationEngine";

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
        className="irm-input !w-24 !min-h-[34px] text-right font-medium tabular-nums"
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
        className="irm-input !w-28 !min-h-[34px] text-right font-semibold tabular-nums"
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

      <main className="irm-page">
        <PageHeader
          module="Captura"
          title="Recepción de materiales"
          context={
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>{clienteActivo ? clienteActivo.nombre : "Sin cliente seleccionado"} · {MONTHS[currentMonth]} {currentYear}</span>
              <span className={`irm-tag ${estadoOperacion.cls}`}>{estadoOperacion.texto}</span>
            </span>
          }
        />

        {/* 1. Contexto: cliente, proveedor y periodo */}
        <section aria-label="Contexto de la operación" className="irm-panel mb-4">
          <div className="grid gap-x-8 gap-y-4 p-4 md:grid-cols-2 xl:grid-cols-[minmax(260px,1.2fr)_minmax(200px,0.8fr)_auto]">
            <div>
              <label className="irm-label" htmlFor="cap-cliente">Cliente (obligatorio)</label>
              <div className="flex flex-wrap gap-2">
                <select
                  id="cap-cliente"
                  value={selectedClienteId ?? ""}
                  onChange={e => setSelectedClienteId(e.target.value || null)}
                  className="irm-select flex-1 min-w-[200px]"
                  aria-invalid={!clienteActivo}
                >
                  <option value="">{clientesLoading ? "Cargando clientes…" : "— Seleccione un cliente —"}</option>
                  {clientes.map(c => (
                    <option key={c.id} value={c.id}>{c.nombre}</option>
                  ))}
                </select>
                {canCreate && (
                  <button type="button" onClick={() => setShowNuevoCliente(true)} className="irm-btn irm-btn-secondary">
                    Nuevo cliente
                  </button>
                )}
              </div>
              {!clienteActivo && (
                <p className="text-xs text-destructive font-medium mt-1.5">Sin cliente seleccionado: no es posible guardar capturas.</p>
              )}
            </div>
            <div>
              <label className="irm-label" htmlFor="cap-proveedor">Proveedor general</label>
              <select id="cap-proveedor" value={provGeneral} onChange={e => aplicarProveedor(e.target.value)} className="irm-select w-full">
                <option value="">— Elegir en cada fila —</option>
                {PROVEEDORES.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
              <p className="irm-note mt-1.5">
                {provGeneral ? "Se aplica a cada material que capture; puede cambiarlo en una fila." : "Elíjalo una vez para no repetirlo en cada material."}
              </p>
            </div>
            <div>
              <span className="irm-label">Periodo · {MONTHS[currentMonth]} {currentYear}</span>
              <div className="flex flex-wrap items-center gap-2">
                <div className="irm-seg" role="group" aria-label="Año">
                  <button type="button" onClick={() => setCurrentYear(currentYear - 1)} aria-label="Año anterior">−</button>
                  <span className="px-3 flex items-center text-sm font-semibold tabular-nums border-r border-rule">{currentYear}</span>
                  <button type="button" onClick={() => setCurrentYear(currentYear + 1)} aria-label="Año siguiente">+</button>
                </div>
                <div className="irm-seg" role="group" aria-label="Mes">
                  {MONTHS.map((m, i) => (
                    <button key={m} type="button" aria-pressed={i === currentMonth} onClick={() => setCurrentMonth(i)}>{m}</button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        <NuevoClienteModal
          open={showNuevoCliente}
          onClose={() => setShowNuevoCliente(false)}
          onCreate={handleCreateCliente}
        />

        <div className="irm-tabs mb-4" role="tablist" aria-label="Forma de captura">
          {["Captura manual", "Importar Excel / CSV"].map((t, i) => (
            <button key={t} type="button" role="tab" aria-selected={activeTab === i} onClick={() => setActiveTab(i)}>{t}</button>
          ))}
        </div>

        {activeTab === 0 ? (
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px] items-start">
            {/* 2. Entrada de materiales */}
            <section aria-labelledby="cap-materiales" className="irm-panel min-w-0">
              <div className="irm-panel-head">
                <div>
                  <h2 id="cap-materiales" className="irm-panel-title">Materiales</h2>
                  <p className="irm-note">
                    {texto ? `${visibles.length} de ${materialEntries.length} materiales` : `${materialEntries.length} materiales`} · campo vacío = sin dato; 0.00 en precio = cero registrado
                  </p>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <label className="sr-only" htmlFor="cap-buscar">Buscar material</label>
                    <input id="cap-buscar" type="search" value={buscar} onChange={e => setBuscar(e.target.value)}
                      placeholder="Buscar material" className="irm-input !min-h-[34px] w-52 max-w-full" />
                  </div>
                  <button onClick={clearAll} className="irm-btn irm-btn-secondary irm-btn-sm">Limpiar cantidades</button>
                </div>
              </div>
              {visibles.length === 0 && (
                <p className="irm-empty">
                  Ningún material coincide con “{buscar}”.{" "}
                  <button type="button" className="underline underline-offset-2" onClick={() => setBuscar("")}>Ver todos</button>
                </p>
              )}
              <div className="irm-table-wrap">
                <table className="irm-table irm-table-stack" style={{ minWidth: 1040 }}>
                  <thead>
                    <tr>
                      <th>Material</th>
                      <th>Unidad</th>
                      <th className="num">Cantidad bruta</th>
                      <th className="num">Rendimiento</th>
                      <th className="num">Neto estimado</th>
                      <th className="num">Precio por unidad</th>
                      <th className="num">Importe (MXN)</th>
                      <th>Proveedor</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibles.map(entry => {
                      const code = entry.material.code;
                      const state = getState(code);
                      const ts = state.timestamp ? formatTimestamp(state.timestamp) : null;
                      const porPieza = esPorPieza(entry.material);
                      const unidad = porPieza ? "pza" : "kg";
                      const precioFila = costPerKgMap[code] ?? null;
                      const bloqueada = entry.isConfirmed && !permissions.canReopenCapture;
                      const guardada = state.confirmed && !state.pending;
                      const motivo = motivoBloqueo(code, entry.kg);
                      const na = <span className="text-muted-foreground" title="No aplica a materiales por pieza">N/A</span>;
                      const vacio = <span className="text-muted-foreground">—</span>;

                      return (
                        <Fragment key={`${captureScopeKey}|${code}`}>
                          <tr className={guardada || entry.isConfirmed ? "bg-[hsl(var(--success-surface))]" : ""}>
                            <td data-label="">
                              <span className="font-medium">{entry.material.name}</span>
                              <span className="block text-xs text-muted-foreground">{code}</span>
                            </td>
                            <td data-label="Unidad" className="text-muted-foreground">{unidad}</td>
                            <td data-label={`Cantidad bruta (${unidad})`} className="num">
                              <label className="sr-only" htmlFor={`kg-${code}`}>Cantidad bruta de {entry.material.name} en {unidad}</label>
                              <KgInput
                                materialCode={code}
                                defaultValue={entry.kg}
                                isBattery={porPieza}
                                disabled={bloqueada}
                                onChange={handleKgChange}
                              />
                            </td>
                            <td data-label="Rendimiento" className="num">{porPieza ? na : `${(entry.material.default_yield * 100).toFixed(0)}%`}</td>
                            <td data-label="Neto estimado" className="num">
                              {porPieza ? na : entry.kg > 0 ? <>{formatKPI("kg_netos", entry.kpis.kg_netos)} <span className="text-muted-foreground">kg</span></> : vacio}
                            </td>
                            <td data-label={`Precio por ${unidad} (MXN)`} className="num">
                              {permissions.canEditPrice ? (
                                <CostInput materialCode={code} defaultValue={precioFila} onCommit={(c, val) => setCostPerKg(c, val)} />
                              ) : (
                                <span title="Su rol no permite editar precios" className={precioFila === null ? "text-warning" : ""}>
                                  {precioFila === null ? "Pendiente" : `$${precioFila.toFixed(2)}`}
                                </span>
                              )}
                            </td>
                            <td data-label="Importe (MXN)" className="num font-semibold">
                              {entry.kg > 0
                                ? precioFila === null
                                  ? <span className="text-warning font-medium">Precio pendiente</span>
                                  : `$${formatKPI("economic_impact", entry.kpis.economic_impact)}`
                                : vacio}
                            </td>
                            <td data-label="Proveedor">
                              <select
                                aria-label={`Proveedor de ${entry.material.name}`}
                                value={proveedorMap[code] ?? (entry.kg > 0 ? "" : provGeneral)}
                                onChange={e => setProveedor(code, e.target.value)}
                                disabled={bloqueada}
                                className="irm-select !min-h-[34px] text-[13px] w-36"
                              >
                                <option value="">Seleccione…</option>
                                {PROVEEDORES.map(p => <option key={p} value={p}>{p}</option>)}
                              </select>
                            </td>
                            <td data-label="">
                              <div className="flex flex-col items-start gap-1 md:items-start">
                                {guardada ? (
                                  <span className="irm-tag irm-tag-ok">Guardada{ts ? ` · ${ts.time}` : ""}</span>
                                ) : entry.kg > 0 ? (
                                  motivo
                                    ? <span className="irm-tag irm-tag-warn">{motivo}</span>
                                    : <span className="irm-tag irm-tag-neutral">Lista para guardar</span>
                                ) : (
                                  <span className="text-xs text-muted-foreground">Sin cantidad</span>
                                )}
                                {!porPieza && entry.kg > 0 && (
                                  <button
                                    type="button"
                                    aria-expanded={!!openImpact[code]}
                                    onClick={() => setOpenImpact(prev => ({ ...prev, [code]: !prev[code] }))}
                                    className="text-xs underline underline-offset-2 text-muted-foreground hover:text-foreground min-h-[24px]"
                                  >
                                    {openImpact[code] ? "Ocultar impacto estimado" : "Ver impacto estimado"}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          {(rowErrors[code] || (!porPieza && openImpact[code])) && (
                            <tr>
                              <td colSpan={9} data-label="" className="!block md:!table-cell bg-accent/50">
                                {rowErrors[code] && (
                                  <p className="text-sm text-destructive font-medium text-left" role="alert">
                                    No se guardó {entry.material.name}: {rowErrors[code]} Sus datos permanecen en pantalla.
                                  </p>
                                )}
                                {!porPieza && openImpact[code] && (
                                  <div className="text-left w-full">
                                    <ImpactCards kpis={entry.kpis} kgNetos={entry.kpis.kg_netos} />
                                    {entry.material.yield_loss_reason && (
                                      <p className="irm-note mt-2">Pérdida típica: {entry.material.yield_loss_reason}</p>
                                    )}
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="irm-note px-4 py-3 border-t border-rule">
                Neto estimado = cantidad bruta × rendimiento del material. Los indicadores ambientales se estiman sobre el neto; el importe se calcula sobre la cantidad bruta.
                Los materiales por pieza no suman kg, merma ni rendimiento. Factores: GHG Protocol y EPA WARM v16 (diciembre 2023).
              </p>
            </section>

            {/* 3. Revisión y 4. acción */}
            <aside aria-labelledby="cap-revision" className="irm-panel xl:sticky xl:top-14">
              <div className="irm-panel-head">
                <h2 id="cap-revision" className="irm-panel-title">Revisión</h2>
                <span className={`irm-tag ${estadoOperacion.cls}`}>{borradores.length > 0 ? "Borrador" : guardadas > 0 ? "Guardado" : "Vacío"}</span>
              </div>
              <dl className="irm-dl">
                <div><dt>Cliente</dt><dd className="!font-medium">{clienteActivo?.nombre ?? "—"}</dd></div>
                <div><dt>Periodo</dt><dd>{MONTHS[currentMonth]} {currentYear}</dd></div>
                <div><dt>Filas sin guardar</dt><dd>{borradores.length}</dd></div>
                <div><dt>Cantidad bruta</dt><dd>{borradores.length ? fmt2(rev.bruto) : "—"} <span className="font-normal text-muted-foreground">kg</span></dd></div>
                <div><dt>Neto estimado</dt><dd>{borradores.length ? fmt2(rev.neto) : "—"} <span className="font-normal text-muted-foreground">kg</span></dd></div>
                {rev.piezas > 0 && <div><dt>Piezas (aparte)</dt><dd>{rev.piezas.toLocaleString("es-MX")} <span className="font-normal text-muted-foreground">pza</span></dd></div>}
                <div>
                  <dt>Importe</dt>
                  <dd>
                    {borradores.length ? `$${fmt2(rev.importe)}` : "—"} <span className="font-normal text-muted-foreground">MXN</span>
                    {rev.sinPrecio > 0 && <span className="block text-xs font-medium text-warning">{rev.sinPrecio} con precio pendiente</span>}
                  </dd>
                </div>
              </dl>
              <div className="px-4 py-3 border-t border-border">
                <p className="irm-label">Requisitos para guardar</p>
                <ul className="space-y-1.5 text-sm">
                  {req(!!selectedClienteId, "Cliente seleccionado")}
                  {req(borradores.length > 0, "Al menos una cantidad capturada")}
                  {req(borradores.length > 0 && rev.sinProveedor === 0, rev.sinProveedor > 0 ? `Proveedor en cada fila (faltan ${rev.sinProveedor})` : "Proveedor en cada fila")}
                  {req(puedeConfirmar, puedeConfirmar ? `Rol con permiso (${roleLabel})` : `Su rol (${roleLabel}) no permite guardar`)}
                </ul>
              </div>
            </aside>

            {/* Acción única, siempre a la vista */}
            <div className="xl:col-span-2 sticky bottom-0 z-40 bg-card border border-border border-t-2 border-t-primary px-4 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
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
                className="irm-btn irm-btn-primary !min-h-[44px] px-6"
              >
                {confirmandoTodas ? "Guardando…" : listas.length > 0 ? `Guardar captura (${listas.length})` : "Guardar captura"}
              </button>
            </div>
          </div>
        ) : (
          <ExcelUploadProcessor clienteNombre={clienteActivo?.nombre ?? null} />
        )}
      </main>
    </div>
  );
};

export default DataCapture;
