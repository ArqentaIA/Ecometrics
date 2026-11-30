import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { abbreviateHash } from "@/lib/reportCertification";
import logoImrGris from "@/assets/logo-imr-gris.png";
import logoAC from "@/assets/logo-ac-recicladores.png";

const Verificar = () => {
  const [searchParams] = useSearchParams();
  const folioParam = searchParams.get("folio") ?? "";
  const [folioInput, setFolioInput] = useState(folioParam);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState("");
  // null = no comprobable (reporte anterior sin contenido guardado) · true/false = resultado de recomputar el hash
  const [datosIntegros, setDatosIntegros] = useState<boolean | null>(null);

  const verify = async (folio: string) => {
    if (!folio.trim()) return;
    setLoading(true);
    setError("");
    setResult(null);
    setDatosIntegros(null);
    try {
      const { data, error: err } = await supabase
        .rpc("verify_report_by_folio", { _folio: folio.trim() });
      if (err) throw err;
      const record = Array.isArray(data) ? data[0] : data;
      if (!record) {
        setError("Reporte no encontrado o inválido.");
        return;
      }
      // Nivel 2: el servidor recalcula el SHA-256 del contenido guardado y lo compara con el hash registrado
      const { data: integ } = await (supabase.rpc as any)("verify_report_integrity", { _folio: folio.trim() });
      const i = Array.isArray(integ) ? integ[0] : integ;
      setDatosIntegros(i && i.contenido_disponible ? i.datos_integros === true : null);
      setResult(record);
    } catch (e: any) {
      setError(e.message ?? "Error al verificar");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (folioParam) verify(folioParam);
  }, [folioParam]);

  const params = result?.parametros_json as Record<string, any> | null;

  const TIPOS: Record<string, string> = {
    corporativo: "Corporativo / ESG",
    regulatorio: "Regulatorio / Auditoría",
    comercial: "Comercial / Proveedores",
    interno: "Interno / Operativo",
    dashboard_export: "Exportación CSV",
    reporte_visual: "Reporte visual",
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header className="irm-light bg-card border-b border-border">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-[76px] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img src={logoImrGris} alt="IRM Circular Intelligence" className="h-12 sm:h-16 w-auto object-contain" />
            <span className="hidden sm:block pl-3 border-l border-border text-[13px] font-medium text-muted-foreground">Circular Intelligence</span>
          </div>
          <img src={logoAC} alt="Asociación de Recicladores del Estado de Querétaro A.C." className="h-12 sm:h-16 w-auto object-contain" />
        </div>
      </header>
      <div className="h-1.5 bg-nav" />

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 pb-12">
        <header className="pt-6 pb-4">
          <p className="irm-eyebrow mb-1">Integridad documental</p>
          <h1 className="irm-page-title">Verificación de reporte</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Consulte el registro de un reporte emitido por IRM Circular Intelligence y la integridad de sus datos.
          </p>
        </header>

        <section className="irm-panel p-4">
          <label className="irm-label" htmlFor="ver-folio">Folio del reporte</label>
          <div className="flex flex-wrap gap-2">
            <input
              id="ver-folio"
              type="text"
              value={folioInput}
              onChange={e => setFolioInput(e.target.value)}
              placeholder="ECM-20260325-104532-A7K2"
              className="irm-input font-mono flex-1 min-w-[220px]"
              onKeyDown={e => e.key === "Enter" && verify(folioInput)}
            />
            <button onClick={() => verify(folioInput)} disabled={loading || !folioInput.trim()} className="irm-btn irm-btn-primary">
              {loading ? "Verificando…" : "Verificar"}
            </button>
          </div>
          {!folioInput.trim() && <p className="irm-note mt-1.5">Escriba el folio impreso en el reporte para habilitar la verificación.</p>}
        </section>

        {error && <div className="irm-alert irm-alert-danger mt-4" role="alert">{error}</div>}

        {result && (
          <>
            <section aria-labelledby="ver-comprobaciones" className="irm-panel mt-4">
              <div className="irm-panel-head"><h2 id="ver-comprobaciones" className="irm-panel-title">Comprobaciones</h2></div>
              <ul>
                <li className="flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-3 border-b border-rule">
                  <span className="irm-tag irm-tag-ok shrink-0">Comprobado</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-sm">Folio encontrado</p>
                    <p className="text-[13px] text-muted-foreground">El folio corresponde a un reporte emitido y registrado por el sistema.</p>
                  </div>
                </li>
                <li className="flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-3 border-b border-rule">
                  {datosIntegros === true && <span className="irm-tag irm-tag-ok shrink-0">Comprobado</span>}
                  {datosIntegros === false && <span className="irm-tag irm-tag-danger shrink-0">No coincide</span>}
                  {datosIntegros === null && <span className="irm-tag irm-tag-warn shrink-0">No comprobable</span>}
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-sm">Integridad de los datos registrados</p>
                    <p className="text-[13px] text-muted-foreground">
                      {datosIntegros === true && "El contenido registrado del reporte reproduce exactamente su hash SHA-256."}
                      {datosIntegros === false && "El contenido registrado no reproduce el hash del reporte."}
                      {datosIntegros === null && "Reporte emitido con una versión anterior que no guardaba su contenido. Solo se confirma la existencia del folio."}
                    </p>
                  </div>
                </li>
                <li className="flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-3">
                  <span className="irm-tag irm-tag-neutral shrink-0">No revisado</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-sm">Integridad del archivo PDF</p>
                    <p className="text-[13px] text-muted-foreground">Esta consulta no revisa el archivo que usted tiene. Coteje el folio, la fecha y el hash impresos con los de esta pantalla.</p>
                  </div>
                </li>
              </ul>
            </section>

            <section aria-labelledby="ver-registro" className="irm-panel mt-4">
              <div className="irm-panel-head"><h2 id="ver-registro" className="irm-panel-title">Registro del reporte</h2></div>
              <dl className="grid sm:grid-cols-2 text-sm">
                {[
                  ["Folio", <span className="font-mono">{result.folio}</span>],
                  ["Fecha de emisión", new Date(result.fecha_generacion).toLocaleString("es-MX")],
                  ["Tipo de reporte", TIPOS[result.tipo_reporte] ?? result.tipo_reporte],
                  ["Periodo", `${params?.year ?? "—"} · ${Array.isArray(params?.months) ? `meses ${params.months.join(", ")}` : params?.months && params.months !== "all" ? params.months : "todos los meses"}`],
                  ["Total de registros", result.total_registros],
                  ["ID del conjunto de datos", <span className="font-mono text-xs">{result.dataset_id}</span>],
                  ["Código de control (abreviatura del hash; no es firma criptográfica)", <span className="font-mono text-xs break-all">{result.firma_digital}</span>],
                  ["Hash SHA-256 (abreviado)", <span className="font-mono text-xs break-all">{abbreviateHash(result.hash_sha256)}</span>],
                ].map(([l, val], i) => (
                  <div key={i} className="px-4 py-2.5 border-b border-rule">
                    <dt className="text-xs text-muted-foreground">{l}</dt>
                    <dd className="font-medium tabular-nums">{val}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </>
        )}

        <p className="irm-note mt-6 max-w-2xl">
          Este módulo comprueba que el folio existe y que los datos registrados del reporte no han cambiado. La comprobación es aritmética y de integridad; no certifica la metodología ni las cifras.
          No se exponen datos financieros ni información sensible.
        </p>
      </main>

      <footer className="border-t border-border py-3">
        <p className="text-xs text-muted-foreground text-center">
          © {new Date().getFullYear()} IRM Circular Intelligence. Sistema de integridad y trazabilidad documental.
        </p>
      </footer>
    </div>
  );
};

export default Verificar;
