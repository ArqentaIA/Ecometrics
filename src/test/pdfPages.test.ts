import { describe, expect, it } from "vitest";
import { computePageBreaks } from "@/lib/pdfPages";

describe("hojas carta del PDF", () => {
  it("un reporte que cabe en una hoja ocupa una sola", () => {
    expect(computePageBreaks(900, 1000, 950, [{ top: 0, bottom: 900 }])).toEqual([900]);
  });

  it("un reporte más largo se reparte en varias hojas sin cortar tarjetas", () => {
    const blocks = [
      { top: 0, bottom: 2400 },      // contenedor completo
      { top: 0, bottom: 700 },
      { top: 700, bottom: 1100 },    // tarjeta que cruzaría el límite de 1000
      { top: 1100, bottom: 1800 },
      { top: 1800, bottom: 2400 },
    ];
    const ends = computePageBreaks(2400, 1000, 950, blocks);
    expect(ends).toEqual([700, 1100, 1800, 2400]);
    expect(ends.length).toBeGreaterThan(1);
  });

  it("ninguna hoja supera su alto disponible", () => {
    const ends = computePageBreaks(5000, 1000, 950, []);
    let start = 0;
    ends.forEach((e, i) => { expect(e - start).toBeLessThanOrEqual(i === 0 ? 1000 : 950); start = e; });
    expect(ends[ends.length - 1]).toBe(5000);
  });
});
