// POST /api/admin/bookings/[id]/move-notified — staff told a moved guest
// about their new bed some other way (LINE, a call, at the desk).
//
// The other way a move notice closes is a fresh check-in email; this is for
// when the guest was reached without one. Just a log row — lib/move-notice
// treats any of these after the move as "the guest knows".
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()
  const { data: b } = await supabase.from('bookings').select('id, booking_ref').eq('id', id).maybeSingle()
  if (!b) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })
  await audit('booking.move.notified', { type: 'booking', id }, { booking_ref: b.booking_ref })
  return NextResponse.json({ ok: true })
}
