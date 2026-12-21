// GET /api/admin/tm30/guests?property_id=…&from=YYYY-MM-DD&to=YYYY-MM-DD&field=checkin|checkout
// Returns foreign-guest rows (from the online check-in form) mapped to TM30 fields.
// Staff review/fix them in the preview, then POST to /api/admin/tm30/export.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { splitName, fmtDMY, normGender, resolveNationality } from '@/lib/tm30/export'
import { NOT_A_STAY } from '@/lib/booking-status'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard

  const from = req.nextUrl.searchParams.get('from')
  const to = req.nextUrl.searchParams.get('to')
  const field = req.nextUrl.searchParams.get('field') === 'checkout' ? 'check_out_date' : 'check_in_date'
  // TM-30 is filed per property — each one has its own registered address and
  // its own submission. Returning both properties' guests in one list is a filing
  // error waiting to happen.
  const propertyId = req.nextUrl.searchParams.get('property_id')
  if (!from || !to) return NextResponse.json({ error: 'from & to required' }, { status: 400 })

  const supabase = await createClient()

  // 1) Bookings in range (exclude cancelled / no-show)
  let bq = supabase
    .from('bookings')
    .select('id, booking_ref, check_in_date, check_out_date, status, num_guests, actual_check_in_at')
    .gte(field, from)
    .lte(field, to)
    .not('status', 'in', NOT_A_STAY)
    .order(field)
  if (propertyId) bq = bq.eq('property_id', propertyId)
  const { data: bookings, error: bErr } = await bq
  if (bErr) return NextResponse.json({ error: bErr.message }, { status: 500 })

  const ids = (bookings ?? []).map((b) => b.id)
  const bById = new Map((bookings ?? []).map((b) => [b.id, b]))
  if (ids.length === 0) return NextResponse.json({ rows: [], count: 0 })

  // 2) Guests submitted via the online check-in form for those bookings
  const { data: guests, error: gErr } = await supabase
    .from('booking_guests')
    .select('booking_id, guest_index, full_name, gender, nationality, date_of_birth, passport_number, phone, is_primary')
    .in('booking_id', ids)
    .order('booking_id')
    .order('guest_index')
  if (gErr) return NextResponse.json({ error: gErr.message }, { status: 500 })

  const rows = (guests ?? []).map((g) => {
    const bk = bById.get(g.booking_id)
    const name = splitName(g.full_name ?? '')
    const code = resolveNationality(g.nationality)
    return {
      booking_ref: bk?.booking_ref ?? '',
      guest_index: g.guest_index,
      is_primary: g.is_primary,
      first_name: name.first,
      middle_name: name.middle,
      last_name: name.last,
      gender: normGender(g.gender),
      passport_no: g.passport_number ?? '',
      nationality: code,                       // resolved ICAO code ('' if unknown)
      nationality_raw: g.nationality ?? '',    // what the guest typed (for reference)
      birth_date: fmtDMY(g.date_of_birth),
      checkout_date: fmtDMY(bk?.check_out_date),
      phone: g.is_primary ? (g.phone ?? '') : '',
    }
  })

  // ── Who is NOT on this list, and should be ──────────────────────────
  //
  // The rows above are built from booking_guests, so a booking with no
  // registration at all contributes nothing and simply is not here. That is
  // the one case this page exists to catch, and it was the one case it could
  // not show: four guests checked in with a signature, a door code and an
  // empty register, and nobody knew until someone opened a booking by hand
  // weeks later.
  //
  // A stay that has started and has fewer cards than people is a hole in the
  // register — reported beside the export rather than left for whoever
  // happens to look.
  const filed = new Map<string, number>()
  for (const g of guests ?? []) filed.set(g.booking_id, (filed.get(g.booking_id) ?? 0) + 1)

  const missing = (bookings ?? [])
    .map((b) => ({
      booking_ref: b.booking_ref,
      check_in_date: b.check_in_date,
      expected: b.num_guests ?? 1,
      registered: filed.get(b.id) ?? 0,
      // A booking whose guests have not arrived yet is not late, it is early.
      arrived: !!b.actual_check_in_at,
    }))
    .filter((m) => m.arrived && m.registered < m.expected)
    .sort((a, b) => a.check_in_date.localeCompare(b.check_in_date))

  return NextResponse.json({
    rows,
    count: rows.length,
    missing,
    missing_guests: missing.reduce((n, m) => n + (m.expected - m.registered), 0),
  })
}
