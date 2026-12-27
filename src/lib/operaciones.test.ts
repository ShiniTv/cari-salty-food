import { describe, expect, it } from "vitest";
import {
  esColisionCodigo,
  estadoErrorOperacion,
  leerIdempotencia,
  respuestaErrorOperacion,
} from "./operaciones";

function request(key?: string) {
  return new Request("http://localhost/api/pedidos", {
    method: "POST",
    headers: key === undefined ? {} : { "Idempotency-Key": key },
  });
}

describe("idempotencia de operaciones", () => {
  it("permite solicitudes de pestañas anteriores sin clave", () => {
    expect(leerIdempotencia(request(), {})).toEqual({ clave: null, hash: null });
  });

  it("rechaza claves inválidas", () => {
    expect(leerIdempotencia(request("x"), {}).invalida).toBe(true);
    expect(leerIdempotencia(request("clave con espacios"), {}).invalida).toBe(true);
  });

  it("calcula el mismo resumen aunque cambie el orden de los campos", () => {
    const a = leerIdempotencia(request("clave-0001"), { a: 1, b: { c: 2, d: 3 } });
    const b = leerIdempotencia(request("clave-0001"), { b: { d: 3, c: 2 }, a: 1 });
    const c = leerIdempotencia(request("clave-0001"), { a: 2, b: { c: 2, d: 3 } });
    expect(a.hash).toBe(b.hash);
    expect(a.hash).not.toBe(c.hash);
  });
});

describe("errores de operaciones", () => {
  it("solo reintenta colisiones del código de pedido", () => {
    expect(
      esColisionCodigo({
        code: "23505",
        message: 'duplicate key value violates unique constraint "pedidos_codigo_uidx"',
      }),
    ).toBe(true);
    expect(
      esColisionCodigo({
        code: "23505",
        message: 'duplicate key value violates unique constraint "operaciones_idempotentes_pkey"',
      }),
    ).toBe(false);
  });

  it("conserva los estados definidos por la base", async () => {
    const res = respuestaErrorOperacion(
      { message: "El pedido cambió", details: "ops_status=409" },
      "Error",
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ ok: false, error: "El pedido cambió" });
  });

  it("responde 503 si falta la función SQL", () => {
    expect(estadoErrorOperacion({ code: "PGRST202", message: "missing" })).toBe(503);
  });
});
