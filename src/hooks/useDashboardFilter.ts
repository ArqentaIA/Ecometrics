import { useState, useEffect, useMemo, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import { aggregate, calculateCaptures, type CalculatedCapture, type CaptureFacts, type Totales } from "@/lib/captureCalc";
import { fetchCaptures, isGlobalRole as isGlobal } from "@/lib/capturesRepo";
import { buildMaterialEntries } from "@/lib/materialEntries";
import { SIN_CLIENTE_ID } from "@/lib/reportBreakdown";

type EnrichedCapture = CalculatedCapture;

export function useDashboardFilter() {
  const { user, catalog, catalogLoading, versionedFactors, userRole, captureVersion } = useEcoMetrics();

  const [dashYear, setDashYear] = useState(new Date().getFullYear());
  const [selectedMonths, setSelectedMonths] = useState<number[] | null>(null);
  /** null = todos los clientes visibles; SIN_CLIENTE_ID = operaciones sin cliente asignado */
  const [clienteFilter, setClienteFilter] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(new Date());

  // Operaciones confirmadas del año (todas, paginadas)
  const [rawCaptures, setRawCaptures] = useState<CaptureFacts[]>([]);
  /** Error de la última consulta; null si fue correcta */
  const [error, setError] = useState<string | null>(null);
  /** true cuando al menos una consulta terminó bien: antes de eso no hay cifras que mostrar */
  const [hasLoaded, setHasLoaded] = useState(false);

  const isGlobalRole = isGlobal(userRole);

  const loadDashboardCaptures = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const { data, error: err } = await fetchCaptures({
        year: dashYear, estado: "confirmadas", userId: isGlobalRole ? null : user.id,
      });
      if (err) {
        console.error("Error loading dashboard captures:", err);
        setError(err);
        return;
      }
      setError(null);
      setRawCaptures(data);
      setHasLoaded(true);
      setLastUpdated(new Date());
    } finally {
      setLoading(false);
    }
  }, [user, dashYear, isGlobalRole]);

  useEffect(() => {
    if (user && catalog.length > 0) loadDashboardCaptures();
  }, [user, catalog, loadDashboardCaptures, captureVersion]);

  // Hybrid: always-on polling + realtime subscription + focus/visibility refresh
  useEffect(() => {
    if (!user) return;

    // Silent poll every 5 minutes for accumulated KPI refresh
    const pollId = setInterval(() => {
      loadDashboardCaptures();
    }, 5 * 60 * 1000);

    // Realtime subscription (best-effort accelerator)
    const channel = supabase
      .channel('dashboard-captures-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'material_captures' },
        () => {
                    loadDashboardCaptures();
        }
      )
      .subscribe((status) => {
        console.log('DASHBOARD_DEBUG: realtime status', status);
      });

    // Visibility change: refresh when tab becomes visible
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        console.log('DASHBOARD_DEBUG: tab visible, refreshing...');
        loadDashboardCaptures();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    // Window focus: force refresh on every focus
    const handleFocus = () => {
      console.log('DASHBOARD_DEBUG: window focus, refreshing...');
      loadDashboardCaptures();
    };
    window.addEventListener('focus', handleFocus);

    // BFCache restore (back/forward navigation): refresh when page is shown
    const handlePageShow = (e: PageTransitionEvent) => {
      console.log('DASHBOARD_DEBUG: pageshow event, persisted=', e.persisted, 'refreshing...');
      loadDashboardCaptures();
    };
    window.addEventListener('pageshow', handlePageShow);

    // Immediate refresh on mount/route entry
    loadDashboardCaptures();

    // Cross-route capture-confirmed event
    const handleCaptureConfirmed = () => {
      console.log('DASHBOARD_DEBUG: capture-confirmed event received');
      loadDashboardCaptures();
    };
    window.addEventListener('capture-confirmed', handleCaptureConfirmed);

    return () => {
      clearInterval(pollId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('capture-confirmed', handleCaptureConfirmed);
      supabase.removeChannel(channel);
    };
  }, [user, loadDashboardCaptures]);

  // Cada operación se calcula con sus valores aplicados (no con el catálogo vigente)
  // El cliente elegido aplica a todas las cifras del tablero (periodo y año completo)
  const enrichedCaptures: EnrichedCapture[] = useMemo(
    () => calculateCaptures(rawCaptures.filter(c =>
      c.cantidad > 0 &&
      (clienteFilter === null || (clienteFilter === SIN_CLIENTE_ID ? c.cliente_id === null : c.cliente_id === clienteFilter))
    )),
    [rawCaptures, clienteFilter]
  );

  /** Clientes con operaciones confirmadas en el año (ids; SIN_CLIENTE_ID si hay operaciones sin cliente) */
  const clienteIds: string[] = useMemo(() => {
    const set = new Set<string>();
    rawCaptures.forEach(c => { if (c.cantidad > 0) set.add(c.cliente_id ?? SIN_CLIENTE_ID); });
    return [...set];
  }, [rawCaptures]);

  const filteredCaptures = useMemo(() => {
    if (!selectedMonths) return enrichedCaptures;
    return enrichedCaptures.filter(c => selectedMonths.includes(c.facts.month));
  }, [enrichedCaptures, selectedMonths]);

  const confirmedTotals: Totales = useMemo(() => aggregate(filteredCaptures), [filteredCaptures]);
  // Totales del año completo (no dependen del filtro de meses)
  const yearTotals: Totales = useMemo(() => aggregate(enrichedCaptures), [enrichedCaptures]);

  // Fecha de la última operación del filtro activo (cliente y meses), distinta de la hora de consulta
  const lastOperationAt: Date | null = useMemo(() => {
    let max = 0;
    filteredCaptures.forEach(c => { const t = Date.parse(c.facts.created_at); if (t > max) max = t; });
    return max ? new Date(max) : null;
  }, [filteredCaptures]);

  // Summary counters
  const distinctMaterialsCount = useMemo(() =>
    new Set(filteredCaptures.map(c => c.facts.material_code)).size,
    [filteredCaptures]
  );
  const totalConfirmedRecords = filteredCaptures.length;

  const materialEntries = useMemo(
    () => buildMaterialEntries(filteredCaptures, catalog, versionedFactors),
    [catalog, filteredCaptures, versionedFactors]
  );

  const confirmedEntries = useMemo(() =>
    materialEntries.filter(e => e.isConfirmed && e.kg > 0),
    [materialEntries]
  );

  // ── Monthly breakdowns: recalculated from enriched captures ──
  const buildMonthlyKPI = useCallback((
    source: EnrichedCapture[],
    getter: (c: EnrichedCapture) => number,
    monthFilter: number[] | null
  ) => {
    const byMonth: Record<number, number> = {};
    source.forEach(c => {
      byMonth[c.facts.month] = (byMonth[c.facts.month] ?? 0) + getter(c);
    });
    const months = monthFilter ?? Array.from({ length: 12 }, (_, i) => i + 1);
    return months.map(m => ({ month: m, value: byMonth[m] ?? 0 }));
  }, []);

  // Full-year (shadow layers)
  const allMonthsEconomic = useMemo(() => buildMonthlyKPI(enrichedCaptures, c => c.calc.valorEconomico, null), [enrichedCaptures, buildMonthlyKPI]);
  const allMonthsCo2 = useMemo(() => buildMonthlyKPI(enrichedCaptures, c => c.calc.co2, null), [enrichedCaptures, buildMonthlyKPI]);
  const allMonthsEnergia = useMemo(() => buildMonthlyKPI(enrichedCaptures, c => c.calc.energia, null), [enrichedCaptures, buildMonthlyKPI]);
  const allMonthsArboles = useMemo(() => buildMonthlyKPI(enrichedCaptures, c => c.calc.arboles, null), [enrichedCaptures, buildMonthlyKPI]);
  const allMonthsAgua = useMemo(() => buildMonthlyKPI(enrichedCaptures, c => c.calc.agua, null), [enrichedCaptures, buildMonthlyKPI]);
  const allMonthsKgNetos = useMemo(() => buildMonthlyKPI(enrichedCaptures, c => c.calc.kgNetos, null), [enrichedCaptures, buildMonthlyKPI]);

  // Filtered monthly
  const monthlyEconomic = useMemo(() => buildMonthlyKPI(filteredCaptures, c => c.calc.valorEconomico, selectedMonths), [filteredCaptures, selectedMonths, buildMonthlyKPI]);
  const monthlyCo2 = useMemo(() => buildMonthlyKPI(filteredCaptures, c => c.calc.co2, selectedMonths), [filteredCaptures, selectedMonths, buildMonthlyKPI]);
  const monthlyEnergia = useMemo(() => buildMonthlyKPI(filteredCaptures, c => c.calc.energia, selectedMonths), [filteredCaptures, selectedMonths, buildMonthlyKPI]);
  const monthlyArboles = useMemo(() => buildMonthlyKPI(filteredCaptures, c => c.calc.arboles, selectedMonths), [filteredCaptures, selectedMonths, buildMonthlyKPI]);
  const monthlyAgua = useMemo(() => buildMonthlyKPI(filteredCaptures, c => c.calc.agua, selectedMonths), [filteredCaptures, selectedMonths, buildMonthlyKPI]);
  const monthlyKgNetos = useMemo(() => buildMonthlyKPI(filteredCaptures, c => c.calc.kgNetos, selectedMonths), [filteredCaptures, selectedMonths, buildMonthlyKPI]);

  const toggleMonth = useCallback((month: number) => {
    setSelectedMonths(prev => {
      if (!prev) return [month];
      if (prev.includes(month)) {
        const next = prev.filter(m => m !== month);
        return next.length === 0 ? null : next;
      }
      return [...prev, month].sort((a, b) => a - b);
    });
  }, []);

  const clearSelection = useCallback(() => setSelectedMonths(null), []);
  const isAllMonths = selectedMonths === null;

  return {
    dashYear, setDashYear,
    selectedMonths, toggleMonth, clearSelection, isAllMonths,
    clienteFilter, setClienteFilter, clienteIds,
    confirmedTotals, yearTotals,
    distinctMaterialsCount, totalConfirmedRecords,
    materialEntries, confirmedEntries,
    monthlyEconomic, allMonthsEconomic,
    monthlyCo2, allMonthsCo2,
    monthlyEnergia, allMonthsEnergia,
    monthlyArboles, allMonthsArboles,
    monthlyAgua, allMonthsAgua,
    monthlyKgNetos, allMonthsKgNetos,
    loading, lastUpdated, error, hasLoaded, lastOperationAt,
    confirmedCaptures: filteredCaptures,
    refreshData: loadDashboardCaptures,
    catalogLoading,
  };
}
