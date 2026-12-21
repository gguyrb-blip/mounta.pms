import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { holdEnd, bangkokDate } from '@/lib/stay-hold'

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const propertyId = req.nextUrl.searchParams.get('property_id')
  const startStr = req.nextUrl.searchParams.get('start')
  const days = parseInt(req.nextUrl.searchParams.get('days') ?? '14')

  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })

  const start = startStr ? new Date(startStr) : new Date()
  const end = new Date(start)
  end.setDate(end.getDate() + days)

  const supabase = await createClient()
  const { data: rooms } = await supabase
    .from('rooms').select('id, room_number, type, floor')
    .eq('property_id', propertyId)
    .order('floor').order('room_number')
  const roomIds = (rooms ?? []).map(r => r.id)

  // Beds let a dorm room render one lane PER BED (allotment per unit).
  const { data: beds } = roomIds.length
    ? await supabase.from('beds').select('id, room_id, bed_code, position').in('room_id', roomIds).order('bed_code')
    : { data: [] }

  const { data: bookings, error } = await supabase
    .from('bookings')
    .select('id, booking_ref, room_id, bed_id, check_in_date, check_out_date, actual_check_out_at, booking_source, ota_guest_name, status, guests(full_name)')
    .eq('property_id', propertyId)
    .gte('check_out_date', start.toISOString().slice(0, 10))
    .lte('check_in_date', end.toISOString().slice(0, 10))
    .in('status', ['confirmed', 'checked_in', 'checked_out'])

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Detect conflicts within the same LANE (a bed, or a private room), overlapping dates.
  // A guest checked out ahead of their dates holds the lane only up to the day
  // they left (lib/stay-hold): the bed they left can be sold again, and the
  // booking that takes it is not a conflict.
  const laneKey = (b: { room_id: string | null; bed_id: string | null }) => b.bed_id || b.room_id
  const endOf = new Map((bookings ?? []).map(b => [b.id, holdEnd(b)]))
  // Only nights from tonight on can still clash: a guest moved mid-stay into a
  // bed someone else slept in before is history, not a conflict (migration 099).
  const today = bangkokDate(new Date().toISOString())
  const conflicts = new Set<string>()
  const byLane = new Map<string, typeof bookings>()
  ;(bookings ?? []).forEach(b => {
    const k = laneKey(b); if (!k) return
    if (!byLane.has(k)) byLane.set(k, [])
    byLane.get(k)!.push(b)
  })
  byLane.forEach(list => {
    for (let i = 0; i < list!.length; i++) {
      for (let j = i + 1; j < list!.length; j++) {
        const a = list![i], c = list![j]
        const from = [a.check_in_date, c.check_in_date, today].sort()[2]
        const to = [endOf.get(a.id)!, endOf.get(c.id)!].sort()[0]
        if (from < to) {
          conflicts.add(a.id); conflicts.add(c.id)
        }
      }
    }
  })

  return NextResponse.json({
    start: start.toISOString().slice(0, 10),
    days,
    rooms: rooms ?? [],
    beds: beds ?? [],
    // hold_end: where the bar stops — the booked check-out, or the day a
    // checked-out guest actually left. A same-day stay holds no night and
    // draws no bar.
    bookings: (bookings ?? []).map(b => ({ ...b, hold_end: endOf.get(b.id), conflict: conflicts.has(b.id) })),
  })
}
