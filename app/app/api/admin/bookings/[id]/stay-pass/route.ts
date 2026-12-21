// POST /api/admin/bookings/[id]/stay-pass — the guest-facing pass link, minting
// the booking's token if it has none.
//
// Separate from send-form, which mints the same token but ALSO stamps
// checkin_form_sent_at. That stamp means "the form went to the guest", and
// pressing it just to get a pass link would put a booking checked in at the
// desk into an "awaiting guest" state it was never in.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { ensureStayToken } from '@/lib/stay-pass-token'
import { APP_URL } from '@/lib/app-url'

interface Params { params: Promise<{ id: string }> }

export async function POST(_req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()

  const token = await ensureStayToken(supabase, id)
  if (!token) return NextResponse.json({ error: 'สร้างลิงก์ไม่สำเร็จ — ไม่พบการจอง' }, { status: 404 })

  return NextResponse.json({ token, url: `${APP_URL}/stay/pass/${token}` })
}
