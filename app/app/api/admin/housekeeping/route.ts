import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff, logActivity } from '@/lib/auth'
import { CLEAN_STATUSES, type CleanStatus } from '@/lib/housekeeping-status'

interface BedRow {
  id: string
  room_id: string
  bed_code: string
  position: string | null
  clean_status?: CleanStatus | null
  clean_updated_at?: string | null
}

interface RoomRow {
  id: string
  room_number: string
  floor: number
  type: string
  clean_status?: CleanStatus | null
  clean_updated_at?: string | null
  housekeeping_notes?: string | null
}

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const propertyId = req.nextUrl.searchParams.get('property_id')
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })

  const supabase = await createClient()
  const today = new Date().toISOString().slice(0, 10)

  const { data: rooms } = await supabase
    .from('rooms')
    .select('id, room_number, floor, type, clean_status, clean_updated_at, housekeeping_notes')
    .eq('property_id', propertyId)
    .order('floor').order('room_number')

  const { data: bookings } = await supabase
    .from('bookings')
    .select('id, booking_ref, room_id, bed_id, check_in_date, check_out_date, status, ota_guest_name, guests(full_name)')
    .eq('property_id', propertyId)
    .gte('check_out_date', today)
    .lte('check_in_date', today)
    .in('status', ['confirmed', 'checked_in', 'checked_out'])

  // Also get today's check-ins (arrive today)
  const { data: checkinsToday } = await supabase
    .from('bookings')
    .select('id, booking_ref, room_id, bed_id, check_in_date, check_out_date, status, ota_guest_name, guests(full_name)')
    .eq('property_id', propertyId)
    .eq('check_in_date', today)
    .in('status', ['confirmed', 'checked_in'])

  type BookingRow = {
    id: string; booking_ref: string; room_id: string | null; bed_id?: string | null;
    check_in_date: string; check_out_date: string; status: string;
    ota_guest_name: string | null;
    guests?: { full_name?: string } | { full_name?: string }[] | null
  }

  const allBookings: BookingRow[] = [...((bookings ?? []) as BookingRow[]), ...((checkinsToday ?? []) as BookingRow[])]
  const byRoom = new Map<string, BookingRow[]>()
  allBookings.forEach(b => {
    if (!b.room_id) return
    if (!byRoom.has(b.room_id)) byRoom.set(b.room_id, [])
    if (!byRoom.get(b.room_id)!.find(x => x.id === b.id))
      byRoom.get(b.room_id)!.push(b)
  })

  // Helper: read full_name from supabase join (which may be array or object depending on relation)
  const readName = (g: BookingRow['guests']): string | null => {
    if (!g) return null
    if (Array.isArray(g)) return g[0]?.full_name ?? null
    return g.full_name ?? null
  }

  // A dorm is one room but ten sellable beds, so a room-level card cannot say
  // which bed frees up today — housekeeping strips one bed and leaves the other
  // nine alone. Bed numbers come along for exactly that.
  const roomIds = ((rooms ?? []) as RoomRow[]).map(r => r.id)
  // select('*') rather than naming clean_status: before migration 058 the named
  // column would fail the query and blank the whole housekeeping board.
  const { data: bedRows } = roomIds.length
    ? await supabase.from('beds').select('*').in('room_id', roomIds)
    : { data: [] as BedRow[] }
  const bedsByRoom = new Map<string, BedRow[]>()
  for (const b of (bedRows ?? []) as BedRow[]) {
    if (!bedsByRoom.has(b.room_id)) bedsByRoom.set(b.room_id, [])
    bedsByRoom.get(b.room_id)!.push(b)
  }
  for (const list of bedsByRoom.values()) {
    list.sort((a, b) => a.bed_code.localeCompare(b.bed_code, undefined, { numeric: true }))
  }

  // Who has actually been cleaned TODAY.
  //
  // The OC/OD half of the housekeeping code is a claim about today — OC means
  // "guest in place, room already serviced today" — and clean_status cannot
  // support it: it carries no date and only turns dirty when a check-out is
  // processed, so an occupied room reads `clean` for as long as the guest
  // stays. Bed 110 read OC on 8 Nov 2026 having last been made up on 1 Nov.
  // The log has timestamps, so the claim is made from the log.
  const bkkToday = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
  const { data: cleanedRows } = await supabase.from('room_cleaning_log')
    .select('room_id, bed_id, notes')
    .in('to_status', ['serviced', 'clean', 'inspection'])
    .gte('created_at', `${bkkToday}T00:00:00+07:00`)
  const BED_NOTE = /^เตียง (\S+)/
  const cleanedBedIds = new Set((cleanedRows ?? []).map(r => r.bed_id).filter(Boolean) as string[])
  // Rows written before migration 071 name the bunk in the notes instead.
  const cleanedBedNotes = new Set((cleanedRows ?? [])
    .filter(r => !r.bed_id)
    .map(r => `${r.room_id}|${BED_NOTE.exec(String(r.notes ?? ''))?.[1] ?? ''}`))
  const cleanedRoomIds = new Set((cleanedRows ?? [])
    .filter(r => !r.bed_id && !BED_NOTE.test(String(r.notes ?? '')))
    .map(r => r.room_id as string))
  const bedCleanedToday = (bedId: string, roomId: string, code: string) =>
    cleanedBedIds.has(bedId) || cleanedBedNotes.has(`${roomId}|${code}`)

  const result = ((rooms ?? []) as RoomRow[]).map(r => {
    const roomBookings = byRoom.get(r.id) ?? []
    const checkoutToday = roomBookings.find(b => b.check_out_date === today)
    const checkinToday  = roomBookings.find(b => b.check_in_date === today)
    const occupied      = roomBookings.find(b => b.check_in_date < today && b.check_out_date > today && ['confirmed', 'checked_in'].includes(b.status))

    let status: 'turnover' | 'checkout_today' | 'checkin_today' | 'occupied' | 'available' = 'available'
    let activeBooking: BookingRow | null = null

    if (checkoutToday && checkinToday) { status = 'turnover';       activeBooking = checkoutToday }
    else if (checkoutToday)            { status = 'checkout_today'; activeBooking = checkoutToday }
    else if (checkinToday)             { status = 'checkin_today';  activeBooking = checkinToday }
    else if (occupied)                 { status = 'occupied';       activeBooking = occupied }

    const guestName = activeBooking ? (readName(activeBooking.guests) || activeBooking.ota_guest_name) : null

    return {
      id: r.id,
      room_number: r.room_number,
      floor: r.floor,
      type: r.type,
      status,
      // Persisted housekeeping fields (fallback to 'clean' if migration 013 not yet run)
      clean_status: (r.clean_status as CleanStatus) ?? 'clean',
      clean_updated_at: r.clean_updated_at ?? null,
      serviced_today: cleanedRoomIds.has(r.id),
      housekeeping_notes: r.housekeeping_notes ?? null,
      guest_name: guestName,
      check_in: activeBooking?.check_in_date ?? null,
      check_out: activeBooking?.check_out_date ?? null,
      booking_ref: activeBooking?.booking_ref ?? null,
      // Per-bed state for a dorm; empty for a room sold whole.
      beds: (bedsByRoom.get(r.id) ?? []).map(bed => {
        // Same precedence as the room above: a bed being vacated today is the
        // fact housekeeping needs, even when someone arrives into it the same
        // day. Picking whichever booking happened to sort first would hide the
        // departure behind the arrival on exactly the beds that need stripping.
        const onBed = roomBookings.filter(b => b.bed_id === bed.id)
        const leaving = onBed.find(b => b.check_out_date === today)
        const arriving = onBed.find(b => b.check_in_date === today)
        const staying = onBed.find(b => b.check_in_date < today && b.check_out_date > today)
        const bk = leaving ?? arriving ?? staying ?? null
        const bedStatus: 'turnover' | 'checkout_today' | 'checkin_today' | 'occupied' | 'available' =
          leaving && arriving ? 'turnover'
          : leaving ? 'checkout_today'
          : arriving ? 'checkin_today'
          : staying ? 'occupied'
          : 'available'
        return {
          id: bed.id,
          bed_code: bed.bed_code,
          position: bed.position,
          clean_status: (bed.clean_status as CleanStatus) ?? 'clean',
          clean_updated_at: bed.clean_updated_at ?? null,
          serviced_today: bedCleanedToday(bed.id, r.id, bed.bed_code),
          status: bedStatus,
          // Whose bed it is being stripped from, when someone is leaving.
          guest_name: bk ? (readName(bk.guests) || bk.ota_guest_name) : null,
          next_guest: leaving && arriving ? (readName(arriving.guests) || arriving.ota_guest_name) : null,
          booking_ref: bk?.booking_ref ?? null,
        }
      }),
    }
  })

  // Summary counts
  const summary = result.reduce((acc, r) => {
    acc[r.clean_status] = (acc[r.clean_status] || 0) + 1
    return acc
  }, {} as Record<string, number>)

  return NextResponse.json({ rooms: result, summary })
}

