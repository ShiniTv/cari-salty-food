import { z } from "zod";
import { STAFF_ROLES, type StaffRole, type StaffRoute } from "./roles";

export const PERMISO_GRUPOS = ["operacion", "catalogo", "sitio", "administracion"] as const;
export type PermisoGrupo = (typeof PERMISO_GRUPOS)[number];

export const PERMISO_GRUPO_LABELS: Record<PermisoGrupo, string> = {
  operacion: "Operación",
  catalogo: "Catálogo",
  sitio: "Sitio y marca",
  administracion: "Administración",
};

export interface PermisoDef {
  key: string;
  label: string;
  descripcion: string;
  grupo: PermisoGrupo;
}

export const PERMISOS = [
  // Operación
  { key: "pedidos.leer", label: "Ver pedidos", descripcion: "Consultar pedidos y su estado operativo.", grupo: "operacion" },
  { key: "pedidos.crear_pos", label: "Crear pedidos en POS", descripcion: "Tomar pedidos desde caja o salón.", grupo: "operacion" },
  { key: "pedidos.cobrar", label: "Cobrar pedidos", descripcion: "Registrar cobros y cerrar cuentas.", grupo: "operacion" },
  { key: "pedidos.anular", label: "Anular pedidos", descripcion: "Cancelar pedidos o registrar devoluciones.", grupo: "operacion" },
  { key: "cocina.avanzar", label: "Operar cocina", descripcion: "Marcar pedidos en preparación y listos.", grupo: "operacion" },
  { key: "salon.operar", label: "Operar salón", descripcion: "Gestionar mesas y rondas de salón.", grupo: "operacion" },
  { key: "reparto.entregar", label: "Realizar entregas", descripcion: "Tomar pedidos de delivery y compartir GPS.", grupo: "operacion" },
  { key: "reparto.asignar", label: "Asignar repartidores", descripcion: "Asignar motorizados y ver ubicaciones.", grupo: "operacion" },
  { key: "caja.abrir_cerrar", label: "Abrir y cerrar caja", descripcion: "Gestionar turnos y arqueos de caja.", grupo: "operacion" },
  { key: "clientes.ver", label: "Ver clientes", descripcion: "Consultar fichas y teléfonos de clientes.", grupo: "operacion" },

  // Catálogo
  { key: "menu.editar", label: "Editar menú", descripcion: "Crear, editar y agotar productos o modificadores.", grupo: "catalogo" },
  { key: "promos.editar", label: "Editar promociones y cupones", descripcion: "Gestionar descuentos, combos y cupones.", grupo: "catalogo" },
  { key: "inventario.editar", label: "Gestionar inventario", descripcion: "Registrar entradas, mermas y ajustes de stock.", grupo: "catalogo" },

  // Sitio y marca
  { key: "marca.editar", label: "Editar marca y ticket", descripcion: "Identidad, colores, logo, RIF y datos de recibo.", grupo: "sitio" },
  { key: "contenido.editar", label: "Editar contenido y horarios", descripcion: "Textos, imágenes, horarios y zonas de delivery.", grupo: "sitio" },
  { key: "modulos.editar", label: "Activar o desactivar módulos", descripcion: "Configurar qué módulos usa el negocio.", grupo: "sitio" },

  // Administración
  { key: "ventas.ver", label: "Ver ventas", descripcion: "Acceder a métricas y reportes de ventas.", grupo: "administracion" },
  { key: "contabilidad.ver", label: "Ver contabilidad", descripcion: "Consultar ingresos, egresos y facturas.", grupo: "administracion" },
  { key: "contabilidad.editar", label: "Editar contabilidad", descripcion: "Registrar gastos, proveedores y facturas.", grupo: "administracion" },
  { key: "metodos_pago.editar", label: "Editar métodos de pago", descripcion: "Cuentas bancarias, Pago Móvil, Zelle y tasas.", grupo: "administracion" },
  { key: "equipo.gestionar", label: "Gestionar equipo", descripcion: "Crear, modificar y eliminar cuentas del personal.", grupo: "administracion" },
  { key: "roles.gestionar", label: "Gestionar roles y permisos", descripcion: "Editar la matriz de permisos y crear roles.", grupo: "administracion" },
  { key: "auditoria.ver", label: "Ver auditoría", descripcion: "Consultar el historial de cambios y acciones.", grupo: "administracion" },
  { key: "instalacion.gestionar", label: "Gestionar instalación", descripcion: "Configuración inicial, importación CSV y publicación.", grupo: "administracion" },
  { key: "suscripcion.ver", label: "Ver suscripción", descripcion: "Consultar estado del plan y exportar datos.", grupo: "administracion" },
] as const satisfies readonly PermisoDef[];

export type PermisoKey = (typeof PERMISOS)[number]["key"];

export const ALL_PERMISO_KEYS: readonly PermisoKey[] = PERMISOS.map((p) => p.key);

export const STAFF_ROUTE_OPTIONS: readonly StaffRoute[] = ["/gm", "/pos", "/salon", "/cocina", "/reparto"];

export interface RoleDefinition {
  slug: string;
  nombre: string;
  descripcion: string;
  home_route: StaffRoute | null;
  requiere_mfa: boolean;
  es_sistema: boolean;
  activo: boolean;
  permisos: PermisoKey[];
}

