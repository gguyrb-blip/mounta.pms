// POST /api/admin/bookings/[id]/checkin-email — send the guest the email that
// carries their codes, on demand.
//
// That email only ever left through the guest's own self check-in, at the one
// moment it completed. Every other way a stay begins — staff checking someone
// in at the desk, a guest who finished paying two days early and so was never
// issued a code, a mail that bounced — ends with codes in the system and a
// guest who has never been told them. There was no second chance.
//
// The email itself is built in lib/checkin-email.ts, shared with the online
// check-in form, which now sends it when it issues the code.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff } from '@/lib/auth'
import { audit } from '@/lib/audit'
import { sendCheckinEmail } from '@/lib/checkin-email'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface Params { params: Promise<{ id: string }> }

export async function POST(req: NextRequest, { params }: Params) {
  const guard = await requirePermission('bookings'); if (guard) return guard
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const supabase = await createClient()

  const r = await sendCheckinEmail(supabase, id, {
    email: body.email ?? null,
    lang: body.lang ?? null,
    sentBy: await getCurrentStaff().then(x => x?.email ?? null).catch(() => null),
  })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })

  await audit('booking.checkin_email', { type: 'booking', id },
    { booking_ref: r.bookingRef, to: r.to, bookings: r.bookings, door_code: r.doorCode, boxes: r.boxes })

  return NextResponse.json({ ok: true, to: r.to, lang: r.lang, bookings: r.bookings, boxes: r.boxes, doorCode: r.doorCode })
}
