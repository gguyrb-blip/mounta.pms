// GET /api/admin/pending-checkouts — guests whose departure day has come (or
// gone) and who are still checked in.
//
// Departure is the one task on the board with a deadline that is not its own:
// the room has to be empty and made up before the next guest arrives at 15:00.
// A check-out nobody pressed does not look like anything — the card sits in
// Expect Departure, which is exactly what it looked like at nine in the
// morning — so the room quietly stays out of housekeeping's queue until the
// arriving guest is at the door.
//
// The balance comes back with each row because it is usually the answer to
// "why is this one still open": the desk tried, the folio gate refused, and
// nobody came back to it. A row with a balance needs the cashier; a row
// without one just needs the button.
import { NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'

/* eslint-disable @typescript-eslint/no-explicit-any */

export const dynamic = 'force-dynamic'

const num = (v: any) => Number(v) || 0

export async function GET() {
  const guard = await requireStaff(); if (guard) return guard
  const supabase = await createClient()

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())

  // Still in the room, and the day they were due to leave has arrived or
  // passed. `checked_in` exactly: a booking that never checked in cannot be
  // stuck on its way out, and that case is the Room Board's Overdue Arrival.
  const { data: bookings } = await supabase.from('bookings')
    .select('id, booking_ref, property_id, room_id, bed_id, check_in_date, check_out_date, ota_guest_name, guests(full_name), properties(name)')
    .eq('status', 'checked_in')
    .lte('check_out_date', today)
    .order('check_out_date')
  const rows = (bookings ?? []) as any[]

  if (!rows.length) return NextResponse.json({ today, count: 0, bookings: [] })

  // Unit labels and balances, one query each rather than one per booking.
  const roomIds = [...new Set(rows.map(b => b.room_id).filter(Boolean))]
  const bedIds = [...new Set(rows.map(b => b.bed_id).filter(Boolean))]
  const [{ data: rooms }, { data: beds }, { data: ft }] = await Promise.all([
    roomIds.length ? supabase.from('rooms').select('id, room_number, key_box_number').in('id', roomIds) : Promise.resolve({ data: [] }),
    bedIds.length ? supabase.from('beds').select('id, bed_code').in('id', bedIds) : Promise.resolve({ data: [] }),
    supabase.from('folio_transactions').select('booking_id, kind, amount').in('booking_id', rows.map(b => b.id)),
  ])
  // The same label the Room Board prints, so a room named in the reminder is
  // the card staff then go looking for. A whole-house booking has no number
  // worth showing, and a key-box room is known by its box.
  const roomLabel = new Map((rooms ?? []).map((r: any) =>
    [r.id, r.room_number === 'WHOLE' ? 'Whole house' : (r.key_box_number || r.room_number)]))
  const bedLabel = new Map((beds ?? []).map((b: any) => [b.id, b.bed_code]))

  const balance = new Map<string, number>()
  for (const t of (ft ?? []) as any[]) {
    const d = t.kind === 'charge' ? num(t.amount) : -num(t.amount)
    balance.set(t.booking_id, (balance.get(t.booking_id) ?? 0) + d)
  }

  const dayDiff = (a: string, b: string) =>
    Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

  return NextResponse.json({
    today,
    count: rows.length,
    bookings: rows.map(b => ({
      id: b.id,
      ref: b.booking_ref,
      guest: b.guests?.full_name || b.ota_guest_name || '—',
      property: b.properties?.name ?? '—',
      property_id: b.property_id,
      unit: bedLabel.get(b.bed_id) ?? roomLabel.get(b.room_id) ?? '—',
      check_out: b.check_out_date,
      // 0 = due out today, 1+ = should have gone that many days ago.
      days_late: dayDiff(b.check_out_date, today),
      balance: Math.round((balance.get(b.id) ?? 0) * 100) / 100,
    })),
  })
}
