/**
 * Desglose de un reporte por cliente / material / mes, y reconstrucción de un
 * reporte emitido a partir de su contenido registrado. Sin acceso a datos.
 */
import { esPorPieza, type CatalogMaterial, type CalculatedKPIs } from "@/lib/calculationEngine";
import { calculateCaptures, type CalculatedCapture, type CaptureFacts } from "@/lib/captureCalc";
import { materialFromCapture } from "@/lib/materialEntries";
import type { BreakdownGroupView } from "@/components/ReportView";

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

/** Una fila de desglose por operación; las cifras vienen de la operación calculada. */
export function toBreakdownRows(
  captures: CalculatedCapture[],
  catalogMap: Record<string, CatalogMaterial>,
  clienteNames: Record<string, string>,
): BreakdownRow[] {
  return captures.map(capture => {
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
}

/** Agrupa cliente → (material, mes). */
export function buildBreakdownGroups(rows: BreakdownRow[]): BreakdownGroupView[] {
  const groups = new Map<string, BreakdownGroupView>();
  const agg = new Map<string, { g: string; row: BreakdownRow; kg: number; netos: number; co2: number; energia: number; agua: number; arboles: number; economic: number; has: { co2: boolean; energia: boolean; agua: boolean; arboles: boolean } }>();

  rows.forEach(r => {
    const key = `${r.clienteNombre}||${r.materialCode}||${r.month}`;
    const valid = r.kpis.impacto_valido;
    const item = agg.get(key) ?? { g: r.clienteNombre, row: r, kg: 0, netos: 0, co2: 0, energia: 0, agua: 0, arboles: 0, economic: 0, has: { co2: false, energia: false, agua: false, arboles: false } };
    item.kg += r.kgBrutos;
    item.netos += r.kpis.kg_netos;
    if (valid && r.kpis.uses_co2) { item.co2 += r.kpis.co2; item.has.co2 = true; }
    if (valid && r.kpis.uses_energia) { item.energia += r.kpis.energia; item.has.energia = true; }
    if (valid && r.kpis.uses_agua) { item.agua += r.kpis.agua; item.has.agua = true; }
    if (valid && r.kpis.uses_arboles) { item.arboles += r.kpis.arboles; item.has.arboles = true; }
    item.economic += r.kpis.economic_impact;
    agg.set(key, item);
  });

  [...agg.values()]
    .sort((a, b) =>
      a.g.localeCompare(b.g) ||
      a.row.materialName.localeCompare(b.row.materialName) ||
      a.row.month - b.row.month
    )
    .forEach(item => {
      const r = item.row;
      const porPieza = esPorPieza(r.material);
      let g = groups.get(item.g);
      if (!g) {
        g = { clienteNombre: item.g, rows: [], totals: { kgBrutos: 0, piezas: 0, kgNetos: 0, co2: 0, energia: 0, agua: 0, arboles: 0, economic: 0 } };
        groups.set(item.g, g);
      }
      g.rows.push({
        unidad: porPieza ? "pza" : "kg",
        materialName: r.materialName,
        materialCode: r.materialCode,
        month: r.month,
        kgBrutos: item.kg,
        kgNetos: porPieza ? null : item.netos,
        // Se muestra la cifra si alguna operación del grupo la calculó, no según la primera fila
        co2: item.has.co2 ? item.co2 : null,
        energia: item.has.energia ? item.energia : null,
        agua: item.has.agua ? item.agua : null,
        arboles: item.has.arboles ? item.arboles : null,
        economic: item.economic,
      });
      g.totals.kgBrutos += porPieza ? 0 : item.kg;
      g.totals.piezas += porPieza ? item.kg : 0;
      g.totals.kgNetos += item.netos;
      g.totals.co2 += item.co2;
      g.totals.energia += item.energia;
      g.totals.agua += item.agua;
      g.totals.arboles += item.arboles;
      g.totals.economic += item.economic;
    });

  return [...groups.values()];
}

const numOrNull = (v: unknown): number | null =>
  v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v);

/**
 * Operación reconstruida desde el contenido registrado de un reporte emitido
 * (ver buildCanonicalDataset). Conserva los valores aplicados de cada operación.
 */
export function factsFromCanonical(r: Record<string, any>): CaptureFacts {
  const f = r.factores ?? {};
  const p = r.periodo ?? {};
  return {
    id: String(r.id),
    user_id: null,
    cliente_id: r.cliente_id ?? null,
    material_code: String(r.material),
    material_name: null,
    family: null,
    unidad: r.unidad === "pza" ? "pza" : "kg",
    cantidad: Number(r.cantidad ?? 0),
    precio: numOrNull(r.precio),
    yield_applied: numOrNull(r.rendimiento),
    factor_co2: numOrNull(f.co2),
    factor_energia: numOrNull(f.energia),
    factor_agua: numOrNull(f.agua),
    factor_arboles: numOrNull(f.arboles),
    factor_version: numOrNull(f.version),
    uses_co2: numOrNull(f.co2) !== null,
    uses_energia: numOrNull(f.energia) !== null,
    uses_agua: numOrNull(f.agua) !== null,
    uses_arboles: numOrNull(f.arboles) !== null,
    impacto_pendiente: !!f.pendiente,
    month: Number(p.month),
    year: Number(p.year),
    proveedor: null,
    folio: r.folio ?? null,
    status: "validado",
    is_confirmed: true,
    capture_origin: null,
    created_at: "",
    confirmed_at: null,
    anulado_at: null,
  };
}

/** Operaciones de un reporte emitido, calculadas de nuevo con sus valores aplicados. */
export function capturesFromReportContent(contenidoCanonico: string): CalculatedCapture[] {
  const parsed = JSON.parse(contenidoCanonico);
  const dataset: Record<string, any>[] = Array.isArray(parsed?.dataset) ? parsed.dataset : [];
  return calculateCaptures(dataset.map(factsFromCanonical));
}
