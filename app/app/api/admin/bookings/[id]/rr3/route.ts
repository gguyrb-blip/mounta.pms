// GET /api/admin/bookings/[id]/rr3 — the data behind a ร.ร.3 card.
//
// บัตรทะเบียนผู้พัก, the guest registration card every licensed hotel in
// Thailand keeps under the Hotel Act B.E. 2547. One card per guest, signed by
// them, held by the hotel and produced when an officer asks.
//
// The system already collects almost all of it at check-in — name, nationality,
// document number, date of birth, dates, unit, and the guest's own signature
// off the form. It has simply never been arranged into the shape an inspector
// recognises. This does that arranging and nothing else: no new field is asked
// of a guest who has already been asked.
//
// WHAT IS NOT HERE. Address, occupation and where the guest came from or is
// going next are on the traditional card and are not collected anywhere in
// this system. They are returned as empty so the printed card carries ruled
// lines for them rather than silently dropping rows an officer expects to see.
import { createHash } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */

interface Params { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()

  const { data: b } = await supabase.from('bookings')
    .select('id, booking_ref, ota_reservation_number, booking_source, check_in_date, check_out_date, actual_check_in_at, actual_check_out_at, num_guests, nights, status, digital_signature, rules_accepted_at, checkin_form_completed_at, ota_guest_name, guest_address, guest_occupation, arriving_from, going_to, room_id, bed_id, guests(full_name, nationality, passport_number, date_of_birth, gender, phone, email), rooms(room_number, key_box_number), properties(name, address, phone)')
    .eq('id', id).maybeSingle()
  if (!b) return NextResponse.json({ error: 'Booking not found' }, { status: 404 })
  const bk = b as any

  const { data: regs } = await supabase.from('booking_guests')
    .select('guest_index, full_name, nationality, passport_number, date_of_birth, gender, phone, email, is_primary')
    .eq('booking_id', id).order('guest_index')

  const bedCode = bk.bed_id
    ? (await supabase.from('beds').select('bed_code').eq('id', bk.bed_id).maybeSingle()).data?.bed_code ?? null
    : null
  const unit = bedCode
    ? `เตียง ${bedCode}`
    : (bk.rooms?.key_box_number?.trim() || (bk.rooms?.room_number === 'WHOLE' ? 'ทั้งหลัง' : bk.rooms?.room_number) || '—')

  // The lead guest's own registration if there is one, else the booking's
  // guest record — a booking staff checked in by hand has the second and not
  // the first, and a card with no name on it is no use to anybody.
  const rows = (regs ?? []) as any[]
  const lead = rows.find(g => g.is_primary) ?? rows[0] ?? null
  const fallback = bk.guests
    ? { ...bk.guests, guest_index: 1, is_primary: true }
    : { full_name: bk.ota_guest_name ?? null, guest_index: 1, is_primary: true }

  const people = (rows.length ? rows : [fallback]).map((g: any, i: number) => ({
    index: g.guest_index ?? i + 1,
    full_name: g.full_name ?? null,
    nationality: g.nationality ?? null,
    document_number: g.passport_number ?? null,
    date_of_birth: g.date_of_birth ?? null,
    gender: g.gender ?? null,
    phone: g.phone ?? (g.is_primary ? bk.guests?.phone ?? null : null),
    // From the lead guest's page of the check-in form (one answer per stay);
    // blank prints as a ruled line to fill in.
    address: g.is_primary || i === 0 ? bk.guest_address ?? null : null,
    occupation: g.is_primary || i === 0 ? bk.guest_occupation ?? null : null,
    arriving_from: bk.arriving_from ?? null,
    going_to: bk.going_to ?? null,
  }))

  return NextResponse.json({
    booking: {
      id: bk.id,
      ref: bk.booking_ref,
      ota_ref: bk.ota_reservation_number ?? null,
      source: bk.booking_source ?? null,
      check_in: bk.check_in_date,
      check_out: bk.check_out_date,
      actual_check_in_at: bk.actual_check_in_at ?? null,
      nights: bk.nights ?? null,
      guests: bk.num_guests ?? people.length,
      unit,
      status: bk.status,
    },
    property: {
      name: bk.properties?.name ?? '—',
      address: bk.properties?.address ?? '',
      phone: bk.properties?.phone ?? '',
    },
    people,
    // Drawn once on the check-in form and stored as a data URL. A booking
    // checked in at the desk has none, and the card prints a blank signature
    // box for the guest to sign in person.
    signature: bk.digital_signature ?? null,
    // When they signed, and a fingerprint of what they drew.
    //
    // A signature printed on paper with nothing beside it cannot be traced
    // back to anything. The Electronic Transactions Act B.E. 2544 gives an
    // electronic signature effect where the method identifies the signatory
    // and is reliable for the purpose — so the card states that this one is
    // electronic, when it was captured, and a short hash of the stored image.
    // Anyone holding the card and the record can recompute that hash and see
    // they match; a card carrying a signature that was never in the system
    // will not.
    signed_at: bk.digital_signature
      ? (bk.checkin_form_completed_at ?? bk.rules_accepted_at ?? null)
      : null,
    signature_ref: bk.digital_signature
      ? createHash('sha256').update(String(bk.digital_signature)).digest('hex').slice(0, 10).toUpperCase()
      : null,
    lead_name: lead?.full_name ?? bk.guests?.full_name ?? bk.ota_guest_name ?? null,
  })
}
