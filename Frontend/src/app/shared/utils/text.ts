/** Iniciales (máximo dos) de un nombre, para los avatares de las listas. */
export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]!.toUpperCase()).join('');
}
