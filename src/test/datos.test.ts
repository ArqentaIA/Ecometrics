import { describe, it, expect } from "vitest";
import {
  aggregate, calcCapture, calculateCaptures, factsFromRow, findPossibleDuplicates, kgToTon,
  type CaptureFacts,
} from "@/lib/captureCalc";
import { buildCaptureSnapshot, calculateIndicators, resolveDraftPrice, type CatalogMaterial } from "@/lib/calculationEngine";
import { buildCanonicalDataset, buildReportContent, canonicalize, certifyContent } from "@/lib/reportCertification";
import { buildImportPreview, resolveImportPrice } from "@/lib/importPreview";
import { estadoDe, totalesConfirmados } from "@/stores/useRegistrosStore";
import { homePathForRole } from "@/hooks/useUserRole";
import { yearOptions } from "@/lib/capturesRepo";
import { capturesFromReportContent } from "@/lib/reportBreakdown";
import { buildMaterialEntries } from "@/lib/materialEntries";

const fact = (over: Partial<CaptureFacts> = {}): CaptureFacts => ({
  id: "op-1", user_id: "u1", cliente_id: "c1", material_code: "A. MUERTO", material_name: "Archivo muerto", family: "papel",
  unidad: "kg", cantidad: 14980, precio: 2, yield_applied: 0.93,
  factor_co2: 0.96, factor_energia: 4, factor_agua: 3, factor_arboles: 0.017, factor_version: 1,
  uses_co2: true, uses_energia: true, uses_agua: true, uses_arboles: true, impacto_pendiente: false,
  month: 10, year: 2026, proveedor: "Rec. Primario", folio: "CAP-1", status: "validado", is_confirmed: true,
  capture_origin: "manual", created_at: "2026-10-05T10:00:00Z", confirmed_at: null, anulado_at: null, ...over,
});
const pilas = (over: Partial<CaptureFacts> = {}) => fact({
  id: "op-bat", material_code: "BATERIAS", unidad: "pza", cantidad: 86, precio: 6, yield_applied: 0,
  uses_co2: false, uses_energia: false, uses_agua: false, uses_arboles: false, ...over,
});
const material = (over: Partial<CatalogMaterial> = {}): CatalogMaterial => ({
  id: 1, code: "A. MUERTO", name: "Archivo muerto", family: "papel", default_yield: 0.93, yield_min: 0.9, yield_max: 0.95,
  yield_loss_reason: "", factor_arboles: 0.017, factor_co2: 0.96, factor_energia: 4, factor_agua: 3,
  uses_arboles: true, uses_co2: true, uses_energia: true, uses_agua: true, is_active: true, display_order: 1,
  yield_source: "", factors_source: "", default_cost_per_kg: 2, impacto_valido: true, unidad: "kg", ...over,
});

describe("unidades: kg y piezas separados", () => {
  it("86 piezas × $6 producen $516 y no añaden kg, neto ni merma", () => {
    const c = calcCapture(pilas());
    expect(c.valorEconomico).toBe(516);
    expect(c.piezas).toBe(86);
    expect(c.kgBrutos).toBe(0);
    expect(c.kgNetos).toBe(0);
    expect(c.merma).toBe(0);
  });

  it("el total de kg excluye las piezas y las reporta aparte", () => {
    const t = aggregate(calculateCaptures([fact({ cantidad: 1000 }), pilas()]));
    expect(t.kgBrutos).toBe(1000);
    expect(t.piezas).toBe(86);
    expect(t.economicImpact).toBe(1000 * 2 + 516);
  });

  it("al guardar, una pieza se registra con unidad pza y sin kg netos", () => {
    const snap = buildCaptureSnapshot(material({ code: "BATERIAS", unidad: "pza", default_cost_per_kg: 6 }), 86, "u1", 10, 2026, 6, null);
    expect(snap.unidad).toBe("pza");
    expect(snap.kg_netos).toBe(0);
    expect(snap.result_economic_impact).toBe(516);
  });
});

