interface RankingItem {
  code: string;
  name: string;
  value: number;
  /** Participación sobre el total, 0–1 */
  share: number;
}

interface MaterialRankingProps {
  items: RankingItem[];
  unit: string;
  /** Cuántos materiales quedaron fuera de la lista */
  rest: number;
}

/** Materiales ordenados por masa recuperada, con barra proporcional al mayor. */
const MaterialRanking = ({ items, unit, rest }: MaterialRankingProps) => {
  const max = Math.max(0, ...items.map(i => i.value));
  return (
    <div className="px-5 py-4">
      <ol className="space-y-3.5">
        {items.map((i, idx) => (
          <li key={i.code}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-medium min-w-0 break-words"><span className="text-muted-foreground tabular-nums mr-2">{idx + 1}</span>{i.name}</span>
              <span className="tabular-nums whitespace-nowrap">
                <span className="font-semibold">{i.value.toLocaleString("es-MX", { maximumFractionDigits: 0 })}</span>
                <span className="text-muted-foreground"> {unit} · {(i.share * 100).toFixed(1)}%</span>
              </span>
            </div>
            <div className="h-2 mt-1.5 bg-secondary" aria-hidden="true">
              <span className="block h-full bg-primary" style={{ width: `${max > 0 ? Math.max(1, (i.value / max) * 100) : 0}%` }} />
            </div>
          </li>
        ))}
      </ol>
      {rest > 0 && <p className="irm-note mt-4">y {rest} {rest === 1 ? "material más" : "materiales más"} en el detalle.</p>}
    </div>
  );
};

export default MaterialRanking;
