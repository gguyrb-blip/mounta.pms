// GET /api/admin/guests/search?q=… — find a guest who has stayed before.
//
// Deliberately a SEARCH, not a matcher. Every entry point used to insert a new
// guest row without looking, so one person became several — 277 rows behind 221
// bookings, one repeat guest stored four times — and the stay history nobody
// could count was the reason for asking.
//
// Auto-merging on name would fix the count and break the thing it counts. "Guy"
// appeared four times in this database and is almost certainly four people; Thai
// and Malay names collide constantly. A merged history cannot be unmerged, so
// the name only ever proposes and a human decides. The one key trusted on its
// own is the document number, which is handled at creation time, not here.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { NOT_A_STAY } from '@/lib/booking-status'
import { likelySameGuest } from '@/lib/guest-match'

/* eslint-disable @typescript-eslint/no-explicit-any */

export const dynamic = 'force-dynamic'

/** PostgREST's or() is comma-separated, so a comma or parenthesis in the needle
 *  would break out of the filter. */
const safe = (s: string) => s.replace(/[,()\\%]/g, ' ').trim()

export async function GET(req: NextRequest) {
  const guard = await requirePermission('guests'); if (guard) return guard

  const q = safe(String(req.nextUrl.searchParams.get('q') ?? ''))
  // Two characters match half the book and help nobody.
  if (q.length < 2) return NextResponse.json({ guests: [] })

  const supabase = await createClient()
  const { data: guests } = await supabase.from('guests')
    .select('id, full_name, phone, email, nationality, passport_number, date_of_birth, gender, is_vip, notes')
    .or(`full_name.ilike.%${q}%,phone.ilike.%${q}%,email.ilike.%${q}%,passport_number.ilike.%${q}%`)
    .limit(25)

  const list = (guests ?? []) as any[]
  if (!list.length) return NextResponse.json({ guests: [] })

  // The history is the point of the search, so it comes back with the names
  // rather than after a second click.
  const { data: stays } = await supabase.from('bookings')
    .select('id, guest_id, booking_ref, check_in_date, check_out_date, status, total_amount, property_id')
    .in('guest_id', list.map(g => g.id))
    .not('status', 'in', NOT_A_STAY)
    .order('check_in_date', { ascending: false })

  const byGuest = new Map<string, any[]>()
  for (const b of (stays ?? []) as any[]) {
    const arr = byGuest.get(b.guest_id) ?? []
    arr.push(b)
    byGuest.set(b.guest_id, arr)
  }

  // Their latest registration card, so a new booking can be built from the
  // document itself rather than from whatever the guest record happens to hold.
  // The card carries the sex and date of birth TM.30 asks for and the ร.ร.3
  // prints — and its id is what the desk hands to the import endpoint to copy
  // the card and its photo onto the booking being created.
  const bookingIds = (stays ?? []).map((b: any) => b.id)
  const { data: rawCards } = bookingIds.length
    ? await supabase.from('booking_guests')
        .select('id, booking_id, full_name, nationality, passport_number, date_of_birth, gender, passport_photo_url')
        .in('booking_id', bookingIds).eq('guest_index', 1)
    : { data: [] }
  const cardByBooking = new Map((rawCards ?? []).map((c: any) => [c.booking_id, c]))

  const out = list.map(g => {
    const rows = byGuest.get(g.id) ?? []
    // Newest stay that actually left a card behind.
    const card = rows.map(b => cardByBooking.get(b.id)).find(Boolean) ?? null
    return {
      ...g,
      // Blanks on the record, filled from the card — the same rule the guest
      // profile and lib/guest-identity both apply.
      nationality: g.nationality || card?.nationality || null,
      passport_number: g.passport_number || card?.passport_number || null,
      date_of_birth: g.date_of_birth || card?.date_of_birth || null,
      gender: g.gender || card?.gender || null,
      registration: card
        ? { id: card.id, full_name: card.full_name, has_photo: !!card.passport_photo_url }
        : null,
      stays: rows.length,
      lastStay: rows[0]?.check_in_date ?? null,
      totalSpent: Math.round(rows.reduce((s, b) => s + (Number(b.total_amount) || 0), 0) * 100) / 100,
      recent: rows.slice(0, 5).map(b => ({
        ref: b.booking_ref, checkIn: b.check_in_date, checkOut: b.check_out_date, status: b.status,
      })),
    }
  })

  // Rows in this same result that look like the same person — the duplicates
  // the desk came here and found. Said, not done: see lib/guest-match.
  const result = out.map(g => ({
    ...g,
    sameAs: out
      .map(o => ({ id: o.id, full_name: o.full_name, reason: likelySameGuest(g, o) }))
      .filter((o): o is { id: string; full_name: string; reason: string } => !!o.reason),
  }))

  // Guests who have actually stayed first: a returning guest is the reason
  // anyone opened this box, and a never-used duplicate is noise.
  result.sort((a, b) => b.stays - a.stays
    || String(b.lastStay ?? '').localeCompare(String(a.lastStay ?? ''))
    || a.full_name.localeCompare(b.full_name))

  return NextResponse.json({ guests: result })
}
