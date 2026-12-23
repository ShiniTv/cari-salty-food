import { validateAndPriceModifiers, type ModifierGroup, type SelectedModifier } from "./modificadores";

export type RepeatSourceLine = {
  id?: string;
  title?: string;
  qty: number;
  price?: number;
  notes?: string;
  image?: string | null;
  modificadores?: SelectedModifier[];
  modificadoresLabels?: string[];
};

export type RepeatCatalogItem = {
  id: string;
  title: string;
  price: number;
  disponible: boolean;
  image?: string | null;
  modificadores?: ModifierGroup[];
};

export type RepeatCartLine = {
  id: string;
  title: string;
  price: number;
  qty: number;
  notes?: string;
  image?: string;
  modificadores?: SelectedModifier[];
  modificadoresLabels?: string[];
};

export type RepeatIssue = {
  id: string;
  title: string;
  kind: "agotado" | "precio" | "opciones";
  detail: string;
};

export type RepeatReview = {
  lines: RepeatCartLine[];
  issues: RepeatIssue[];
};

function money(n: number): string {
  return `${n.toFixed(2).replace(".", ",")}$`;
}

/** Rebuild a past order against the live catalog before it goes back to the cart. */
export function reviewRepeatOrder(
  previous: RepeatSourceLine[],
  catalog: RepeatCatalogItem[],
): RepeatReview {
  const byId = new Map(catalog.map((item) => [item.id, item]));
  const lines: RepeatCartLine[] = [];
  const issues: RepeatIssue[] = [];

  for (const line of previous) {
    if (!line.id) continue;
    const item = byId.get(line.id);
    const title = item?.title || line.title || line.id;
    if (!item || item.disponible === false) {
      issues.push({
        id: line.id,
        title,
        kind: "agotado",
        detail: `${title} ya no está disponible y no se agrega.`,
      });
      continue;
    }

    const groups = item.modificadores ?? [];
    let extraUsd = 0;
    let labels = line.modificadoresLabels;
    let modificadores = line.modificadores;
    if (groups.length > 0) {
      const priced = validateAndPriceModifiers(groups, line.modificadores ?? []);
      if (!priced.ok) {
        issues.push({
          id: line.id,
          title,
          kind: "opciones",
          detail: `${title}: ${priced.error}. No se agrega hasta elegirlo de nuevo.`,
        });
        continue;
      }
      extraUsd = priced.extraUsd;
      labels = priced.labels;
      modificadores = priced.normalized;
    } else {
      modificadores = undefined;
      labels = undefined;
    }

    const price = Math.round((item.price + extraUsd) * 100) / 100;
    const previousUnit = typeof line.price === "number" ? line.price : price;
    if (Math.abs(previousUnit - price) >= 0.01) {
      issues.push({
        id: line.id,
        title,
        kind: "precio",
        detail: `${title} pasó de ${money(previousUnit)} a ${money(price)}.`,
      });
    }

    lines.push({
      id: item.id,
      title: item.title,
      price,
      qty: Math.max(1, Math.min(50, Number(line.qty) || 1)),
      notes: line.notes,
      image: item.image || line.image || undefined,
      modificadores,
      modificadoresLabels: labels,
    });
  }

  return { lines, issues };
}
