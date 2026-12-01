import type { CatalogMaterial, CalculatedKPIs, VersionedFactor } from "@/lib/calculationEngine";
import { calculateIndicators } from "@/lib/calculationEngine";
import type { CalculatedCapture } from "@/lib/captureCalc";

export interface AggregatedEntry {
  material: CatalogMaterial;
  /** Cantidad en la unidad del material (kg o piezas) */
  kg: number;
  kpis: CalculatedKPIs;
  isConfirmed: boolean;
  cost_per_kg_applied?: number | null;
  proveedor?: string;
  confirmed_at?: string;
  operaciones?: number;
  /** Cantidad de las operaciones que sí tienen precio (0 es un precio; sin precio no cuenta) */
  cantidadConPrecio?: number;
  /** Operaciones del material con impacto ambiental pendiente */
  operacionesPendientes?: number;
}

/** Material reconstruido desde la operación cuando ya no está en el catálogo activo. */
export function materialFromCapture(c: CalculatedCapture): CatalogMaterial {
  const f = c.facts;
  return {
    id: 0, code: f.material_code, name: f.material_name ?? f.material_code, family: f.family ?? "",
    default_yield: f.yield_applied ?? 0, yield_min: 0, yield_max: 1, yield_loss_reason: "",
    factor_arboles: f.factor_arboles, factor_co2: f.factor_co2, factor_energia: f.factor_energia, factor_agua: f.factor_agua,
    uses_arboles: f.uses_arboles, uses_co2: f.uses_co2, uses_energia: f.uses_energia, uses_agua: f.uses_agua,
    is_active: false, display_order: 9999, yield_source: "", factors_source: "",
    default_cost_per_kg: 0, impacto_valido: !f.impacto_pendiente, unidad: f.unidad,
  };
}

/**
 * Agrupa operaciones calculadas por material. Los valores vienen de cada
 * operación (valores aplicados), no del catálogo vigente.
 */
export function buildMaterialEntries(
  captures: CalculatedCapture[],
  catalog: CatalogMaterial[],
  versionedFactors: Record<string, VersionedFactor> = {},
  includeEmptyCatalog = true,
): AggregatedEntry[] {
  const byCode = new Map<string, CalculatedCapture[]>();
  captures.forEach(c => {
    const arr = byCode.get(c.facts.material_code) ?? [];
    arr.push(c);
    byCode.set(c.facts.material_code, arr);
  });

  const build = (m: CatalogMaterial, list: CalculatedCapture[]): AggregatedEntry => {
    const sum = (g: (c: CalculatedCapture) => number) => list.reduce((a, c) => a + g(c), 0);
    const kgBrutos = sum(c => c.calc.kgBrutos);
    const kgNetos = sum(c => c.calc.kgNetos);
    const last = list[0].facts;
    // Solo es «pendiente» el material cuyas operaciones están TODAS pendientes:
    // una operación pendiente no oculta el impacto ya calculado de las demás.
    const pendientes = list.filter(c => c.facts.impacto_pendiente).length;
    const pendiente = pendientes === list.length;
    return {
      material: { ...m, unidad: last.unidad },
      kg: sum(c => c.facts.cantidad),
      isConfirmed: true,
      cost_per_kg_applied: last.precio,
      proveedor: list.find(c => c.facts.proveedor)?.facts.proveedor ?? undefined,
      confirmed_at: list.map(c => c.facts.confirmed_at ?? c.facts.created_at).sort().pop(),
      operaciones: list.length,
      cantidadConPrecio: sum(c => (c.calc.estadoPrecio === "pendiente" ? 0 : c.facts.cantidad)),
      operacionesPendientes: pendientes,
      kpis: {
        kg_netos: kgNetos,
        yield_applied: kgBrutos > 0 ? kgNetos / kgBrutos : 0,
        arboles: sum(c => c.calc.arboles),
        co2: sum(c => c.calc.co2),
        energia: sum(c => c.calc.energia),
        agua: sum(c => c.calc.agua),
        uses_arboles: list.some(c => c.facts.uses_arboles),
        uses_co2: list.some(c => c.facts.uses_co2),
        uses_energia: list.some(c => c.facts.uses_energia),
        uses_agua: list.some(c => c.facts.uses_agua),
        factor_arboles: last.factor_arboles,
        factor_co2: last.factor_co2,
        factor_energia: last.factor_energia,
        factor_agua: last.factor_agua,
        factor_version: last.factor_version,
        economic_impact: sum(c => c.calc.valorEconomico),
        impacto_valido: !pendiente,
      },
    };
  };

  const out: AggregatedEntry[] = [];
  const seen = new Set<string>();
  catalog.forEach(m => {
    const list = byCode.get(m.code);
    seen.add(m.code);
    if (list) out.push(build(m, list));
    else if (includeEmptyCatalog) {
      out.push({ material: m, kg: 0, isConfirmed: false, kpis: calculateIndicators(m, 0, m.default_cost_per_kg ?? 0, versionedFactors[m.code] ?? null) });
    }
  });
  // Históricos de materiales que ya no están activos en el catálogo: se conservan
  byCode.forEach((list, code) => {
    if (!seen.has(code)) out.push(build(materialFromCapture(list[0]), list));
  });
  return out;
}
