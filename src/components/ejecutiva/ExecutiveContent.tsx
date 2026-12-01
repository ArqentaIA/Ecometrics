import type { ReactNode } from "react";
import {
  MONTHS_SHORT, buildHeadline, formatCo2, periodLabel, variation,
  type ExecutiveSummary, type SectionKey,
} from "@/lib/executiveSummary";
import { materialToneClass } from "@/lib/materialTone";

interface Props {
  summary: ExecutiveSummary;
  clienteNombre: string;
  sections: SectionKey[];
  /** Texto de conclusión del reporte; sin él se muestran los hallazgos calculados */
  conclusionText?: string;
  /** Documento de ancho fijo (reporte): sin cambios de distribución por tamaño de pantalla */
  print?: boolean;
  /** Acción al final de la evidencia (p. ej. generar el reporte) */
  footerAction?: ReactNode;
}

const n0 = (v: number) => v.toLocaleString("es-MX", { maximumFractionDigits: 0 });
const n1 = (v: number) => v.toLocaleString("es-MX", { maximumFractionDigits: 1 });
const money = (v: number) => `$${v.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const Section = ({ n, title, note, children }: { n: number; title: string; note?: string; children: ReactNode }) => (
  <section className="irm-panel" aria-labelledby={`ej-sec-${n}`} style={{ breakInside: "avoid" }}>
    <div className="irm-panel-head">
      <h2 id={`ej-sec-${n}`} className="irm-panel-title">
        <span className="inline-flex items-center justify-center w-6 h-6 mr-2 rounded-full bg-primary text-primary-foreground text-xs font-bold">{n}</span>
        {title}
      </h2>
      {note && <span className="irm-note">{note}</span>}
    </div>
    <div className="px-4 py-4 sm:px-5">{children}</div>
  </section>
);

const Variation = ({ current, previous, prevLabel }: { current: number; previous: number | null; prevLabel: string }) => {
  const v = variation(current, previous);
  if (v === null) return <p className="text-xs text-muted-foreground mt-2">Sin período anterior comparable</p>;
  const up = v > 0;
  return (
    <p className="text-xs mt-2">
      <span className={`font-semibold ${v === 0 ? "text-muted-foreground" : up ? "text-primary" : "text-destructive"}`}>
        {v === 0 ? "=" : up ? "▲" : "▼"} {(Math.abs(v) * 100).toLocaleString("es-MX", { maximumFractionDigits: 1 })} %
      </span>
      <span className="text-muted-foreground"> vs. {prevLabel}</span>
    </p>
  );
};

const Kpi = ({ label, value, unit, detail, children, tone, print }: { label: string; value: string; unit: string; detail?: string; children?: ReactNode; tone: number; print?: boolean }) => (
  <article className={`material-tint ${materialToneClass(tone)} rounded-lg border border-border px-4 py-4 min-w-0`}>
    <h3 className="irm-measure-label">{label}</h3>
    <p className="irm-measure-value mt-1.5" style={print ? { fontSize: 22 } : undefined}>{value}<span className="irm-unit">{unit}</span></p>
    {detail && <p className="text-xs text-muted-foreground mt-1">{detail}</p>}
    {children}
  </article>
);

/** Los cinco puntos de la vista ejecutiva; la misma pieza se usa en pantalla y en el reporte. */
const ExecutiveContent = ({ summary: s, clienteNombre, sections, conclusionText, print, footerAction }: Props) => {
  const t = s.totals;
  const show = (k: SectionKey) => sections.includes(k);
  const prevLabel = periodLabel(s.year - 1, s.months);
  const co2 = formatCo2(t.co2);
  const maxKg = Math.max(0, ...s.monthly.map(m => m.kg));
  const complementarios = [
    s.has.energia ? { label: "Energía ahorrada (estimada)", value: `${n1(t.energia)} kWh` } : null,
    s.has.agua ? { label: "Agua conservada (estimada)", value: `${n0(t.agua)} litros` } : null,
    s.has.arboles ? { label: "Árboles equivalentes (equivalencia)", value: n1(t.arboles) } : null,
  ].filter(Boolean) as { label: string; value: string }[];

  if (t.operaciones === 0) {
    return (
      <div className="irm-panel">
        <p className="irm-empty" role="status">{buildHeadline(s, clienteNombre)}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {show("resultado") && (
        <Section n={1} title="Resultado principal">
          <p className={`${print ? "text-[17px]" : "text-lg sm:text-xl"} font-semibold leading-snug`}>{buildHeadline(s, clienteNombre)}</p>
          <p className="irm-note mt-3">
            {t.operaciones} {t.operaciones === 1 ? "operación confirmada" : "operaciones confirmadas"} · {s.materiales.length} {s.materiales.length === 1 ? "material" : "materiales"}
            {s.ultimaOperacion ? ` · Última operación registrada: ${new Date(s.ultimaOperacion).toLocaleDateString("es-MX", { day: "2-digit", month: "long", year: "numeric" })}` : ""}
          </p>
        </Section>
      )}

      {show("indicadores") && (
        <Section n={2} title="Resultados prioritarios" note={`Comparado con ${prevLabel}`}>
          <div className={`grid gap-3 ${print ? "grid-cols-4" : "grid-cols-1 sm:grid-cols-2 xl:grid-cols-4"}`}>
            <Kpi print={print} tone={0} label="Material gestionado" value={n0(t.kgBrutos)} unit="kg"
              detail={t.piezas > 0 ? `Además ${n0(t.piezas)} piezas, que no suman kg` : "Peso registrado en báscula"}>
              <Variation current={t.kgBrutos} previous={s.prev?.kgBrutos ?? null} prevLabel={prevLabel} />
            </Kpi>
            <Kpi print={print} tone={1} label="Recuperación calculada" value={n0(t.kgNetos)} unit="kg"
              detail={t.rendimiento !== null ? `${(t.rendimiento * 100).toLocaleString("es-MX", { maximumFractionDigits: 1 })} % del peso recibido` : "Sin rendimiento aplicable"}>
              <Variation current={t.kgNetos} previous={s.prev?.kgNetos ?? null} prevLabel={prevLabel} />
            </Kpi>
            <Kpi print={print} tone={2} label="CO₂e evitado (estimado)" value={s.has.co2 ? co2.value : "—"} unit={s.has.co2 ? co2.unit : ""}
              detail={s.has.co2 ? "Estimación con factores EPA WARM v16" : "Sin factor ambiental aplicable"}>
              {s.has.co2 && <Variation current={t.co2} previous={s.prev?.co2 ?? null} prevLabel={prevLabel} />}
            </Kpi>
            <Kpi print={print} tone={3} label="Valor económico registrado" value={money(t.economicImpact)} unit="MXN"
              detail="Cantidad × precio registrado en cada operación">
              <Variation current={t.economicImpact} previous={s.prev?.economicImpact ?? null} prevLabel={prevLabel} />
            </Kpi>
          </div>
          {complementarios.length > 0 && (
            <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 text-sm">
              {complementarios.map(c => (
                <div key={c.label} className="flex gap-2">
                  <dt className="text-muted-foreground">{c.label}:</dt>
                  <dd className="font-semibold tabular-nums">{c.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </Section>
      )}

      {show("evolucion") && (
        <Section n={3} title="Evolución mensual" note="Peso gestionado por mes (kg)">
          <div role="img" aria-label={`Peso gestionado por mes: ${s.monthly.filter(m => m.operaciones > 0).map(m => `${MONTHS_SHORT[m.month - 1]} ${n0(m.kg)} kg`).join(", ")}`}>
            <div className="flex items-end gap-1 sm:gap-2" style={{ height: 150 }}>
              {s.monthly.map(m => (
                <div key={m.month} className="flex-1 h-full min-w-0 flex flex-col justify-end items-center"
                  title={`${MONTHS_SHORT[m.month - 1]}: ${m.estado === "con_registros" ? `${n0(m.kg)} kg · ${m.operaciones} operaciones` : m.estado === "sin_registros" ? "sin registros" : m.estado === "futuro" ? "mes aún no transcurrido" : "fuera del período"}`}>
                  {m.estado === "con_registros" ? (
                    <>
                      <span className="text-[10px] sm:text-[11px] font-semibold tabular-nums mb-1 whitespace-nowrap">
                        {m.kg > 0 ? new Intl.NumberFormat("es-MX", { notation: "compact", maximumFractionDigits: 1 }).format(m.kg) : `${n0(m.piezas)} pza`}
                      </span>
                      <span className="block w-full bg-primary rounded-t-sm" style={{ height: `${maxKg > 0 ? (m.kg / maxKg) * 100 : 0}%`, minHeight: 4 }} />
                    </>
                  ) : m.estado === "sin_registros" ? (
                    <span className="block w-full rounded-t-sm border border-dashed border-muted-foreground/60" style={{ height: 22 }} />
                  ) : (
                    <span className="block w-full bg-border" style={{ height: 1 }} />
                  )}
                </div>
              ))}
            </div>
            <div className="flex gap-1 sm:gap-2 mt-2">
              {s.monthly.map(m => (
                <span key={m.month} className={`flex-1 text-center text-[10px] sm:text-[11px] ${m.estado === "con_registros" ? "font-semibold" : "text-muted-foreground"}`}>
                  {MONTHS_SHORT[m.month - 1]}
                </span>
              ))}
            </div>
          </div>
          <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-1.5 text-xs text-muted-foreground">
            <li className="flex items-center gap-2"><span className="inline-block w-4 h-3 bg-primary rounded-sm" /> Con operaciones</li>
            <li className="flex items-center gap-2"><span className="inline-block w-4 h-3 border border-dashed border-muted-foreground/60 rounded-sm" /> Sin registros (no significa cero actividad)</li>
            <li className="flex items-center gap-2"><span className="inline-block w-4 border-t border-border" /> Fuera del período o mes no transcurrido</li>
          </ul>
          <p className="text-sm mt-3">
            {s.prev
              ? <>En {prevLabel} se gestionaron <strong>{n0(s.prev.kgBrutos)} kg</strong> en {s.prev.operaciones} {s.prev.operaciones === 1 ? "operación" : "operaciones"}; en este período, <strong>{n0(t.kgBrutos)} kg</strong> en {t.operaciones}.</>
              : <>No hay operaciones confirmadas en {prevLabel}, por lo que la comparación con el período anterior no es posible.</>}
          </p>
        </Section>
      )}

      {show("conclusion") && (
        <Section n={4} title="Conclusión">
          {conclusionText !== undefined ? (
            <p className="text-sm leading-relaxed whitespace-pre-line">{conclusionText.trim() || "Sin conclusión capturada."}</p>
          ) : (
            <div className={`grid gap-5 ${print ? "grid-cols-2" : "grid-cols-1 md:grid-cols-2"}`}>
              <div>
                <h3 className="irm-eyebrow mb-2">Lo que muestran los datos</h3>
                <ul className="space-y-2 text-sm list-disc pl-5">
                  {s.hallazgos.map(h => <li key={h}>{h}</li>)}
                </ul>
              </div>
              <div>
                <h3 className="irm-eyebrow mb-2">Puntos de atención</h3>
                {s.pendientes.length > 0 ? (
                  <ul className="space-y-2 text-sm list-disc pl-5">
                    {s.pendientes.map(p => <li key={p}>{p}</li>)}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">Sin pendientes detectados en los datos del período.</p>
                )}
              </div>
            </div>
          )}
        </Section>
      )}

      {show("evidencia") && (
        <Section n={5} title="Evidencia y metodología" note={`${t.operaciones} operaciones incluidas`}>
          <div className="irm-table-wrap">
            <table className={`irm-table ${print ? "" : "irm-table-stack"}`}>
              <thead>
                <tr>
                  <th>Material</th>
                  <th className="num">Operaciones</th>
                  <th className="num">Cantidad</th>
                  <th className="num">Recuperación (kg)</th>
                  <th className="num">CO₂e (kg)</th>
                  <th className="num">Valor (MXN)</th>
                </tr>
              </thead>
              <tbody>
                {s.materiales.map((m, i) => (
                  <tr key={m.code} className={`material-tint ${materialToneClass(i)}`}>
                    <td data-label="Material" className="font-medium">{m.name}</td>
                    <td data-label="Operaciones" className="num">{m.operaciones}</td>
                    <td data-label="Cantidad" className="num">{n1(m.cantidad)} {m.unidad === "pza" ? "pza" : "kg"}</td>
                    <td data-label="Recuperación (kg)" className="num">{m.unidad === "pza" ? "—" : n1(m.kgNetos)}</td>
                    <td data-label="CO₂e (kg)" className="num">{m.co2 > 0 ? n1(m.co2) : "—"}</td>
                    <td data-label="Valor (MXN)" className="num">{money(m.valor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={`grid gap-5 mt-5 ${print ? "grid-cols-2" : "grid-cols-1 md:grid-cols-2"}`}>
            <div>
              <h3 className="irm-eyebrow mb-2">Datos registrados</h3>
              <ul className="space-y-1.5 text-sm list-disc pl-5">
                <li>Peso o piezas de cada operación confirmada.</li>
                <li>Precio aplicado a cada operación; valor = cantidad × precio.</li>
                <li>Las piezas se presentan aparte y no suman kg.</li>
              </ul>
            </div>
            <div>
              <h3 className="irm-eyebrow mb-2">Estimaciones</h3>
              <ul className="space-y-1.5 text-sm list-disc pl-5">
                <li>Recuperación = peso recibido × rendimiento aplicado a la operación.</li>
                <li>Indicadores ambientales = kg recuperados × factor aplicado (EPA WARM v16 / GHG Protocol).</li>
                <li>Las equivalencias ambientales no son mediciones directas ni acreditan el destino final del material.</li>
              </ul>
            </div>
          </div>
          {footerAction && <div className="mt-5 flex flex-wrap items-center gap-3">{footerAction}</div>}
        </Section>
      )}
    </div>
  );
};

export default ExecutiveContent;