export const SYSTEM_ROLE_SLUGS = new Set<string>(STAFF_ROLES);

export const CRITICAL_ADMIN_PERMISOS: readonly PermisoKey[] = ["roles.gestionar", "equipo.gestionar"];

export const DEFAULT_ROLE_DEFINITIONS: readonly RoleDefinition[] = [
  {
    slug: "gm",
    nombre: "Administrador",
    descripcion: "Acceso total: menú, precios, contenido, pedidos, finanzas, equipo y seguridad.",
    home_route: "/gm",
    requiere_mfa: true,
    es_sistema: true,
    activo: true,
    permisos: [...ALL_PERMISO_KEYS],
  },
  {
    slug: "recepcion",
    nombre: "Recepción",
    descripcion: "Caja, cobros, arqueo, pedidos web/POS y asignación de repartidores.",
    home_route: "/pos",
    requiere_mfa: false,
    es_sistema: true,
    activo: true,
    permisos: [
      "pedidos.leer",
      "pedidos.crear_pos",
      "pedidos.cobrar",
      "pedidos.anular",
      "reparto.asignar",
      "caja.abrir_cerrar",
      "clientes.ver",
    ],
  },
  {
    slug: "cocina",
    nombre: "Cocina",
    descripcion: "Pantalla de cocina (KDS). Prepara y marca pedidos listos sin ver montos ni teléfonos.",
    home_route: "/cocina",
    requiere_mfa: false,
    es_sistema: true,
    activo: true,
    permisos: ["pedidos.leer", "cocina.avanzar"],
  },
  {
    slug: "mesero",
    nombre: "Mesero",
    descripcion: "Salón y mesas (/salon). Toma pedidos locales y marca entregados; no cobra.",
    home_route: "/salon",
    requiere_mfa: false,
    es_sistema: true,
    activo: true,
    permisos: ["pedidos.leer", "pedidos.crear_pos", "salon.operar"],
  },
  {
    slug: "repartidor",
    nombre: "Repartidor",
    descripcion: "Entregas asignadas (/reparto). Comparte ubicación GPS durante el turno.",
    home_route: "/reparto",
    requiere_mfa: false,
    es_sistema: true,
    activo: true,
    permisos: ["pedidos.leer", "reparto.entregar"],
  },
  {
    slug: "viewer",
    nombre: "Sin acceso",
    descripcion: "Cuenta sin acceso a pantallas operativas ni administrativas.",
    home_route: null,
    requiere_mfa: false,
    es_sistema: true,
    activo: true,
    permisos: [],
  },
];

export function isPermisoKey(value: string): value is PermisoKey {
  return (ALL_PERMISO_KEYS as readonly string[]).includes(value);
}

export function defaultPermissionsForRole(role: StaffRole): PermisoKey[] {
  const def = DEFAULT_ROLE_DEFINITIONS.find((r) => r.slug === role);
  return def ? [...def.permisos] : [];
}

export function hasPermission(permisos: readonly string[], required: PermisoKey): boolean {
  return permisos.includes(required);
}

export function sanitizePermisos(keys: readonly string[]): PermisoKey[] {
  const unique = new Set<PermisoKey>();
  for (const key of keys) {
    if (isPermisoKey(key)) unique.add(key);
  }
  return Array.from(unique);
}

export function validateRoleInvariants(input: {
  slug: string;
  requiere_mfa: boolean;
  activo: boolean;
  permisos: readonly string[];
}): { ok: true } | { ok: false; error: string } {
  if (input.slug === "gm") {
    if (!input.activo) {
      return { ok: false, error: "El rol Administrador (gm) no se puede desactivar." };
    }
    if (!input.requiere_mfa) {
      return { ok: false, error: "El rol Administrador (gm) debe mantener la verificación en dos pasos (MFA) obligatoria." };
    }
    for (const critical of CRITICAL_ADMIN_PERMISOS) {
      if (!input.permisos.includes(critical)) {
        return {
          ok: false,
          error: `El rol Administrador (gm) debe conservar el permiso "${critical}" para evitar perder el control del panel.`,
        };
      }
    }
  }
  return { ok: true };
}

export const roleSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "El identificador debe tener al menos 2 caracteres.")
  .max(32, "El identificador no puede superar 32 caracteres.")
  .regex(/^[a-z][a-z0-9_]*$/, "Usá solo letras minúsculas, números y guiones bajos (empezando con letra).");

export const createRoleSchema = z.object({
  slug: roleSlugSchema,
  nombre: z.string().trim().min(2, "Escribí un nombre para el rol.").max(48),
  descripcion: z.string().trim().max(240).default(""),
  home_route: z.enum(["/gm", "/pos", "/salon", "/cocina", "/reparto"]).nullable().default("/pos"),
  requiere_mfa: z.boolean().default(false),
  permisos: z.array(z.string()).default([]),
});

export const updateRoleSchema = z.object({
  slug: roleSlugSchema,
  nombre: z.string().trim().min(2).max(48).optional(),
  descripcion: z.string().trim().max(240).optional(),
  home_route: z.enum(["/gm", "/pos", "/salon", "/cocina", "/reparto"]).nullable().optional(),
  requiere_mfa: z.boolean().optional(),
  activo: z.boolean().optional(),
  permisos: z.array(z.string()).optional(),
});

export const deleteRoleSchema = z.object({
  slug: roleSlugSchema,
});
