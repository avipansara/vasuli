/** Minimal Supabase Auth and PostgREST calls shared by user-facing Edge Functions. */

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

export function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SupabaseServerConfig = {
  supabaseUrl: string;
  anonKey: string;
  serviceRoleKey: string;
  fetcher?: typeof fetch;
};

function baseUrl(config: SupabaseServerConfig): string {
  return config.supabaseUrl.replace(/\/$/, '');
}

/**
 * Validates the caller's session with Supabase Auth (the same request
 * `supabase.auth.getUser()` makes) and returns the auth user id, or null.
 */
export async function getAuthUserId(request: Request, config: SupabaseServerConfig): Promise<string | null> {
  const authorization = request.headers.get('Authorization') ?? '';
  if (!/^Bearer\s+\S+/i.test(authorization)) return null;
  const response = await (config.fetcher ?? fetch)(`${baseUrl(config)}/auth/v1/user`, {
    headers: { apikey: config.anonKey, Authorization: authorization },
  });
  if (!response.ok) return null;
  const user: unknown = await response.json().catch(() => null);
  if (!user || typeof user !== 'object' || !('id' in user) || typeof user.id !== 'string' || !UUID_PATTERN.test(user.id)) return null;
  return user.id;
}

/** Service-role PostgREST GET. `query` must only contain validated values. */
export async function serviceSelect<T>(config: SupabaseServerConfig, table: string, query: string): Promise<T[]> {
  const response = await (config.fetcher ?? fetch)(`${baseUrl(config)}/rest/v1/${table}?${query}`, {
    headers: { apikey: config.serviceRoleKey, Authorization: `Bearer ${config.serviceRoleKey}` },
  });
  if (!response.ok) throw new Error(`Lookup failed: ${table}`);
  const rows: unknown = await response.json();
  if (!Array.isArray(rows)) throw new Error(`Lookup failed: ${table}`);
  return rows as T[];
}

/** Service-role RPC call; the caller reads the response. */
export async function serviceRpc(config: SupabaseServerConfig, name: string, args: Record<string, unknown>): Promise<Response> {
  return (config.fetcher ?? fetch)(`${baseUrl(config)}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: config.serviceRoleKey, Authorization: `Bearer ${config.serviceRoleKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
}

export type AppUser = { id: string; name: string | null; email: string | null };

/** The caller's row in public.users, linked through auth_user_id. */
export async function getAppUserForAuthUser(config: SupabaseServerConfig, authUserId: string): Promise<AppUser | null> {
  const rows = await serviceSelect<AppUser>(config, 'users', `select=id,name,email&auth_user_id=eq.${authUserId}&limit=1`);
  return rows[0] ?? null;
}
