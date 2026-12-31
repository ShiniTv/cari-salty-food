/** Contención: últimas existencias, reintentos idempotentes, doble cobro y cupones limitados. */
import { randomUUID } from "node:crypto";
import { lit } from "./load-cluster.mjs";
import { addItem, advancePayload, chargePayload, createPayload, nextCode, op, orderRow } from "./load-data.mjs";
import { runBursts } from "./load-metrics.mjs";

const noStock = (e) => e.message.includes("Sin stock");
const conflict = (pattern) => (e) => e.detail === "ops_status=409" && pattern.test(e.message);

function webRow(items, extra = {}) {
  const row = orderRow(items, {
    codigo: nextCode("W"),
    tipo: "pickup",
    canal: "web",
    estado: "nuevo",
    telefono: `58416${String(Math.floor(Math.random() * 9_999_999)).padStart(7, "0")}`,
    ...extra,
  });
  for (const key of ["preparacion_at", "pagado_at", "metodo_pago", "atendido_por"]) delete row[key];
  return row;
}

export async function runContention(db, ctx, connections, rounds, check) {
  const cashier = ctx.cashiers[0].id;
  const results = [];
  const scenario = async (name, prepare, finish, count = rounds) => {
    const integrity = { sobreventa: 0, duplicados: 0 };
    const result = await runBursts(connections, count, prepare, (r, outcomes) => finish(r, outcomes, integrity));
    results.push({ nombre: name, ...result, ...integrity });
  };

  const verifyStock = async (item, initial, winners, integrity) => {
    const [stock, sold, orders] = (
      await db.query(`select (select stock from public.items where id = ${lit(item.id)}),
        coalesce(-sum(delta), 0), count(*) from public.stock_movimientos where item_id = ${lit(item.id)} and motivo = 'reserva'`)
    )[0].map(Number);
    integrity.sobreventa += Math.max(0, sold - initial, -stock);
    check(`stock ${item.id}`, stock === 0 && sold === initial && orders === winners && winners === initial,
      `stock=${stock}, vendidas=${sold}, pedidos=${orders}, confirmados=${winners}`);
  };

  let item;
  let units;
  // 1. Compradores del POS sobre las últimas unidades.
  await scenario("stock: alta directa en POS", async (_, n) => {
    units = Math.max(1, Math.floor(n / 5));
    item = await addItem(db, ctx, `lt-stock-${nextCode("S").toLowerCase()}`, units);
    const queries = Array.from({ length: n }, () => op("crear_pedido_pos", createPayload(orderRow([item])), cashier));
    return (c, rec, i) => rec.measure("crear_pedido_pos", () => c.discard(queries[i]), noStock);
  }, (_, out, integrity) => verifyStock(item, units, out.filter((o) => o.ok).length, integrity));

  // 2. Pedidos web: la reserva ocurre al entrar a cocina.
  const common = await addItem(db, ctx, `lt-comun-${randomUUID().slice(0, 8)}`, 1_000_000);
  await scenario("stock: pedidos web al entrar a cocina", async (_, n) => {
    units = Math.max(1, Math.floor(n / 5));
    item = await addItem(db, ctx, `lt-stock-${nextCode("S").toLowerCase()}`, units);
    const ids = [];
    for (let i = 0; i < n; i++) {
      // Orden invertido de líneas para provocar interbloqueos si faltara un orden fijo.
      const row = webRow(i % 2 ? [item, common] : [common, item], { estado: "esperando_pago" });
      const { id } = await db.json(op("crear_pedido_web", createPayload(row)));
      const paid = (await db.json(op("cobrar", chargePayload(id, row, "esperando_pago", "pago_movil"), cashier))).cobrados[0];
      ids.push(op("actualizar_pedido", advancePayload(id, "pagado", "en_preparacion", paid.pagado_at), cashier));
    }
    return (c, rec, i) => rec.measure("actualizar_pedido", () => c.discard(ids[i]), noStock);
  }, (_, out, integrity) => verifyStock(item, units, out.filter((o) => o.ok).length, integrity), 2);

  // 3. Todos envían la misma clave; cada reintento genera otro código, igual que la API.
  let row;
  let created;
  await scenario("idempotencia: creación repetida", async (_, n) => {
    item = await addItem(db, ctx, `lt-idem-${nextCode("I").toLowerCase()}`, n + 10);
    const key = randomUUID();
    row = orderRow([item]);
    const queries = Array.from({ length: n }, () =>
      op("crear_pedido_pos", createPayload({ ...row, codigo: nextCode("I") }), cashier, key, "misma-solicitud"));
    return (c, rec, i) => rec.measure("crear_pedido_pos", () => c.json(queries[i]));
  }, async (_, out, integrity) => {
    const ids = new Set(out.filter((o) => o.ok).map((o) => o.value.id));
    const moves = await db.query(`select pedido_id from public.stock_movimientos where item_id = ${lit(item.id)} and motivo = 'reserva'`);
    integrity.duplicados += Math.max(0, moves.length - 1, ids.size - 1);
    check(`creación idempotente ${item.id}`, moves.length === 1 && ids.size === 1, `pedidos=${moves.length}, respuestas distintas=${ids.size}`);
    created = moves[0]?.[0] ?? null;
  });

  const verifyPayment = async (id, expected, integrity) => {
    const [count, sum] = (await db.query(`select count(*), coalesce(sum(monto_usd), 0) from public.pagos where pedido_id = ${lit(id)}`))[0].map(Number);
    integrity.duplicados += Math.max(0, count - expected);
    check(`cobro único ${id}`, count === expected && sum === row.total_estimado, `pagos=${count}, suma=${sum}`);
  };

  // 4. Mismo cobro reintentado con la misma clave.
  await scenario("idempotencia: cobro repetido", async (_, n) => {
    row = orderRow([{ ...ctx.items[0], qty: 1 }]);
    created = (await db.json(op("crear_pedido_pos", createPayload(row), cashier))).id;
    const key = randomUUID();
    const queries = Array.from({ length: n }, () =>
      op("cobrar", chargePayload(created, row, "en_preparacion", "efectivo_usd", true), cashier, key, "mismo-cobro"));
    return (c, rec, i) => rec.measure("cobrar", () => c.value(queries[i]));
  }, async (_, out, integrity) => {
    const answers = new Set(out.filter((o) => o.ok).map((o) => o.value));
    check(`respuesta única ${created}`, answers.size === 1, `respuestas distintas=${answers.size}`);
    await verifyPayment(created, 2, integrity);
  });

  // 5. Varias cajas cobran el mismo pedido con claves diferentes.
  await scenario("doble cobro con claves distintas", async (_, n) => {
    row = orderRow([{ ...ctx.items[0], qty: 1 }]);
    created = (await db.json(op("crear_pedido_pos", createPayload(row), cashier))).id;
    const queries = Array.from({ length: n }, (_, i) =>
      op("cobrar", chargePayload(created, row, "en_preparacion", "tarjeta"), ctx.cashiers[i % ctx.cashiers.length].id));
    return (c, rec, i) => rec.measure("cobrar", () => c.discard(queries[i]), conflict(/cobrado/));
  }, async (_, out, integrity) => {
    const ok = out.filter((o) => o.ok).length;
    check(`un solo cobro confirmado ${created}`, ok === 1, `confirmados=${ok}`);
    await verifyPayment(created, 1, integrity);
  });

  // 6. Cupón con usos limitados en el checkout web.
  let coupon;
  await scenario("cupón con usos limitados", async (_, n) => {
    units = Math.max(1, Math.floor(n / 5));
    const code = nextCode("C");
    coupon = await db.value(`insert into public.cupones (codigo, tipo, valor, max_usos, activo) values (${lit(code)}, 'fijo', 1, ${units}, true) returning id`);
    const queries = Array.from({ length: n }, () =>
      op("crear_pedido_web", { ...createPayload(webRow([common], { cupon_codigo: code, cupon_descuento: 1 })), cupon_id: coupon }));
    return (c, rec, i) => rec.measure("crear_pedido_web", () => c.discard(queries[i]), conflict(/cupón/));
  }, async (_, out, integrity) => {
    const ok = out.filter((o) => o.ok).length;
    const [used, orders] = (await db.query(`select usos_actuales, (select count(*) from public.pedidos where cupon_codigo = c.codigo)
      from public.cupones c where id = ${lit(coupon)}`))[0].map(Number);
    integrity.sobreventa += Math.max(0, used - units, orders - units);
    check(`cupón ${coupon}`, ok === units && used === units && orders === units, `confirmados=${ok}, usos=${used}, pedidos=${orders}`);
  });

  return results;
}
