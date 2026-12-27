/**
 * Modo de instalación. Sin configuración se conserva el comportamiento de CARI.
 * Un negocio nuevo usa PUBLIC_CARI_INSTALLATION=clean o el modo registrado en su base.
 */
import type { BrandConfig } from "./brand";

export type InstallationContext = {
  clean: boolean;
  preview?: boolean;
  brand?: BrandConfig | null;
};

const CONTEXT_KEY = Symbol.for("app.installation.context");
const CLIENT_KEY = Symbol.for("app.installation.client");

type Host = typeof globalThis & {
  [CONTEXT_KEY]?: () => InstallationContext | undefined;
  [CLIENT_KEY]?: BrandConfig;
};

export function registerInstallationContext(getter: () => InstallationContext | undefined): void {
  (globalThis as Host)[CONTEXT_KEY] = getter;
}

function configuredMode(): string {
  let value = "";
  try {
    const meta = import.meta.env?.PUBLIC_CARI_INSTALLATION;
    if (typeof meta === "string") value = meta.trim();
  } catch {
    /* fuera de Vite */
  }
  if (!value && typeof window === "undefined") {
    try {
      value = (process.env.PUBLIC_CARI_INSTALLATION || "").trim();
    } catch {
      /* sin process */
    }
  }
  return value;
}

type ClientData = { clean?: boolean; brand?: BrandConfig; preview?: boolean };

function clientData(): ClientData | null {
  if (typeof document === "undefined") return null;
  try {
    const el = document.getElementById("installation-data");
    if (!el?.textContent) return null;
    return JSON.parse(el.textContent) as ClientData;
  } catch {
    return null;
  }
}

export function deploymentRequestsClean(): boolean {
  const mode = configuredMode();
  // Un valor desconocido no debe mostrar los datos del negocio original.
  return mode !== "" && mode !== "cari";
}

export function isCleanInstallation(): boolean {
  if (deploymentRequestsClean()) return true;
  const ctx = (globalThis as Host)[CONTEXT_KEY]?.();
  if (ctx) return ctx.clean;
  return clientData()?.clean === true;
}

export function isPreviewInstallation(): boolean {
  const ctx = (globalThis as Host)[CONTEXT_KEY]?.();
  if (ctx) return Boolean(ctx.preview);
  return clientData()?.preview === true;
}

export function currentInstallationBrand(): BrandConfig | null {
  const ctx = (globalThis as Host)[CONTEXT_KEY]?.();
  if (ctx?.brand) return ctx.brand;
  if (typeof document !== "undefined") {
    return (globalThis as Host)[CLIENT_KEY] ?? clientData()?.brand ?? null;
  }
  return null;
}

export function setInstallationBrand(brand: BrandConfig): void {
  const ctx = (globalThis as Host)[CONTEXT_KEY]?.();
  if (ctx) {
    ctx.brand = brand;
    return;
  }
  if (typeof document !== "undefined") (globalThis as Host)[CLIENT_KEY] = brand;
}

export function businessName(original: string): string {
  return isCleanInstallation() ? currentInstallationBrand()?.nombre || "Nuevo negocio" : original;
}

/** Imagen neutra para negocios que todavía no subieron sus fotos. */
export const NEUTRAL_IMAGE = "/neutral-image.svg";

export function mediaFallback(original: string): string {
  return isCleanInstallation() ? NEUTRAL_IMAGE : original;
}
