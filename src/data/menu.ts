import type { ModifierGroup } from "../lib/modificadores";
import { MENU_ITEMS } from "../legado/cari/menu";
import type { MenuCategoryId } from "../legado/cari/menu";

export type { MenuCategoryId };
export { CATEGORIES, MENU_ITEMS } from "../legado/cari/menu";

export interface MenuItem {
  id: string;
  category: MenuCategoryId;
  title: string;
  description: string;
  price: number;
  image?: string;
  mediaId?: string;
  destacado?: boolean;
  nuevo?: boolean;
  disponible?: boolean;
  stock?: number | null;
  orden: number;
  modificadores?: ModifierGroup[];
}

export interface MenuCategory {
  id: MenuCategoryId;
  nombre: string;
  accent?: string;
  orden: number;
  highlight?: boolean;
}
export function formatPrice(price: number): string {
  return `${price.toFixed(2).replace(".", ",")}$`;
}

export function itemCountLabel(count: number): string {
  return `${count} ${count === 1 ? "ítem" : "ítems"}`;
}

export function getItemById(id: string): MenuItem | undefined {
  return MENU_ITEMS.find((i) => i.id === id);
}

export function getItemsByCategory(category: MenuCategoryId): MenuItem[] {
  return MENU_ITEMS.filter((i) => i.category === category && i.disponible !== false).sort(
    (a, b) => a.orden - b.orden,
  );
}

export function getFeaturedItems(): MenuItem[] {
  return MENU_ITEMS.filter((i) => i.destacado && i.disponible !== false).sort(
    (a, b) => a.orden - b.orden,
  );
}
