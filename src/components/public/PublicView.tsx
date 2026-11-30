import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { usePublicDashboardFilter } from "@/hooks/usePublicDashboardFilter";
import { formatKPI } from "@/lib/calculationEngine";
import logoIRM from "@/assets/logo-imr-gris.png";
import logoAC from "@/assets/logo-ac-recicladores.png";

const MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

/* ---------- Acceso: token y PIN (misma validación que antes) ---------- */

const GateFrame = ({ children }: { children: ReactNode }) => (
  <div className="min-h-screen flex flex-col">
    <div className="h-1.5 bg-nav" />
    <main className="flex-1 flex items-center justify-center px-4 py-10">
      <div className="irm-panel w-full max-w-[380px] p-7">
        <div className="irm-light bg-card flex items-center justify-between gap-4 mb-6 px-4 py-3 rounded-[3px]">
          <img src={logoIRM} alt="IRM Circular Intelligence" className="h-16 w-auto object-contain" />
          <img src={logoAC} alt="Asociación de Recicladores del Estado de Querétaro A.C." className="h-16 w-auto object-contain" />
        </div>
        {children}
      </div>
    </main>
  </div>
);

const PinScreen = ({ onSubmit, error, loading }: { onSubmit: (pin: string) => void; error: string | null; loading: boolean }) => {
  const [pin, setPin] = useState("");
  return (
    <GateFrame>
      <h1 className="text-[24px] leading-tight font-semibold">Acceso a indicadores</h1>
      <p className="text-sm text-muted-foreground mt-1 mb-5">Ingrese el código que recibió junto con el enlace.</p>
      <form onSubmit={e => { e.preventDefault(); if (pin.trim()) onSubmit(pin.trim()); }} className="space-y-4">
        <div>
          <label className="irm-label" htmlFor="pub-pin">Código de acceso</label>
          <input id="pub-pin" type="password" value={pin} onChange={e => setPin(e.target.value)} autoFocus
            className="irm-input font-mono tracking-widest" aria-invalid={!!error} />
        </div>
        {error && <p className="irm-alert irm-alert-danger" role="alert">{error}</p>}
        <button type="submit" disabled={loading || !pin.trim()} className="irm-btn irm-btn-primary w-full !min-h-[44px]">
          {loading ? "Verificando…" : "Entrar"}
        </button>
      </form>
    </GateFrame>
  );
};

/** Valida el token (y el PIN si aplica) antes de mostrar el contenido. */
export const PublicGate = ({ children }: { children: (token: string) => ReactNode }) => {
  const [searchParams] = useSearchParams();
  const tokenParam = searchParams.get("token");
  const [stage, setStage] = useState<"checking-token" | "pin-required" | "checking-pin" | "valid" | "invalid">("checking-token");
  const [pinError, setPinError] = useState<string | null>(null);

  useEffect(() => {
    if (!tokenParam) { setStage("invalid"); return; }
    (async () => {
      const { data, error } = await supabase.rpc("validate_public_token", { _token: tokenParam });
      if (!error && data === true) {
        // Enlaces sin PIN entran directo
        const { data: pinOk, error: pinErr } = await supabase.rpc("validate_public_token_with_pin", { _token: tokenParam, _pin: "" });
        if (!pinErr && pinOk === true) setStage("valid");
        else setStage("pin-required");
      } else setStage("invalid");
    })();
  }, [tokenParam]);

  const handlePinSubmit = async (pin: string) => {
    setPinError(null);
    setStage("checking-pin");
    const { data, error } = await supabase.rpc("validate_public_token_with_pin" as any, { _token: tokenParam!, _pin: pin });
    if (!error && data === true) setStage("valid");
    else { setPinError("Código incorrecto. Intente de nuevo."); setStage("pin-required"); }
  };

  if (stage === "checking-token")
    return <GateFrame><p className="text-sm text-muted-foreground" role="status">Verificando acceso…</p></GateFrame>;
  if (stage === "invalid")
    return (
      <GateFrame>
        <h1 className="text-[24px] leading-tight font-semibold">Acceso no disponible</h1>
        <p className="text-sm text-muted-foreground mt-2">
          El enlace no es válido, está inactivo o venció. Solicite un enlace vigente a su proveedor.
        </p>
      </GateFrame>
    );
  if (stage === "pin-required" || stage === "checking-pin")
    return <PinScreen onSubmit={handlePinSubmit} error={pinError} loading={stage === "checking-pin"} />;

  return <>{children(tokenParam!)}</>;
};

