import { describe, it, expect } from "vitest";
import { aggregate, calculateCaptures, factsFromRow } from "@/lib/captureCalc";
import { buildCanonicalDataset, buildReportContent } from "@/lib/reportCertification";
import {
  EXEC_REPORT_TYPE, buildExecutiveSummary, buildHeadline, defaultConclusionText, executiveFromReportContent, periodLabel, variation,
} from "@/lib/executiveSummary";

const row = (o: Record<string, any>) => factsFromRow({
  id: o.id, cliente_id: "c1", material_code: o.code ?? "CARTON", material_name: o.name ?? "Cartón", unidad: o.unidad ?? "kg",
  kg_brutos: o.kg, cost_per_kg_applied: o.precio === undefined ? 2 : o.precio, yield_applied: o.unidad === "pza" ? null : 0.9,
  factor_co2_applied: 1, uses_co2: o.unidad !== "pza", month: o.month, year: 2026, status: "validado", is_confirmed: true,
  created_at: `2026-${String(o.month).padStart(2, "0")}-10T12:00:00Z`,
});

const caps = calculateCaptures([
  row({ id: "a", kg: 800, month: 1 }),
  row({ id: "b", kg: 100, month: 3, code: "PET", name: "PET", precio: null }),
  row({ id: "c", kg: 100, month: 3, code: "ALU", name: "Aluminio", precio: 30 }),
  row({ id: "d", kg: 12, month: 3, code: "BAT", name: "Baterías", unidad: "pza", precio: 50 }),
]);
const corte = new Date(2026, 4, 15); // 15 de mayo de 2026

describe("Vista ejecutiva por cliente", () => {
  it("la variación no se calcula sin período anterior comparable", () => {
    expect(variation(120, 100)).toBeCloseTo(0.2);
    expect(variation(80, 100)).toBeCloseTo(-0.2);
    expect(variation(120, 0)).toBeNull();
    expect(variation(120, null)).toBeNull();
    const s = buildExecutiveSummary({ captures: caps, prevTotals: aggregate([]), year: 2026, months: null, corte });
    expect(s.prev).toBeNull();
    expect(s.hallazgos.some(h => h.includes("comparación con el período anterior no es posible"))).toBe(true);
  });

  it("separa «sin registros» de meses futuros y de meses fuera del período", () => {
    const s = buildExecutiveSummary({ captures: caps, prevTotals: null, year: 2026, months: null, corte });
    expect(s.monthly.map(m => m.estado)).toEqual([
      "con_registros", "sin_registros", "con_registros", "sin_registros", "sin_registros",
      "futuro", "futuro", "futuro", "futuro", "futuro", "futuro", "futuro",
    ]);
    expect(s.mesesSinRegistros).toEqual([2, 4, 5]);
    const t = buildExecutiveSummary({ captures: caps.filter(c => c.facts.month === 3), prevTotals: null, year: 2026, months: [3], corte });
    expect(t.monthly[0].estado).toBe("fuera");
    expect(t.mesesSinRegistros).toEqual([]);
  });

  it("las piezas no suman kg ni participan en el material de mayor volumen", () => {
    const s = buildExecutiveSummary({ captures: caps, prevTotals: null, year: 2026, months: null, corte });
    expect(s.totals.kgBrutos).toBe(1000);
    expect(s.totals.piezas).toBe(12);
    expect(s.topVolumen?.code).toBe("CARTON");
    expect(s.topVolumen?.shareKg).toBeCloseTo(0.8);
    expect(s.materiales.find(m => m.code === "BAT")?.shareKg).toBeNull();
    expect(buildHeadline(s, "Acme")).toContain("1,000 kg de material y 12 piezas de Acme");
  });

  it("el material de mayor valor y los pendientes salen de los datos", () => {
    const s = buildExecutiveSummary({ captures: caps, prevTotals: null, year: 2026, months: null, corte });
    expect(s.topValor?.code).toBe("ALU"); // 100 kg × $30 = $3,000 frente a $1,600 del cartón
    expect(s.pendientes.some(p => p.startsWith("1 operación no tiene precio registrado"))).toBe(true);
    expect(s.pendientes.some(p => p.includes("Más del 70 % del peso depende de un solo material"))).toBe(true);
    expect(defaultConclusionText(s)).toContain("Puntos de atención:");
  });

  it("compara contra el mismo período del año anterior", () => {
    const prev = aggregate(calculateCaptures([row({ id: "p", kg: 500, month: 1 })]));
    const s = buildExecutiveSummary({ captures: caps, prevTotals: prev, year: 2026, months: null, corte });
    expect(variation(s.totals.kgBrutos, s.prev?.kgBrutos)).toBeCloseTo(1);
    expect(s.hallazgos.some(h => h.includes("Comparado con el año 2025, el peso gestionado aumentó 100 %"))).toBe(true);
    expect(periodLabel(2026, [3])).toBe("Marzo 2026");
  });

  it("un reporte ejecutivo emitido se reconstruye solo desde su contenido registrado", () => {
    const prev = aggregate(calculateCaptures([row({ id: "p", kg: 500, month: 1 })]));
    const contenido = buildReportContent({
      folio: "ECM-1", tipoReporte: EXEC_REPORT_TYPE, timestamp: corte.toISOString(),
      parametros: { year: 2026, months: "all", cliente_nombre: "Acme", secciones: ["resultado", "conclusion"], conclusion: "Texto propio", destinatario: { empresa: "Acme SA", nombre: "Ana", cargo: "Directora" } },
      datasetRows: buildCanonicalDataset(caps),
      totales: { ...aggregate(caps), periodo_anterior: prev },
    });
    const doc = executiveFromReportContent(contenido, { CARTON: "Cartón" });
    expect(doc.clienteNombre).toBe("Acme");
    expect(doc.sections).toEqual(["resultado", "conclusion"]);
    expect(doc.conclusion).toBe("Texto propio");
    expect(doc.recipient?.cargo).toBe("Directora");
    expect(doc.summary.totals.kgBrutos).toBe(1000);
    expect(doc.summary.totals.economicImpact).toBe(aggregate(caps).economicImpact);
    expect(doc.summary.prev?.kgBrutos).toBe(500);
    expect(doc.summary.mesesSinRegistros).toEqual([2, 4, 5]);
  });
});