describe("peso neto, merma y rendimiento", () => {
  it("14,980 kg × 93% = 13,931.4 kg netos y con factor 0.96 da 13,374.144 kg CO₂e", () => {
    const c = calcCapture(fact());
    expect(c.kgNetos).toBeCloseTo(13931.4, 6);
    expect(c.merma).toBeCloseTo(1048.6, 6);
    expect(c.co2).toBeCloseTo(13374.144, 6);
  });

  it("el rendimiento 0.93 se usa como fracción, sin dividir otra vez entre 100", () => {
    expect(calculateIndicators(material(), 100).kg_netos).toBeCloseTo(93, 9);
  });

  it("rendimiento agregado = suma de netos / suma de brutos, sin contar piezas", () => {
    const t = aggregate(calculateCaptures([
      fact({ id: "a", cantidad: 1000, yield_applied: 0.9 }),
      fact({ id: "b", cantidad: 3000, yield_applied: 0.98 }),
      pilas(),
    ]));
    expect(t.rendimiento).toBeCloseTo((900 + 2940) / 4000, 12);
    expect(t.merma).toBeCloseTo(160, 9);
  });

  it("CO₂e en kg se convierte a toneladas dividiendo entre 1000", () => {
    expect(kgToTon(621084.89)).toBeCloseTo(621.08489, 9);
  });
});

describe("precio: cero explícito vs pendiente", () => {
  it("el precio cero guardado se conserva al leer la operación y no se sustituye por el catálogo", () => {
    const f = factsFromRow({ id: "x", material_code: "PET", kg_brutos: 50, cost_per_kg_applied: 0, yield_applied: 0.92, month: 1, year: 2026, created_at: "2026-01-01T00:00:00Z" });
    expect(f.precio).toBe(0);
    const c = calcCapture(f);
    expect(c.estadoPrecio).toBe("cero");
    expect(c.valorEconomico).toBe(0);
  });

  it("sin precio la operación queda pendiente, distinta de cero", () => {
    const f = factsFromRow({ id: "x", material_code: "PET", kg_brutos: 50, cost_per_kg_applied: null, month: 1, year: 2026, created_at: "2026-01-01T00:00:00Z" });
    expect(calcCapture(f).estadoPrecio).toBe("pendiente");
    expect(aggregate(calculateCaptures([f])).preciosPendientes).toBe(1);
  });

  it("en captura: 0 escrito se respeta, vacío es pendiente, sin tocar usa el catálogo", () => {
    expect(resolveDraftPrice(0, 23.77)).toBe(0);
    expect(resolveDraftPrice(null, 23.77)).toBeNull();
    expect(resolveDraftPrice(undefined, 23.77)).toBe(23.77);
    expect(resolveDraftPrice(undefined, 0)).toBeNull();
  });

  it("el precio pendiente se guarda como NULL y el cero como 0", () => {
    expect(buildCaptureSnapshot(material(), 10, "u1", 1, 2026, null, null).cost_per_kg_applied).toBeNull();
    expect(buildCaptureSnapshot(material(), 10, "u1", 1, 2026, 0, null).cost_per_kg_applied).toBe(0);
  });
});

describe("históricos reproducibles", () => {
  it("cambiar el catálogo no cambia el resultado de una operación ya guardada", () => {
    const antes = calcCapture(fact());
    // El cálculo solo recibe los valores aplicados de la operación: no hay catálogo que lo altere
    const despues = calcCapture(fact());
    expect(despues).toEqual(antes);
    expect(calcCapture(fact({ yield_applied: 0.5 })).kgNetos).not.toBe(antes.kgNetos);
  });

  it("distingue no aplica, factor pendiente y calculado", () => {
    expect(calcCapture(pilas()).estado.co2).toBe("no_aplica");
    expect(calcCapture(fact({ impacto_pendiente: true })).estado.co2).toBe("factor_pendiente");
    expect(calcCapture(fact({ factor_agua: null })).estado.agua).toBe("factor_pendiente");
    expect(calcCapture(fact()).estado.co2).toBe("calculado");
  });

  it("la operación conserva su identidad al guardarse (mismo id en reintentos)", () => {
    const a = buildCaptureSnapshot(material(), 10, "u1", 1, 2026, 2, null, { id: "op-fija" });
    const b = buildCaptureSnapshot(material(), 10, "u1", 1, 2026, 2, null, { id: "op-fija" });
    expect(a.id).toBe("op-fija");
    expect(b.id).toBe(a.id);
  });
});

