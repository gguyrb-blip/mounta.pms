// GET /api/admin/rooms/availability?property_id=&check_in=&check_out=[&exclude_booking_id=]
// Room/bed availability for a date range. A room with beds (the dorm) reports
// per-bed availability; a room without beds (private) is exclusive.
// Occupied = an overlapping non-cancelled booking:
//   existing.check_in_date < req.check_out  AND  existing.check_out_date > req.check_in
// exclude_booking_id lets an edit ignore the booking being changed.
import { HOLD_COLUMNS, holdsBetween } from '@/lib/stay-hold'
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { NOT_A_STAY } from '@/lib/booking-status'
import { closedUnitIds } from '@/lib/unit-closures'

interface OccRow { room_id: string | null; bed_id: string | null; booking_ref: string }

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const sp = req.nextUrl.searchParams
  const propertyId = sp.get('property_id')
  const checkIn = sp.get('check_in')
  const checkOut = sp.get('check_out')
  const exclude = sp.get('exclude_booking_id')
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })

  const datesValid = !!(checkIn && checkOut
    && /^\d{4}-\d{2}-\d{2}$/.test(checkIn) && /^\d{4}-\d{2}-\d{2}$/.test(checkOut) && checkOut > checkIn)

  const supabase = await createClient()
  const { data: rooms } = await supabase.from('rooms')
    .select('id, room_number, type, capacity, key_box_code, created_at')
    .eq('property_id', propertyId).eq('active', true).order('created_at')
  const roomIds = (rooms ?? []).map(r => r.id)

  const { data: beds } = roomIds.length
    ? await supabase.from('beds').select('id, room_id, bed_code, key_box_code, position')
        .in('room_id', roomIds).order('position')
    : { data: [] }

  // Overlapping bookings (only meaningful with a valid date range).
  let occ: OccRow[] = []
  if (datesValid) {
    let q = supabase.from('bookings')
      .select(`room_id, bed_id, booking_ref, ${HOLD_COLUMNS}`)
      .eq('property_id', propertyId).not('status', 'in', NOT_A_STAY)
      .lt('check_in_date', checkOut).gt('check_out_date', checkIn)
    if (exclude) q = q.neq('id', exclude)
    const { data } = await q
    // A guest checked out ahead of their dates no longer holds the unit (lib/stay-hold).
    occ = ((data ?? []) as any[]).filter(o => holdsBetween(o, checkIn, checkOut)) as OccRow[]
  }

  // Closed on the timeline for any night of the stay — shown as taken, with
  // the reason, so the picker cannot hand it out.
  const closed = datesValid
    ? await closedUnitIds(supabase, [...roomIds, ...(beds ?? []).map(b => b.id)], checkIn!, checkOut!)
    : new Set<string>()

  const roomTaken = new Map<string, string>()   // private room_id → booking_ref
  const bedTaken = new Map<string, string>()     // bed_id → booking_ref
  for (const o of occ) {
    if (o.bed_id) bedTaken.set(o.bed_id, o.booking_ref)
    else if (o.room_id) roomTaken.set(o.room_id, o.booking_ref)
  }
  const CLOSED = 'ปิดห้อง'
  for (const id of closed) {
    const isBed = (beds ?? []).some(b => b.id === id)
    if (isBed) { if (!bedTaken.has(id)) bedTaken.set(id, CLOSED) }
    else {
      if (!roomTaken.has(id)) roomTaken.set(id, CLOSED)
      // A closed dorm room closes its beds too.
      for (const b of (beds ?? []).filter(x => x.room_id === id)) if (!bedTaken.has(b.id)) bedTaken.set(b.id, CLOSED)
    }
  }

  const result = (rooms ?? []).map(r => {
    const roomBeds = (beds ?? []).filter(bd => bd.room_id === r.id)
    if (roomBeds.length > 0) {
      const bedList = roomBeds.map(bd => ({
        id: bd.id, bed_code: bd.bed_code, key_box_code: bd.key_box_code,
        free: datesValid ? !bedTaken.has(bd.id) : true,
        occupied_by: bedTaken.get(bd.id) ?? null,
      }))
      // Postgres returns rows in whatever order it likes, so the picker was
      // showing 102, 108, 106, 110… — staff had to hunt for the bed they wanted.
      // Numeric where the code is a number (101 before 110), else alphabetical.
      bedList.sort((a, b) => {
        const na = Number(a.bed_code), nb = Number(b.bed_code)
        if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb
        return String(a.bed_code).localeCompare(String(b.bed_code))
      })
      return {
        id: r.id, room_number: r.room_number, type: r.type, capacity: r.capacity,
        key_box_code: r.key_box_code, kind: 'dorm' as const,
        beds: bedList, beds_free: bedList.filter(b => b.free).length,
        // Closed beds are out of stock for these dates — "9/9 free", not "9/10".
        beds_total: bedList.filter(b => b.occupied_by !== CLOSED).length,
      }
    }
    return {
      id: r.id, room_number: r.room_number, type: r.type, capacity: r.capacity,
      key_box_code: r.key_box_code, kind: 'private' as const,
      free: datesValid ? !roomTaken.has(r.id) : true,
      occupied_by: roomTaken.get(r.id) ?? null,
    }
  })

  return NextResponse.json({ rooms: result, date_range_valid: datesValid })
}
