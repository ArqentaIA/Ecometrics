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
  const [integridadFallo, setIntegridadFallo] = useState(false);

  const verify = async (folio: string) => {
    if (!folio.trim()) return;
    setLoading(true);
    setError("");
    setResult(null);
    setDatosIntegros(null);
    setIntegridadFallo(false);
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
      const { data: integ, error: integErr } = await (supabase.rpc as any)("verify_report_integrity", { _folio: folio.trim() });
      const i = Array.isArray(integ) ? integ[0] : integ;
      setDatosIntegros(i && i.contenido_disponible ? i.datos_integros === true : null);
      // Sin respuesta del servidor no se puede afirmar que el reporte sea de una versión anterior
      setIntegridadFallo(!!integErr || !i);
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

  return (
    <div className="min-h-screen flex flex-col" style={{ background: "linear-gradient(180deg, #f0f7f0 0%, #e8f5e9 50%, #f5f5f5 100%)" }}>
      {/* Header */}
      <header className="w-full border-b" style={{ borderColor: "#c8e6c9", background: "rgba(255,255,255,0.85)", backdropFilter: "blur(8px)" }}>
        <div className="max-w-2xl mx-auto px-6 py-4 flex items-center gap-4">
          <img src={logoImrGris} alt="IRM Circular Intelligence" className="h-10 w-auto" />
          <img src={logoAC} alt="Asociación de Recicladores del Estado de Querétaro A.C." className="h-12 w-auto" />
          <div>
            <h1 className="text-sm font-bold tracking-tight text-gray-800 uppercase">IRM Circular Intelligence</h1>
            <p className="text-[10px] text-gray-500">Sistema de Integridad Documental</p>
          </div>
        </div>
      </header>

      {/* Main */}
      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-lg">
          <div className="text-center mb-6">
            <h2 className="text-xl font-bold text-gray-800 mb-1">Verificación de Reporte</h2>
            <p className="text-xs text-gray-500">Consulte el registro de un reporte emitido por IRM Circular Intelligence y la integridad de sus datos</p>
          </div>

          <div className="rounded-xl bg-white p-6 shadow-lg border border-gray-200">
            <label className="text-[10px] font-semibold text-gray-600 uppercase tracking-wider mb-2 block">
              Folio del reporte
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={folioInput}
                onChange={e => setFolioInput(e.target.value)}
                placeholder="ECM-20260325-104532-A7K2"
                className="flex-1 px-3 py-2.5 rounded-lg border border-gray-300 bg-gray-50 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-green-500/40 focus:border-green-500"
                onKeyDown={e => e.key === "Enter" && verify(folioInput)}
              />
              <button
                onClick={() => verify(folioInput)}
                disabled={loading}
                className="px-5 py-2.5 rounded-lg text-sm font-semibold text-white transition-colors disabled:opacity-50"
                style={{ background: "#2E7D32" }}
              >
                {loading ? "…" : "Verificar"}
              </button>
            </div>

            {error && (
              <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2">
                <span>❌</span> {error}
              </div>
            )}

            {result && (
              <div className="mt-5 space-y-3">
                <div className="space-y-2">
                  <div className="flex items-center gap-3 p-3 rounded-lg" style={{ background: "#e8f5e9", border: "1px solid #a5d6a7" }}>
                    <span className="text-xl">✔</span>
                    <div>
                      <p className="font-bold text-sm" style={{ color: "#2E7D32" }}>Folio encontrado</p>
                      <p className="text-[11px] text-gray-600">El folio corresponde a un reporte emitido y registrado por el sistema.</p>
                    </div>
                  </div>
                  {datosIntegros === true && (
                    <div className="flex items-center gap-3 p-3 rounded-lg" style={{ background: "#e8f5e9", border: "1px solid #a5d6a7" }}>
                      <span className="text-xl">✔</span>
                      <div>
                        <p className="font-bold text-sm" style={{ color: "#2E7D32" }}>Integridad de datos comprobada</p>
                        <p className="text-[11px] text-gray-600">El contenido registrado del reporte reproduce exactamente su hash SHA-256.</p>
                      </div>
                    </div>
                  )}
                  {datosIntegros === false && (
                    <div className="flex items-center gap-3 p-3 rounded-lg bg-red-50 border border-red-200">
                      <span className="text-xl">❌</span>
                      <div>
                        <p className="font-bold text-sm text-red-700">Integridad de datos NO comprobada</p>
                        <p className="text-[11px] text-red-700">El contenido registrado no reproduce el hash del reporte.</p>
                      </div>
                    </div>
                  )}
                  {datosIntegros === null && (
                    <div className="flex items-center gap-3 p-3 rounded-lg bg-amber-50 border border-amber-200">
                      <span className="text-xl">ℹ</span>
                      <div>
                        <p className="font-bold text-sm text-amber-800">Integridad de datos no comprobable</p>
                        <p className="text-[11px] text-amber-800">{integridadFallo
                          ? "No se pudo consultar la integridad en este momento. Intente de nuevo; por ahora solo se confirma la existencia del folio."
                          : "Reporte emitido con una versión anterior que no guardaba su contenido. Solo se confirma la existencia del folio."}</p>
                      </div>
                    </div>
                  )}
                  <div className="flex items-center gap-3 p-3 rounded-lg bg-gray-50 border border-gray-200">
                    <span className="text-xl">📄</span>
                    <div>
                      <p className="font-bold text-sm text-gray-700">Integridad del archivo PDF: no comprobada</p>
                      <p className="text-[11px] text-gray-600">Esta consulta no revisa el archivo que usted tiene. Coteje el folio, la fecha y el hash impresos con los de esta pantalla.</p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-[12px] mt-4 p-4 rounded-lg bg-gray-50 border border-gray-200">
                  <div>
                    <span className="text-gray-400 text-[10px] uppercase tracking-wider">Folio</span>
                    <p className="font-mono font-semibold text-gray-800">{result.folio}</p>
                  </div>
                  <div>
                    <span className="text-gray-400 text-[10px] uppercase tracking-wider">Fecha de generación</span>
                    <p className="font-medium text-gray-800">{new Date(result.fecha_generacion).toLocaleString("es-MX")}</p>
                  </div>
                  <div>
                    <span className="text-gray-400 text-[10px] uppercase tracking-wider">Tipo de reporte</span>
                    <p className="font-medium text-gray-800">{result.tipo_reporte}</p>
                  </div>
                  <div>
                    <span className="text-gray-400 text-[10px] uppercase tracking-wider">Período</span>
                    <p className="font-medium text-gray-800">{params?.year ?? "—"} {Array.isArray(params?.months) ? params.months.join(", ") : params?.months ?? "Todos"}</p>
                  </div>
                  <div>
                    <span className="text-gray-400 text-[10px] uppercase tracking-wider">Total de registros</span>
                    <p className="font-semibold text-gray-800">{result.total_registros}</p>
                  </div>
                  <div>
                    <span className="text-gray-400 text-[10px] uppercase tracking-wider">ID Dataset</span>
                    <p className="font-mono text-[11px] text-gray-800">{result.dataset_id}</p>
                  </div>
                  <div className="col-span-2">
                    <span className="text-gray-400 text-[10px] uppercase tracking-wider">Código de control (abreviatura del hash; no es firma criptográfica)</span>
                    <p className="font-mono text-[11px] text-gray-800">{result.firma_digital}</p>
                  </div>
                  <div className="col-span-2">
                    <span className="text-gray-400 text-[10px] uppercase tracking-wider">Hash SHA-256 (abreviado)</span>
                    <p className="font-mono text-[11px] text-gray-800">{abbreviateHash(result.hash_sha256)}</p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <p className="text-[10px] text-gray-400 text-center mt-6 max-w-sm mx-auto leading-relaxed">
            Este módulo comprueba que el folio existe y que los datos registrados del reporte no han cambiado. La comprobación es aritmética y de integridad; no certifica la metodología ni las cifras.
            No se exponen datos financieros ni información sensible.
          </p>
        </div>
      </main>

      {/* Footer */}
      <footer className="w-full border-t border-gray-200 py-3">
        <p className="text-[9px] text-gray-400 text-center">
          © {new Date().getFullYear()} IRM Circular Intelligence. Sistema de integridad y trazabilidad documental.
        </p>
      </footer>
    </div>
  );
};

export default Verificar;
