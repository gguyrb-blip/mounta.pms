// /api/admin/housekeeping/calendar — the cleaning roster for every property,
// day by day.
//
// GET   ?from=YYYY-MM-DD&to=YYYY-MM-DD  → one cell per (day, property)
// PATCH { property_id, day, ...fields }  → save the manual half of a cell
//
// The room numbers are DERIVED, never stored: a hand-copied "OUT: 109 111" is
// wrong the moment a booking is moved, and staff would have no way of knowing.
// Only what no booking can tell us — who cleans, the linen run, a note — is
// written down.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { NOT_A_STAY } from '@/lib/booking-status'
import { cleanRequests } from '@/lib/special-requests'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Bed code, else key box, else room number — what the sheet already calls it. */
function unitLabel(b: any): string {
  const u = b.beds?.bed_code || b.rooms?.key_box_number || b.rooms?.room_number || '—'
  // Hatyai sells the whole house as one room named WHOLE, which is a database
  // name, not something to hand a housekeeper.
  return u === 'WHOLE' ? 'ทั้งหลัง' : u
}

/** "109" before "111", and "Double" after both. */
function byUnit(a: string, b: string): number {
  const na = Number(a), nb = Number(b)
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb
  if (Number.isFinite(na)) return -1
  if (Number.isFinite(nb)) return 1
  return a.localeCompare(b)
}

function daysBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10))
  }
  return out.slice(0, 120)
}

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const u = req.nextUrl
  const from = u.searchParams.get('from')
  const to = u.searchParams.get('to')
  if (!from || !to) return NextResponse.json({ error: 'from and to required' }, { status: 400 })

  const supabase = await createClient()
  const days = daysBetween(from, to)
  if (!days.length) return NextResponse.json({ error: 'ช่วงวันที่ไม่ถูกต้อง' }, { status: 400 })
  const dayAfter = new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

  const [{ data: props }, { data: bookings }, { data: saved }, { data: hks }] = await Promise.all([
    supabase.from('properties').select('id, name').order('name'),
    // Anything touching the window: a stay that spans it has no arrival or
    // departure inside it but still means the property is occupied.
    //
    // gte, not gt: a booking checking out on the FIRST day of the range is the
    // room that has to be cleaned that morning. The overlap idiom used for
    // clash detection excludes it, and would silently empty the first row.
    supabase.from('bookings')
      .select('id, booking_ref, property_id, check_in_date, check_out_date, status, num_guests, ota_guest_name, special_requests, guests(full_name), rooms(room_number, key_box_number), beds(bed_code)')
      .not('status', 'in', NOT_A_STAY)
      .lt('check_in_date', dayAfter).gte('check_out_date', from),
    supabase.from('housekeeping_days').select('property_id, day, housekeeper, linen, note')
      .gte('day', from).lte('day', to),
    supabase.from('housekeepers').select('name, active, property_ids').eq('active', true).order('name'),
  ])

  const savedBy = new Map((saved ?? []).map((s: any) => [`${s.property_id}|${s.day}`, s]))
  const rows = (bookings ?? []) as any[]

  const cells = days.map(day => ({
    day,
    properties: (props ?? []).map((p: any) => {
      const mine = rows.filter(b => b.property_id === p.id)
      const s = savedBy.get(`${p.id}|${day}`)
      const guestOf = (b: any) => b.guests?.full_name || b.ota_guest_name || '—'
      // A late check-out or an extra bed changes what the housekeeper does
      // with that room, so each unit carries its booking's requests.
      const unitOf = (b: any) => ({ unit: unitLabel(b), ref: b.booking_ref, id: b.id, guest: guestOf(b), requests: cleanRequests(b.special_requests) })
      return {
        property_id: p.id,
        outs: mine.filter(b => b.check_out_date === day)
          .map(unitOf)
          .sort((a, b) => byUnit(a.unit, b.unit)),
        ins: mine.filter(b => b.check_in_date === day)
          .map(unitOf)
          .sort((a, b) => byUnit(a.unit, b.unit)),
        // Staying over: no turnover, but a room with a guest in it — the
        // housekeeper needs the number as much as a turnover's, for towels,
        // bins and a tidy-up if asked.
        stays: mine.filter(b => b.check_in_date < day && b.check_out_date > day)
          .map(unitOf)
          .sort((a, b) => byUnit(a.unit, b.unit)),
        staying: mine.filter(b => b.check_in_date < day && b.check_out_date > day).length,
        housekeeper: s?.housekeeper ?? '',
        linen: s?.linen ?? '',
        note: s?.note ?? '',
      }
    }),
  }))

  return NextResponse.json({
    properties: (props ?? []).map((p: any) => ({ id: p.id, name: p.name })),
    days: cells,
    housekeepers: (hks ?? []).map((h: any) => h.name),
  })
}

export async function PATCH(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json().catch(() => ({}))
  const propertyId = String(body?.property_id ?? '')
  const day = String(body?.day ?? '')
  if (!propertyId || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return NextResponse.json({ error: 'property_id and day required' }, { status: 400 })
  }

  // Only the fields actually sent, so saving a note cannot blank a name typed
  // on another device a second earlier.
  const patch: Record<string, unknown> = { property_id: propertyId, day, updated_at: new Date().toISOString() }
  for (const f of ['housekeeper', 'linen', 'note'] as const) {
    if (f in body) patch[f] = String(body[f] ?? '').trim() || null
  }

  const supabase = await createClient()
  const { error } = await supabase.from('housekeeping_days')
    .upsert(patch, { onConflict: 'property_id,day' })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
