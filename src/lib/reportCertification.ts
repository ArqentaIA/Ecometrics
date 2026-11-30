/**
 * Integridad documental de reportes: folio, contenido canónico, hash SHA-256
 * y código de control.
 */
import type { CalculatedCapture } from "@/lib/captureCalc";

/** Genera folio único: ECM-YYYYMMDD-HHMMSS-XXXX */
export function generateFolio(date: Date = new Date()): string {
  const pad = (n: number, l = 2) => String(n).padStart(l, "0");
  const datePart = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  const timePart = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let suffix = "";
  for (let i = 0; i < 4; i++) suffix += chars[Math.floor(Math.random() * chars.length)];
  return `ECM-${datePart}-${timePart}-${suffix}`;
}

/** Genera dataset ID: DATASET-YYYYMMDD-XXXX */
export function generateDatasetId(date: Date = new Date()): string {
  const pad = (n: number, l = 2) => String(n).padStart(l, "0");
  const datePart = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let suffix = "";
  for (let i = 0; i < 4; i++) suffix += chars[Math.floor(Math.random() * chars.length)];
  return `DATASET-${datePart}-${suffix}`;
}

/** Versión del esquema de contenido certificado. v1 = reportes anteriores (hash no reproducible). */
export const HASH_VERSION = 2;

/**
 * Serialización canónica: claves ordenadas en todos los niveles (objetos anidados
 * incluidos), sin espacios, números no finitos como null y undefined omitido.
 * El mismo contenido produce siempre el mismo texto.
 */
export function canonicalize(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number") return Number.isFinite(value) ? JSON.stringify(value === 0 ? 0 : value) : "null";
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).filter(k => obj[k] !== undefined).sort();
    return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalize(obj[k])}`).join(",")}}`;
  }
  return "null";
}

export interface ReportContentInput {
  folio: string;
  tipoReporte: string;
  parametros: Record<string, unknown>;
  datasetRows: Array<Record<string, unknown>>;
  totales?: Record<string, unknown>;
  timestamp: string;
}

/** Contenido completo y reconstruible del reporte emitido (texto canónico). */
export function buildReportContent(p: ReportContentInput): string {
  return canonicalize({
    hash_version: HASH_VERSION,
    folio: p.folio,
    tipo: p.tipoReporte,
    timestamp: p.timestamp,
    parametros: p.parametros,
    totales: p.totales ?? null,
    dataset: p.datasetRows,
  });
}

/** SHA-256 (hex) de un texto, con Web Crypto */
export async function sha256Hex(text: string): Promise<string> {
  const buffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buffer)).map(b => b.toString(16).padStart(2, "0")).join("");
}

/** Devuelve el contenido canónico y su hash. El hash cubre TODO el contenido. */
export async function certifyContent(p: ReportContentInput): Promise<{ contenido: string; hash: string }> {
  const contenido = buildReportContent(p);
  return { contenido, hash: await sha256Hex(contenido) };
}

/**
 * Código de control: abreviatura del hash + sufijo del folio.
 * NO es una firma criptográfica; solo ayuda a cotejar visualmente el documento.
 */
export function deriveSignature(hash: string, folio: string): string {
  const hashPrefix = hash.substring(0, 16).toUpperCase();
  const folioSuffix = folio.split("-").pop() ?? "XXXX";
  return `${hashPrefix}-${folioSuffix}`;
}

/** Abrevia hash para mostrar en reporte */
export function abbreviateHash(hash: string, length = 20): string {
  return hash.substring(0, length).toUpperCase();
}

/** URL base pública oficial del sistema */
const APP_PUBLIC_URL = "https://www.irm-ici.site";

/** URL de verificación — siempre usa dominio oficial, nunca preview/Lovable */
export function getVerificationUrl(folio: string): string | null {
  if (!APP_PUBLIC_URL) return null;
  return `${APP_PUBLIC_URL}/verificar?folio=${encodeURIComponent(folio)}`;
}

/**
 * Dataset canónico por operación: todo lo necesario para reproducir el cálculo
 * (cantidad, unidad, precio, rendimiento, factores, cliente, periodo y resultados).
 */
export function buildCanonicalDataset(captures: CalculatedCapture[]): Array<Record<string, unknown>> {
  return [...captures]
    .sort((a, b) => a.facts.id.localeCompare(b.facts.id))
    .map(({ facts: f, calc: c }) => ({
      id: f.id,
      folio: f.folio,
      cliente_id: f.cliente_id,
      material: f.material_code,
      unidad: f.unidad,
      cantidad: f.cantidad,
      precio: f.precio,
      rendimiento: f.yield_applied,
      factores: {
        version: f.factor_version,
        co2: f.uses_co2 ? f.factor_co2 : null,
        energia: f.uses_energia ? f.factor_energia : null,
        agua: f.uses_agua ? f.factor_agua : null,
        arboles: f.uses_arboles ? f.factor_arboles : null,
        pendiente: f.impacto_pendiente,
      },
      periodo: { year: f.year, month: f.month },
      resultados: {
        kg_netos: c.kgNetos, merma: c.merma, co2_kg: c.co2, energia_kwh: c.energia,
        agua_l: c.agua, arboles: c.arboles, valor_economico: c.valorEconomico,
      },
    }));
}
