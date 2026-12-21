// lib/require-staff.ts — auth guard for admin API routes (server-only)
// Usage at the top of every /api/admin/* handler:
//   const guard = await requireStaff(); if (guard) return guard
//
// This validates the Supabase session JWT (via getCurrentStaff → auth.getUser())
// AND confirms the user is an active staff member. Without this, routes that use
// the service-role client would be reachable by anyone who forges a session cookie.
import { NextResponse } from 'next/server'
import { getCurrentStaff } from './auth'

export async function requireStaff(): Promise<NextResponse | null> {
  try {
    const staff = await getCurrentStaff()
    if (!staff) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    return null
  } catch {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
}
