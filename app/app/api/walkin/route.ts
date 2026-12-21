// POST /api/walkin — create a booking from the lobby kiosk's walk-in flow.
//
// This writes a real booking, and sets `payment_status: 'paid'` for any method
// other than cash. It had no authentication of any kind: the kiosk pages were
// public, so the whole internet could POST here and book a bed marked paid
// without paying. middleware.ts now refuses the route without a staff cookie,
// and this check is the one that actually verifies the session — the
// middleware only looks for a cookie's existence, which is cheap at the edge
// and not proof of anything.
import { HOLD_COLUMNS, holdsBetween } from '@/lib/stay-hold'
import { NextRequest, NextResponse } from 'next/server'
import { syncBedStatus } from '@/lib/bed-status'
import { createClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/require-permission'
import type { WalkInState } from '@/lib/types'
import { nextBookingRef } from '@/lib/booking-ref'

export async function POST(req: NextRequest) {
  // 'bookings' rather than 'walkins': this creates a booking, and the people
  // who staff the desk are the people who already hold that permission.
  const guard = await requirePermission('bookings'); if (guard) return guard

  const body: WalkInState = await req.json()
  const supabase = await createClient()

  const { data: property } = await supabase
    .from('properties')
    .select('id')
    .eq('slug', 'thungsao')
    .single()

  if (!property) return NextResponse.json({ error: 'Property not found' }, { status: 404 })

  // Availability guard — refuse an already-taken room/bed for these dates (overlap =
  // existing.check_in < new.check_out AND existing.check_out > new.check_in).
  if (body.checkInDate && body.checkOutDate && (body.selectedBedId || body.selectedRoomId)) {
    const { data: overlapping } = await supabase.from('bookings')
      .select(`room_id, bed_id, booking_ref, ${HOLD_COLUMNS}`)
      .eq('property_id', property.id).neq('status', 'cancelled')
      .lt('check_in_date', body.checkOutDate).gt('check_out_date', body.checkInDate)
    // A guest checked out ahead of their dates no longer holds the unit (lib/stay-hold).
    const rows = ((overlapping ?? []) as any[]).filter(o => holdsBetween(o, body.checkInDate, body.checkOutDate)) as { room_id: string | null; bed_id: string | null; booking_ref: string }[]
    const clash = body.selectedBedId
      ? rows.find(o => o.bed_id === body.selectedBedId)
      : rows.find(o => o.room_id === body.selectedRoomId && !o.bed_id)
    if (clash) {
      return NextResponse.json({ error: `ห้อง/เตียงนี้เพิ่งถูกจอง (${clash.booking_ref}) กรุณาเลือกใหม่`, code: 'ROOM_UNAVAILABLE' }, { status: 409 })
    }
  }

  // Upsert guest
  const { data: guest, error: guestErr } = await supabase
    .from('guests')
    .insert({
      full_name: body.guestName,
      nationality: body.guestNationality || null,
      date_of_birth: body.guestDob || null,
      passport_number: body.passportNumber || null,
      phone: body.guestPhone || null,
      email: body.guestEmail || null,
      tm30_consent: body.tm30Consent,
    })
    .select()
    .single()

  if (guestErr) return NextResponse.json({ error: guestErr.message }, { status: 500 })

  // Generate booking ref — global SANN#####
  const ref = await nextBookingRef(supabase)

  const { data: booking, error: bookingErr } = await supabase
    .from('bookings')
    .insert({
      booking_ref: ref,
      property_id: property.id,
      guest_id: guest.id,
      room_id: body.selectedRoomId,
      bed_id: body.selectedBedId,
      check_in_date: body.checkInDate,
      check_out_date: body.checkOutDate,
      nights: body.nights,
      room_type: body.selectedRoomType,
      total_amount: body.totalAmount,
      paid_amount: body.paymentMethod !== 'cash' ? body.totalAmount : 0,
      payment_status: body.paymentMethod !== 'cash' ? 'paid' : 'pending',
      booking_source: 'walk_in',
      status: 'confirmed',
    })
    .select()
    .single()

  if (bookingErr) return NextResponse.json({ error: bookingErr.message }, { status: 500 })

  if (body.selectedBedId) {
    await syncBedStatus(supabase, body.selectedBedId)
  }

  return NextResponse.json({ booking })
}
