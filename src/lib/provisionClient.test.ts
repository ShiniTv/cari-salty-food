import { describe, expect, it } from "vitest";
import {
  buildVercelEnvTemplate,
  parseProvisionArgs,
  validateProvisionArgs,
} from "../../scripts/lib/provision-client.mjs";

describe("provision-client helper", () => {
  it("parsea y valida argumentos correctos", () => {
    const args = parseProvisionArgs([
      "--nombre", "Burger Central",
      "--dominio", "https://burgercentral.vercel.app/",
      "--owner-email", "Dueno@BurgerCentral.com",
      "--control", "proveedor",
      "--plantilla", "restaurante",
    ]);
    expect(args.dominio).toBe("https://burgercentral.vercel.app");
    expect(args.ownerEmail).toBe("dueno@burgercentral.com");
    expect(args.plantilla).toBe("restaurante");
    expect(args.yes).toBe(false);
    expect(validateProvisionArgs(args)).toEqual([]);
  });

  it("reporta errores en argumentos incompletos o inválidos", () => {
    const bad = parseProvisionArgs([
      "--nombre", "A",
      "--dominio", "http://inseguro.local",
      "--owner-email", "no-es-correo",
    ]);
    const errors = validateProvisionArgs(bad);
    expect(errors.length).toBe(3);
  });

  it("rechaza control y plantilla desconocidos", () => {
    expect(() => parseProvisionArgs(["--control", "nadie"])).toThrow();
    expect(() => parseProvisionArgs(["--plantilla", "cafe"])).toThrow();
  });

  it("genera plantilla de variables de Vercel en modo limpio con SUPABASE_URL", () => {
    const args = parseProvisionArgs([
      "--nombre", "Pizza Sol",
      "--dominio", "https://pizzasol.com",
      "--owner-email", "admin@pizzasol.com",
      "--supabase-url", "https://abc123.supabase.co",
    ]);
    const env = buildVercelEnvTemplate(args, { cronSecret: "secreto_test_123" });
    expect(env).toContain("PUBLIC_CARI_INSTALLATION=clean");
    expect(env).toContain("PUBLIC_SITE_URL=https://pizzasol.com");
    expect(env).toContain("PUBLIC_SUPABASE_URL=https://abc123.supabase.co");
    expect(env).toContain("SUPABASE_URL=https://abc123.supabase.co");
    expect(env).toContain("CRON_SECRET=secreto_test_123");
    expect(env).toContain("UPSTASH_REDIS_REST_URL=");
  });
});
