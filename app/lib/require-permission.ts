// lib/require-permission — the API half of a page permission (server-only).
//
// Usage at the top of a handler, in place of requireStaff:
//   const guard = await requirePermission('accounting'); if (guard) return guard
//
// requireStaff only asks whether someone is signed-in staff, which every
// housekeeper is. Hiding the Accounting link while /api/admin/accounting still
// answers means the P&L is one URL away from anyone with a login — and the
// page it feeds was the one the owner thought they had closed.
import { NextResponse } from 'next/server'
import { getCurrentStaff } from './auth'
import { can } from './permissions'
import type { PermissionKey } from './auth-types'

export async function requirePermission(key: PermissionKey): Promise<NextResponse | null> {
  try {
    const staff = await getCurrentStaff()
    if (!staff) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!can(staff, key)) {
      // 403, not 404: the caller is known and the resource exists — they are
      // simply not allowed. The UI shows its own message and never relies on
      // reading this one.
      return NextResponse.json({ error: 'ไม่มีสิทธิ์เข้าถึงข้อมูลส่วนนี้' }, { status: 403 })
    }
    return null
  } catch {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
}
