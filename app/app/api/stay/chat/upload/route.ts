// POST /api/stay/chat/upload { token, type, size, lang } — a one-time ticket for
// the guest's phone to put one photo or video straight into Storage. The file
// itself never comes through here (lib/chat-media.ts says why).
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { bookingForToken, chatClosedReason } from '@/lib/guest-chat'
import { refuseFile, uploadTicket } from '@/lib/chat-media'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const th = body?.lang == null || body.lang === 'th'
  const supabase = await createClient()
  const b = await bookingForToken(supabase, String(body?.token ?? '').trim())
  if (!b) return NextResponse.json({ error: th ? 'ไม่พบข้อมูลการเข้าพัก' : 'Stay not found' }, { status: 404 })
  if (chatClosedReason(b)) return NextResponse.json({ error: th ? 'แชทปิดแล้ว' : 'The chat is closed' }, { status: 410 })
  const no = refuseFile(String(body?.type ?? ''), Number(body?.size ?? 0))
  if (no) return NextResponse.json({ error: th ? no.th : no.en }, { status: 400 })
  try {
    return NextResponse.json(await uploadTicket(supabase, b.id, String(body.type)))
  } catch (e) {
    console.error('[chat] upload ticket', e)
    return NextResponse.json({ error: th ? 'อัปโหลดไม่สำเร็จ ลองใหม่อีกครั้ง' : 'Upload failed — please try again' }, { status: 500 })
  }
}
