/**
 * Resumen ejecutivo por cliente: lectura de resultados, evolución, conclusión
 * y evidencia. Sin acceso a datos: todo sale de operaciones ya calculadas con
 * sus valores aplicados (captureCalc).
 */
import { aggregate, kgToTon, type CalculatedCapture, type Totales, type Unidad } from "@/lib/captureCalc";
import { capturesFromReportContent } from "@/lib/reportBreakdown";

export const MONTHS_SHORT = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
export const MONTHS_LONG = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

export const EXEC_REPORT_TYPE = "resumen_ejecutivo";

export const SECTION_KEYS = ["resultado", "indicadores", "evolucion", "conclusion", "evidencia"] as const;
export type SectionKey = typeof SECTION_KEYS[number];
export const SECTION_LABELS: Record<SectionKey, string> = {
  resultado: "1. Resultado principal",
  indicadores: "2. Resultados prioritarios",
  evolucion: "3. Evolución mensual",
  conclusion: "4. Conclusión",
  evidencia: "5. Evidencia y metodología",
};

/** con_registros: hubo operaciones · sin_registros: mes transcurrido sin operaciones ·
 *  futuro: aún no ocurre · fuera: no pertenece al período consultado */
export type MonthState = "con_registros" | "sin_registros" | "futuro" | "fuera";

export interface MonthPoint { month: number; kg: number; piezas: number; valor: number; operaciones: number; estado: MonthState }

export interface MaterialLine {
  code: string;
  name: string;
  unidad: Unidad;
  cantidad: number;
  kgNetos: number;
  valor: number;
  co2: number;
  operaciones: number;
  /** Participación en el peso gestionado (0–1); null para piezas */
  shareKg: number | null;
  /** Participación en el valor económico (0–1) */
  shareValor: number;
}

export interface ExecutiveSummary {
  year: number;
  months: number[] | null;
  totals: Totales;
  /** Mismo período del año anterior; null si no tiene operaciones (no comparable) */
  prev: Totales | null;
  monthly: MonthPoint[];
  materiales: MaterialLine[];
  topVolumen: MaterialLine | null;
  topValor: MaterialLine | null;
  mesesSinRegistros: number[];
  hallazgos: string[];
  pendientes: string[];
  has: { co2: boolean; energia: boolean; agua: boolean; arboles: boolean };
  ultimaOperacion: string | null;
}

export function periodLabel(year: number, months: number[] | null): string {
  if (!months || months.length === 0) return `Año ${year}`;
  if (months.length === 1) return `${MONTHS_LONG[months[0] - 1]} ${year}`;
  return `${months.map(m => MONTHS_SHORT[m - 1]).join(", ")} ${year}`;
}

/** El período dentro de una frase: «el año 2026», «Marzo 2026». */
const periodPhrase = (year: number, months: number[] | null): string =>
  !months || months.length === 0 ? `el año ${year}` : periodLabel(year, months);

/** Variación relativa contra el período anterior; null cuando no hay base para comparar. */
export function variation(current: number, previous: number | null | undefined): number | null {
  if (previous === null || previous === undefined || !Number.isFinite(previous) || previous === 0) return null;
  return (current - previous) / previous;
}

