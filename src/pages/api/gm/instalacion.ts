import type { APIRoute } from "astro";
import { z } from "zod";
import packageInfo from "../../../../package.json";
import {
  installationAdmin,
  installationDbError,
  installationJson as json,
  readInstallationBody,
} from "../../../lib/installationApi";
import { parseOpeningHoursParts } from "../../../lib/hours";
import { logError } from "../../../lib/observability";
import type { Json } from "../../../lib/supabase/database.types";

const text = (max: number) => z.string().trim().max(max);

const configSchema = z
  .object({
    accion: z.literal("guardar"),
    nombre: text(120).min(1, "Indicá el nombre del negocio"),
    whatsapp: text(30).refine(
      (v) =>
        v === "" ||
        (/^[+0-9 ()-]+$/.test(v) && v.replace(/\D/g, "").length >= 7 && v.replace(/\D/g, "").length <= 15),
      "WhatsApp inválido",
    ),
    direccion: text(300),
    ciudad: text(120),
    estado: text(120),
    horario: text(80).refine((v) => v === "" || parseOpeningHoursParts(v) !== null, "Horario inválido"),
    delivery_local: z.boolean(),
    delivery_externo: z.boolean(),
    pickup: z.boolean(),
    zonas: z
      .array(
        z
          .object({
            id: z.string().min(1).max(200).optional(),
            nombre: text(120).min(1, "Indicá el nombre de cada zona"),
            costo_usd: z.number().finite().min(0).max(100_000),
          })
          .strict(),
      )
      .max(100),
  })
  .strict()
  .superRefine((v, ctx) => {
    const ids = v.zonas.flatMap((zone) => (zone.id ? [zone.id] : []));
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: "custom", message: "Hay zonas de delivery repetidas" });
    }
  });

const actionSchema = z.discriminatedUnion("accion", [
  z
    .object({
      accion: z.literal("publicar"),
      confirmaciones: z
        .object({
          pagos: z.literal(true),
          whatsapp: z.literal(true),
          horarios: z.literal(true),
          entrega: z.literal(true),
        })
        .strict(),
      configuracion: z.record(z.string(), z.unknown()),
    })
    .strict(),
  z.object({ accion: z.literal("retirar") }).strict(),
  z.object({ accion: z.literal("registrar_version") }).strict(),
]);

function currentRelease() {
  const commit = process.env.VERCEL_GIT_COMMIT_SHA || "";
  return {
    version: packageInfo.version,
    commit: /^[0-9a-f]{7,40}$/i.test(commit) ? commit.toLowerCase() : null,
  };
}

