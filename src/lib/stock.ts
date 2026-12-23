export type StockLine = { id: string; qty: number; kind?: string; componentes?: { id: string; qty: number }[] };

/** Expand order lines into the item quantities stock has to cover. */
export function stockDemand(lines: StockLine[]): Map<string, number> {
  const demand = new Map<string, number>();
  for (const line of lines) {
    const qty = Math.max(1, Math.floor(line.qty) || 1);
    if (line.kind === "combo" && Array.isArray(line.componentes)) {
      for (const comp of line.componentes) {
        const add = qty * Math.max(1, Math.floor(comp.qty) || 1);
        demand.set(comp.id, (demand.get(comp.id) ?? 0) + add);
      }
      continue;
    }
    demand.set(line.id, (demand.get(line.id) ?? 0) + qty);
  }
  return demand;
}

export function stockAllows(stock: number | null | undefined, qty: number): boolean {
  if (stock == null) return true;
  return stock >= qty;
}

export function disponibleFromStock(stock: number | null | undefined, manual: boolean): boolean {
  if (!manual) return false;
  if (stock == null) return true;
  return stock > 0;
}
