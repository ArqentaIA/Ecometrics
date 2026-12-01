import html2canvas from "html2canvas-pro";
import { jsPDF } from "jspdf";
import { computePageBreaks, type PdfBlock } from "./pdfPages";

// Hoja tamaño carta, en mm.
const PAGE_W = 215.9;
const PAGE_H = 279.4;
const FOOTER_MM = 10; // franja inferior reservada para «Página X de Y»
const TOP_MM = 8; // margen superior de la segunda hoja en adelante

/**
 * Descarga como PDF el reporte ya emitido que se muestra en pantalla,
 * repartido en hojas carta numeradas. Devuelve el número de hojas.
 */
export async function downloadReportPdf(el: HTMLElement): Promise<number> {
  const canvas = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: "#ffffff", logging: false });
  const pxPerMm = canvas.width / PAGE_W;

  const base = el.getBoundingClientRect();
  const domScale = canvas.width / base.width;
  const blocks: PdfBlock[] = [];
  el.querySelectorAll<HTMLElement | SVGElement>("*").forEach(node => {
    const r = node.getBoundingClientRect();
    if (r.height < 1 || r.width < 1) return;
    blocks.push({ top: (r.top - base.top) * domScale, bottom: (r.bottom - base.top) * domScale });
  });

  const ends = computePageBreaks(
    canvas.height,
    (PAGE_H - FOOTER_MM) * pxPerMm,
    (PAGE_H - FOOTER_MM - TOP_MM) * pxPerMm,
    blocks,
  );
  const total = ends.length;

  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "letter" });
  let start = 0;
  ends.forEach((end, i) => {
    if (i > 0) pdf.addPage("letter", "portrait");
    const sliceH = Math.max(1, Math.round(end - start));
    const slice = document.createElement("canvas");
    slice.width = canvas.width;
    slice.height = sliceH;
    const ctx = slice.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, slice.width, slice.height);
    ctx.drawImage(canvas, 0, Math.round(start), canvas.width, sliceH, 0, 0, canvas.width, sliceH);
    pdf.addImage(slice.toDataURL("image/png"), "PNG", 0, i === 0 ? 0 : TOP_MM, PAGE_W, sliceH / pxPerMm);

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(90, 100, 95);
    pdf.text(`Página ${i + 1} de ${total}`, PAGE_W - 10, PAGE_H - 4.5, { align: "right" });
    pdf.text("IRM Circular Intelligence · Hoja tamaño carta", 10, PAGE_H - 4.5);
    start = end;
  });

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const fecha = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const hora = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  pdf.save(`IRM Circular Intelligence-${fecha}-${hora}.pdf`);
  return total;
}
