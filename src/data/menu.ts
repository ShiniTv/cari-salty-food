import type { ModifierGroup } from "../lib/modificadores";

export type MenuCategoryId =
  | "burgers"
  | "extras"
  | "raciones"
  | "salchipapas"
  | "hotdogs"
  | "especial"
  | "bebidas";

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

export const CATEGORIES: MenuCategory[] = [
  { id: "burgers", nombre: "CariBurgers", orden: 1 },
  { id: "extras", nombre: "Extras", orden: 2, highlight: true },
  { id: "raciones", nombre: "Raciones", orden: 3 },
  { id: "salchipapas", nombre: "Salchipapas", orden: 4 },
  { id: "hotdogs", nombre: "Hot Dogs", orden: 5 },
  { id: "especial", nombre: "Especial crunchy", orden: 6, highlight: true },
  { id: "bebidas", nombre: "Bebidas", orden: 7 },
];

export const MENU_ITEMS: MenuItem[] = [
  // Burgers
  {
    id: "clasica-carne",
    category: "burgers",
    title: "Clásica de Carne",
    description:
      "Pan brioche, 150gr de carne, lechuga, tomate, cebolla, huevo, queso cheddar, salsas de la casa.",
    price: 5.5,
    image: "/media/burger-duo.jpg",
    destacado: true,
    orden: 1,
  },
  {
    id: "clasica-pollo",
    category: "burgers",
    title: "Clásica de Pollo",
    description:
      "Pan brioche, milanesa de pollo, lechuga, tomate, cebolla, huevo, queso cheddar, salsas de la casa.",
    price: 5.5,
    image: "/media/food-1.jpg",
    orden: 2,
  },
  {
    id: "cheese-bacon",
    category: "burgers",
    title: "Cheese & Bacon",
    description:
      "Pan brioche, 150gr de carne, doble queso cheddar, doble tocineta, cebolla caramelizada, salsas de la casa.",
    price: 7,
    image: "/media/burger-bacon.jpg",
    destacado: true,
    orden: 3,
  },
  {
    id: "crispy",
    category: "burgers",
    title: "Crispy",
    description:
      "Pan brioche, milanesa de pollo crispy, doble queso cheddar, doble tocineta, cebolla caramelizada y salsas de la casa.",
    price: 8,
    image: "/media/food-2.jpg",
    orden: 4,
  },
  {
    id: "royal",
    category: "burgers",
    title: "Royal",
    description:
      "Pan brioche, 150gr de carne, milanesa de pollo, doble queso cheddar, tocineta, huevos, lechuga, tomate, cebolla, salsa de la casa.",
    price: 8.5,
    image: "/media/burger-close.jpg",
    orden: 5,
  },
  {
    id: "rustica",
    category: "burgers",
    title: "Rústica",
    description:
      "Pan brioche, 150gr de carne, milanesa de pollo, chuleta ahumada, chorizo ahumado de ajo, triple queso cheddar, huevo, cebolla caramelizada, lechuga, tomate, salsas de la casa.",
    price: 11.3,
    image: "/media/food-3.jpg",
    orden: 6,
  },
  {
    id: "cari",
    category: "burgers",
    title: "Cari",
    description:
      "Pan brioche, 300gr de carne, triple queso cheddar, tocineta, lechuga, tomate, cebolla, salsas de la casa y tequeños.",
    price: 10,
    image: "/media/burger-hands.jpg",
    destacado: true,
    orden: 7,
  },
  {
    id: "bacon-pollo",
    category: "burgers",
    title: "Bacon de Pollo",
    description:
      "Pan brioche, milanesa de pollo, doble queso cheddar, doble tocineta, cebolla caramelizada, salsas de la casa.",
    price: 7,
    image: "/media/food-4.jpg",
    orden: 8,
  },
  {
    id: "jalapeno-cheese",
    category: "burgers",
    title: "Jalapeño Cheese",
    description:
      "Pan brioche, 160gr de carne, doble queso americano, tocineta, jalapeños y salsas de la casa.",
    price: 7,
    image: "/media/food-5.jpg",
    nuevo: true,
    orden: 9,
  },
  {
    id: "vip-americana",
    category: "burgers",
    title: "VIP Americana",
    description:
      "Pan brioche, 160gr de carne, tocineta caramelizada, queso americano, pepinillos y salsa especial de la casa.",
    price: 7,
    image: "/media/burger-bacon.jpg",
    nuevo: true,
    orden: 10,
  },
  {
    id: "doble-carne",
    category: "burgers",
    title: "Doble Carne",
    description: "Doble porción de carne en pan brioche con salsas de la casa.",
    price: 9,
    image: "/media/burger-duo.jpg",
    orden: 11,
  },
  {
    id: "royal-crispy",
    category: "burgers",
    title: "Royal Crispy",
    description:
      "Pan brioche, 160gr de carne, milanesa de pollo crispy, tocineta, cebolla caramelizada, doble queso americano, pepinillos y salsa especial de la casa.",
    price: 10,
    image: "/media/food-2.jpg",
    nuevo: true,
    destacado: true,
    orden: 12,
  },

  // Extras
  {
    id: "extra-tocineta",
    category: "extras",
    title: "Tocineta",
    description: "Porción extra de tocineta.",
    price: 1.5,
    orden: 1,
  },
  {
    id: "extra-chorizo",
    category: "extras",
    title: "Chorizo",
    description: "Chorizo ahumado extra.",
    price: 2,
    orden: 2,
  },
  {
    id: "extra-huevo",
    category: "extras",
    title: "Huevo",
    description: "Huevo frito extra.",
    price: 1,
    orden: 3,
  },
  {
    id: "extra-queso",
    category: "extras",
    title: "Queso cheddar",
    description: "Porción extra de queso.",
    price: 1.2,
    orden: 4,
  },
  {
    id: "extra-carne",
    category: "extras",
    title: "Carne extra",
    description: "150gr adicionales de carne.",
    price: 3.7,
    orden: 5,
  },
  {
    id: "extra-pollo",
    category: "extras",
    title: "Milanesa de pollo",
    description: "Milanesa extra.",
    price: 3,
    orden: 6,
  },

  // Raciones
  {
    id: "francesas",
    category: "raciones",
    title: "Francesas",
    description: "Papas fritas con cheddar y tocineta.",
    price: 4,
    image: "/media/food-5.jpg",
    orden: 1,
  },
  {
    id: "clasicas-papas",
    category: "raciones",
    title: "Clásicas",
    description: "Papas fritas con salsa de tomate.",
    price: 2.2,
    image: "/media/food-6.webp",
    orden: 2,
  },
  {
    id: "tequenos",
    category: "raciones",
    title: "Tequeños",
    description: "10 tequeños medianos.",
    price: 5,
    image: "/media/food-3.jpg",
    orden: 3,
  },

  // Salchipapas
  {
    id: "salchi-clasica",
    category: "salchipapas",
    title: "Clásica",
    description: "Papas fritas, salchichas, salsas de la casa.",
    price: 6.5,
    image: "/media/food-1.jpg",
    orden: 1,
  },
  {
    id: "salchi-ranch",
    category: "salchipapas",
    title: "Ranch",
    description: "Papas, salchichas, tocineta, queso y salsa ranch.",
    price: 8,
    image: "/media/food-4.jpg",
    orden: 2,
  },
  {
    id: "salchi-tentacion",
    category: "salchipapas",
    title: "Tentación",
    description: "Papas, mix de carnes, mozzarella y salsas.",
    price: 6,
    image: "/media/food-2.jpg",
    orden: 3,
  },
  {
    id: "salchi-mega",
    category: "salchipapas",
    title: "Mega",
    description: "Para compartir: papas, carnes, mozzarella, tocineta y salsas.",
    price: 15,
    image: "/media/burger-duo.jpg",
    destacado: true,
    orden: 4,
  },

  // Hot dogs
  {
    id: "hd-clasico",
    category: "hotdogs",
    title: "Clásico",
    description: "Pan, salchicha, salsas de la casa.",
    price: 3.2,
    image: "/media/food-6.webp",
    orden: 1,
  },
  {
    id: "hd-trendy",
    category: "hotdogs",
    title: "Trendy",
    description: "Salchicha, queso, tocineta y salsas especiales.",
    price: 4.3,
    image: "/media/food-5.jpg",
    orden: 2,
  },
  {
    id: "hd-crispy",
    category: "hotdogs",
    title: "Crispy",
    description: "Salchicha crispy, queso, vegetales y salsas.",
    price: 8,
    image: "/media/food-1.jpg",
    orden: 3,
  },
  {
    id: "hd-ternerito",
    category: "hotdogs",
    title: "Ternerito",
    description: "Salchicha de ternera, queso y salsas de la casa.",
    price: 6.5,
    image: "/media/food-3.jpg",
    orden: 4,
  },
  {
    id: "hd-granjerito",
    category: "hotdogs",
    title: "Granjerito",
    description: "Salchicha de pollo, queso, vegetales y salsas.",
    price: 6.5,
    image: "/media/food-4.jpg",
    orden: 5,
  },

  // Especial crunchy
  {
    id: "dados-kids",
    category: "especial",
    title: "Dados Kids",
    description: "Dados crunchy tamaño kids con salsas.",
    price: 6,
    image: "/media/food-2.jpg",
    orden: 1,
  },
  {
    id: "full-dados",
    category: "especial",
    title: "Full Dados",
    description: "Porción completa de dados crunchy.",
    price: 7,
    image: "/media/food-1.jpg",
    destacado: true,
    orden: 2,
  },

  // Bebidas
  {
    id: "refresco-350",
    category: "bebidas",
    title: "Refresco 350ml",
    description: "Gaseosa personal.",
    price: 1.5,
    image: "/media/bebida-refresco-350.webp",
    orden: 1,
  },
  {
    id: "refresco-1lt",
    category: "bebidas",
    title: "Refresco 1lt",
    description: "Gaseosa familiar mediana.",
    price: 2.5,
    image: "/media/bebida-refresco-1lt.webp",
    orden: 2,
  },
  {
    id: "refresco-2lt",
    category: "bebidas",
    title: "Refresco 2lt",
    description: "Gaseosa familiar.",
    price: 3.5,
    image: "/media/bebida-refresco-2lt.webp",
    orden: 3,
  },
  {
    id: "malta",
    category: "bebidas",
    title: "Malta",
    description: "Malta fría.",
    price: 1.8,
    image: "/media/bebida-malta.webp",
    orden: 4,
  },
  {
    id: "nestea",
    category: "bebidas",
    title: "Nestea",
    description: "Té frío Nestea.",
    price: 1.8,
    image: "/media/bebida-nestea.webp",
    orden: 5,
  },
  {
    id: "cerveza",
    category: "bebidas",
    title: "Cerveza",
    description: "Botella o lata.",
    price: 2.5,
    image: "/media/bebida-cerveza-lata.webp",
    orden: 6,
  },
  {
    id: "carorena",
    category: "bebidas",
    title: "Caroreña",
    description: "Cerveza Caroreña.",
    price: 2.5,
    image: "/media/bebida-carorena.webp",
    orden: 7,
  },
];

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
