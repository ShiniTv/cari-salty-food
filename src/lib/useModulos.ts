import { useSyncExternalStore } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabase/client";
import { filasModulos, MODULOS_SECCION, modulosActivos, modulosDesdeFilas, type Modulos } from "./modulos";

const TODOS = modulosActivos();
let actual: Modulos = TODOS;
const listeners = new Set<() => void>();

export function modulosCliente(): Modulos {
  return actual;
}

export function fijarModulos(next: Modulos): void {
  actual = next;
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

export function useModulos(): Modulos {
  return useSyncExternalStore(subscribe, modulosCliente, () => TODOS);
}

/** Devuelve null si no se pudo leer; en ese caso se conserva lo último conocido. */
export async function cargarModulos(supabase: SupabaseClient<Database>): Promise<Modulos | null> {
  try {
    const { data, error } = await supabase
      .from("site_content")
      .select("field_key, value_text")
      .eq("section_key", MODULOS_SECCION);
    if (error) return null;
    const next = modulosDesdeFilas(data);
    fijarModulos(next);
    return next;
  } catch {
    return null;
  }
}

export async function guardarModulos(supabase: SupabaseClient<Database>, next: Modulos): Promise<string | null> {
  const { error } = await supabase
    .from("site_content")
    .upsert(filasModulos(next), { onConflict: "section_key,field_key" });
  if (error) return error.message || "No se pudieron guardar los módulos";
  fijarModulos(next);
  return null;
}
