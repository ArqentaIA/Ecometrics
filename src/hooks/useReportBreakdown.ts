import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useEcoMetrics } from "@/context/EcoMetricsContext";
import { type CatalogMaterial, type CalculatedKPIs } from "@/lib/calculationEngine";
import { calculateCaptures, type CalculatedCapture, type CaptureFacts } from "@/lib/captureCalc";
import { fetchCaptures, isGlobalRole as isGlobal } from "@/lib/capturesRepo";
import { materialFromCapture } from "@/lib/materialEntries";

export const SIN_CLIENTE_ID = "__SIN_CLIENTE__";
export const SIN_CLIENTE_LABEL = "Sin cliente asignado";

export interface BreakdownRow {
  clienteId: string;
  clienteNombre: string;
  materialCode: string;
  materialName: string;
  material: CatalogMaterial;
  month: number;
  /** Cantidad en la unidad del material */
  kgBrutos: number;
  kpis: CalculatedKPIs;
  capture: CalculatedCapture;
}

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

  const rows: BreakdownRow[] = useMemo(() => {
    return calculateCaptures(raw.filter(f => f.cantidad > 0)).map(capture => {
      const { facts: f, calc: c } = capture;
      const base = catalogMap[f.material_code];
      const material: CatalogMaterial = base ? { ...base, unidad: f.unidad } : materialFromCapture(capture);
      const kpis: CalculatedKPIs = {
        kg_netos: c.kgNetos,
        yield_applied: f.yield_applied ?? 0,
        arboles: c.arboles, co2: c.co2, energia: c.energia, agua: c.agua,
        uses_arboles: f.uses_arboles, uses_co2: f.uses_co2, uses_energia: f.uses_energia, uses_agua: f.uses_agua,
        factor_arboles: f.factor_arboles, factor_co2: f.factor_co2, factor_energia: f.factor_energia, factor_agua: f.factor_agua,
        factor_version: f.factor_version,
        economic_impact: c.valorEconomico,
        impacto_valido: !f.impacto_pendiente,
      };
      return {
        clienteId: f.cliente_id ?? SIN_CLIENTE_ID,
        clienteNombre: f.cliente_id ? (clienteNames[f.cliente_id] ?? "Cliente") : SIN_CLIENTE_LABEL,
        materialCode: f.material_code,
        materialName: material.name,
        material,
        month: f.month,
        kgBrutos: f.cantidad,
        kpis,
        capture,
      };
    });
  }, [raw, catalogMap, clienteNames]);

  return { rows, loading, loaded, error, reload: load };
}
