// ─────────────────────────────────────────────────────────
// CÁLCULO POR OPERACIÓN (fuente única para Dashboard, Registros,
// Reportes y exportaciones).
//
// Cada operación se calcula con los valores APLICADOS que guardó
// (cantidad, unidad, precio, rendimiento y factores). Cambiar el
// catálogo no modifica operaciones ya registradas.
//
//   Peso neto estimado = peso bruto × rendimiento aplicado (fracción: 0.93 = 93 %)
//   Merma estimada     = peso bruto − peso neto estimado
//   Rendimiento agreg. = Σ kg netos / Σ kg brutos
//   Valor económico    = cantidad × precio por la misma unidad
//   Indicador ambiental= kg netos × factor aplicado
//
// Las piezas no participan en kg, merma ni rendimiento.
// No se redondea aquí: el redondeo es solo de presentación.
// ─────────────────────────────────────────────────────────

export type Unidad = "kg" | "pza";

/** calculado: hay valor · no_aplica: el indicador no corresponde al material ·
 *  factor_pendiente: falta factor validado · desconocido: falta el dato base */
export type EstadoIndicador = "calculado" | "no_aplica" | "factor_pendiente" | "desconocido";

/** registrado: precio > 0 · cero: precio 0 explícito · pendiente: sin precio */
export type EstadoPrecio = "registrado" | "cero" | "pendiente";

export interface CaptureFacts {
  id: string;
  user_id: string | null;
  cliente_id: string | null;
  material_code: string;
  material_name: string | null;
  family: string | null;
  unidad: Unidad;
  cantidad: number;
  precio: number | null;
  yield_applied: number | null;
  factor_co2: number | null;
  factor_energia: number | null;
  factor_agua: number | null;
  factor_arboles: number | null;
  factor_version: number | null;
  uses_co2: boolean;
  uses_energia: boolean;
  uses_agua: boolean;
  uses_arboles: boolean;
  impacto_pendiente: boolean;
  month: number;
  year: number;
  proveedor: string | null;
  folio: string | null;
  status: string;
  is_confirmed: boolean;
  capture_origin: string | null;
  created_at: string;
  confirmed_at: string | null;
  anulado_at: string | null;
}

export interface CaptureCalc {
  kgBrutos: number;
  piezas: number;
  kgNetos: number;
  merma: number;
  co2: number;
  energia: number;
  agua: number;
  arboles: number;
  valorEconomico: number;
  estadoPrecio: EstadoPrecio;
  estado: { co2: EstadoIndicador; energia: EstadoIndicador; agua: EstadoIndicador; arboles: EstadoIndicador };
}

export interface CalculatedCapture { facts: CaptureFacts; calc: CaptureCalc }

const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));

/** Normaliza una fila de material_captures sin alterar sus valores. */
export function factsFromRow(r: Record<string, any>): CaptureFacts {
  return {
    id: r.id,
    user_id: r.user_id ?? null,
    cliente_id: r.cliente_id ?? null,
    material_code: r.material_code,
    material_name: r.material_name ?? null,
    family: r.family ?? null,
    unidad: r.unidad === "pza" ? "pza" : "kg",
    cantidad: Number(r.kg_brutos ?? 0),
    precio: num(r.cost_per_kg_applied),
    yield_applied: num(r.yield_applied),
    factor_co2: num(r.factor_co2_applied),
    factor_energia: num(r.factor_energia_applied),
    factor_agua: num(r.factor_agua_applied),
    factor_arboles: num(r.factor_arboles_applied),
    factor_version: num(r.factor_version),
    uses_co2: !!r.uses_co2,
    uses_energia: !!r.uses_energia,
    uses_agua: !!r.uses_agua,
    uses_arboles: !!r.uses_arboles,
    impacto_pendiente: !!r.impacto_pendiente,
    month: Number(r.month),
    year: Number(r.year),
    proveedor: r.proveedor ?? null,
    folio: r.folio ?? null,
    status: r.status ?? "",
    is_confirmed: !!r.is_confirmed,
    capture_origin: r.capture_origin ?? null,
    created_at: r.created_at,
    confirmed_at: r.confirmed_at ?? null,
    anulado_at: r.anulado_at ?? null,
  };
}

export function estadoPrecio(precio: number | null): EstadoPrecio {
  if (precio === null || Number.isNaN(precio)) return "pendiente";
  return precio === 0 ? "cero" : "registrado";
}

