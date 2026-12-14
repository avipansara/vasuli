import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

import { createSendPushHandler } from './handler.ts';

serve(createSendPushHandler({
  supabaseUrl: Deno.env.get('SUPABASE_URL') ?? '',
  anonKey: Deno.env.get('SUPABASE_ANON_KEY') ?? '',
  serviceRoleKey: Deno.env.get('RECURRING_EXPENSE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  expoAccessToken: Deno.env.get('EXPO_ACCESS_TOKEN'),
}));
