// lib/auth.ts — SERVER-ONLY auth helpers (API routes + Server Components)
// Do NOT import this in 'use client' files.
// Import types from lib/auth-types.ts instead.
import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { createClient as createServiceClient } from '@supabase/supabase-js'

export type { PermissionKey, StaffRole, StaffSession } from './auth-types'
export { PERMISSION_KEYS, ROLE_DEFAULT_PERMISSIONS } from './auth-types'

import type { PermissionKey, StaffRole, StaffSession } from './auth-types'
import { ROLE_DEFAULT_PERMISSIONS } from './auth-types'

// ─── SSR Supabase client (reads session from cookies) ────────────────
export async function createAuthClient() {
  const cookieStore = await cookies()
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll() },
        setAll(toSet: { name: string; value: string; options: CookieOptions }[]) {
          try { toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options)) }
          catch { /* called from server component — ignore */ }
        },
      },
    }
  )
}

// ─── Service-role client (bypasses RLS) — server-only ────────────────
export function createAdminClient() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}

// ─── Get current logged-in staff (null if not logged in) ─────────────
export async function getCurrentStaff(): Promise<StaffSession | null> {
  const supa = await createAuthClient()
  const { data: { user } } = await supa.auth.getUser()
  if (!user) return null

  const admin = createAdminClient()
  const { data: staff } = await admin
    .from('staff')
    .select('id, email, full_name, role, permissions, property_ids, active')
    .eq('id', user.id)
    .maybeSingle()

  if (!staff || !staff.active) return null

  const perms: Partial<Record<PermissionKey, boolean>> =
    (staff.permissions && Object.keys(staff.permissions).length > 0)
      ? staff.permissions
      : ROLE_DEFAULT_PERMISSIONS[staff.role as StaffRole]

  return {
    id: staff.id,
    email: staff.email,
    full_name: staff.full_name,
    role: staff.role,
    permissions: perms,
    property_ids: staff.property_ids ?? [],
    active: staff.active,
  }
}

// Check if a staff session has a given permission key
export function hasPermission(staff: StaffSession | null, key: PermissionKey): boolean {
  if (!staff || !staff.active) return false
  if (staff.role === 'owner') return true
  return staff.permissions?.[key] === true
}

// ─── Log activity (fire-and-forget) ──────────────────────────────────
export async function logActivity(
  staff: { id?: string; email?: string } | null,
  action: string,
  target?: { type?: string; id?: string },
  meta?: Record<string, unknown>,
  req?: { ip?: string; userAgent?: string }
) {
  try {
    const admin = createAdminClient()
    await admin.from('staff_activity_log').insert({
      staff_id: staff?.id ?? null,
      staff_email: staff?.email ?? null,
      action,
      target_type: target?.type ?? null,
      target_id: target?.id ?? null,
      meta: meta ?? {},
      ip_address: req?.ip ?? null,
      user_agent: req?.userAgent ?? null,
    })
  } catch (e) {
    console.error('[activity log]', e)
  }
}
