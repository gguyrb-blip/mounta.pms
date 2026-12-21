// POST /api/stay/sign — save the guest's house-rules acceptance + signature,
// and optionally patch guest contact details collected on the details screen.
// Body: { bookingIds, leadBookingId?, signature? (dataURL),
//         guest?: { full_name?, phone?, email?, nationality?, passport_number? },
//         guestCounts?: [{ bookingId, numGuests }] }
//
// `guest` is the LEAD guest — the person who filled in the details screen — and
// `leadBookingId` says which booking they sleep in. /stay uploads every
// person's own registration (booking_guests) BEFORE calling this, so the
// per-booking split below has each person's details to split with.
import { NextRequest, NextResponse } from 'next/server'
import { splitPartyGuests } from '@/lib/party-guests'
import { createClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const body = await req.json()
  const ids: string[] = Array.isArray(body.bookingIds) && body.bookingIds.length
    ? body.bookingIds.map(String)
    : body.bookingId ? [String(body.bookingId)] : []
  if (!ids.length) return NextResponse.json({ error: 'bookingId required' }, { status: 400 })

  const supabase = await createClient()
  const { data: rows } = await supabase.from('bookings')
    .select('id, guest_id, status').in('id', ids)
  // In the order the guest gave them, never the database's. `.in()` carries no
  // ORDER BY, and Postgres hands rows back in whatever order they sit on disk —
  // which an edit changes. A party of two (SANN00866/67, 13 Nov 2026) came back
  // second-booking-first, so the lead's name, passport, phone and email were
  // written onto the OTHER person's Guest information.
  const bookings = ids.map(id => (rows ?? []).find(r => r.id === id)).filter(<T,>(b: T | undefined): b is T => !!b)
  if (bookings.length !== ids.length || bookings.some(b => b.status === 'cancelled')) {
    return NextResponse.json({ error: 'booking not found' }, { status: 404 })
  }
  const leadId = ids.includes(String(body.leadBookingId ?? '')) ? String(body.leadBookingId) : ids[0]
  const lead = bookings.find(b => b.id === leadId) ?? bookings[0]

  const patch: Record<string, unknown> = { rules_accepted_at: new Date().toISOString() }
  if (typeof body.signature === 'string' && body.signature.startsWith('data:image')) {
    patch.digital_signature = body.signature
  }
  const { error } = await supabase.from('bookings').update(patch).in('id', ids)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // The party size an OTA sends is a default, and often wrong. What the guest
  // confirmed at check-in is what actually sleeps here, so it becomes the
  // booking's guest count — which is also how many TM-30 registrations and
  // passport photos Admin then expects.
  const counts = Array.isArray(body.guestCounts) ? body.guestCounts : []
  for (const c of counts) {
    const bid = String(c?.bookingId ?? '')
    const n = Math.floor(Number(c?.numGuests))
    if (!ids.includes(bid) || !(n >= 1) || n > 20) continue
    await supabase.from('bookings').update({ num_guests: n }).eq('id', bid)
  }

  // The details screen describes the lead, so it goes on the lead's record only.
  const g = body.guest as Record<string, string> | undefined
  const guestId = lead.guest_id
  if (g && guestId) {
    const gp: Record<string, string> = {}
    for (const k of ['full_name', 'phone', 'email', 'nationality', 'passport_number', 'gender', 'date_of_birth'] as const) {
      if (g[k] && String(g[k]).trim()) gp[k] = String(g[k]).trim()
    }
    if (Object.keys(gp).length) await supabase.from('guests').update(gp).eq('id', guestId)
  }

  // One Guest information record per person — see lib/party-guests.
  await splitPartyGuests(supabase, bookings, lead.id)

  return NextResponse.json({ ok: true })
}
