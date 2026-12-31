import { afterEach, describe, expect, it } from "vitest";
import {
  aplicarModulosAContenido, filasModulos, moduloDeApi, moduloFaltantePedidoPos, moduloFaltantePedidoWeb,
  MODULO_IDS, modulosActivos, modulosDesdeFilas, tabActiva,
} from "./modulos";
import { fijarModulos } from "./useModulos";
import { routesForRole } from "./roles";
import { nextPosStepConModulos } from "./pos";

afterEach(() => fijarModulos(modulosActivos()));

describe("módulos por negocio", () => {
  it("todo queda activo sin configuración y se guarda sin pérdidas", () => {
    expect(Object.values(modulosDesdeFilas([])).every(Boolean)).toBe(true);
    const m = modulosActivos(["cocina", "cupones"]);
    expect(modulosDesdeFilas(filasModulos(m))).toEqual(m);
  });

  it("oculta pantallas y secciones", () => {
    const m = modulosActivos(["cocina", "contabilidad"]);
    fijarModulos(m);
    expect(routesForRole("gm")).toEqual(["/gm", "/pos", "/salon"]);
    expect(tabActiva(m, "contabilidad")).toBe(false);
    expect(tabActiva(m, "ventas")).toBe(true);
  });

  it("identifica las API propias de cada módulo", () => {
    expect(moduloDeApi("/api/gm/contabilidad/gastos")).toBe("contabilidad");
    expect(moduloDeApi("/api/pos/stock/")).toBe("inventario");
    expect(moduloDeApi("/api/mesas/abc")).toBe("salon");
    expect(moduloDeApi("/api/pos/cobrar")).toBeNull();
    expect(moduloDeApi("/api/gm/reportes/ventas")).toBeNull();
  });

  it("valida pedidos nuevos", () => {
    const m = modulosActivos(["pedidos_web", "cupones", "delivery"]);
    expect(moduloFaltantePedidoWeb(m, { tipo: "pickup" })).toBe("pedidos_web");
    expect(moduloFaltantePedidoWeb(m, { tipo: "local" })).toBeNull();
    expect(moduloFaltantePedidoWeb(m, { tipo: "local", cupon_codigo: "X" })).toBe("cupones");
    expect(moduloFaltantePedidoPos(m, { tipo: "delivery" }, false)).toBe("delivery");
    expect(moduloFaltantePedidoPos(modulosActivos(MODULO_IDS), { tipo: "local" }, false)).toBeNull();
    expect(moduloFaltantePedidoPos(modulosActivos(["salon"]), { tipo: "local" }, true)).toBe("salon");
  });

  it("apaga la entrega sin tocar la configuración guardada", () => {
    const c = { "modulos.delivery": "0", "ops.delivery_local": "1", "ops.delivery_externo": "1" };
    expect(aplicarModulosAContenido(c)["ops.delivery_local"]).toBe("0");
    expect(c["ops.delivery_local"]).toBe("1");
  });

  it("acorta el flujo de caja sin cocina o reparto", () => {
    expect(nextPosStepConModulos("pagado", "pickup", { cocina: false, delivery: true })?.estado).toBe("listo");
    expect(nextPosStepConModulos("listo", "delivery", { cocina: true, delivery: false })?.estado).toBe("entregado");
    expect(nextPosStepConModulos("pagado", "pickup", { cocina: true, delivery: true })?.estado).toBe("en_preparacion");
  });
});
