/** Presentation only: cycle distinct tones in visible row order. */
export function materialToneClass(index: number): string {
  return `material-tone-${index % 6}`;
}