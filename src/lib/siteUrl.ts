/**
 * Resolves the active canonical origin for SEO tags (canonical, OpenGraph, JSON-LD,
 * sitemap.xml and robots.txt). Uses `PUBLIC_SITE_URL` when configured for a custom
 * domain, falling back to the live request origin so previews and temporary domains
 * (e.g. `cari-five.vercel.app`) never emit broken cross-host OG/canonical URLs.
 */
import { isCleanInstallation } from "./installation";

export function resolveSiteOrigin(url: URL, configuredSite?: URL | string): string {
  const envUrl =
    typeof import.meta !== "undefined" && import.meta.env?.PUBLIC_SITE_URL
      ? String(import.meta.env.PUBLIC_SITE_URL).trim()
      : "";
  if (envUrl) {
    try {
      return new URL(envUrl).origin;
    } catch {
      /* fall through */
    }
  }
  if (url?.origin && url.origin !== "null") {
    return url.origin;
  }
  if (configuredSite && !isCleanInstallation()) {
    try {
      return (configuredSite instanceof URL ? configuredSite : new URL(configuredSite)).origin;
    } catch {
      /* fall through */
    }
  }
  return isCleanInstallation() ? "http://localhost" : "https://carisaltyfood.com";
}
