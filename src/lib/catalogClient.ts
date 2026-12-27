import { isCleanInstallation } from "./installation";

/** En instalaciones nuevas, el personal envía su sesión para consultar el catálogo antes de publicar. */
export async function fetchStaffCatalog(): Promise<Response> {
  if (isCleanInstallation()) {
    try {
      const { createBrowserClient } = await import("./supabase/client");
      const client = createBrowserClient();
      const token = (await client?.auth.getSession())?.data.session?.access_token;
      if (token) {
        return await fetch("/api/catalog", {
          cache: "no-store",
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    } catch {
      /* continuar con la consulta normal */
    }
  }
  return fetch("/api/catalog");
}