const n0 = (v: number) => v.toLocaleString("es-MX", { maximumFractionDigits: 0 });
const n1 = (v: number) => v.toLocaleString("es-MX", { maximumFractionDigits: 1 });
const money = (v: number) => `$${v.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (v: number) => `${(v * 100).toLocaleString("es-MX", { maximumFractionDigits: 1 })} %`;

/** CO₂e en la unidad más legible: toneladas a partir de 1,000 kg. */
export function formatCo2(kg: number): { value: string; unit: string } {
  return kg >= 1000
    ? { value: kgToTon(kg).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), unit: "t CO₂e" }
    : { value: n1(kg), unit: "kg CO₂e" };
}

export function buildExecutiveSummary(input: {
  captures: CalculatedCapture[];
  /** Totales del mismo período del año anterior, con el mismo alcance */
  prevTotals: Totales | null;
  year: number;
  months: number[] | null;
  /** Fecha de corte: los meses posteriores no cuentan como «sin registros» */
  corte: Date;
  materialNames?: Record<string, string>;
}): ExecutiveSummary {
  const { captures, year, corte, materialNames = {} } = input;
  const months = input.months && input.months.length > 0 ? [...input.months].sort((a, b) => a - b) : null;
  const totals = aggregate(captures);
  const prev = input.prevTotals && input.prevTotals.operaciones > 0 ? input.prevTotals : null;

  // ── Evolución mensual ──
  const corteYear = corte.getFullYear();
  const corteMonth = corte.getMonth() + 1;
  const monthly: MonthPoint[] = Array.from({ length: 12 }, (_, i) => {
    const month = i + 1;
    const list = captures.filter(c => c.facts.month === month);
    const t = aggregate(list);
    const fuera = months !== null && !months.includes(month);
    const futuro = year > corteYear || (year === corteYear && month > corteMonth);
    const estado: MonthState = fuera ? "fuera" : list.length > 0 ? "con_registros" : futuro ? "futuro" : "sin_registros";
    return { month, kg: t.kgBrutos, piezas: t.piezas, valor: t.economicImpact, operaciones: list.length, estado };
  });
  const mesesSinRegistros = monthly.filter(m => m.estado === "sin_registros").map(m => m.month);

  // ── Materiales ──
  const byCode = new Map<string, CalculatedCapture[]>();
  captures.forEach(c => {
    const arr = byCode.get(c.facts.material_code) ?? [];
    arr.push(c);
    byCode.set(c.facts.material_code, arr);
  });
  const materiales: MaterialLine[] = [...byCode.entries()].map(([code, list]) => {
    const t = aggregate(list);
    const unidad = list[0].facts.unidad;
    return {
      code,
      name: materialNames[code] ?? list[0].facts.material_name ?? code,
      unidad,
      cantidad: unidad === "pza" ? t.piezas : t.kgBrutos,
      kgNetos: t.kgNetos,
      valor: t.economicImpact,
      co2: t.co2,
      operaciones: list.length,
      shareKg: unidad === "pza" ? null : totals.kgBrutos > 0 ? t.kgBrutos / totals.kgBrutos : 0,
      shareValor: totals.economicImpact > 0 ? t.economicImpact / totals.economicImpact : 0,
    };
  }).sort((a, b) =>
    (a.unidad === "pza" ? 1 : 0) - (b.unidad === "pza" ? 1 : 0) || b.cantidad - a.cantidad || a.name.localeCompare(b.name));

  const enKg = materiales.filter(m => m.unidad === "kg" && m.cantidad > 0);
  const topVolumen = enKg[0] ?? null;
  const topValor = [...materiales].filter(m => m.valor > 0).sort((a, b) => b.valor - a.valor)[0] ?? null;

  // ── Conclusión sustentada en los datos ──
  const hallazgos: string[] = [];
  const pendientes: string[] = [];
  if (totals.operaciones > 0) {
    if (topVolumen) hallazgos.push(`${topVolumen.name} concentra el ${pct(topVolumen.shareKg ?? 0)} del peso gestionado (${n0(topVolumen.cantidad)} kg).`);
    if (topValor) hallazgos.push(`${topValor.name} aporta el ${pct(topValor.shareValor)} del valor económico registrado (${money(topValor.valor)}).`);
    if (totals.rendimiento !== null) {
      hallazgos.push(`La recuperación calculada equivale al ${pct(totals.rendimiento)} del peso recibido; la merma estimada es de ${n0(totals.merma)} kg.`);
    }
    const prevLabel = periodPhrase(year - 1, months);
    const vKg = prev ? variation(totals.kgBrutos, prev.kgBrutos) : null;
    if (vKg !== null) {
      hallazgos.push(vKg === 0
        ? `El peso gestionado es igual que en ${prevLabel}.`
        : `Comparado con ${prevLabel}, el peso gestionado ${vKg > 0 ? "aumentó" : "disminuyó"} ${pct(Math.abs(vKg))}.`);
    } else {
      hallazgos.push(`No hay operaciones comparables en ${prevLabel}; la comparación con el período anterior no es posible.`);
    }

    if (totals.preciosPendientes > 0) {
      const n = totals.preciosPendientes;
      pendientes.push(`${n} ${n === 1 ? "operación no tiene" : "operaciones no tienen"} precio registrado; su valor no está incluido en el valor económico.`);
    }
    if (totals.factoresPendientes > 0) {
      const n = totals.factoresPendientes;
      pendientes.push(`${n} ${n === 1 ? "operación tiene" : "operaciones tienen"} un factor ambiental por validar; su impacto ambiental aún no se suma.`);
    }
    if (mesesSinRegistros.length > 0) {
      pendientes.push(`Sin registros en ${mesesSinRegistros.map(m => MONTHS_SHORT[m - 1]).join(", ")}: no hay operaciones confirmadas en ${mesesSinRegistros.length === 1 ? "ese mes" : "esos meses"}.`);
    }
    if (topVolumen && enKg.length > 1 && (topVolumen.shareKg ?? 0) > 0.7) {
      pendientes.push(`Más del 70 % del peso depende de un solo material (${topVolumen.name}); diversificar reduciría esa dependencia.`);
    }
  }

  const has = {
    co2: captures.some(c => c.calc.estado.co2 === "calculado"),
    energia: captures.some(c => c.calc.estado.energia === "calculado"),
    agua: captures.some(c => c.calc.estado.agua === "calculado"),
    arboles: captures.some(c => c.calc.estado.arboles === "calculado"),
  };

  let ultima = 0;
  captures.forEach(c => { const t = Date.parse(c.facts.created_at); if (Number.isFinite(t) && t > ultima) ultima = t; });

  return {
    year, months, totals, prev, monthly, materiales, topVolumen, topValor, mesesSinRegistros,
    hallazgos, pendientes, has, ultimaOperacion: ultima ? new Date(ultima).toISOString() : null,
  };
}

/** Frase principal: qué se gestionó y qué impacto estimado generó. */
export function buildHeadline(s: ExecutiveSummary, clienteNombre: string): string {
  const t = s.totals;
  const periodo = periodPhrase(s.year, s.months);
  if (t.operaciones === 0) return `${clienteNombre} no tiene operaciones confirmadas en ${periodo}.`;
  const gestionado = [
    t.kgBrutos > 0 ? `${n0(t.kgBrutos)} kg de material` : null,
    t.piezas > 0 ? `${n0(t.piezas)} ${t.piezas === 1 ? "pieza" : "piezas"}` : null,
  ].filter(Boolean).join(" y ");
  const partes: string[] = [];
  if (t.kgNetos > 0) partes.push(`una recuperación calculada de ${n0(t.kgNetos)} kg`);
  if (s.has.co2) { const c = formatCo2(t.co2); partes.push(`${c.value} ${c.unit} evitado (estimado)`); }
  const impacto = partes.length ? `, con ${partes.join(" y ")}` : "";
  const valor = t.economicImpact > 0 ? ` El valor económico registrado es de ${money(t.economicImpact)} MXN.` : "";
  return `En ${periodo} se gestionaron ${gestionado} de ${clienteNombre}${impacto}.${valor}`;
}

/** Texto sugerido para la conclusión del reporte; el usuario puede ajustarlo antes de emitir. */
export function defaultConclusionText(s: ExecutiveSummary): string {
  if (s.totals.operaciones === 0) return "";
  const out = [...s.hallazgos];
  if (s.pendientes.length > 0) out.push("", "Puntos de atención:", ...s.pendientes.map(p => `• ${p}`));
  return out.join("\n");
}

export interface ExecutiveRecipient { empresa: string; nombre: string; cargo: string }

export interface ExecutiveDocData {
  summary: ExecutiveSummary;
  clienteNombre: string;
  sections: SectionKey[];
  conclusion: string;
  recipient: ExecutiveRecipient | null;
}

/** Reconstruye un resumen ejecutivo emitido únicamente desde su contenido registrado. */
export function executiveFromReportContent(contenidoCanonico: string, materialNames: Record<string, string> = {}): ExecutiveDocData {
  const parsed = JSON.parse(contenidoCanonico);
  const p = parsed?.parametros ?? {};
  const months: number[] | null = Array.isArray(p.months) && p.months.length > 0 ? p.months.map(Number) : null;
  const year = Number(p.year);
  const summary = buildExecutiveSummary({
    captures: capturesFromReportContent(contenidoCanonico),
    prevTotals: (parsed?.totales?.periodo_anterior ?? null) as Totales | null,
    year, months,
    corte: new Date(parsed?.timestamp),
    materialNames,
  });
  const secciones = Array.isArray(p.secciones) ? p.secciones.filter((k: string) => (SECTION_KEYS as readonly string[]).includes(k)) : [...SECTION_KEYS];
  return {
    summary,
    clienteNombre: typeof p.cliente_nombre === "string" && p.cliente_nombre ? p.cliente_nombre : "Cliente",
    sections: secciones as SectionKey[],
    conclusion: typeof p.conclusion === "string" ? p.conclusion : "",
    recipient: p.destinatario ?? null,
  };
}
