/**
 * Administración de la plataforma para una instalación dedicada.
 * Uso exclusivo del operador de la plataforma.
 *
 *   node --env-file=.env.plataforma.local scripts/plataforma.mjs consultar
 *   node --env-file=.env.plataforma.local scripts/plataforma.mjs configurar --datos archivo.json
 *   ... --operador "Nombre" --confirmar <host> --yes
 *
 * Sin --yes solo muestra la operación. Ver docs/SUSCRIPCIONES.md.
 */
import fs from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { assertSupabaseEnvironment } from "../src/lib/environmentGuard.mjs";
import { isMain } from "./lib/backup-common.mjs";

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => {
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}, "Fecha inválida");
const instante = z.iso.datetime({ offset: true });
const dinero = z.number().finite().nonnegative().max(999999999).refine(
  (v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Usá como máximo dos decimales",
);
const texto = (max = 500) => z.string().trim().min(1).max(max);
const tasa = z.number().finite().positive().max(9999999999);

export const esquemas = {
  configurar: z.object({
    organizacion_id: z.uuid().optional(),
    vencimiento: instante.optional(),
    aviso_dias: z.number().int().min(0).max(60).optional(),
    gracia_dias: z.number().int().min(0).max(90).optional(),
    bloqueo_dias: z.number().int().min(0).max(90).optional(),
    moneda: z.literal("USD").optional(),
    precio_mensual_usd: dinero.refine((v) => v > 0, "El precio mensual debe ser positivo").nullable().optional(),
    precio_instalacion_usd: dinero.nullable().optional(),
    tasa_fuente: z.enum(["bcv", "manual"]).optional(),
    tasa_manual: tasa.nullable().optional(),
    contrato_referencia: texto(200).optional(),
    piloto_inicio: fecha.optional(),
    piloto_dias: z.number().int().min(30).max(45).optional(),
    version: texto(80).optional(),
  }).strict(),
  suspender: z.object({
    modo: z.enum(["bloqueo_pedidos", "solo_lectura"]).default("bloqueo_pedidos"),
    motivo: texto(),
  }).strict(),
  reactivar: z.object({ vencimiento: instante.optional(), motivo: texto() }).strict(),
  cancelar: z.object({ motivo: texto() }).strict(),
  registrar_pago: z.object({
    concepto: z.enum(["instalacion", "mensualidad"]),
    metodo: z.enum(["efectivo", "pago_movil", "transferencia", "zelle", "binance", "tarjeta", "otro"]),
    moneda: z.enum(["USD", "VES", "USDT"]),
    importe: dinero.refine((v) => v > 0, "El importe debe ser positivo"),
    referencia: texto(120).optional(),
    fecha: fecha.optional(),
    meses: z.number().int().min(1).max(12).optional(),
    tasa: tasa.optional(),
    clave: z.string().regex(/^[A-Za-z0-9_-]{8,128}$/),
  }).strict().superRefine((v, ctx) => {
    if (v.metodo !== "efectivo" && !v.referencia) {
      ctx.addIssue({ code: "custom", path: ["referencia"], message: "La referencia del pago es obligatoria" });
    }
    if (v.moneda === "USDT" && !v.tasa) {
      ctx.addIssue({ code: "custom", path: ["tasa"], message: "Indicá la equivalencia de USDT a USD" });
    }
  }),
  registrar_costo: z.object({
    fecha: fecha.optional(),
    categoria: z.enum(["instalacion", "capacitacion", "soporte", "infraestructura", "mapas", "cobranza", "otro"]),
    horas: z.number().finite().min(0).max(10000).optional(),
    costo_hora_usd: dinero.optional(),
    moneda: z.enum(["USD", "VES"]).default("USD"),
    importe: dinero.optional(),
    tasa: tasa.optional(),
    descripcion: texto(),
  }).strict().superRefine((v, ctx) => {
    if (!v.horas && !v.importe) ctx.addIssue({ code: "custom", message: "Indicá horas o un importe" });
    if (v.horas && v.costo_hora_usd === undefined) {
      ctx.addIssue({ code: "custom", path: ["costo_hora_usd"], message: "Indicá el costo por hora en USD" });
    }
  }),
  revertir_costo: z.object({ id: z.uuid(), motivo: texto() }).strict(),
  registrar_disposicion: z.object({
    fecha: fecha.optional(),
    instalacion_usd: dinero.optional(),
    mensual_usd: dinero.optional(),
    notas: z.string().trim().max(500).optional(),
  }).strict().refine((v) => v.instalacion_usd !== undefined || v.mensual_usd !== undefined, {
    message: "Indicá al menos un importe",
  }),
  resumen: z.object({
    desde: fecha.optional(),
    hasta: fecha.optional(),
    meses: z.number().finite().positive().optional(),
    margen_pct: z.number().finite().min(0).lt(100).optional(),
  }).strict(),
};

const COSTOS = new Set(["registrar_costo", "revertir_costo", "registrar_disposicion", "resumen"]);

export function leerArgumentos(argv) {
  const [accion, ...rest] = argv;
  const opts = { accion, yes: false };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === "--yes") opts.yes = true;
    else if (["--datos", "--operador", "--confirmar"].includes(arg)) {
      const value = rest[++i];
      if (!value || value.startsWith("--")) throw new Error(`Falta el valor de ${arg}`);
      opts[arg.slice(2)] = value;
    } else throw new Error(`Argumento desconocido: ${arg}`);
  }
  return opts;
}