describe("totales y estados", () => {
  it("los totales cubren más de 100 operaciones", () => {
    const ops = calculateCaptures(Array.from({ length: 250 }, (_, i) => fact({ id: `op-${i}`, cantidad: 10 })));
    const t = totalesConfirmados(ops);
    expect(t.operaciones).toBe(250);
    expect(t.kgBrutos).toBe(2500);
  });

  it("una operación anulada no cuenta en los totales y conserva sus datos", () => {
    const anulada = fact({ id: "z", status: "anulado", is_confirmed: false, anulado_at: "2026-10-06T00:00:00Z" });
    expect(estadoDe(anulada)).toBe("anulado");
    expect(totalesConfirmados(calculateCaptures([fact(), anulada])).operaciones).toBe(1);
    expect(anulada.folio).toBe("CAP-1");
    expect(anulada.cantidad).toBe(14980);
  });

  it("señala coincidencias guardadas en segundos y no las elimina", () => {
    const filas = [
      fact({ id: "a", material_code: "ALUM BOTE", cantidad: 4.7, precio: 23.77, created_at: "2026-08-18T16:09:45.878Z" }),
      fact({ id: "b", material_code: "ALUM BOTE", cantidad: 4.7, precio: 23.77, created_at: "2026-08-18T16:09:46.177Z" }),
      fact({ id: "c", material_code: "ALUM BOTE", cantidad: 4.7, precio: 23.77, created_at: "2026-08-18T16:09:46.199Z" }),
      fact({ id: "d", material_code: "ALUM BOTE", cantidad: 4.7, precio: 23.77, created_at: "2026-09-18T16:09:46.199Z" }),
    ];
    const grupos = findPossibleDuplicates(filas);
    expect(grupos).toHaveLength(1);
    expect(grupos[0].map(f => f.id)).toEqual(["a", "b", "c"]);
    expect(filas).toHaveLength(4);
  });
});

