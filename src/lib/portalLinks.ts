import { isValidPedidoCodigo } from "./portalPrivacy";

/** Los enlaces con código corto dejan de funcionar al comenzar este día en Venezuela. */
export const LEGACY_PORTAL_RETIREMENT_DATE = "2027-02-28";
export const LEGACY_PORTAL_RETIREMENT_AT = Date.parse("2027-02-28T00:00:00-04:00");
export const LEGACY_PORTAL_RETIREMENT_LABEL = "28 de febrero de 2027";
export const LEGACY_PORTAL_EXPIRED_ERROR =
  "Este enlace antiguo ya no funciona. Pedile al local un enlace seguro indicando el código de tu pedido.";

const TOKEN_RE = /^pt_[0-9a-f]{64}$/;

export function isPortalToken(value: unknown): boolean {
  return typeof value === "string" && TOKEN_RE.test(value);
}

export function legacyPortalEnabled(now = Date.now()): boolean {
  return now < LEGACY_PORTAL_RETIREMENT_AT;
}

export type PortalIdentifier =
  | { kind: "token"; value: string }
  | { kind: "legacy"; value: string }
  | { kind: "expired" }
  | { kind: "invalid" };

export function parsePortalIdentifier(raw: string | null | undefined, now = Date.now()): PortalIdentifier {
  const value = (raw || "").trim();
  if (isPortalToken(value)) return { kind: "token", value };
  const codigo = value.toUpperCase();
  if (isValidPedidoCodigo(codigo)) {
    return legacyPortalEnabled(now) ? { kind: "legacy", value: codigo } : { kind: "expired" };
  }
  return { kind: "invalid" };
}

export function portalAccessKey(order: { codigo: string; portalToken?: string | null }): string {
  return typeof order.portalToken === "string" && isPortalToken(order.portalToken) ? order.portalToken : order.codigo;
}
