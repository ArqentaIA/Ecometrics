import { forwardRef } from "react";
import logoImrGris from "@/assets/logo-imr-gris.png";
import logoAC from "@/assets/logo-ac-recicladores.png";
import CertificationBlock from "@/components/CertificationBlock";
import ExecutiveContent from "@/components/ejecutiva/ExecutiveContent";
import { periodLabel, type ExecutiveDocData } from "@/lib/executiveSummary";

interface Props extends ExecutiveDocData {
  cert: { folio: string; firma: string; hash: string; datasetId: string; fechaEmision: string; totalRegistros: number } | null;
}

/** Reporte ejecutivo del cliente: documento blanco de ancho fijo, listo para PDF. */
const ExecutiveReportDoc = forwardRef<HTMLDivElement, Props>(
  ({ summary, clienteNombre, sections, conclusion, recipient, cert }, ref) => {
    const fecha = cert ? new Date(cert.fechaEmision) : new Date();
    const periodo = periodLabel(summary.year, summary.months);
    return (
      <div ref={ref} className="bg-white text-foreground" style={{ width: 900, fontFamily: "'Inter', 'Segoe UI', sans-serif" }}>
        <div className="flex items-center justify-between gap-4 px-8 py-5" style={{ background: "linear-gradient(135deg, #e8f5e9, #f1f8e9)", borderBottom: "2px solid #4CAF50" }}>
          <div className="flex items-center gap-4 min-w-0">
            <img src={logoImrGris} alt="IRM Circular Intelligence" className="h-14 w-auto" />
            <img src={logoAC} alt="Asociación de Recicladores del Estado de Querétaro A.C." className="h-16 w-auto" />
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-gray-500">Resumen ejecutivo</p>
              <h1 className="text-[20px] font-bold leading-tight text-gray-800 break-words">{clienteNombre}</h1>
              <p className="text-[12px] text-gray-600 mt-0.5">Período: {periodo}</p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <p className="text-[10px] text-gray-500">{cert ? "Fecha de emisión" : "Fecha de vista previa"}</p>
            <p className="text-[12px] font-semibold text-gray-700">{fecha.toLocaleDateString("es-MX", { day: "2-digit", month: "long", year: "numeric" })}</p>
            {cert
              ? <p className="text-[10px] font-mono text-gray-500 mt-0.5">Folio: {cert.folio}</p>
              : <p className="text-[10px] font-bold text-amber-600 mt-0.5">VISTA PREVIA — NO EMITIDO</p>}
          </div>
        </div>

        {recipient && (
          <div className="px-8 pt-5">
            <div className="rounded-lg px-5 py-3" style={{ background: "#F7FAF7", border: "1px solid #E3EDE3", borderLeft: "3px solid #4CAF50" }}>
              <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-gray-500 mb-1">Dirigido a</p>
              {recipient.nombre && <p className="text-[13px] font-bold text-gray-800 leading-tight">{recipient.nombre}</p>}
              {recipient.cargo && <p className="text-[11px] text-gray-600">{recipient.cargo}</p>}
              {recipient.empresa && <p className="text-[11px] text-gray-700 font-semibold mt-0.5">{recipient.empresa}</p>}
            </div>
          </div>
        )}

        <div className="px-8 py-5">
          <ExecutiveContent summary={summary} clienteNombre={clienteNombre} sections={sections} conclusionText={conclusion} print />
        </div>

        <div className="px-8 pb-4">
          <p className="text-[10px] leading-relaxed text-gray-500 text-center">
            Los factores de conversión utilizados se basan en metodologías y referencias técnicas reconocidas internacionalmente, como el GHG Protocol, la EPA Waste Reduction Model (WARM) v16 (diciembre 2023) y literatura especializada del sector de reciclaje, lo que permite estimar de forma consistente y verificable los impactos ambientales asociados a la recuperación de materiales.
          </p>
          <p className="text-[9px] text-gray-400 text-center mt-2 leading-relaxed">
            Este documento ha sido generado automáticamente por el sistema IRM Circular Intelligence y cuenta con mecanismos de integridad y trazabilidad. Cualquier alteración posterior invalida su autenticidad.
          </p>
        </div>

        {cert && (
          <div className="px-8 pb-6">
            <CertificationBlock {...cert} />
          </div>
        )}
      </div>
    );
  }
);
ExecutiveReportDoc.displayName = "ExecutiveReportDoc";

export default ExecutiveReportDoc;
