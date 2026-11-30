/** Presentation only: stable across sorting, filtering, and report reopening. */
export function materialToneClass(code: string): string {
  const normalized = code.trim().toUpperCase();
  let hash = 0;
  for (const char of normalized) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `material-tone-${hash % 6}`;
}