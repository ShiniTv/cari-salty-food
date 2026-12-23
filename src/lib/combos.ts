export const COMBO_PREFIX = "combo:";

export function comboCatalogId(id: string): string {
  return id.startsWith(COMBO_PREFIX) ? id : `${COMBO_PREFIX}${id}`;
}

export function comboUuid(catalogId: string): string | null {
  if (!catalogId.startsWith(COMBO_PREFIX)) return null;
  const id = catalogId.slice(COMBO_PREFIX.length);
  return id.length > 0 ? id : null;
}

/** Unidades de combo que alcanzan con el stock de cada componente. null = sin control. */
export function comboStock(
  componentes: { stock: number | null; cantidad?: number; qty?: number }[],
): number | null {
  let max: number | null = null;
  for (const comp of componentes) {
    const cantidad = comp.cantidad ?? comp.qty ?? 0;
    if (comp.stock == null || cantidad <= 0) continue;
    const can = Math.floor(comp.stock / cantidad);
    max = max == null ? can : Math.min(max, can);
  }
  return max;
}

export function comboDisponible(
  comboDisponibleFlag: boolean,
  componentes: { disponible: boolean; stock: number | null; cantidad: number }[],
): boolean {
  if (!comboDisponibleFlag || componentes.length === 0) return false;
  return componentes.every((c) => c.disponible && (c.stock == null || c.stock >= c.cantidad));
}
