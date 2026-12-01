/** Cuenta cuántas operaciones tiene cada material. */
export function frecuenciaPorMaterial(codes: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  codes.forEach(c => { if (c) out[c] = (out[c] ?? 0) + 1; });
  return out;
}

/**
 * Pone primero los materiales que el cliente registra con más frecuencia (hasta `top`),
 * del más al menos usado, y deja el resto en su orden original.
 */
export function ordenarPorFrecuencia<T>(
  items: T[],
  codeOf: (item: T) => string,
  freq: Record<string, number>,
  top = 5,
): { orden: T[]; frecuentes: Set<string> } {
  const conUso = items
    .map((item, i) => ({ item, i, n: freq[codeOf(item)] ?? 0 }))
    .filter(x => x.n > 0)
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .slice(0, top);
  const frecuentes = new Set(conUso.map(x => codeOf(x.item)));
  return {
    orden: [...conUso.map(x => x.item), ...items.filter(it => !frecuentes.has(codeOf(it)))],
    frecuentes,
  };
}
