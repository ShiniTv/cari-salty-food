import { beforeEach, describe, expect, it } from "vitest";
import {
  clasificarFallo,
  COLA_AUTO_MS,
  cuerpoEnvioDiferido,
  encolarPedido,
  envioDiferidoSchema,
  guardarPedidoCola,
  leerCola,
  notaEnvioDiferido,
  referenciaLocal,
  requiereRevision,
  sincronizarCola,
  stockReservado,
  totalCambio,
  type PedidoEnCola,
} from "./posCola";
import { posPedidoRequestSchema } from "./pos";

const now = Date.UTC(2026, 11, 28, 16, 30);
const item = (n: number, extra: Partial<PedidoEnCola> = {}): PedidoEnCola => {
  const clave = `clave-prueba-00a${n}`;
  return {
    version: 1, clave, referencia: referenciaLocal(clave), creadoAt: now + n,
    payload: { items_json: [{ id: "a", qty: 2 }], tipo: "local", cobrado: false },
    tipo: "local", destino: "", cobrado: false, metodoPago: null, total: 10,
    lines: [{ id: "a", title: "A", price: 5, qty: 2 }], incierto: false, rechazo: null,
    ...extra,
  };
};

describe("cola del POS sin conexión", () => {
  beforeEach(() => localStorage.clear());

  it("separa por usuario y ordena por llegada", () => {
    encolarPedido("u1", item(2));
    encolarPedido("u1", item(1));
    encolarPedido("u2", item(3));
    expect(leerCola("u1").map((i) => i.referencia)).toEqual(["SC-00A1", "SC-00A2"]);
    expect(stockReservado(leerCola("u1")).get("a")).toBe(4);
  });

  it("envía en orden y conserva la clave tras un fallo temporal", async () => {
    encolarPedido("u1", item(1));
    encolarPedido("u1", item(2));
    const vistas: string[] = [];
    const r1 = await sincronizarCola("u1", async (i) => { vistas.push(i.clave); throw new TypeError("red"); }, { now: () => now });
    expect(r1.detenido?.motivo).toBe("reintentar");
    expect(leerCola("u1")[0].incierto).toBe(true);
    const r2 = await sincronizarCola("u1", async (i) => { vistas.push(i.clave); return { ok: true, codigo: "P-1" }; }, { now: () => now });
    expect(r2.enviados).toHaveLength(2);
    expect(vistas).toEqual([item(1).clave, item(1).clave, item(2).clave]);
    expect(leerCola("u1")).toEqual([]);
  });

  it("aparta rechazos y sigue con el resto", async () => {
    encolarPedido("u1", item(1));
    encolarPedido("u1", item(2));
    const r = await sincronizarCola("u1", async (i) => i.clave === item(1).clave
      ? { ok: false, error: "Cambió", status: 409, totalActual: 12 }
      : { ok: true, codigo: "P-2" }, { now: () => now });
    expect(r.rechazados).toBe(1);
    expect(r.enviados).toHaveLength(1);
    expect(leerCola("u1")[0].rechazo).toEqual({ error: "Cambió", totalActual: 12 });
  });

  it("espera cuando falta la sesión o el PIN", async () => {
    guardarPedidoCola("u1", item(1));
    const r = await sincronizarCola("u1", async () => ({ ok: false, error: "PIN", status: 423 }), { now: () => now });
    expect(r.detenido?.motivo).toBe("sesion");
    expect(leerCola("u1")[0].incierto).toBe(false);
    expect(clasificarFallo(429)).toBe("reintentar");
    expect(clasificarFallo(400)).toBe("rechazo");
  });

  it("no envía solo pedidos antiguos", async () => {
    encolarPedido("u1", item(1));
    const tarde = now + COLA_AUTO_MS + 10;
    const r = await sincronizarCola("u1", async () => ({ ok: true, codigo: "X" }), { now: () => tarde });
    expect(r.enviados).toHaveLength(0);
    expect(requiereRevision(item(1, { aprobado: true }), tarde)).toBe(false);
  });

  it("mantiene los metadatos fuera del pedido firmado", () => {
    const body = cuerpoEnvioDiferido(item(1, { totalAceptado: 12 }));
    const envio = envioDiferidoSchema.parse(body.envio_diferido);
    expect(envio.total_esperado).toBe(12);
    expect(posPedidoRequestSchema.parse(body)).toEqual(posPedidoRequestSchema.parse(item(1).payload));
    expect(notaEnvioDiferido("sin sal", envio)).toMatch(/^\[Tomado sin conexión .*12:30.*SC-00A1\] sin sal$/);
    expect(notaEnvioDiferido(" ", null)).toBeNull();
    expect(totalCambio(10, 10.01)).toBe(false);
    expect(totalCambio(10, 10.5)).toBe(true);
  });
});