export const GET: APIRoute = async ({ request }) => {
  try {
    const admin = await installationAdmin(request);
    if (!admin.ok) return admin.response;
    const { db } = admin;

    const inst = await db.from("instalacion").select("*").eq("id", true).maybeSingle();
    if (inst.error) {
      if (inst.error.code === "42P01" || inst.error.code === "PGRST205") {
        return json({ ok: false, error: "Aplicá las migraciones de instalación para usar este panel" }, 503);
      }
      throw new Error(inst.error.message);
    }
    if (!inst.data) return json({ ok: false, error: "Instalación no encontrada" }, 503);

    const [versiones, pedidos, turnos, items, pendientes] = await Promise.all([
      db
        .from("instalacion_versiones")
        .select("id, version_app, commit_git, version_migracion, origen, created_at")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(20),
      db
        .from("pedidos")
        .select("id, codigo, estado, total_estimado, created_at")
        .eq("es_prueba", true)
        .order("created_at", { ascending: false })
        .limit(500),
      db
        .from("caja_turnos")
        .select("id, estado, abierto_at, cerrado_at")
        .eq("es_prueba", true)
        .order("abierto_at", { ascending: false })
        .limit(500),
      db.from("items").select("id, titulo, precio, modificadores").eq("disponible", true).order("orden").limit(500),
      db.from("instalacion_comprobantes_pendientes").select("path", { count: "exact", head: true }),
    ]);
    for (const result of [versiones, pedidos, turnos, items, pendientes]) {
      if (result.error) throw new Error(result.error.message);
    }

    const common = {
      ok: true,
      instalacion: inst.data,
      actual: currentRelease(),
      versiones: versiones.data ?? [],
      pruebas: {
        pedidos: pedidos.data ?? [],
        turnos: turnos.data ?? [],
        comprobantes_pendientes: pendientes.count ?? 0,
      },
      productos: items.data ?? [],
    };
    if (inst.data.modo !== "clean") return json(common);

    const [contenido, zonas, pagos, requisitos, configuracion] = await Promise.all([
      db.from("site_content").select("section_key, field_key, value_text").in("section_key", ["brand", "ops"]),
      db.from("delivery_zonas").select("id, nombre, costo_usd").eq("activa", true).order("orden"),
      db.from("metodos_pago").select("id, tipo, nombre, moneda, activo").order("orden"),
      db.rpc("instalacion_requisitos"),
      db.rpc("instalacion_configuracion"),
    ]);
    for (const result of [contenido, zonas, pagos, requisitos, configuracion]) {
      if (result.error) throw new Error(result.error.message);
    }
    const content: Record<string, string> = {};
    for (const row of contenido.data ?? []) {
      content[`${row.section_key}.${row.field_key}`] = row.value_text ?? "";
    }
    return json({
      ...common,
      contenido: content,
      zonas: (zonas.data ?? []).map((zone) => ({ ...zone, costo_usd: Number(zone.costo_usd) })),
      pagos: pagos.data ?? [],
      requisitos: requisitos.data,
      configuracion: configuracion.data,
    });
  } catch (error) {
    logError("api.gm.instalacion.get", error);
    return json({ ok: false, error: "No pudimos cargar la instalación" }, 500);
  }
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const admin = await installationAdmin(request);
    if (!admin.ok) return admin.response;
    const { db, userId } = admin;
    const body = await readInstallationBody(request);
    if (!body.ok) return body.response;
    const raw = body.data as { accion?: unknown } | null;

    if (raw && typeof raw === "object" && raw.accion === "guardar") {
      const parsed = configSchema.safeParse(raw);
      if (!parsed.success) {
        return json({ ok: false, error: parsed.error.issues[0]?.message || "Configuración inválida" }, 400);
      }
      const c = parsed.data;
      const zonasDescripcion = c.delivery_local
        ? c.zonas.map((zone) => `${zone.nombre}: $${zone.costo_usd.toFixed(2)}`).join(" · ")
        : c.delivery_externo
          ? "Delivery con motorizado externo"
          : "Retiro en el local";
      const { data, error } = await db.rpc("instalacion_guardar", {
        p_actor: userId,
        p_datos: {
          contenido: {
            "brand.nombre": c.nombre,
            "brand.whatsapp": c.whatsapp,
            "brand.direccion": c.direccion,
            "brand.ciudad": c.ciudad,
            "brand.estado": c.estado,
            "ops.horario": c.horario,
            "ops.delivery_local": c.delivery_local ? "1" : "0",
            "ops.delivery_externo": c.delivery_externo ? "1" : "0",
            "ops.pickup": c.pickup ? "1" : "0",
            "contacto.horarios": "",
            "contacto.zonas_delivery": zonasDescripcion,
          },
          zonas: c.zonas,
        } as Json,
      });
      if (error) return installationDbError(error, "No pudimos guardar la configuración");
      return json(data);
    }

    const parsed = actionSchema.safeParse(raw);
    if (!parsed.success) {
      return json(
        { ok: false, error: "Datos inválidos. Para publicar, confirmá pagos, WhatsApp, horarios y entrega." },
        400,
      );
    }
    const action = parsed.data;
    if (action.accion === "publicar") {
      const { data, error } = await db.rpc("instalacion_publicar", {
        p_actor: userId,
        p_confirmaciones: action.confirmaciones,
        p_configuracion: action.configuracion as Json,
      });
      if (error) return installationDbError(error, "No pudimos publicar el negocio");
      return json(data);
    }
    if (action.accion === "retirar") {
      const { data, error } = await db.rpc("instalacion_retirar", { p_actor: userId });
      if (error) return installationDbError(error, "No pudimos retirar la publicación");
      return json(data);
    }

    const release = currentRelease();
    const { data, error } = await db.rpc("instalacion_registrar_version", {
      p_version: release.version,
      p_commit: release.commit,
      p_migracion: null,
      p_origen: "despliegue",
      p_actor: userId,
    });
    if (error) return installationDbError(error, "No pudimos registrar la versión");
    return json(data);
  } catch (error) {
    logError("api.gm.instalacion.post", error);
    return json({ ok: false, error: "No pudimos actualizar la instalación" }, 500);
  }
};
