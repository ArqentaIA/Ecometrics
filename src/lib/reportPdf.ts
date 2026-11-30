import html2canvas from "html2canvas-pro";
import { jsPDF } from "jspdf";

/** Descarga como PDF el reporte ya emitido que se muestra en pantalla. */
export async function downloadReportPdf(el: HTMLElement): Promise<void> {
  const canvas = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: "#ffffff", logging: false });
  const pdfW = 210; // A4 mm
  const pdfH = (canvas.height * pdfW) / canvas.width;
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: [pdfW, Math.max(pdfH, 297)] });
  pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, pdfW, pdfH);

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const fecha = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const hora = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  pdf.save(`IRM Circular Intelligence-${fecha}-${hora}.pdf`);
}