export function calcCapture(f: CaptureFacts): CaptureCalc {
  const esPieza = f.unidad === "pza";
  const kgBrutos = esPieza ? 0 : f.cantidad;
  const piezas = esPieza ? f.cantidad : 0;
  const yieldConocido = !esPieza && f.yield_applied !== null;
  const kgNetos = yieldConocido ? kgBrutos * (f.yield_applied as number) : 0;
  const merma = yieldConocido ? kgBrutos - kgNetos : 0;

  const indicador = (usa: boolean, factor: number | null): [number, EstadoIndicador] => {
    if (esPieza || !usa) return [0, "no_aplica"];
    if (f.impacto_pendiente || factor === null) return [0, "factor_pendiente"];
    if (!yieldConocido) return [0, "desconocido"];
    return [kgNetos * factor, "calculado"];
  };

  const [co2, eCo2] = indicador(f.uses_co2, f.factor_co2);
  const [energia, eEnergia] = indicador(f.uses_energia, f.factor_energia);
  const [agua, eAgua] = indicador(f.uses_agua, f.factor_agua);
  const [arboles, eArboles] = indicador(f.uses_arboles, f.factor_arboles);

  return {
    kgBrutos, piezas, kgNetos, merma, co2, energia, agua, arboles,
    valorEconomico: f.cantidad * (f.precio ?? 0),
    estadoPrecio: estadoPrecio(f.precio),
    estado: { co2: eCo2, energia: eEnergia, agua: eAgua, arboles: eArboles },
  };
}

export const calculateCaptures = (facts: CaptureFacts[]): CalculatedCapture[] =>
  facts.map(f => ({ facts: f, calc: calcCapture(f) }));

export interface Totales {
  kgBrutos: number;
  piezas: number;
  kgNetos: number;
  merma: number;
  /** Σ kg netos / Σ kg brutos; null si no hay masa */
  rendimiento: number | null;
  co2: number;
  energia: number;
  agua: number;
  arboles: number;
  economicImpact: number;
  operaciones: number;
  preciosPendientes: number;
  factoresPendientes: number;
}

export const TOTALES_VACIOS: Totales = {
  kgBrutos: 0, piezas: 0, kgNetos: 0, merma: 0, rendimiento: null,
  co2: 0, energia: 0, agua: 0, arboles: 0, economicImpact: 0,
  operaciones: 0, preciosPendientes: 0, factoresPendientes: 0,
};

export function aggregate(list: CalculatedCapture[]): Totales {
  const t = { ...TOTALES_VACIOS };
  for (const { calc } of list) {
    t.kgBrutos += calc.kgBrutos;
    t.piezas += calc.piezas;
    t.kgNetos += calc.kgNetos;
    t.merma += calc.merma;
    t.co2 += calc.co2;
    t.energia += calc.energia;
    t.agua += calc.agua;
    t.arboles += calc.arboles;
    t.economicImpact += calc.valorEconomico;
    t.operaciones += 1;
    if (calc.estadoPrecio === "pendiente") t.preciosPendientes += 1;
    if (Object.values(calc.estado).includes("factor_pendiente")) t.factoresPendientes += 1;
  }
  t.rendimiento = t.kgBrutos > 0 ? t.kgNetos / t.kgBrutos : null;
  return t;
}

/** kg CO₂e → t CO₂e */
export const kgToTon = (kg: number): number => kg / 1000;

/**
 * Agrupa operaciones que coinciden en cliente, material, periodo, cantidad,
 * precio y proveedor, y que se guardaron con pocos segundos de diferencia.
 * Solo las señala para investigar: nunca elimina.
 */
export function findPossibleDuplicates(facts: CaptureFacts[], windowMs = 10_000): CaptureFacts[][] {
  const byKey = new Map<string, CaptureFacts[]>();
  for (const f of facts) {
    const key = [f.cliente_id, f.user_id, f.material_code, f.year, f.month, f.cantidad, f.precio, f.proveedor].join("|");
    const arr = byKey.get(key) ?? [];
    arr.push(f);
    byKey.set(key, arr);
  }
  const groups: CaptureFacts[][] = [];
  for (const arr of byKey.values()) {
    if (arr.length < 2) continue;
    const sorted = [...arr].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
    let current: CaptureFacts[] = [sorted[0]];
    for (let i = 1; i < sorted.length; i++) {
      if (Date.parse(sorted[i].created_at) - Date.parse(sorted[i - 1].created_at) <= windowMs) {
        current.push(sorted[i]);
      } else {
        if (current.length > 1) groups.push(current);
        current = [sorted[i]];
      }
    }
    if (current.length > 1) groups.push(current);
  }
  return groups;
}