// PATCH /api/admin/housekeeping — update one room's clean_status, or one BED's.
// Body: { room_id, clean_status, notes? } | { bed_id, clean_status }
export async function PATCH(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json()
  const { room_id, bed_id, clean_status, notes } = body as
    { room_id?: string; bed_id?: string; clean_status?: CleanStatus; notes?: string }
  if ((!room_id && !bed_id) || !clean_status) {
    return NextResponse.json({ error: 'room_id or bed_id, and clean_status, are required' }, { status: 400 })
  }
  // 'maintenance' is still accepted from anything written before 063 split it
  // into out_of_order / out_of_service, so an old client cannot start failing.
  const allowed: CleanStatus[] = [...CLEAN_STATUSES, 'maintenance']
  if (!allowed.includes(clean_status)) {
    return NextResponse.json({ error: `clean_status must be one of ${allowed.join(', ')}` }, { status: 400 })
  }

  const supabase = await createClient()

  // A dorm is cleaned bed by bed, so a bed carries its own status. Kept separate
  // from beds.status, which is about whether the bed can be SOLD.
  if (bed_id) {
    const me2 = await getCurrentStaff().catch(() => null)
    const { data: bed } = await supabase.from('beds').select('id, bed_code, room_id').eq('id', bed_id).maybeSingle()
    if (!bed) return NextResponse.json({ error: 'bed not found' }, { status: 404 })

    const { error } = await supabase.from('beds')
      .update({ clean_status, clean_updated_at: new Date().toISOString() })
      .eq('id', bed_id)
    if (error) {
      if (/clean_status/.test(error.message)) {
        return NextResponse.json({
          error: 'Per-bed housekeeping status needs migration 058 (and 063 for OOO/OOS) — run them in the Supabase SQL Editor first.',
        }, { status: 400 })
      }
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    await logActivity(me2, 'bed.cleaning', { type: 'room', id: bed.room_id },
      { bed_code: bed.bed_code, to_status: clean_status })
    return NextResponse.json({ ok: true, bed_id, clean_status })
  }

  const me = await getCurrentStaff().catch(() => null)

  // Read previous status (for log)
  const { data: prev } = await supabase
    .from('rooms')
    .select('id, property_id, clean_status')
    .eq('id', room_id)
    .single()

  if (!prev) return NextResponse.json({ error: 'room not found' }, { status: 404 })

  const { error } = await supabase
    .from('rooms')
    .update({
      clean_status,
      clean_updated_at: new Date().toISOString(),
      clean_updated_by: me?.id ?? null,
      housekeeping_notes: notes ?? null,
    })
    .eq('id', room_id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // History log (best-effort — ignore if table missing)
  await supabase.from('room_cleaning_log').insert({
    room_id,
    property_id: prev.property_id,
    from_status: prev.clean_status ?? null,
    to_status:   clean_status,
    staff_id:    me?.id ?? null,
    staff_email: me?.email ?? null,
    notes:       notes ?? null,
  }).then(() => null, () => null) // swallow errors

  return NextResponse.json({ ok: true })
}
