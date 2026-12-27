import { describe, expect, it } from "vitest";
import {
  deliveryExternoActivo,
  deliveryLocalActivo,
  etiquetaEntrega,
  puedeTomarPedido,
  costoEnvioDeModo,
  resolveEntregaPublica,
  vistaDisponibleExterna,
  schemaEntregaAusente,
  pedidoNecesitaModoNuevo,
} from "./entrega";

describe("entrega", () => {
  it("deja el delivery del local prendido si el GM no lo apagó", () => {
    expect(deliveryLocalActivo({})).toBe(true);
    expect(deliveryLocalActivo({ "ops.delivery_local": "0" })).toBe(false);
    expect(deliveryExternoActivo({})).toBe(false);
    expect(deliveryExternoActivo({ "ops.delivery_externo": "1" })).toBe(true);
  });

  it("rechaza el delivery del local cuando está apagado y acepta el retiro sin envío", () => {
    const apagado = resolveEntregaPublica({
      tipo: "delivery",
      deliveryLocal: false,
      deliveryExterno: false,
    });
    expect(apagado.ok).toBe(false);

    const retiro = resolveEntregaPublica({
      tipo: "pickup",
      retiroTercero: true,
      deliveryLocal: false,
      deliveryExterno: false,
    });
    expect(retiro).toEqual({ ok: true, tipo: "pickup", retiro_tercero: true, reparto_modo: null });
    expect(costoEnvioDeModo(null, 2.5)).toBe(0);
  });

  it("el delivery del local prendido sigue cobrando la zona", () => {
    expect(costoEnvioDeModo("local", 2.5)).toBe(2.5);
    expect(costoEnvioDeModo("externo", 2.5)).toBe(0);
  });

  it("mantiene el delivery del local cuando el interruptor sigue prendido", () => {
    expect(
      resolveEntregaPublica({
        tipo: "delivery",
        deliveryLocal: true,
        deliveryExterno: false,
      }),
    ).toEqual({ ok: true, tipo: "delivery", retiro_tercero: false, reparto_modo: "local" });
  });

  it("separa lo que puede tomar un repartidor local y uno externo", () => {
    const externo = {
      tipo: "delivery",
      reparto_modo: "externo",
      estado: "listo",
      pagado_at: "2026-12-26T12:00:00.000Z",
      repartidor_id: null,
    };
    const local = { ...externo, reparto_modo: "local" };
    expect(puedeTomarPedido("externo", externo)).toBe(true);
    expect(puedeTomarPedido("local", externo)).toBe(false);
    expect(puedeTomarPedido("local", local)).toBe(true);
    expect(puedeTomarPedido("externo", local)).toBe(false);
    expect(puedeTomarPedido("externo", { ...externo, pagado_at: null })).toBe(false);
  });

  it("no muestra dirección, pin, nombre ni teléfono antes de tomar un externo", () => {
    const vista = vistaDisponibleExterna({
      id: "1",
      codigo: "CARI-TEST",
      referencia: "Casa verja negra",
      items_json: [{ qty: 2 }],
      created_at: "2026-12-26T12:00:00.000Z",
    });
    expect(vista.direccion).toBeNull();
    expect(vista.lat).toBeNull();
    expect(vista.lng).toBeNull();
    expect(vista).not.toHaveProperty("nombre_cliente");
    expect(vista).not.toHaveProperty("telefono");
    expect(vista).not.toHaveProperty("total_estimado");
    expect(etiquetaEntrega({ tipo: "pickup", retiro_tercero: true })).toBe("Retiro por delivery del cliente");
  });

  it("distingue un pedido común de uno que necesita las columnas nuevas", () => {
    expect(schemaEntregaAusente('column pedidos.retiro_tercero does not exist')).toBe(true);
    expect(pedidoNecesitaModoNuevo(false, "local")).toBe(false);
    expect(pedidoNecesitaModoNuevo(true, null)).toBe(true);
    expect(pedidoNecesitaModoNuevo(false, "externo")).toBe(true);
  });
});
