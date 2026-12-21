// lib/supabase/server.ts — Service-role Supabase client for admin APIs.
//
// IMPORTANT: This bypasses RLS. Admin APIs are gated by middleware.ts which
// verifies the user's session before any /api/admin/* route runs.
//
// Why NOT createServerClient with cookies? When a user is logged in, their
// JWT in cookies overrides the service_role apikey, so RLS kicks in and
// queries can silently return empty/filtered results. Using plain service
// role ensures admin operations always see the full data.
import { createClient as createSupabaseClient } from '@supabase/supabase-js'

export async function createClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}
