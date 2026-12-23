import { beforeEach, describe, expect, it, vi } from "vitest";

const selectMock = vi.fn();
const fromMock = vi.fn(() => ({ select: selectMock }));

vi.mock("./supabase/client", () => ({
  getSupabaseEnv: () => ({ url: "https://example.supabase.co", anon: "anon", configured: true }),
  createServiceClient: () => ({ from: fromMock }),
  createBrowserClient: () => null,
}));

vi.mock("./observability", () => ({
  logError: vi.fn(),
}));

import { getAllItemsForPricing } from "./catalog";
import { logError } from "./observability";

describe("getAllItemsForPricing", () => {
  beforeEach(() => {
    selectMock.mockReset();
    fromMock.mockClear();
    vi.mocked(logError).mockClear();
  });

  it("uses wildcard select so missing optional columns (like modificadores before migration) do not break pricing", async () => {
    selectMock.mockResolvedValueOnce({
      data: [
        {
          id: "clasica-carne",
          titulo: "Clásica de Carne",
          precio: "5.50",
          disponible: true,
          imagen_url: "/media/burger-duo.jpg",
          media_assets: null,
        },
      ],
      error: null,
    });

    const rows = await getAllItemsForPricing();

    expect(fromMock).toHaveBeenCalledWith("items");
    expect(selectMock).toHaveBeenCalledWith("*, media_assets(public_url)");
    expect(rows).toEqual([
      {
        id: "clasica-carne",
        titulo: "Clásica de Carne",
        precio: 5.5,
        disponible: true,
        imagen_url: "/media/burger-duo.jpg",
        modificadores: [],
        stock: null,
      },
    ]);
  });

  it("parses modificadores when the column is present", async () => {
    selectMock.mockResolvedValueOnce({
      data: [
        {
          id: "clasica-carne",
          titulo: "Clásica de Carne",
          precio: 5.5,
          disponible: true,
          imagen_url: null,
          media_assets: { public_url: "https://cdn.example/clasica.webp" },
          modificadores: [
            {
              id: "extras",
              nombre: "Extras",
              requerido: false,
              max: 3,
              opciones: [{ id: "tocineta", nombre: "Tocineta", precio: 1.5 }],
            },
          ],
        },
      ],
      error: null,
    });

    const rows = await getAllItemsForPricing();

    expect(rows).toHaveLength(1);
    expect(rows[0].imagen_url).toBe("https://cdn.example/clasica.webp");
    expect(rows[0].modificadores).toHaveLength(1);
    expect(rows[0].modificadores?.[0].opciones[0]).toEqual({
      id: "tocineta",
      nombre: "Tocineta",
      precio: 1.5,
      disponible: true,
    });
  });

  it("logs and fails closed when Supabase returns an error", async () => {
    selectMock.mockResolvedValueOnce({
      data: null,
      error: { code: "42703", message: "column items.modificadores does not exist" },
    });

    const rows = await getAllItemsForPricing();

    expect(rows).toEqual([]);
    expect(logError).toHaveBeenCalledWith(
      "catalog.getAllItemsForPricing",
      expect.any(Error),
      { code: "42703" },
    );
  });
});
