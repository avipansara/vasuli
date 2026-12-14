/**
 * Ambient types for Supabase Edge Functions (Deno) when the workspace TypeScript
 * project is not the Deno language server. Keeps Expo `tsc` excluded from this
 * folder via root tsconfig exclude; this file satisfies the TS server here.
 */
declare namespace Deno {
  namespace env {
    function get(key: string): string | undefined;
  }
}

declare module "https://deno.land/std@0.168.0/http/server.ts" {
  export function serve(
    handler: (request: Request) => Response | Promise<Response>
  ): void;
}

declare module "https://esm.sh/@supabase/supabase-js@2" {
  interface SupabaseAuth {
    getUser(): Promise<{
      data: { user: { id: string; email?: string | null } | null };
      error: Error | null;
    }>;
    signInWithPassword(credentials: {
      email?: string;
      password?: string;
    }): Promise<{
      data: {
        user: { id: string; email?: string | null; user_metadata?: Record<string, any> } | null;
        session: { access_token: string; refresh_token: string; user: any } | null;
      };
      error: Error | null;
    }>;
    admin: {
      deleteUser(id: string): Promise<{ error: Error | null }>;
    };
  }

  type QueryResult<T> = { data: T | null; error: Error | null };

  /** Chainable PostgREST filter builder; awaiting it returns the rows. */
  interface FilterBuilder<Row = Record<string, any>> extends PromiseLike<QueryResult<Row[]>> {
    eq(column: string, value: unknown): FilterBuilder<Row>;
    neq(column: string, value: unknown): FilterBuilder<Row>;
    in(column: string, values: readonly unknown[]): FilterBuilder<Row>;
    is(column: string, value: null | boolean): FilterBuilder<Row>;
    ilike(column: string, pattern: string): FilterBuilder<Row>;
    gte(column: string, value: unknown): FilterBuilder<Row>;
    lte(column: string, value: unknown): FilterBuilder<Row>;
    or(filters: string): FilterBuilder<Row>;
    order(column: string, options?: { ascending?: boolean }): FilterBuilder<Row>;
    limit(count: number): FilterBuilder<Row>;
    maybeSingle(): Promise<QueryResult<Row>>;
    single(): Promise<QueryResult<Row>>;
  }

  interface SupabaseClient {
    auth: SupabaseAuth;
    rpc(name: string, args: Record<string, unknown>): Promise<{ error: Error | null }>;
    from(table: string): {
      upsert(values: Record<string, unknown>): Promise<{ error: Error | null }>;
      select(columns?: string): FilterBuilder;
      delete(): { eq(column: string, value: string): Promise<{ error: Error | null }> };
      update(values: Record<string, unknown>): { eq(column: string, value: string): Promise<{ error: Error | null }> };
    };
  }

  export function createClient(
    url: string,
    key: string,
    options?: Record<string, unknown>,
  ): SupabaseClient;
}
