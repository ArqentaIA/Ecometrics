import { supabase } from "@/integrations/supabase/client";
import { factsFromRow, type CaptureFacts } from "@/lib/captureCalc";

export const CAPTURE_COLUMNS =
  "id, user_id, cliente_id, material_code, material_name, family, unidad, kg_brutos, cost_per_kg_applied, " +
  "yield_applied, factor_co2_applied, factor_energia_applied, factor_agua_applied, factor_arboles_applied, " +
  "factor_version, uses_co2, uses_energia, uses_agua, uses_arboles, impacto_pendiente, month, year, proveedor, " +
  "folio, status, is_confirmed, capture_origin, created_at, confirmed_at, anulado_at";

export type EstadoFiltro = "confirmadas" | "todas";

const PAGE = 1000;

/**
 * Descarga TODAS las operaciones del alcance pedido, paginando.
 * Los totales nunca dependen del límite de filas de una consulta.
 */
export async function fetchCaptures(opts: {
  year: number;
  estado: EstadoFiltro;
  userId?: string | null;
  pageSize?: number;
}): Promise<{ data: CaptureFacts[]; error: string | null }> {
  const size = opts.pageSize ?? PAGE;
  const out: CaptureFacts[] = [];
  for (let from = 0; ; from += size) {
    let q = (supabase.from("material_captures") as any)
      .select(CAPTURE_COLUMNS)
      .eq("year", opts.year)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + size - 1);
    if (opts.estado === "confirmadas") q = q.eq("is_confirmed", true).neq("status", "anulado");
    if (opts.userId) q = q.eq("user_id", opts.userId);
    const { data, error } = await q;
    if (error) return { data: [], error: error.message };
    const rows = (data ?? []) as Record<string, any>[];
    rows.forEach(r => out.push(factsFromRow(r)));
    if (rows.length < size) break;
  }
  return { data: out, error: null };
}

export const isGlobalRole = (role: string | null | undefined): boolean =>
  role === "admin" || role === "administrador" || role === "direccion";
