import crypto from "node:crypto";

/**
 * Parsea argumentos CLI de provision-client.
 * Flags:
 *   --nombre "<Nombre comercial>"
 *   --dominio "https://cliente.com"
 *   --owner-email "dueno@cliente.com"
 *   --control "proveedor" | "cliente"
 *   --supabase-url "https://<ref>.supabase.co"
 *   --anon-key "<anon-key>" (opcional; solo se usa para la plantilla)
 *   --plantilla "restaurante" | "dark_kitchen" | "mostrador" | "todo"
 *   --yes (ejecuta invitación del dueño vía Auth Admin API si hay env)
 */
export function parseProvisionArgs(argv) {
  const args = {
    nombre: "",
    dominio: "",
    ownerEmail: "",
    control: "proveedor",
    supabaseUrl: "",
    anonKey: "",
    plantilla: "todo",
    yes: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--yes") {
      args.yes = true;
    } else if (a === "--nombre") {
      args.nombre = String(argv[++i] ?? "").trim();
    } else if (a === "--dominio") {
      args.dominio = String(argv[++i] ?? "").trim().replace(/\/+$/, "");
    } else if (a === "--owner-email") {
      args.ownerEmail = String(argv[++i] ?? "").trim().toLowerCase();
    } else if (a === "--control") {
      const val = String(argv[++i] ?? "").trim().toLowerCase();
      if (val !== "cliente" && val !== "proveedor") {
        throw new Error(`--control inválido: "${val}". Usá "proveedor" o "cliente".`);
      }
      args.control = val;
    } else if (a === "--supabase-url") {
      args.supabaseUrl = String(argv[++i] ?? "").trim().replace(/\/+$/, "");
    } else if (a === "--anon-key") {
      args.anonKey = String(argv[++i] ?? "").trim();
    } else if (a === "--plantilla") {
      const val = String(argv[++i] ?? "").trim().toLowerCase();
      if (!["todo", "restaurante", "dark_kitchen", "mostrador"].includes(val)) {
        throw new Error(`--plantilla inválida: "${val}". Usá todo, restaurante, dark_kitchen o mostrador.`);
      }
      args.plantilla = val;
    } else if (a === "--help" || a === "-h") {
      return { ...args, help: true };
    } else {
      throw new Error(`Argumento desconocido: ${a}`);
    }
  }

  return args;
}

export function validateProvisionArgs(args) {
  const errors = [];
  if (!args.nombre || args.nombre.length < 2) {
    errors.push("Indicá --nombre con al menos 2 caracteres.");
  }
  if (!args.dominio || !/^https:\/\/[^\s/]+/i.test(args.dominio)) {
    errors.push("Indicá --dominio empezando con https:// (ej. https://cliente.vercel.app).");
  }
  if (!args.ownerEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(args.ownerEmail)) {
    errors.push("Indicá --owner-email válido.");
  }
  if (args.supabaseUrl && !/^https:\/\/[^\s/]+/i.test(args.supabaseUrl)) {
    errors.push("El valor de --supabase-url debe empezar con https://.");
  }
  return errors;
}

export function generateCronSecret() {
  return crypto.randomBytes(24).toString("base64url");
}

export function buildVercelEnvTemplate(args, options = {}) {
  const cronSecret = options.cronSecret || generateCronSecret();
  const supaUrl = args.supabaseUrl || "https://<ref>.supabase.co";
  const anonKey = args.anonKey || "<PUBLIC_SUPABASE_ANON_KEY>";
  return [
    `# Variables para Vercel (${args.nombre})`,
    `PUBLIC_CARI_INSTALLATION=clean`,
    `PUBLIC_SITE_URL=${args.dominio}`,
    `PUBLIC_SUPABASE_URL=${supaUrl}`,
    `SUPABASE_URL=${supaUrl}`,
    `PUBLIC_SUPABASE_ANON_KEY=${anonKey}`,
    `SUPABASE_SERVICE_ROLE_KEY=<SUPABASE_SERVICE_ROLE_KEY>`,
    `CRON_SECRET=${cronSecret}`,
    `UPSTASH_REDIS_REST_URL=<UPSTASH_REDIS_REST_URL>`,
    `UPSTASH_REDIS_REST_TOKEN=<UPSTASH_REDIS_REST_TOKEN>`,
    `# Opcional:`,
    `# ALERT_WEBHOOK_URL=<webhook-discord-o-slack>`,
  ].join("\n");
}
