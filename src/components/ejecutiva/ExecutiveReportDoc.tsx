import { forwardRef } from "react";
import { QrCode, ShieldCheck } from "lucide-react";
import logoImrGris from "@/assets/logo-imr-gris.png";
import logoAC from "@/assets/logo-ac-recicladores.png";
import CertificationBlock from "@/components/CertificationBlock";
import ExecutiveContent from "@/components/ejecutiva/ExecutiveContent";
import { abbreviateHash } from "@/lib/reportCertification";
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
        {/* Encabezado institucional */}
        <div className="flex items-center justify-between gap-4 px-8 py-5" style={{ background: "linear-gradient(135deg, #e8f5e9, #f1f8e9)" }}>
          <div className="flex items-center gap-4 min-w-0">
            <img src={logoImrGris} alt="IRM Circular Intelligence" className="h-16 w-auto" />
            <img src={logoAC} alt="Asociación de Recicladores del Estado de Querétaro A.C." className="h-16 w-auto" />
          </div>
          <div className="text-right shrink-0">
            <p className="text-[15px] font-bold tracking-tight uppercase text-gray-800">IRM Circular Intelligence</p>
            <p className="text-[10px] text-gray-500 mt-1">{cert ? "Fecha de emisión" : "Fecha de vista previa"}</p>
            <p className="text-[12px] font-semibold text-gray-700">{fecha.toLocaleDateString("es-MX", { day: "2-digit", month: "long", year: "numeric" })}</p>
          </div>
        </div>

        {/* Franja de verificación */}
        <div className="flex items-center justify-between gap-4 px-8 py-2.5 bg-nav text-nav-foreground">
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em]">
            <ShieldCheck size={15} aria-hidden="true" />
            {cert ? "Documento verificable" : "Vista previa — no emitido"}
          </p>
          <p className="text-[11px] font-mono">
            {cert ? <>Folio {cert.folio} · SHA-256 {abbreviateHash(cert.hash, 12)}…</> : "El folio, la huella y el código QR se asignan al emitir"}
          </p>
        </div>

        {/* Título del documento */}
        <div className="px-8 pt-7 pb-1 flex items-end justify-between gap-6">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-primary">Resumen ejecutivo de impacto</p>
            <h1 className="text-[30px] font-bold leading-tight tracking-tight text-gray-900 break-words mt-1">{clienteNombre}</h1>
            <p className="text-[13px] text-gray-600 mt-1">Período: <strong className="text-gray-800">{periodo}</strong> · Solo operaciones confirmadas</p>
          </div>
          {recipient && (
            <div className="shrink-0 max-w-[300px] rounded-lg px-4 py-3 text-right" style={{ background: "#F7FAF7", border: "1px solid #E3EDE3" }}>
              <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-gray-500 mb-1">Dirigido a</p>
              {recipient.nombre && <p className="text-[13px] font-bold text-gray-800 leading-tight">{recipient.nombre}</p>}
              {recipient.cargo && <p className="text-[11px] text-gray-600">{recipient.cargo}</p>}
              {recipient.empresa && <p className="text-[11px] text-gray-700 font-semibold mt-0.5">{recipient.empresa}</p>}
            </div>
          )}
        </div>
        <div className="mx-8 mt-4 h-[3px] rounded-full" style={{ background: "linear-gradient(90deg, hsl(var(--nav)), hsl(var(--primary)), transparent)" }} />

        <div className="px-8 py-6">
          <ExecutiveContent summary={summary} clienteNombre={clienteNombre} sections={sections} conclusionText={conclusion} print />
        </div>

        {/* Verificación */}
        <div className="px-8 pb-6">
          {cert ? (
            <CertificationBlock {...cert} />
          ) : (
            <div className="ej-seal ej-seal-pending p-5">
              <div className="flex items-center justify-between gap-6">
                <div className="flex-1">
                  <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-foreground/80">
                    <ShieldCheck size={15} aria-hidden="true" /> Registro de integridad del documento
                  </h4>
                  <p className="text-[12px] text-gray-600 mt-2 leading-relaxed">
                    Al emitir, este reporte recibe un folio único, una huella SHA-256 de todo su contenido y un código QR
                    para que el destinatario compruebe su autenticidad en línea.
                  </p>
                  <div className="grid grid-cols-3 gap-3 mt-3 text-[11px]">
                    {["Folio", "Huella SHA-256", "Código de control"].map(k => (
                      <div key={k} className="rounded-md border border-dashed border-border px-2.5 py-1.5">
                        <span className="text-muted-foreground">{k}</span>
                        <p className="font-semibold text-foreground/70">Se asigna al emitir</p>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col items-center gap-1.5 shrink-0">
                  <div className="flex items-center justify-center rounded-md border border-dashed border-border bg-white text-muted-foreground" style={{ width: 108, height: 108 }}>
                    <QrCode size={56} strokeWidth={1.25} aria-hidden="true" />
                  </div>
                  <span className="text-[9px] uppercase tracking-wider text-muted-foreground font-medium">QR de verificación</span>
                </div>
              </div>
              <div className="mt-4 border-t border-border/60 pt-3 space-y-2">
                <p className="text-[11px] leading-relaxed text-gray-500">
                  Los factores de conversión utilizados se basan en metodologías y referencias técnicas reconocidas internacionalmente, como el GHG Protocol, la EPA Waste Reduction Model (WARM) v16 (diciembre 2023) y literatura especializada del sector de reciclaje, lo que permite estimar de forma consistente y verificable los impactos ambientales asociados a la recuperación de materiales.
                </p>
                <p className="text-[11px] leading-relaxed text-gray-500">
                  Este documento ha sido generado automáticamente por el sistema IRM Circular Intelligence y cuenta con mecanismos de integridad y trazabilidad. Cualquier alteración posterior invalida su autenticidad.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Pie institucional */}
        <div className="flex items-center justify-between gap-4 px-8 py-3 bg-nav text-nav-foreground text-[10px]">
          <span className="font-semibold uppercase tracking-[0.12em]">IRM Circular Intelligence · Asociación de Recicladores del Estado de Querétaro A.C.</span>
          <span>Verificación pública: www.irm-ici.site/verificar</span>
        </div>
      </div>
    );
  }
);
ExecutiveReportDoc.displayName = "ExecutiveReportDoc";

export default ExecutiveReportDoc;
