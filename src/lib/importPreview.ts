// ─────────────────────────────────────────────────────────
// Importación Excel: archivo → validación → VISTA PREVIA → incidencias → confirmación.
// Este módulo solo prepara la vista previa. No escribe en la base.
// ─────────────────────────────────────────────────────────
import type { CatalogMaterial } from "@/lib/calculationEngine";
import { esPorPieza } from "@/lib/calculationEngine";
import type { CaptureFacts, Unidad } from "@/lib/captureCalc";
import type { RejectedRow, ValidatedRow } from "@/lib/excelValidator";

export interface PreviewRow {
  /** Identidad estable de la operación a crear (se conserva en reintentos) */
  id: string;
  rowNum: number;
  material: CatalogMaterial;
  unidad: Unidad;
  cantidad: number;
  /** null = precio pendiente; 0 = cero explícito */
  precio: number | null;
  importe: number | null;
  proveedor: string;
  notas: string;
  /** Incidencias que NO impiden importar pero requieren revisión */
  avisos: string[];
  posibleRepeticion: boolean;
}

export interface ImportPreview {
  aceptadas: PreviewRow[];
  rechazadas: RejectedRow[];
}

const norm = (s: string) => s.replace(/[\u00A0\u2007\u202F]/g, " ").replace(/\s+/g, " ").trim().toUpperCase();

export const MATERIAL_REMAP: Record<string, string> = { "CARTON DELGADO": "CAPLE" };

/** Precio de una fila: importe pagado ÷ cantidad > precio de la fila > precio de catálogo > pendiente. */
export function resolveImportPrice(row: Pick<ValidatedRow, "kg" | "precio" | "importePagado">, catalogDefault: number | null | undefined): number | null {
  if (row.importePagado != null && row.kg > 0) return row.importePagado / row.kg;
  if (row.precio != null) return row.precio;
  return catalogDefault != null && catalogDefault > 0 ? catalogDefault : null;
}

export function buildImportPreview(opts: {
  accepted: ValidatedRow[];
  rejected: RejectedRow[];
  catalog: CatalogMaterial[];
  /** Operaciones no anuladas ya existentes para el mismo cliente y periodo */
  existing: Pick<CaptureFacts, "material_code" | "cantidad" | "proveedor">[];
  proveedorOf: (clienteTipo: string) => string;
  newId: () => string;
}): ImportPreview {
  const aceptadas: PreviewRow[] = [];
  const rechazadas: RejectedRow[] = [...opts.rejected];
  const vistos = new Map<string, number>();
  const existentes = new Set(opts.existing.map(e => `${e.material_code}|${e.cantidad}|${e.proveedor ?? ""}`));

  const reject = (row: ValidatedRow, reason: string) =>
    rechazadas.push({
      rowNum: row.rowNum, material: row.material, kg: String(row.kg), cliente: row.cliente,
      fecha: row.fecha.toLocaleDateString("es-MX"), notas: row.notas, reason,
    });

  for (const row of opts.accepted) {
    const name = MATERIAL_REMAP[norm(row.material)] ?? row.material;
    const mat = opts.catalog.find(m => norm(m.name) === norm(name) || norm(m.code) === norm(name));
    if (!mat) { reject(row, `Material "${row.material}" no encontrado en el catálogo activo`); continue; }

    const unidad: Unidad = esPorPieza(mat) ? "pza" : "kg";
    if (unidad === "pza" && !Number.isInteger(row.kg)) { reject(row, `${mat.name} se registra por pieza: la cantidad debe ser un número entero`); continue; }
    if (unidad === "kg" && (mat.default_yield <= 0 || mat.default_yield > 1)) { reject(row, `Rendimiento no válido en catálogo para ${mat.name}`); continue; }

    const precio = resolveImportPrice(row, mat.default_cost_per_kg);
    const proveedor = opts.proveedorOf(row.cliente);
    const avisos: string[] = [];
    if (precio === null) avisos.push("Precio pendiente");
    else if (precio === 0) avisos.push("Precio cero explícito");

    const key = `${mat.code}|${row.kg}|${proveedor}`;
    const prev = vistos.get(key);
    let posibleRepeticion = false;
    if (prev !== undefined) { avisos.push(`Igual a la fila ${prev} del archivo`); posibleRepeticion = true; }
    else vistos.set(key, row.rowNum);
    if (existentes.has(key)) { avisos.push("Ya existe una operación igual para este cliente y periodo"); posibleRepeticion = true; }

    aceptadas.push({
      id: opts.newId(), rowNum: row.rowNum, material: mat, unidad, cantidad: row.kg, precio,
      importe: precio === null ? null : row.kg * precio, proveedor, notas: row.notas, avisos, posibleRepeticion,
    });
  }
  return { aceptadas, rechazadas };
}

export function previewTotals(rows: PreviewRow[]) {
  return rows.reduce(
    (t, r) => ({
      kg: t.kg + (r.unidad === "kg" ? r.cantidad : 0),
      piezas: t.piezas + (r.unidad === "pza" ? r.cantidad : 0),
      importe: t.importe + (r.importe ?? 0),
      preciosPendientes: t.preciosPendientes + (r.precio === null ? 1 : 0),
    }),
    { kg: 0, piezas: 0, importe: 0, preciosPendientes: 0 }
  );
}