/* ---------- Contenido ---------- */

type KpiKey = "volume" | "reincorporation" | "economic" | "co2" | "energy" | "water" | "trees";

const KPI_OPTIONS: { key: KpiKey; label: string }[] = [
  { key: "volume", label: "Masa recuperada" },
  { key: "reincorporation", label: "Neto reincorporado" },
  { key: "economic", label: "Valor económico" },
  { key: "co2", label: "CO₂e" },
  { key: "energy", label: "Energía" },
  { key: "water", label: "Agua" },
  { key: "trees", label: "Árboles" },
];

interface Monthly { month: number; value: number }

const IndicatorPanel = ({
  title, value, unit, note, estimado, monthly, selectedMonths, top, topUnit, dashYear,
}: {
  title: string; value: string; unit: string; note?: string; estimado?: boolean;
  monthly: Monthly[]; selectedMonths: number[] | null;
  top: { name: string; value: number; text: string }[]; topUnit: string; dashYear: number;
}) => {
  const max = Math.max(0, ...monthly.map(m => m.value));
  const topMax = Math.max(0, ...top.map(t => t.value));
  return (
    <section className="irm-panel flex flex-col">
      <div className="irm-panel-head">
        <h2 className="irm-panel-title">{title}</h2>
        {estimado && <span className="irm-tag irm-tag-neutral">Estimación</span>}
      </div>
      <div className="px-4 pt-3 pb-4">
        <p className="irm-measure-value">{value}<span className="irm-unit">{unit}</span></p>
        {note && <p className="irm-note mt-1">{note}</p>}
      </div>
      {max > 0 && (
        <div className="px-4 py-3 border-t border-rule">
          <p className="irm-label">Por mes · {dashYear}</p>
          <div className="flex items-end gap-1 h-16" role="img" aria-label={`${title} por mes en ${dashYear}`}>
            {monthly.map(m => {
              const activo = selectedMonths === null || selectedMonths.includes(m.month);
              return (
                <div key={m.month} className="flex-1 h-full flex items-end" title={`${MONTHS[m.month - 1]}: ${m.value.toLocaleString("es-MX", { maximumFractionDigits: 2 })} ${unit}`}>
                  <span className={`block w-full ${activo ? "bg-primary" : "bg-input"}`} style={{ height: `${(m.value / max) * 100}%`, minHeight: m.value > 0 ? 2 : 0 }} />
                </div>
              );
            })}
          </div>
          <div className="flex gap-1 mt-1">
            {MONTHS.map(m => <span key={m} className="flex-1 text-center text-[10px] text-muted-foreground">{m[0]}</span>)}
          </div>
        </div>
      )}
      {top.length > 0 && (
        <div className="px-4 py-3 border-t border-rule mt-auto">
          <p className="irm-label">Principales materiales ({topUnit})</p>
          <ul className="space-y-1.5">
            {top.map(t => (
              <li key={t.name} className="text-[13px]">
                <div className="flex justify-between gap-3">
                  <span className="truncate">{t.name}</span>
                  <span className="tabular-nums font-medium">{t.text}</span>
                </div>
                <div className="irm-bar mt-0.5" aria-hidden="true"><span style={{ width: `${topMax > 0 ? (t.value / topMax) * 100 : 0}%` }} /></div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};

/**
 * Vista pública de solo lectura.
 * mode "kpis": solo indicadores, con selección de cuáles ver.
 * mode "full": indicadores y detalle por material.
 */
export const PublicContent = ({ token, mode, initialKpis }: { token: string; mode: "kpis" | "full"; initialKpis?: string | null }) => {
  const {
    dashYear, setDashYear, selectedMonths, toggleMonth, clearSelection, isAllMonths,
    confirmedTotals: totals, materialEntries, confirmedEntries,
    allMonthsEconomic, allMonthsCo2, allMonthsEnergia, allMonthsArboles, allMonthsAgua, allMonthsKgNetos,
    loading, lastUpdated, catalogLoading, error, hasLoaded,
  } = usePublicDashboardFilter(token);

  const pedido = (initialKpis ?? "").split(",").filter(k => KPI_OPTIONS.some(o => o.key === k)) as KpiKey[];
  // Compatibilidad con enlaces anteriores (trees, co2, energy, water, economic, volume, reincorporation)
  const [visible, setVisible] = useState<Set<KpiKey>>(new Set(pedido.length ? pedido : KPI_OPTIONS.map(o => o.key)));
  const toggle = (k: KpiKey) =>
    setVisible(prev => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k); else next.add(k);
      return next;
    });

  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const fullscreenDisponible = typeof document !== "undefined" && !!document.documentElement.requestFullscreen;
  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch { /* el navegador rechazó la solicitud */ }
  };

  const periodLabel = isAllMonths ? `Acumulado ${dashYear}` : selectedMonths!.map(m => MONTHS[m - 1]).join(", ") + ` ${dashYear}`;
  const pesados = confirmedEntries.filter(e => e.material.unidad !== "pza");
  const hasAnyAgua = confirmedEntries.some(e => e.kpis.uses_agua && e.kpis.agua > 0);
  const top3 = (get: (e: typeof confirmedEntries[number]) => number, fmt: (n: number) => string, src = pesados) =>
    src.filter(e => get(e) > 0).sort((a, b) => get(b) - get(a)).slice(0, 3)
      .map(e => ({ name: e.material.name, value: get(e), text: fmt(get(e)) }));
  const dato = (t: string) => (hasLoaded ? t : "—");
  const show = (k: KpiKey) => mode === "full" || visible.has(k);
  const rendimiento = totals.kgBrutos > 0 ? totals.kgNetos / totals.kgBrutos : null;
  const tabla = materialEntries.filter(e => e.isConfirmed && e.kg > 0);

  const comunes = { selectedMonths, dashYear };

  return (
    <div className="min-h-screen">
      <header className="irm-light bg-card border-b border-border">
        <div className="irm-page !pb-0 h-[76px] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img src={logoIRM} alt="IRM Circular Intelligence" className="h-12 sm:h-16 w-auto object-contain shrink-0" />
            <span className="hidden sm:block pl-3 border-l border-border text-[13px] font-medium text-muted-foreground">Circular Intelligence</span>
          </div>
          <div className="flex items-center gap-3">
            <img src={logoAC} alt="Asociación de Recicladores del Estado de Querétaro A.C." className="h-12 sm:h-16 w-auto object-contain shrink-0" />
            {fullscreenDisponible && (
              <button onClick={toggleFullscreen} className="irm-btn irm-btn-secondary irm-btn-sm" aria-pressed={isFullscreen}>
                {isFullscreen ? "Salir de pantalla completa" : "Pantalla completa"}
              </button>
            )}
          </div>
        </div>
      </header>
      <div className="h-1.5 bg-nav" />

      <main className="irm-page">
        <header className="pt-6 pb-4">
          <p className="irm-eyebrow mb-1">Vista pública · solo lectura</p>
          <h1 className="irm-page-title">{mode === "kpis" ? "Indicadores clave de impacto" : "Balance de materiales"}</h1>
          <p className="mt-1.5 text-sm text-muted-foreground" role="status">
            {periodLabel} · capturas confirmadas
            {catalogLoading || (loading && !hasLoaded) ? " · cargando datos…" : ` · consulta: ${lastUpdated.toLocaleString("es-MX", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}`}
          </p>
        </header>

        {error && (
          <div className="irm-alert irm-alert-danger mb-4" role="alert">
            No se pudieron consultar los datos: {error}. {hasLoaded ? "Se muestran los últimos datos obtenidos." : "No hay cifras que mostrar."}
          </div>
        )}

        <section aria-label="Periodo" className="irm-panel mb-4 p-4 grid gap-x-8 gap-y-4 lg:grid-cols-[auto_1fr]">
          <div>
            <span className="irm-label">Periodo · {periodLabel}</span>
            <div className="flex flex-wrap items-center gap-2">
              <div className="irm-seg" role="group" aria-label="Año">
                <button type="button" onClick={() => setDashYear(dashYear - 1)} aria-label="Año anterior">−</button>
                <span className="px-3 flex items-center text-sm font-semibold tabular-nums border-r border-rule">{dashYear}</span>
                <button type="button" onClick={() => setDashYear(dashYear + 1)} aria-label="Año siguiente">+</button>
              </div>
              <div className="irm-seg" role="group" aria-label="Meses del periodo">
                {MONTHS.map((m, i) => (
                  <button key={m} type="button" aria-pressed={!isAllMonths && (selectedMonths?.includes(i + 1) ?? false)} onClick={() => toggleMonth(i + 1)}>{m}</button>
                ))}
              </div>
              {!isAllMonths && <button type="button" onClick={clearSelection} className="irm-btn irm-btn-ghost irm-btn-sm">Ver año completo</button>}
            </div>
          </div>
          {mode === "kpis" && (
            <div>
              <span className="irm-label">Indicadores visibles</span>
              <div className="flex flex-wrap items-center gap-2">
                <div className="irm-seg" role="group" aria-label="Indicadores visibles">
                  {KPI_OPTIONS.filter(o => o.key !== "water" || hasAnyAgua).map(o => (
                    <button key={o.key} type="button" aria-pressed={visible.has(o.key)} onClick={() => toggle(o.key)} className="!px-3">{o.label}</button>
                  ))}
                </div>
                <button type="button" onClick={() => setVisible(new Set(KPI_OPTIONS.map(o => o.key)))} className="irm-btn irm-btn-ghost irm-btn-sm">Ver todos</button>
                <button type="button" onClick={() => setVisible(new Set())} className="irm-btn irm-btn-ghost irm-btn-sm">Ocultar todos</button>
              </div>
            </div>
          )}
        </section>

        {hasLoaded && confirmedEntries.length === 0 ? (
          <p className="irm-panel irm-empty">Sin registros confirmados en {periodLabel}.</p>
        ) : mode === "kpis" && visible.size === 0 ? (
          <p className="irm-panel irm-empty">Ningún indicador seleccionado. Elija los indicadores que desea ver.</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {show("volume") && (
              <IndicatorPanel {...comunes} title="Masa recuperada" value={dato(formatKPI("kg_brutos", totals.kgBrutos))} unit="kg"
                note={totals.piezas > 0 ? `+ ${totals.piezas.toLocaleString("es-MX")} pza, fuera de la masa` : "Masa bruta de materiales pesados"}
                monthly={[]} topUnit="kg"
                top={top3(e => e.kg, n => formatKPI("kg_brutos", n))} />
            )}
            {show("reincorporation") && (
              <IndicatorPanel {...comunes} title="Neto reincorporado a la industria" estimado value={dato(formatKPI("kg_netos", totals.kgNetos))} unit="kg"
                note={rendimiento !== null ? `Rendimiento agregado ${(rendimiento * 100).toFixed(1)}% de la masa bruta` : "Bruto × rendimiento aplicado"}
                monthly={allMonthsKgNetos} topUnit="kg"
                top={top3(e => e.kpis.kg_netos, n => formatKPI("kg_netos", n))} />
            )}
            {show("economic") && (
              <IndicatorPanel {...comunes} title="Valor económico registrado" value={dato(`$${formatKPI("economic_impact", totals.economicImpact)}`)} unit="MXN"
                note="Cantidad × precio registrado" monthly={allMonthsEconomic} topUnit="MXN"
                top={top3(e => e.kpis.economic_impact, n => `$${formatKPI("economic_impact", n)}`, confirmedEntries)} />
            )}
            {show("co2") && (
              <IndicatorPanel {...comunes} title="CO₂e evitado" estimado value={dato(formatKPI("co2", totals.co2))} unit="kg"
                note={`= ${dato((totals.co2 / 1000).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }))} t CO₂e`}
                monthly={allMonthsCo2} topUnit="kg CO₂e"
                top={top3(e => e.kpis.co2, n => formatKPI("co2", n))} />
            )}
            {show("energy") && (
              <IndicatorPanel {...comunes} title="Energía ahorrada" estimado value={dato(formatKPI("energia", totals.energia))} unit="kWh"
                monthly={allMonthsEnergia} topUnit="kWh"
                top={top3(e => e.kpis.energia, n => formatKPI("energia", n))} />
            )}
            {show("water") && hasAnyAgua && (
              <IndicatorPanel {...comunes} title="Agua conservada" estimado value={dato(formatKPI("agua", totals.agua))} unit="L"
                monthly={allMonthsAgua} topUnit="L"
                top={top3(e => e.kpis.agua, n => formatKPI("agua", n))} />
            )}
            {show("trees") && (
              <IndicatorPanel {...comunes} title="Árboles preservados" estimado value={dato(formatKPI("arboles", totals.arboles))} unit="árboles"
                monthly={allMonthsArboles} topUnit="árboles"
                top={top3(e => e.kpis.arboles, n => formatKPI("arboles", n))} />
            )}
          </div>
        )}

        {mode === "full" && tabla.length > 0 && (
          <section aria-labelledby="pub-detalle" className="irm-panel mt-4">
            <div className="irm-panel-head">
              <div>
                <h2 id="pub-detalle" className="irm-panel-title">Detalle por material</h2>
                <p className="irm-note">{periodLabel} · capturas confirmadas · valores ambientales estimados</p>
              </div>
            </div>
            <div className="irm-table-wrap">
              <table className="irm-table" style={{ minWidth: 860 }}>
                <thead>
                  <tr>
                    <th>Material</th>
                    <th className="num">Bruto</th>
                    <th className="num">Rendimiento</th>
                    <th className="num">Neto estimado (kg)</th>
                    <th className="num">CO₂e (kg)</th>
                    <th className="num">Energía (kWh)</th>
                    {hasAnyAgua && <th className="num">Agua (L)</th>}
                    <th className="num">Árboles</th>
                  </tr>
                </thead>
                <tbody>
                  {tabla.map(e => {
                    const pieza = e.material.unidad === "pza";
                    const na = <span className="text-muted-foreground" title="No aplica">N/A</span>;
                    const env = (usa: boolean, v: number, k: "co2" | "energia" | "agua" | "arboles") =>
                      pieza || !usa ? na : v > 0 ? formatKPI(k, v) : <span className="text-muted-foreground">—</span>;
                    return (
                      <tr key={e.material.code}>
                        <td>
                          <span className="font-medium">{e.material.name}</span>
                          <span className="block text-xs text-muted-foreground">{e.material.code}</span>
                        </td>
                        <td className="num font-semibold">{formatKPI("kg_brutos", e.kg)} <span className="font-normal text-muted-foreground">{pieza ? "pza" : "kg"}</span></td>
                        <td className="num">{pieza ? na : `${(e.material.default_yield * 100).toFixed(0)}%`}</td>
                        <td className="num">{pieza ? na : formatKPI("kg_netos", e.kpis.kg_netos)}</td>
                        <td className="num">{env(e.kpis.uses_co2, e.kpis.co2, "co2")}</td>
                        <td className="num">{env(e.kpis.uses_energia, e.kpis.energia, "energia")}</td>
                        {hasAnyAgua && <td className="num">{env(e.kpis.uses_agua, e.kpis.agua, "agua")}</td>}
                        <td className="num">{env(e.kpis.uses_arboles, e.kpis.arboles, "arboles")}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total confirmado</td>
                    <td className="num">{formatKPI("kg_brutos", totals.kgBrutos)} <span className="font-normal text-muted-foreground">kg</span></td>
                    <td className="num">{rendimiento !== null ? `${(rendimiento * 100).toFixed(1)}%` : "—"}</td>
                    <td className="num">{formatKPI("kg_netos", totals.kgNetos)}</td>
                    <td className="num">{formatKPI("co2", totals.co2)}</td>
                    <td className="num">{formatKPI("energia", totals.energia)}</td>
                    {hasAnyAgua && <td className="num">{formatKPI("agua", totals.agua)}</td>}
                    <td className="num">{formatKPI("arboles", totals.arboles)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        )}

        <footer className="mt-8 pt-4 border-t border-border text-xs text-muted-foreground space-y-1.5 max-w-5xl">
          <p>Neto estimado = masa bruta × rendimiento aplicado. Las piezas se presentan aparte y no suman kg. Solo capturas confirmadas.</p>
          <p>
            Los factores de conversión utilizados se basan en metodologías y referencias técnicas reconocidas internacionalmente, como el GHG Protocol, la EPA Waste Reduction Model (WARM) v16 (diciembre 2023) y literatura especializada del sector de reciclaje, lo que permite estimar de forma consistente y verificable los impactos ambientales asociados a la recuperación de materiales.
          </p>
        </footer>
      </main>
    </div>
  );
};
