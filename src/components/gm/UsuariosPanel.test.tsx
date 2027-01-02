import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { UsuariosPanel } from "./UsuariosPanel";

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

describe("UsuariosPanel", () => {
  it("shows active and suspended accounts without delete-only lock-in", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ok: true,
          users: [
            {
              user_id: "gm-1",
              email: "admin@test.local",
              role: "gm",
              display_name: "Admin Principal",
              activa: true,
              created_at: "2026-12-01T00:00:00Z",
              last_sign_in_at: null,
            },
            {
              user_id: "caja-1",
              email: "caja@test.local",
              role: "recepcion",
              display_name: "Caja Turno Tarde",
              activa: false,
              created_at: "2026-12-02T00:00:00Z",
              last_sign_in_at: null,
            },
          ],
        }),
      }),
    );

    render(
      <UsuariosPanel
        supabase={mockSupabase()}
        currentUserId="gm-1"
        success={() => undefined}
        error={() => undefined}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Admin Principal/)).toBeTruthy();
    });
    expect(screen.getByText(/Caja Turno Tarde/)).toBeTruthy();
    expect(screen.getByText("Suspendida")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reactivar" })).toBeTruthy();
  });
});
