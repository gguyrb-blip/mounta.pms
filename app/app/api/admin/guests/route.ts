// GET /api/admin/guests?property_id=… — the guest book.
//
// It used to return a name, a nationality and a passport number, and the front
// desk's actual question — "have we had this person before, and when did they
// last leave?" — took a search of the bookings list to answer.
//
// So each row now carries the identity in full, the best document on file, and
// the last stay: its booking number and the date they checked out. Everything
// else lives one click away on the profile.
//
// WHERE THE IDENTITY COMES FROM. Two places hold it — the `guests` record and
// the registration cards filed for each stay — and the card is the better one,
// because it was taken off the document in front of the guest. The record wins
// where it has a value (staff correct it there) and the card fills what it has
// left blank, which is the same rule lib/guest-identity applies on write.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { NOT_A_STAY_SET } from '@/lib/booking-status'

export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const propertyId = req.nextUrl.searchParams.get('property_id')
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })

  const supabase = await createClient()

  const { data: bookings } = await supabase
    .from('bookings')
    .select('id, booking_ref, check_in_date, check_out_date, actual_check_out_at, status, guest_id, room_id, bed_id, total_amount')
    .eq('property_id', propertyId)
    .not('guest_id', 'is', null)
    .order('check_out_date', { ascending: false })

  if (!bookings?.length) return NextResponse.json({ guests: [] })

  const guestIds = [...new Set(bookings.map(b => b.guest_id).filter(Boolean))] as string[]

  const { data: guests, error } = await supabase
    .from('guests')
    .select('id, full_name, nationality, passport_number, phone, email, date_of_birth, gender, tm30_consent, is_vip, notes, created_at')
    .in('id', guestIds)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // The cards for these guests' stays, newest first, so [0] is what they last
  // presented at the desk.
  const { data: cards } = await supabase.from('booking_guests')
    .select('booking_id, guest_index, full_name, nationality, passport_number, date_of_birth, gender, passport_photo_url')
    .in('booking_id', bookings.map(b => b.id))
    .eq('guest_index', 1)

  const cardByBooking = new Map<string, any>()
  for (const c of (cards ?? []) as any[]) cardByBooking.set(c.booking_id, c)

  const staysByGuest = new Map<string, any[]>()
  for (const b of bookings) {
    if (!b.guest_id) continue
    const arr = staysByGuest.get(b.guest_id) ?? []
    arr.push(b)
    staysByGuest.set(b.guest_id, arr)
  }

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())

  const result = (guests ?? []).map((g: any) => {
    const all = staysByGuest.get(g.id) ?? []
    // A cancellation is not a stay and must not be reported as the last one.
    const real = all.filter(b => !NOT_A_STAY_SET.has(String(b.status)))
    const past = real.filter(b => b.check_out_date <= today)
    const upcoming = real.filter(b => b.check_out_date > today)
    const last = past[0] ?? real[0] ?? null
    const card = last ? cardByBooking.get(last.id) : null

    // Card fills the blanks the record left; the record keeps what it has.
    const merged = { ...g }
    for (const k of ['nationality', 'passport_number', 'date_of_birth', 'gender'] as const) {
      if (!merged[k] && card?.[k]) merged[k] = card[k]
    }

    return {
      ...merged,
      // A guest with no name on the record but a card that has one.
      full_name: g.full_name?.trim() || card?.full_name || '—',
      has_photo: !!card?.passport_photo_url,
      stays: past.length,
      upcoming: upcoming.length,
      total_spent: Math.round(real.reduce((s, b) => s + (Number(b.total_amount) || 0), 0) * 100) / 100,
      last_booking: last
        ? {
            id: last.id,
            ref: last.booking_ref,
            check_in: last.check_in_date,
            check_out: last.check_out_date,
            // The date they actually left, where it was recorded — a stay that
            // was extended or cut short did not end on the date it was sold for.
            left_on: last.actual_check_out_at ?? null,
            status: last.status,
          }
        : null,
    }
  })

  // The desk reads this top-down: VIPs, then whoever was here most recently.
  result.sort((a: any, b: any) =>
    Number(b.is_vip) - Number(a.is_vip)
    || String(b.last_booking?.check_out ?? '').localeCompare(String(a.last_booking?.check_out ?? ''))
    || String(a.full_name).localeCompare(String(b.full_name)))

  return NextResponse.json({ guests: result })
}
