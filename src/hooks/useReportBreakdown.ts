import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import { type CatalogMaterial } from "@/lib/calculationEngine";
import { calculateCaptures, type CaptureFacts } from "@/lib/captureCalc";
import { fetchCaptures, isGlobalRole as isGlobal } from "@/lib/capturesRepo";
import { toBreakdownRows, type BreakdownRow } from "@/lib/reportBreakdown";

export { SIN_CLIENTE_ID, SIN_CLIENTE_LABEL, type BreakdownRow } from "@/lib/reportBreakdown";

/**
 * Carga TODAS las capturas confirmadas del año (mismo alcance que Dashboard y
 * Registros) y las descompone por cliente / material / mes. Cada operación se
 * calcula con sus valores aplicados.
 */
export function useReportBreakdown(year: number, enabled: boolean) {
  const { user, userRole, catalog } = useEcoMetrics();
  const [raw, setRaw] = useState<CaptureFacts[]>([]);
  const [clienteNames, setClienteNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const globalRole = isGlobal(userRole);

  const load = useCallback(async () => {
    if (!enabled || !user) return;
    setLoading(true);
    try {
      const [capturesRes, clientesRes] = await Promise.all([
        fetchCaptures({ year, estado: "confirmadas", userId: globalRole ? null : user.id }),
        (supabase.from("clientes") as any).select("id, nombre"),
      ]);

      if (capturesRes.error) {
        console.error("REPORT_BREAKDOWN error:", capturesRes.error);
        setError(capturesRes.error);
        return;
      }
      setError(null);
      setRaw(capturesRes.data);
      setLoaded(true);

      const names: Record<string, string> = {};
      ((clientesRes.data ?? []) as { id: string; nombre: string }[]).forEach(c => { names[c.id] = c.nombre; });
      setClienteNames(names);
    } finally {
      setLoading(false);
    }
  }, [enabled, user, year, globalRole]);

  useEffect(() => { load(); }, [load]);

  const catalogMap = useMemo(() => {
    const map: Record<string, CatalogMaterial> = {};
    catalog.forEach(m => { map[m.code] = m; });
    return map;
  }, [catalog]);

  const rows: BreakdownRow[] = useMemo(
    () => toBreakdownRows(calculateCaptures(raw.filter(f => f.cantidad > 0)), catalogMap, clienteNames),
    [raw, catalogMap, clienteNames]
  );

  return { rows, loading, loaded, error, reload: load };
}
