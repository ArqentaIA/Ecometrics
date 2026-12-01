import { useState, useEffect, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { usePublicDashboardFilter } from "@/hooks/usePublicDashboardFilter";
import HeroReincorporacionIndustriaCard from "@/components/HeroReincorporacionIndustriaCard";
import TreesRingCard from "@/components/charts/TreesRingCard";
import CO2ImpactCard from "@/components/charts/CO2ImpactCard";
import EnergyWaveCard from "@/components/charts/EnergyWaveCard";
import WaterLiquidCard from "@/components/charts/WaterLiquidCard";
import EconomicImpactCard from "@/components/charts/EconomicImpactCard";
import HorizontalBar3D from "@/components/charts/HorizontalBar3D";

import acLogo from "@/assets/logo-ac-recicladores.png";
import logoImrGris from "@/assets/logo-imr-gris.png";
import { supabase } from "@/integrations/supabase/client";

import { formatKPI } from "@/lib/calculationEngine";
const MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

type KpiKey = "trees" | "co2" | "energy" | "water" | "economic" | "volume" | "reincorporation";

const KPI_OPTIONS: { key: KpiKey; label: string; emoji: string }[] = [
  { key: "trees", label: "Árboles", emoji: "🌳" },
  { key: "co2", label: "CO₂ Evitado", emoji: "♻️" },
  { key: "energy", label: "Energía", emoji: "⚡" },
  { key: "water", label: "Agua", emoji: "💧" },
  { key: "economic", label: "Económico", emoji: "💰" },
  { key: "volume", label: "Volumen", emoji: "📦" },
  { key: "reincorporation", label: "Reincorporación", emoji: "🏭" },
];

const GateFrame = ({ children }: { children: ReactNode }) => (
  <div className="legacy-public-gate min-h-screen flex flex-col">
    <div className="h-1.5 bg-nav" />
    <main className="flex-1 flex items-center justify-center px-4 py-10">
      <div className="win-acrylic-strong rounded-xl w-full max-w-[380px] p-7">
        <div className="irm-light bg-card flex items-center justify-between gap-4 mb-6 px-4 py-3 rounded-[3px]">
          <img src={logoImrGris} alt="IRM Circular Intelligence" className="h-16 w-auto object-contain" />
          <img src={acLogo} alt="Asociación de Recicladores del Estado de Querétaro A.C." className="h-16 w-auto object-contain" />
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
    if (!tokenParam) return;
    setPinError(null);
    setStage("checking-pin");
    const { data, error } = await supabase.rpc("validate_public_token_with_pin" as any, { _token: tokenParam, _pin: pin });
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

  if (!tokenParam) return null;
  return <>{children(tokenParam)}</>;
};


export const PublicContent = ({ token, mode, initialKpis }: { token: string; mode: "kpis" | "full"; initialKpis?: string | null }) => {
  const {
    dashYear, setDashYear, selectedMonths, toggleMonth, clearSelection, isAllMonths,
    confirmedTotals: totals, confirmedEntries, materialEntries,
    monthlyEconomic, allMonthsEconomic,
    monthlyCo2, allMonthsCo2,
    monthlyEnergia, allMonthsEnergia,
    monthlyArboles, allMonthsArboles,
    monthlyAgua,
    monthlyKgNetos, allMonthsKgNetos,
    loading, lastUpdated, catalogLoading, error, hasLoaded,
  } = usePublicDashboardFilter(token);

  const initialSet = new Set<KpiKey>(
    (initialKpis?.split(",").filter(Boolean) as KpiKey[] | undefined)?.length
      ? ((initialKpis ?? "").split(",") as KpiKey[])
      : KPI_OPTIONS.map(o => o.key)
  );
  const [visible, setVisible] = useState<Set<KpiKey>>(initialSet);

  const toggle = (k: KpiKey) => {
    setVisible(prev => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k); else next.add(k);
      return next;
    });
  };

  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch (e) { /* noop */ }
  };

  const periodLabel = isAllMonths ? `Acumulado ${dashYear}` : (selectedMonths ?? []).map(m => MONTHS[m - 1]).join(", ") + ` ${dashYear}`;

  const hasAnyAgua = confirmedEntries.some(e => e.kpis.uses_agua && e.kpis.agua > 0);
  const tabla = materialEntries.filter(e => e.isConfirmed && e.kg > 0);
  const rendimiento = totals.kgBrutos > 0 ? totals.kgNetos / totals.kgBrutos : null;
  const dato = (t: string) => hasLoaded ? t : "—";
  if (catalogLoading || (loading && !hasLoaded))
    return <div className="min-h-screen bg-background flex items-center justify-center"><span className="text-muted-foreground">Cargando indicadores…</span></div>;

  return (
    <div className="min-h-screen">
      {/* Hero */}
      <section className="relative overflow-hidden" style={{
        background: "linear-gradient(135deg, hsl(120 30% 82% / 0.5), hsl(90 25% 86% / 0.5))",
        borderBottom: "1px solid rgba(0,0,0,0.04)",
      }}>
        <div className="absolute inset-0 pointer-events-none hidden md:block">
          <img src={acLogo} alt="" className="absolute right-[120px] top-1/2 -translate-y-1/2 h-[85%] object-contain object-right" style={{ width: "22%", opacity: 0.95 }} />
          <div className="absolute inset-0" style={{ background: "linear-gradient(to right, hsl(120 30% 82%) 35%, hsl(120 30% 82% / 0.6) 50%, transparent 75%)" }} />
        </div>
        <div className="max-w-7xl mx-auto px-5 py-5 flex flex-wrap items-center gap-6 relative z-10">
          <img src={logoImrGris} alt="IRM Circular Intelligence" className="h-20 w-auto object-contain" />
          <img src={acLogo} alt="Asociación de Recicladores del Estado de Querétaro A.C." className="h-16 w-auto object-contain md:hidden" />
          <div className="flex-1 text-center" >
            <h1 className="font-heading text-[28px] font-bold text-foreground tracking-tight uppercase">IRM CIRCULAR INTELLIGENCE.</h1>
          </div>
        </div>
      </section>

      {/* Months */}
      <div className="bg-filter-bar text-filter-bar-foreground">
        <div className="max-w-7xl mx-auto px-5 py-3 flex flex-wrap items-center gap-4">
          <div className="flex flex-wrap gap-0.5 bg-filter-bar-foreground/10 rounded-lg p-0.5">
            {MONTHS.map((m, i) => {
              const monthNum = i + 1;
              const isActive = isAllMonths || (selectedMonths?.includes(monthNum) ?? false);
              return (
                <button key={m} onClick={() => toggleMonth(monthNum)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all duration-150 ${isActive ? "bg-primary text-primary-foreground shadow-sm" : "text-filter-bar-foreground/60 hover:text-filter-bar-foreground hover:bg-filter-bar-foreground/15"}`}>
                  {m}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-0.5 bg-filter-bar-foreground/10 rounded-lg p-0.5">
            <button onClick={() => setDashYear(dashYear - 1)} className="px-2 py-1 text-xs rounded-md text-filter-bar-foreground/80 hover:bg-filter-bar-foreground/15">−</button>
            <span className="px-3 py-1 text-sm font-semibold text-filter-bar-foreground">{dashYear}</span>
            <button onClick={() => setDashYear(dashYear + 1)} className="px-2 py-1 text-xs rounded-md text-filter-bar-foreground/80 hover:bg-filter-bar-foreground/15">+</button>
          </div>
          {!isAllMonths && (
            <button onClick={clearSelection} className="px-3 py-1.5 rounded-md text-xs font-medium bg-filter-bar-foreground/10 text-filter-bar-foreground/80 hover:bg-filter-bar-foreground/20">
              ✕ Limpiar selección
            </button>
          )}
          <span className="ml-auto text-xs text-filter-bar-foreground/70 font-medium">{periodLabel}</span>
        </div>
      </div>

      {/* Dynamic KPI visibility chips */}
      <div className="max-w-7xl mx-auto px-5 pt-4">
        <div className="win-card p-3 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mr-2">Mostrar:</span>
          {KPI_OPTIONS.filter(o => o.key !== "water" || hasAnyAgua).map(o => {
            const active = visible.has(o.key);
            return (
              <button key={o.key} onClick={() => toggle(o.key)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all border ${active ? "bg-primary text-primary-foreground border-primary shadow-sm" : "bg-transparent text-muted-foreground border-border hover:bg-accent"}`}>
                <span className="mr-1">{o.emoji}</span>{o.label}
              </button>
            );
          })}
          <button onClick={() => setVisible(new Set(KPI_OPTIONS.map(o => o.key)))}
            className="ml-auto text-[11px] text-primary font-medium hover:underline">Mostrar todos</button>
          <button onClick={() => setVisible(new Set())}
            className="text-[11px] text-muted-foreground font-medium hover:underline">Ocultar todos</button>
          <button onClick={toggleFullscreen}
            title={isFullscreen ? "Salir de pantalla completa" : "Pantalla completa"}
            className="ml-2 px-3 py-1.5 rounded-full text-xs font-semibold border bg-primary/10 text-primary border-primary/30 hover:bg-primary/20 transition-all">
            {isFullscreen ? "🗗 Salir" : "⛶ Pantalla completa"}
          </button>
        </div>
      </div>

      {error && <p className="max-w-7xl mx-auto px-5 text-destructive" role="alert">No se pudieron consultar los datos: {error}.</p>}
      {/* KPIs */}
      <section className="max-w-7xl mx-auto px-5 mb-7 mt-4">
        <h2 className="font-heading text-lg font-bold tracking-tight mb-1">📊 Indicadores Clave de Impacto</h2>
        <p className="text-[10px] text-muted-foreground italic mb-3">
          Indicadores consolidados de capturas confirmadas ({periodLabel}). Indicadores ambientales: kg netos estimados × factor. Valor económico: cantidad registrada × precio.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {(mode === "full" || visible.has("trees")) && (
            <TreesRingCard value={totals.arboles} target={800} monthlyData={monthlyArboles} allMonthsData={allMonthsArboles} periodLabel={periodLabel} dashYear={dashYear} />
          )}
          {(mode === "full" || visible.has("co2")) && (
            <CO2ImpactCard total={totals.co2} monthlyData={monthlyCo2} allMonthsData={allMonthsCo2} periodLabel={periodLabel} dashYear={dashYear}
              topMaterials={confirmedEntries.filter(e => e.kpis.co2 > 0).sort((a, b) => b.kpis.co2 - a.kpis.co2).slice(0, 3).map(e => ({ name: e.material.name, co2: e.kpis.co2 }))} />
          )}
          {(mode === "full" || visible.has("energy")) && (
            <EnergyWaveCard total={totals.energia} monthlyData={monthlyEnergia} allMonthsData={allMonthsEnergia} periodLabel={periodLabel} dashYear={dashYear}
              topMaterials={confirmedEntries.filter(e => e.kpis.energia > 0).sort((a, b) => b.kpis.energia - a.kpis.energia).slice(0, 3).map(e => ({ name: e.material.name, energia: e.kpis.energia }))} />
          )}
          {(mode === "full" || visible.has("water")) && hasAnyAgua && (
            <WaterLiquidCard value={totals.agua} monthlyData={monthlyAgua} periodLabel={periodLabel} dashYear={dashYear}
              confirmedEntries={confirmedEntries.map(e => ({ materialName: e.material.name, agua: e.kpis.agua, kgBrutos: e.kg }))}
              lastUpdated={lastUpdated} />
          )}
          {(mode === "full" || visible.has("economic")) && (
            <EconomicImpactCard total={totals.economicImpact} monthlyData={monthlyEconomic} allMonthsData={allMonthsEconomic} periodLabel={periodLabel} color="#9333EA" dashYear={dashYear}
              topMaterials={confirmedEntries.filter(e => e.kpis.economic_impact > 0).sort((a, b) => b.kpis.economic_impact - a.kpis.economic_impact).slice(0, 3)
                .map((e, i) => ({ name: e.material.name, value: e.kpis.economic_impact, color: ["#22C55E", "#3B82F6", "#F59E0B"][i % 3] }))} />
          )}
          {(mode === "full" || visible.has("volume")) && (
            <HorizontalBar3D emoji="📦" title="Volumen Total de Material Recuperado"
              segments={confirmedEntries.filter(e => e.material.unidad !== "pza").sort((a, b) => b.kg - a.kg).slice(0, 8).map((e, i) => ({
                label: e.material.code, value: e.kg, color: ["#22C55E", "#3B82F6", "#F59E0B", "#EF4444", "#8B5CF6", "#06B6D4", "#F97316", "#EC4899"][i % 8],
              }))}
              extraSegments={confirmedEntries.filter(e => e.material.unidad !== "pza").sort((a, b) => b.kg - a.kg).slice(8).map(e => ({ label: e.material.code, value: e.kg, color: "#94A3B8" }))}
              unit="kg totales" />
          )}
          {(mode === "full" || visible.has("reincorporation")) && (
            <div className="lg:col-span-3">
              <HeroReincorporacionIndustriaCard
                totalKgBrutos={totals.kgBrutos} totalKgNetos={totals.kgNetos} confirmedEntries={confirmedEntries}
                monthlyKgNetos={monthlyKgNetos} allMonthsKgNetos={allMonthsKgNetos}
                lastUpdated={lastUpdated} periodLabel={periodLabel} dashYear={dashYear} />
            </div>
          )}
          {visible.size === 0 && (
            <div className="lg:col-span-3 text-center py-16 text-muted-foreground text-sm">
              Selecciona al menos un indicador para visualizar.
            </div>
          )}
        </div>
      </section>

        {mode === "full" && tabla.length > 0 && (
          <section aria-labelledby="pub-detalle" className="win-card max-w-7xl mx-auto mt-4 mb-7">
            <div className="p-4">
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


      <footer className="max-w-7xl mx-auto px-5 pb-10 pt-4">
        <p className="text-[10px] leading-relaxed text-muted-foreground/60 text-center max-w-4xl mx-auto">
          Los factores de conversión utilizados se basan en metodologías reconocidas internacionalmente (GHG Protocol, EPA WARM v16).
        </p>
      </footer>
    </div>
  );
};
