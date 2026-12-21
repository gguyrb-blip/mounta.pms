// /api/admin/housekeeping/checkouts — check-out list for the cleaning roster.
// GET   ?property_id=&from=YYYY-MM-DD&to=YYYY-MM-DD → bookings checking out in range
// PATCH { id, housekeeper }                          → assign a housekeeper name
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { NOT_A_STAY } from '@/lib/booking-status'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const u = req.nextUrl
  const propertyId = u.searchParams.get('property_id')
  const from = u.searchParams.get('from')
  const to = u.searchParams.get('to')

  const supabase = await createClient()
  let q = supabase.from('bookings')
    .select('id, booking_ref, check_in_date, check_out_date, booking_source, num_guests, ota_guest_name, housekeeper, guests(full_name), rooms(room_number, key_box_number), beds(bed_code, position)')
    .not('status', 'in', NOT_A_STAY)
    .order('check_out_date', { ascending: true })
  if (propertyId) q = q.eq('property_id', propertyId)
  if (from) q = q.gte('check_out_date', from)
  if (to) q = q.lte('check_out_date', to)
  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const checkouts = (data ?? []).map((b: any) => ({
    id: b.id,
    booking_ref: b.booking_ref,
    check_in_date: b.check_in_date,
    check_out_date: b.check_out_date,
    source: b.booking_source ?? 'direct',
    num_guests: b.num_guests ?? 1,
    guest: b.guests?.full_name || b.ota_guest_name || '—',
    // Which bed or room to strip — a housekeeper handed a list of names and
    // dates still has to look up every one of them to know where to go.
    unit: b.beds?.bed_code
      ? `${b.beds.bed_code}`
      : (b.rooms?.key_box_number || b.rooms?.room_number || '—'),
    unit_sub: b.beds?.bed_code
      ? (b.beds.position === 'upper' ? 'เตียงบน' : b.beds.position === 'lower' ? 'เตียงล่าง' : null)
      : (b.rooms?.key_box_number ? b.rooms.room_number : null),
    is_bed: !!b.beds?.bed_code,
    housekeeper: b.housekeeper || '',
  }))
  return NextResponse.json({ checkouts })
}

export async function PATCH(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json().catch(() => ({}))
  if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const supabase = await createClient()
  const { error } = await supabase.from('bookings')
    .update({ housekeeper: body.housekeeper ? String(body.housekeeper).trim() : null })
    .eq('id', body.id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
