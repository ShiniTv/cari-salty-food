import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { parseStaffRole, type StaffRole } from "../roles";
import type { Database } from "./database.types";
import { checkSupabaseEnvironment } from "../environmentRuntime";

export type { Database };

let browserClient: SupabaseClient<Database> | null = null;

export function getSupabaseEnv() {
  const url = import.meta.env.PUBLIC_SUPABASE_URL as string | undefined;
  const anon = import.meta.env.PUBLIC_SUPABASE_ANON_KEY as string | undefined;
  if (url || anon) {
    checkSupabaseEnvironment({ PUBLIC_SUPABASE_URL: url, PUBLIC_SUPABASE_ANON_KEY: anon });
  }
  return { url, anon, configured: Boolean(url && anon) };
}

export function createBrowserClient(): SupabaseClient<Database> | null {
  const { url, anon, configured } = getSupabaseEnv();
  if (!configured || !url || !anon) return null;
  if (!browserClient) {
    browserClient = createClient<Database>(url, anon, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return browserClient;
}

export function createServiceClient(): SupabaseClient<Database> | null {
  const url =
    (import.meta.env.SUPABASE_URL as string | undefined) ||
    (import.meta.env.PUBLIC_SUPABASE_URL as string | undefined);
  const key = import.meta.env.SUPABASE_SERVICE_ROLE_KEY as string | undefined;
  if (!url || !key) return null;
  checkSupabaseEnvironment({ SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key });
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function getStaffProfile(
  client: SupabaseClient<Database>,
  userId: string,
): Promise<{ role: StaffRole; displayName: string | null }> {
  const { data } = await client
    .from("profiles")
    .select("role, display_name")
    .eq("user_id", userId)
    .maybeSingle();
  return {
    role: parseStaffRole(data?.role),
    displayName: data?.display_name?.trim() || null,
  };
}

export async function getStaffRole(
  client: SupabaseClient<Database>,
  userId: string,
): Promise<StaffRole> {
  return (await getStaffProfile(client, userId)).role;
}

export async function isGmUser(client: SupabaseClient<Database>, userId: string): Promise<boolean> {
  return (await getStaffRole(client, userId)) === "gm";
}
