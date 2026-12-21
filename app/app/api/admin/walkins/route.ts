import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json()
  const {
    property_id, room_id, check_in_date, check_out_date, nights, room_type,
    num_guests, total_amount, paid_amount, payment_method,
    guest_name, nationality, phone, email, passport_number, internal_notes,
  } = body

  if (!property_id || !guest_name || !check_in_date || !check_out_date) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  const supabase = await createClient()

  // Create guest record
  const { data: guest, error: gErr } = await supabase
    .from('guests')
    .insert({
      full_name: guest_name,
      nationality: nationality || null,
      phone: phone || null,
      email: email || null,
      passport_number: passport_number || null,
      tm30_consent: false,
    })
    .select('id')
    .single()

  if (gErr || !guest) {
    return NextResponse.json({ error: gErr?.message ?? 'Failed to create guest' }, { status: 500 })
  }

  // Generate booking ref
  const ts = Date.now().toString(36).toUpperCase().slice(-6)
  const booking_ref = `BK-WLK-${ts}`

  const { data: booking, error: bErr } = await supabase
    .from('bookings')
    .insert({
      booking_ref,
      property_id,
      room_id: room_id || null,
      guest_id: guest.id,
      check_in_date,
      check_out_date,
      nights,
      room_type: room_type || null,
      num_guests: num_guests ?? 1,
      total_amount: total_amount ?? 0,
      paid_amount: paid_amount ?? 0,
      payment_status: 'paid',
      booking_source: 'walk_in',
      status: 'confirmed',
      internal_notes: internal_notes || null,
    })
    .select('id, booking_ref')
    .single()

  if (bErr || !booking) {
    return NextResponse.json({ error: bErr?.message ?? 'Failed to create booking' }, { status: 500 })
  }

  await audit('booking.create', { type: 'booking', id: booking.id }, {
    refs: [booking.booking_ref], check_in: check_in_date, check_out: check_out_date, source: 'walk_in',
  })
  return NextResponse.json({ booking_ref: booking.booking_ref, id: booking.id })
}
