// POST /api/agent/login — travel agent login with access code
// Body: { code }
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

const MAX_FAILS = 8
const WINDOW_MIN = 10

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const code = (body?.code ?? '').toString().trim().toUpperCase()
  if (!code) return NextResponse.json({ error: 'กรุณาใส่รหัสเข้าระบบ' }, { status: 400 })

  const supabase = await createClient()
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'

  // rate limit
  const since = new Date(Date.now() - WINDOW_MIN * 60_000).toISOString()
  const { count } = await supabase
    .from('agent_login_attempts')
    .select('id', { count: 'exact', head: true })
    .eq('ip_address', ip).eq('success', false).gte('created_at', since)
  if ((count ?? 0) >= MAX_FAILS) {
    return NextResponse.json({ error: `ใส่รหัสผิดหลายครั้ง กรุณารออีก ${WINDOW_MIN} นาที` }, { status: 429 })
  }

  const { data: agent } = await supabase
    .from('agents')
    .select('id, name, active, portal_enabled')
    .eq('access_code', code)
    .maybeSingle()

  await supabase.from('agent_login_attempts').insert({
    code_tried: code, ip_address: ip, success: !!(agent && agent.active && agent.portal_enabled),
  })

  if (!agent || !agent.active || !agent.portal_enabled) {
    return NextResponse.json({ error: 'รหัสไม่ถูกต้อง หรือยังไม่เปิดใช้งาน' }, { status: 401 })
  }

  const res = NextResponse.json({ ok: true, agent: { id: agent.id, name: agent.name } })
  res.cookies.set('ag_session', agent.id, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 12 * 60 * 60,
  })
  return res
}
