// POST /api/admin/chat/<bookingId>/upload { type, size } — a one-time ticket for
// the desk to put one photo or video straight into Storage for this thread.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff } from '@/lib/auth'
import { chatClosedReason, chatScope } from '@/lib/guest-chat'
import { refuseFile, uploadTicket } from '@/lib/chat-media'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const supabase = await createClient()
  const { data: b } = await supabase.from('bookings').select('id, property_id, status, check_in_date, check_out_date').eq('id', id).maybeSingle()
  const scope = chatScope(await getCurrentStaff().catch(() => null))
  if (!b || (scope && !scope.includes(b.property_id))) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })
  if (chatClosedReason(b)) return NextResponse.json({ error: 'แชทปิดแล้ว' }, { status: 410 })
  const no = refuseFile(String(body?.type ?? ''), Number(body?.size ?? 0))
  if (no) return NextResponse.json({ error: no.th }, { status: 400 })
  try {
    return NextResponse.json(await uploadTicket(supabase, b.id, String(body.type)))
  } catch (e) {
    return NextResponse.json({ error: `อัปโหลดไม่สำเร็จ: ${e instanceof Error ? e.message : e}` }, { status: 500 })
  }
}
