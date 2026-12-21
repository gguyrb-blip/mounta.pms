// POST /api/clean/login — housekeeper PIN login
// Body: { pin: "1234" }
// On success: sets httpOnly cookie `hk_session` with housekeeper_id
// Rate-limit: max 5 failed attempts per IP per 10 minutes

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

const MAX_FAILED_ATTEMPTS = 5
const LOCKOUT_WINDOW_MIN  = 10

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const pin: string = (body?.pin ?? '').toString().trim()

  if (!/^[0-9]{4}$/.test(pin)) {
    return NextResponse.json({ error: 'กรุณาใส่รหัส 4 หลัก' }, { status: 400 })
  }

  const supabase = await createClient()
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
        ?? req.headers.get('x-real-ip')
        ?? 'unknown'
  const ua = req.headers.get('user-agent') ?? null

  // Check rate limit (failed attempts from same IP within window)
  const since = new Date(Date.now() - LOCKOUT_WINDOW_MIN * 60_000).toISOString()
  const { count: failedRecent } = await supabase
    .from('housekeeper_login_attempts')
    .select('id', { count: 'exact', head: true })
    .eq('ip_address', ip)
    .eq('success', false)
    .gte('created_at', since)

  if ((failedRecent ?? 0) >= MAX_FAILED_ATTEMPTS) {
    return NextResponse.json({
      error: `ใส่รหัสผิดหลายครั้งเกินไป กรุณารออีก ${LOCKOUT_WINDOW_MIN} นาที`,
    }, { status: 429 })
  }

  // Look up housekeeper by PIN
  const { data: hk } = await supabase
    .from('housekeepers')
    .select('id, name, active, property_ids')
    .eq('pin', pin)
    .maybeSingle()

  // Log attempt (regardless of success)
  await supabase.from('housekeeper_login_attempts').insert({
    pin_tried: pin,
    ip_address: ip,
    user_agent: ua,
    success: !!(hk && hk.active),
  })

  if (!hk || !hk.active) {
    return NextResponse.json({ error: 'รหัสไม่ถูกต้อง' }, { status: 401 })
  }

  // Set session cookie (httpOnly, 12 hours)
  const res = NextResponse.json({
    ok: true,
    housekeeper: { id: hk.id, name: hk.name, property_ids: hk.property_ids ?? [] },
  })
  res.cookies.set('hk_session', hk.id, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 12 * 60 * 60, // 12 hours
  })
  return res
}
