import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { PeriodosContablesCard } from "./PeriodosContablesCard";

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

describe("PeriodosContablesCard", () => {
  it("lists closed and open accounting periods", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ok: true,
          periodos: [
            {
              periodo: "2026-12",
              estado: "cerrado",
              cerrado_at: "2027-01-01T12:00:00Z",
              cerrado_por: "u1",
              notas: "Cierre anual",
              updated_at: "2027-01-01T12:00:00Z",
            },
          ],
        }),
      }),
    );

    render(
      <PeriodosContablesCard
        supabase={mockSupabase()}
        success={() => undefined}
        error={() => undefined}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("2026-12")).toBeTruthy();
    });
    expect(screen.getByText("Cierre anual")).toBeTruthy();
    expect(screen.getByText("Cerrado")).toBeTruthy();
  });

  it("notifies error when loading periods fails", async () => {
    const onError = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ ok: false, error: "Error de carga" }),
      }),
    );

    render(
      <PeriodosContablesCard
        supabase={mockSupabase()}
        success={() => undefined}
        error={onError}
      />,
    );

    await waitFor(() => {
      expect(onError).toHaveBeenCalledWith("Error de carga");
    });
  });
});
