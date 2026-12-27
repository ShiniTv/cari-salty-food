export type Env = Record<string, string | boolean | undefined>;
export function supabaseProjectId(input: string): string;
export function projectList(value: unknown): string[];
export function keyProjectId(key: unknown): string | null;
export function isProductionDeployment(env: Env): boolean;
export function requiresIsolation(env: Env): boolean;
export function assertSupabaseEnvironment(env: Env, options?: { requireConfigured?: boolean }): void;
export function assertTestDataTarget(env: Env, url: string | undefined, key: string | undefined): string;
