import { NextRequest, NextResponse } from 'next/server'
import { createAuthClient, createAdminClient, logActivity } from '@/lib/auth'

export async function POST(req: NextRequest) {
  const { email, password } = await req.json()
  if (!email || !password) {
    return NextResponse.json({ error: 'Email and password required' }, { status: 400 })
  }

  const supa = await createAuthClient()
  const { data, error } = await supa.auth.signInWithPassword({ email, password })

  if (error || !data.user) {
    return NextResponse.json({ error: error?.message ?? 'Invalid credentials' }, { status: 401 })
  }

  // Verify staff record exists & is active
  const admin = createAdminClient()
  const { data: staff } = await admin
    .from('staff')
    .select('id, email, full_name, role, active')
    .eq('id', data.user.id)
    .maybeSingle()

  if (!staff) {
    await supa.auth.signOut()
    return NextResponse.json({ error: 'No staff profile linked to this account' }, { status: 403 })
  }
  if (!staff.active) {
    await supa.auth.signOut()
    return NextResponse.json({ error: 'Account is disabled. Contact your administrator.' }, { status: 403 })
  }

  // Touch last_login_at + log
  await admin.from('staff').update({ last_login_at: new Date().toISOString() }).eq('id', staff.id)
  await logActivity(
    { id: staff.id, email: staff.email },
    'login',
    undefined,
    { role: staff.role },
    {
      ip: req.headers.get('x-forwarded-for') ?? undefined,
      userAgent: req.headers.get('user-agent') ?? undefined,
    }
  )

  return NextResponse.json({ ok: true, staff: { id: staff.id, full_name: staff.full_name, role: staff.role } })
}
