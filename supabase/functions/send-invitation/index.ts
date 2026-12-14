import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

import { createSendInvitationHandler } from './handler.ts';

serve(createSendInvitationHandler({
  supabaseUrl: Deno.env.get('SUPABASE_URL') ?? '',
  anonKey: Deno.env.get('SUPABASE_ANON_KEY') ?? '',
  serviceRoleKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  resendApiKey: Deno.env.get('RESEND_API_KEY') ?? '',
}));
