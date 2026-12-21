import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient, getCurrentStaff, logActivity } from '@/lib/auth'

// PATCH /api/admin/staff/[id] — update staff (role, permissions, active, password)
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const me = await getCurrentStaff()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (me.role !== 'owner') {
    return NextResponse.json({ error: 'Only owners can modify staff accounts' }, { status: 403 })
  }

  const { id } = await ctx.params
  const body = await req.json()
  const { full_name, phone, role, permissions, property_ids, active, password } = body

  const admin = createAdminClient()

  // 1. Update auth user (email/password) if password supplied
  if (password) {
    if (password.length < 8) {
      return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 })
    }
    const { error: authErr } = await admin.auth.admin.updateUserById(id, { password })
    if (authErr) return NextResponse.json({ error: authErr.message }, { status: 500 })
  }

  // 2. Update staff profile
  const patch: Record<string, unknown> = {}
  if (full_name !== undefined)   patch.full_name = full_name
  if (phone !== undefined)       patch.phone = phone || null
  if (role !== undefined) {
    if (!['owner', 'manager', 'staff', 'housekeeper'].includes(role)) {
      return NextResponse.json({ error: 'Invalid role' }, { status: 400 })
    }
    patch.role = role
  }
  if (permissions !== undefined)  patch.permissions = permissions
  if (property_ids !== undefined) patch.property_ids = property_ids
  if (active !== undefined)       patch.active = !!active

  if (Object.keys(patch).length > 0) {
    const { error } = await admin.from('staff').update(patch).eq('id', id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  }

  await logActivity(me, 'staff.update', { type: 'staff', id }, { fields: Object.keys(patch), password_changed: !!password })
  return NextResponse.json({ ok: true })
}

// DELETE /api/admin/staff/[id] — delete (owners only, can't delete self)
export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const me = await getCurrentStaff()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (me.role !== 'owner') {
    return NextResponse.json({ error: 'Only owners can delete staff accounts' }, { status: 403 })
  }

  const { id } = await ctx.params
  if (id === me.id) {
    return NextResponse.json({ error: 'You cannot delete your own account' }, { status: 400 })
  }

  const admin = createAdminClient()
  const { error } = await admin.auth.admin.deleteUser(id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await logActivity(me, 'staff.delete', { type: 'staff', id })
  return NextResponse.json({ ok: true })
}
