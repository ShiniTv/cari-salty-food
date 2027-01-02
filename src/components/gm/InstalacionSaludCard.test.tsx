import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { InstalacionSaludCard } from "./InstalacionSaludCard";

function mockSupabase(): SupabaseClient<Database> {
  return {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { access_token: "test-token" } },
      }),
    },
  } as unknown as SupabaseClient<Database>;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("InstalacionSaludCard", () => {
  it("renders 'Entorno listo' when all required checks pass", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ok: true,
          allRequiredOk: true,
          checks: [
            { key: "supabase", label: "Supabase URL", ok: true, detail: "Configurada" },
            { key: "bcv", label: "Tasa BCV", ok: true, detail: "Activa" },
          ],
        }),
      }),
    );

    render(<InstalacionSaludCard supabase={mockSupabase()} />);

    await waitFor(() => {
      expect(screen.getByText("Entorno listo")).toBeTruthy();
    });
    expect(screen.getByText("Supabase URL")).toBeTruthy();
    expect(screen.getByText("Tasa BCV")).toBeTruthy();
  });

  it("renders 'Faltan configuraciones' and re-fetches on refresh click", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        allRequiredOk: false,
        checks: [
          { key: "kv", label: "Rate limit KV", ok: false, detail: "Falta KV_REST_API_URL" },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<InstalacionSaludCard supabase={mockSupabase()} />);

    await waitFor(() => {
      expect(screen.getByText("Faltan configuraciones")).toBeTruthy();
    });
    expect(screen.getByText("Rate limit KV")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Verificar entorno" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  it("shows error message when health endpoint fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ ok: false, error: "Sin permiso" }),
      }),
    );

    render(<InstalacionSaludCard supabase={mockSupabase()} />);

    await waitFor(() => {
      expect(screen.getByText("Sin permiso")).toBeTruthy();
    });
  });
});