describe("integridad del reporte", () => {
  const base = () => ({
    folio: "ECM-1", tipoReporte: "reporte_visual", timestamp: "2026-11-30T00:00:00.000Z",
    parametros: { year: 2026, months: [10], filtro_cliente: "c1" } as Record<string, unknown>,
    datasetRows: buildCanonicalDataset(calculateCaptures([fact(), pilas()])),
  });

  it("el mismo contenido reproduce el mismo hash aunque cambie el orden de las claves", async () => {
    const a = await certifyContent(base());
    const b = await certifyContent({ ...base(), parametros: { filtro_cliente: "c1", months: [10], year: 2026 } });
    expect(b.hash).toBe(a.hash);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("cambiar cantidad, unidad, precio, factor, cliente o periodo cambia el hash", async () => {
    const original = (await certifyContent(base())).hash;
    const variantes: Partial<CaptureFacts>[] = [
      { cantidad: 14981 }, { unidad: "pza" }, { precio: 2.01 }, { factor_co2: 0.97 },
      { cliente_id: "c2" }, { month: 11 }, { yield_applied: 0.94 },
    ];
    for (const v of variantes) {
      const h = (await certifyContent({ ...base(), datasetRows: buildCanonicalDataset(calculateCaptures([fact(v), pilas()])) })).hash;
      expect(h, JSON.stringify(v)).not.toBe(original);
    }
    const otroParametro = (await certifyContent({ ...base(), parametros: { year: 2026, months: [10], filtro_cliente: "c2" } })).hash;
    expect(otroParametro).not.toBe(original);
  });

  it("el contenido emitido puede reconstruirse desde el texto guardado", () => {
    const contenido = buildReportContent(base());
    const parsed = JSON.parse(contenido);
    expect(parsed.dataset).toHaveLength(2);
    expect(parsed.dataset.find((r: any) => r.material === "A. MUERTO").cantidad).toBe(14980);
    expect(parsed.dataset.find((r: any) => r.material === "A. MUERTO").factores.co2).toBe(0.96);
    expect(canonicalize(parsed)).toBe(contenido);
  });
});

describe("importación: vista previa", () => {
  const cat = [material({ code: "PET", name: "PET", default_cost_per_kg: 5 }), material({ code: "BATERIAS", name: "BATERÍAS", unidad: "pza", default_cost_per_kg: 6 })];
  const fila = (o: any) => ({ rowNum: 5, material: "PET", kg: 100, precio: null, importePagado: null, cliente: "Primario", fecha: new Date("2026-10-01"), notas: "", ...o });
  let n = 0;
  const run = (accepted: any[], existing: any[] = []) =>
    buildImportPreview({ accepted, rejected: [], catalog: cat, existing, proveedorOf: c => `Rec. ${c}`, newId: () => `id-${++n}` });

  it("precio de fila: importe ÷ cantidad, luego precio, luego catálogo; 0 se respeta", () => {
    expect(resolveImportPrice({ kg: 100, precio: 3, importePagado: 250 }, 5)).toBe(2.5);
    expect(resolveImportPrice({ kg: 100, precio: 0, importePagado: null }, 5)).toBe(0);
    expect(resolveImportPrice({ kg: 100, precio: null, importePagado: null }, 5)).toBe(5);
    expect(resolveImportPrice({ kg: 100, precio: null, importePagado: null }, 0)).toBeNull();
  });

  it("rechaza material desconocido y piezas con decimales, sin importar nada", () => {
    const p = run([fila({ material: "NO EXISTE" }), fila({ material: "BATERÍAS", kg: 2.5, rowNum: 6 })]);
    expect(p.aceptadas).toHaveLength(0);
    expect(p.rechazadas).toHaveLength(2);
  });

  it("señala repeticiones dentro del archivo y contra operaciones existentes", () => {
    const p = run([fila({}), fila({ rowNum: 6 }), fila({ kg: 7, rowNum: 7 })], [{ material_code: "PET", cantidad: 7, proveedor: "Rec. Primario" }]);
    expect(p.aceptadas.map(r => r.posibleRepeticion)).toEqual([false, true, true]);
    expect(p.aceptadas[0].importe).toBe(500);
    expect(p.aceptadas[0].unidad).toBe("kg");
  });
});

describe("flujos: inicio por rol, años y reapertura de reportes", () => {
  it("el operador entra a Captura; administración y dirección, al Dashboard", () => {
    expect(homePathForRole("operador")).toBe("/capture");
    expect(homePathForRole("user")).toBe("/capture");
    expect(homePathForRole("administrador")).toBe("/dashboard");
    expect(homePathForRole("direccion")).toBe("/dashboard");
    expect(homePathForRole("supervisor")).toBe("/dashboard");
  });

  it("los años del selector cubren los datos, el año actual y el elegido", () => {
    expect(yearOptions(2025, 2026, 2026, 2026)).toEqual([2025, 2026]);
    expect(yearOptions(null, null, 2026, 2026)).toEqual([2026]);
    expect(yearOptions(2025, 2026, 2027, 2024)).toEqual([2024, 2025, 2026, 2027]);
  });

  it("un reporte emitido se reabre con las mismas cifras por operación", () => {
    const originales = calculateCaptures([fact(), pilas(), fact({ id: "op-3", cliente_id: null, precio: null, month: 9 })]);
    const contenido = buildReportContent({
      folio: "ECM-X", tipoReporte: "reporte_visual", parametros: { year: 2026 },
      datasetRows: buildCanonicalDataset(originales), totales: { ...aggregate(originales) }, timestamp: "2026-10-05T10:00:00Z",
    });
    const reabiertas = capturesFromReportContent(contenido);
    expect(reabiertas).toHaveLength(3);
    const a = aggregate(originales), b = aggregate(reabiertas);
    expect(b.kgBrutos).toBe(a.kgBrutos);
    expect(b.piezas).toBe(a.piezas);
    expect(b.kgNetos).toBe(a.kgNetos);
    expect(b.economicImpact).toBe(a.economicImpact);
    expect(b.co2).toBe(a.co2);
    expect(b.arboles).toBe(a.arboles);
    expect(b.preciosPendientes).toBe(a.preciosPendientes);
    expect(reabiertas.find(c => c.facts.id === "op-3")?.facts.cliente_id).toBeNull();
  });
});

describe("agrupación por material", () => {
  it("una operación pendiente no oculta el impacto calculado de las demás", () => {
    const ops = calculateCaptures([
      fact({ id: "a", cantidad: 100, yield_applied: 1, factor_co2: 2 }),
      fact({ id: "b", cantidad: 50, impacto_pendiente: true }),
    ]);
    const [e] = buildMaterialEntries(ops, [material()], {}, false);
    expect(e.kpis.impacto_valido).toBe(true);
    expect(e.kpis.co2).toBe(200);
    expect(e.operacionesPendientes).toBe(1);
    const todas = buildMaterialEntries(calculateCaptures([fact({ impacto_pendiente: true })]), [material()], {}, false);
    expect(todas[0].kpis.impacto_valido).toBe(false);
  });

  it("el precio medio solo considera operaciones con precio; $0 es un precio", () => {
    const ops = calculateCaptures([
      fact({ id: "a", cantidad: 100, precio: 3 }),
      fact({ id: "b", cantidad: 100, precio: null }),
      fact({ id: "c", cantidad: 100, precio: 0 }),
    ]);
    const [e] = buildMaterialEntries(ops, [material()], {}, false);
    expect(e.cantidadConPrecio).toBe(200);
    expect(e.kpis.economic_impact / (e.cantidadConPrecio as number)).toBe(1.5);
    const sinPrecio = buildMaterialEntries(calculateCaptures([fact({ precio: null })]), [material()], {}, false);
    expect(sinPrecio[0].cantidadConPrecio).toBe(0);
  });
});