export function validarDatos(accion, datos, env = process.env) {
  const schema = esquemas[accion];
  if (!schema) throw new Error(`Acción desconocida: ${accion ?? ""}`);
  const parsed = schema.safeParse(datos);
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((i) => `${i.path.join(".") || "datos"}: ${i.message}`).join("; "));
  }
  if (accion === "configurar" && parsed.data.version && env.PLATAFORMA_VERSION_PILOTO
      && parsed.data.version !== env.PLATAFORMA_VERSION_PILOTO) {
    throw new Error("La versión no coincide con PLATAFORMA_VERSION_PILOTO, la versión común de los pilotos.");
  }
  return parsed.data;
}

async function main() {
  const opts = leerArgumentos(process.argv.slice(2));
  if (!opts.accion || opts.accion === "--help") {
    console.log(`Acciones: consultar, ${Object.keys(esquemas).join(", ")}
Opciones: --datos <archivo.json> --operador <nombre> --confirmar <host> --yes
Sin --yes, las escrituras solo se muestran. Ver docs/SUSCRIPCIONES.md.`);
    return;
  }

  const env = process.env;
  const url = env.PLATAFORMA_SUPABASE_URL;
  const key = env.PLATAFORMA_SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Definí PLATAFORMA_SUPABASE_URL y PLATAFORMA_SUPABASE_SERVICE_ROLE_KEY en el entorno del operador.");
  }
  const target = new URL(url);
  if (target.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname)) {
    throw new Error("La URL de Supabase debe usar HTTPS.");
  }
  assertSupabaseEnvironment({ ...env, SUPABASE_URL: url, PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key });

  const lectura = opts.accion === "consultar" || opts.accion === "resumen";
  let datos = {};
  if (opts.datos) datos = JSON.parse((await fs.readFile(opts.datos, "utf8")).replace(/^\uFEFF/, ""));
  if (opts.accion !== "consultar") datos = validarDatos(opts.accion, datos, env);

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const rpc = async (name, args = {}) => {
    const { data, error } = await db.rpc(name, args);
    if (error) throw new Error(error.message);
    return data;
  };

  if (opts.accion === "consultar") {
    console.log(JSON.stringify({ destino: target.host, ...(await rpc("saas_consultar")) }, null, 2));
    return;
  }

  const operador = opts.operador?.trim();
  if (!lectura && !operador) throw new Error("Indicá --operador con el nombre de quien realiza el cambio.");

  if (opts.accion === "configurar") {
    const actual = await rpc("saas_consultar");
    if (!actual.configurada) {
      const faltan = ["vencimiento", "contrato_referencia", "piloto_inicio", "version"].filter((k) => !datos[k]);
      if (faltan.length) throw new Error(`Faltan datos para la configuración inicial: ${faltan.join(", ")}`);
    }
    const version = datos.version ?? actual.suscripcion?.version;
    if (!env.PLATAFORMA_VERSION_PILOTO) {
      throw new Error("Definí PLATAFORMA_VERSION_PILOTO con la versión común que usarán todos los pilotos.");
    }
    if (version !== env.PLATAFORMA_VERSION_PILOTO) {
      throw new Error("La versión de esta instalación no coincide con PLATAFORMA_VERSION_PILOTO.");
    }
  }

  if (!lectura && !opts.yes) {
    console.log(JSON.stringify({
      modo: "simulación", destino: target.host, accion: opts.accion, operador, datos,
      instruccion: `Repetí con --confirmar ${target.host} --yes para aplicar.`,
    }, null, 2));
    return;
  }
  if (!lectura && opts.confirmar !== target.host) {
    throw new Error(`Confirmá el destino con --confirmar ${target.host}.`);
  }

  const result = COSTOS.has(opts.accion)
    ? await rpc("saas_costos_administrar", { p_accion: opts.accion, p_datos: datos, p_operador: operador || "consulta" })
    : await rpc("saas_administrar", { p_accion: opts.accion, p_datos: datos, p_operador: operador });
  console.log(JSON.stringify(result, null, 2));
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
