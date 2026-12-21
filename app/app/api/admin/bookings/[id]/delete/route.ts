// POST /api/admin/bookings/[id]/delete — HARD delete a booking (e.g. a phantom
// or test reservation). This is different from the Cancel flow (which only sets
// status='cancelled'). booking_guests + payments cascade; expenses / payment_intents
// are SET NULL; lockers have no cascade so we clear them first.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'
import { syncBedStatus } from '@/lib/bed-status'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string }> }

export async function POST(_req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()

  // Keep a record of what vanished — after the delete there is nothing left to
  // reconstruct it from, so the log is the only trace. It is also what stops the
  // iCal sync putting the booking straight back: a cancelled row acts as a
  // suppression marker, but a hard delete leaves none, and staff were deleting
  // the same imported stay seven times over.
  const { data: doomed } = await supabase.from('bookings')
    .select('booking_ref, property_id, room_id, bed_id, ical_uid, booking_source, check_in_date, check_out_date, status, total_amount, ota_guest_name')
    .eq('id', id).maybeSingle()

  // Release any locker that points at this booking (FK has no ON DELETE).
  await supabase.from('lockers').update({ booking_id: null, status: 'available' }).eq('booking_id', id)

  const bedId = (doomed as { bed_id?: string | null } | null)?.bed_id ?? null
  const { error } = await supabase.from('bookings').delete().eq('id', id)
  // The booking is gone; the bed it held has to stop looking occupied.
  if (!error) await syncBedStatus(supabase, bedId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await audit('booking.hard_delete', { type: 'booking', id }, { ...doomed })
  return NextResponse.json({ ok: true })
}
