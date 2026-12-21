// GET  /api/clean/rooms?property_id=... — list rooms for cleaning (housekeeper-auth)
// PATCH /api/clean/rooms — mark room clean status (housekeeper-auth)

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { notifyMaintenance, maybeNotifyRoundDone, OUT_OF_SERVICE } from '@/lib/clean-notify'

type CleanStatus = 'clean' | 'dirty' | 'cleaning' | 'inspection' | 'maintenance'

interface Housekeeper {
  id: string
  name: string
  active: boolean
  property_ids: string[]
}

async function getCurrentHousekeeper(req: NextRequest): Promise<Housekeeper | null> {
  const hkId = req.cookies.get('hk_session')?.value
  if (!hkId) return null

  const supabase = await createClient()
  const { data: hk } = await supabase
    .from('housekeepers')
    .select('id, name, active, property_ids')
    .eq('id', hkId)
    .maybeSingle()

  if (!hk || !hk.active) return null
  return { ...hk, property_ids: hk.property_ids ?? [] }
}

interface RoomRow {
  id: string
  room_number: string
  floor: number
  type: string
  property_id: string
  clean_status?: CleanStatus | null
  clean_updated_at?: string | null
  housekeeping_notes?: string | null
}

interface BookingRow {
  id: string; booking_ref: string; room_id: string | null;
  check_in_date: string; check_out_date: string; status: string;
  ota_guest_name: string | null;
  guests?: { full_name?: string } | { full_name?: string }[] | null
}

// ── GET — list rooms for cleaning ──
export async function GET(req: NextRequest) {
  const hk = await getCurrentHousekeeper(req)
  if (!hk) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const propertyId = req.nextUrl.searchParams.get('property_id')
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })

  // Check housekeeper has access to this property (empty array = all)
  if (hk.property_ids.length > 0 && !hk.property_ids.includes(propertyId)) {
    return NextResponse.json({ error: 'No access to this property' }, { status: 403 })
  }

  const supabase = await createClient()
  const today = new Date().toISOString().slice(0, 10)

  const { data: rooms } = await supabase
    .from('rooms')
    .select('id, room_number, floor, type, property_id, clean_status, clean_updated_at, housekeeping_notes')
    .eq('property_id', propertyId)
    .order('floor').order('room_number')

  const { data: bookings } = await supabase
    .from('bookings')
    .select('id, booking_ref, room_id, check_in_date, check_out_date, status, ota_guest_name, guests(full_name)')
    .eq('property_id', propertyId)
    .gte('check_out_date', today)
    .lte('check_in_date', today)
    .in('status', ['confirmed', 'checked_in', 'checked_out'])

  const { data: checkinsToday } = await supabase
    .from('bookings')
    .select('id, booking_ref, room_id, check_in_date, check_out_date, status, ota_guest_name, guests(full_name)')
    .eq('property_id', propertyId)
    .eq('check_in_date', today)
    .in('status', ['confirmed', 'checked_in'])

  const allBookings = [...((bookings ?? []) as BookingRow[]), ...((checkinsToday ?? []) as BookingRow[])]
  const byRoom = new Map<string, BookingRow[]>()
  allBookings.forEach(b => {
    if (!b.room_id) return
    if (!byRoom.has(b.room_id)) byRoom.set(b.room_id, [])
    if (!byRoom.get(b.room_id)!.find(x => x.id === b.id))
      byRoom.get(b.room_id)!.push(b)
  })

  const readName = (g: BookingRow['guests']): string | null => {
    if (!g) return null
    if (Array.isArray(g)) return g[0]?.full_name ?? null
    return g.full_name ?? null
  }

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
      clean_status: (r.clean_status as CleanStatus) ?? 'clean',
      clean_updated_at: r.clean_updated_at ?? null,
      housekeeping_notes: r.housekeeping_notes ?? null,
      guest_name: guestName,
      check_in: activeBooking?.check_in_date ?? null,
      check_out: activeBooking?.check_out_date ?? null,
      booking_ref: activeBooking?.booking_ref ?? null,
    }
  })

  return NextResponse.json({ rooms: result, housekeeper: { id: hk.id, name: hk.name } })
}

// ── PATCH — mark room clean (with housekeeper attribution) ──
export async function PATCH(req: NextRequest) {
  const hk = await getCurrentHousekeeper(req)
  if (!hk) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json()
  const { room_id, clean_status, notes } = body as { room_id?: string; clean_status?: CleanStatus; notes?: string }
  if (!room_id || !clean_status) {
    return NextResponse.json({ error: 'room_id and clean_status required' }, { status: 400 })
  }
  const allowed: CleanStatus[] = ['clean', 'dirty', 'cleaning', 'inspection', 'maintenance']
  if (!allowed.includes(clean_status)) {
    return NextResponse.json({ error: `clean_status must be one of ${allowed.join(', ')}` }, { status: 400 })
  }

  const supabase = await createClient()

  // Get previous status + property for property access check
  const { data: prev } = await supabase
    .from('rooms')
    .select('id, property_id, clean_status')
    .eq('id', room_id)
    .single()

  if (!prev) return NextResponse.json({ error: 'room not found' }, { status: 404 })

  // Check property access
  if (hk.property_ids.length > 0 && !hk.property_ids.includes(prev.property_id)) {
    return NextResponse.json({ error: 'No access to this room' }, { status: 403 })
  }

  // Update room
  const { error } = await supabase
    .from('rooms')
    .update({
      clean_status,
      clean_updated_at: new Date().toISOString(),
      housekeeping_notes: notes ?? null,
    })
    .eq('id', room_id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Log with housekeeper attribution
  await supabase.from('room_cleaning_log').insert({
    room_id,
    property_id: prev.property_id,
    from_status: prev.clean_status ?? null,
    to_status:   clean_status,
    housekeeper_id:   hk.id,
    housekeeper_name: hk.name,
    notes:       notes ?? null,
  }).then(() => null, () => null) // swallow errors (table might not exist on old DB)

  // Same two channels as the main round screen (lib/clean-notify): a unit out
  // of service buzzes the desk, a clean one only asks whether that was the
  // last of the round.
  try {
    const { data: meta } = await supabase.from('rooms')
      .select('room_number, key_box_number, properties(name)').eq('id', room_id).maybeSingle()
    const prop = Array.isArray((meta as any)?.properties) ? (meta as any).properties[0] : (meta as any)?.properties
    const unit = (meta as any)?.key_box_number
      || ((meta as any)?.room_number != null ? `ห้อง ${(meta as any).room_number}` : '—')
    if (OUT_OF_SERVICE.includes(clean_status)) {
      await notifyMaintenance({
        propertyId: prev.property_id, unit, status: clean_status,
        housekeeper: hk.name, notes: notes ?? null, propertyName: prop?.name ?? null,
      })
    } else if (clean_status === 'clean') {
      await maybeNotifyRoundDone(supabase, {
        propertyId: prev.property_id, housekeeper: hk.name, propertyName: prop?.name ?? null,
      })
    }
  } catch (e) {
    console.error('[clean] notify failed', e)
  }

  return NextResponse.json({ ok: true })
}
