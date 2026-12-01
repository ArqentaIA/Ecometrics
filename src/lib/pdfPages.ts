/** Bloque del reporte, en las mismas unidades que la altura total (px del lienzo). */
export interface PdfBlock { top: number; bottom: number }

/**
 * Calcula dónde termina cada hoja. Un corte nunca atraviesa un bloque que cabe
 * completo en media hoja (tarjetas, filas de tabla, QR, párrafos); solo los
 * contenedores grandes pueden repartirse entre hojas.
 * Devuelve la posición final de cada hoja; su longitud es el número de hojas.
 */
export function computePageBreaks(
  totalH: number,
  firstPageH: number,
  nextPageH: number,
  blocks: PdfBlock[],
): number[] {
  const ends: number[] = [];
  let start = 0;
  while (totalH - start > 0.5) {
    const pageH = ends.length === 0 ? firstPageH : nextPageH;
    const limit = start + pageH;
    if (totalH <= limit + 0.5) { ends.push(totalH); break; }
    const atomic = blocks.filter(b => b.bottom - b.top <= pageH * 0.5);
    const crosses = (y: number) => atomic.some(b => b.top + 0.5 < y && y < b.bottom - 0.5);
    const candidates = [...new Set(blocks.flatMap(b => [b.top, b.bottom]))]
      .filter(y => y > start + pageH * 0.3 && y <= limit)
      .sort((a, b) => b - a);
    const cut = candidates.find(y => !crosses(y)) ?? limit;
    ends.push(cut);
    start = cut;
  }
  return ends.length ? ends : [totalH];
}
