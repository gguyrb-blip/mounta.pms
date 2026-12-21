import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient, getCurrentStaff, logActivity, ROLE_DEFAULT_PERMISSIONS, StaffRole } from '@/lib/auth'

// GET /api/admin/staff — list all staff (owners + managers only)
export async function GET() {
  const me = await getCurrentStaff()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (me.role !== 'owner' && me.role !== 'manager') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const admin = createAdminClient()
  const { data, error } = await admin
    .from('staff')
    .select('id, full_name, email, phone, role, permissions, property_ids, active, last_login_at, created_at')
    .order('created_at', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ staff: data ?? [] })
}

// POST /api/admin/staff — create new staff (owners only)
export async function POST(req: NextRequest) {
  const me = await getCurrentStaff()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (me.role !== 'owner') {
    return NextResponse.json({ error: 'Only owners can create staff accounts' }, { status: 403 })
  }

  const body = await req.json()
  const { email, password, full_name, phone, role, property_ids, permissions } = body
  if (!email || !password || !full_name || !role) {
    return NextResponse.json({ error: 'email, password, full_name, role are required' }, { status: 400 })
  }
  if (!['owner', 'manager', 'staff', 'housekeeper'].includes(role)) {
    return NextResponse.json({ error: 'Invalid role' }, { status: 400 })
  }
  if (password.length < 8) {
    return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 })
  }

  const admin = createAdminClient()

  // 1. Create auth user (auto-confirmed since admin is creating)
  const { data: created, error: authErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name },
  })
  if (authErr || !created.user) {
    return NextResponse.json({ error: authErr?.message || 'Failed to create user' }, { status: 500 })
  }

  // 2. Insert staff profile row
  const defaultPerms = ROLE_DEFAULT_PERMISSIONS[role as StaffRole]
  const { error: staffErr } = await admin.from('staff').insert({
    id: created.user.id,
    full_name,
    email,
    phone: phone || null,
    role,
    permissions: permissions ?? defaultPerms,
    property_ids: property_ids ?? [],
    active: true,
  })

  if (staffErr) {
    // Roll back the auth user if profile creation failed
    await admin.auth.admin.deleteUser(created.user.id)
    return NextResponse.json({ error: staffErr.message }, { status: 500 })
  }

  await logActivity(me, 'staff.create', { type: 'staff', id: created.user.id }, { email, role })
  return NextResponse.json({ ok: true, id: created.user.id })
}
