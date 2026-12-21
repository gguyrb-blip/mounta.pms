// Who is travelling with this booking, and the desk's override on it.
//
//   GET     → the party as it stands, and how it was decided
//   POST    { ref }  → put that booking in this one's party
//   DELETE           → take this booking out of its party, for good
//
// WHY AN OVERRIDE EXISTS AT ALL
//
// lib/booking-group guesses a party from what the channel sent: a shared
// reservation number, or the same OTA name at the same property for the same
// nights. That catches the Trip.com family it was written for — rooms 111 and
// 112 on 8 Nov 2026, sold in one transaction under two reservation numbers —
// but it cannot catch a walk-in family booked separately at the desk, or two
// rooms booked on different channels, and it will occasionally pair two
// strangers who share a common name and a night.
//
// The desk knows. So the desk gets the last word, and party_id is how it is
// recorded: set, it is authoritative and the guess is not consulted at all.
//
// UNLINKING IS NOT "SET IT BACK TO NULL"
//
// NULL means "let the rule decide", so clearing the column on two bookings the
// rule wants to merge would re-merge them on the next page load — the staff
// member would press it, watch nothing happen, and press it again. Unlinking
// therefore gives this booking a party id of its OWN. A party of one is still
// an answer, and it is one no guess can overturn.
import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff, logActivity } from '@/lib/auth'
import { groupsOf } from '@/lib/booking-group'
import { NOT_A_STAY } from '@/lib/booking-status'

/* eslint-disable @typescript-eslint/no-explicit-any */

const MISSING = /party_id/

/** The party this booking is in, however it was arrived at. */
async function readParty(supabase: any, id: string) {
  const { data: me } = await supabase.from('bookings').select('*').eq('id', id).maybeSingle()
  if (!me) return null

  // Candidates: the same nights at the same property, plus anyone explicitly
  // tied to this booking whose dates have since been edited apart.
  const { data: sameNight } = await supabase.from('bookings').select('*')
    .eq('property_id', me.property_id)
    .eq('check_in_date', me.check_in_date).eq('check_out_date', me.check_out_date)
    .not('status', 'in', NOT_A_STAY)
  const candidates: any[] = [...(sameNight ?? [])]
  const myParty = (me.party_id ?? '').trim()
  if (myParty) {
    const { data: tied } = await supabase.from('bookings').select('*')
      .eq('party_id', myParty).not('status', 'in', NOT_A_STAY)
    for (const r of (tied ?? []) as any[]) if (!candidates.some(c => c.id === r.id)) candidates.push(r)
  }
  if (!candidates.some(c => c.id === me.id)) candidates.push(me)

  const parties = groupsOf(candidates, (r: any) => r.booking_ref)
  const mine = parties.get(me.id)
  const members = mine
    ? candidates.filter(r => parties.get(r.id)?.key === mine.key)
    : [me]

  return {
    me,
    members: members.map(r => ({
      id: r.id, ref: r.booking_ref, guest: r.ota_guest_name ?? null,
      room_id: r.room_id, bed_id: r.bed_id, status: r.status,
      is_me: r.id === me.id,
    })),
    // Staff-set, or the rule's own guess — staff should be able to tell which,
    // because only one of them is theirs to trust without checking.
    source: myParty ? 'staff' : members.length > 1 ? 'auto' : 'alone',
  }
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()
  try {
    const party = await readParty(supabase, id)
    if (!party) return NextResponse.json({ error: 'ไม่พบการจองนี้' }, { status: 404 })
    return NextResponse.json({ members: party.members, source: party.source })
  } catch (e: any) {
    if (MISSING.test(String(e?.message))) {
      return NextResponse.json({ error: 'ยังไม่ได้รัน migration 089' }, { status: 503 })
    }
    return NextResponse.json({ error: String(e?.message ?? e) }, { status: 500 })
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const ref = typeof body?.ref === 'string' ? body.ref.trim().toUpperCase() : ''
  if (!ref) return NextResponse.json({ error: 'ต้องระบุเลขการจอง' }, { status: 400 })

  const supabase = await createClient()
  const { data: me } = await supabase.from('bookings')
    .select('id, booking_ref, property_id, party_id').eq('id', id).maybeSingle()
  if (!me) return NextResponse.json({ error: 'ไม่พบการจองนี้' }, { status: 404 })

  const { data: other } = await supabase.from('bookings')
    .select('id, booking_ref, property_id, party_id').eq('booking_ref', ref).maybeSingle()
  if (!other) return NextResponse.json({ error: `ไม่พบการจอง ${ref}` }, { status: 404 })
  if (other.id === me.id) return NextResponse.json({ error: 'เป็นการจองเดียวกัน' }, { status: 400 })
  // A party shares a front door and a set of key boxes. Across two properties
  // that is not a party, it is two stays, and one pass must not hand out the
  // other building's codes.
  if (other.property_id !== me.property_id) {
    return NextResponse.json({ error: 'คนละสาขากัน จับเป็นกลุ่มเดียวกันไม่ได้' }, { status: 400 })
  }

  // Join whichever party already exists, so linking a third booking to a pair
  // does not strand the pair's other member under the old id.
  const partyId = (me.party_id ?? '').trim() || (other.party_id ?? '').trim() || randomUUID()

  // Everyone already under either id travels with them.
  const ids = new Set([me.id, other.id])
  for (const existing of [(me.party_id ?? '').trim(), (other.party_id ?? '').trim()].filter(Boolean)) {
    const { data: tied } = await supabase.from('bookings').select('id').eq('party_id', existing)
    for (const r of (tied ?? []) as any[]) ids.add(r.id)
  }

  const { error } = await supabase.from('bookings')
    .update({ party_id: partyId }).in('id', [...ids])
  if (error) {
    return NextResponse.json(
      { error: MISSING.test(error.message) ? 'ยังไม่ได้รัน migration 089' : error.message },
      { status: MISSING.test(error.message) ? 503 : 500 })
  }

  const staff = await getCurrentStaff().catch(() => null)
  await logActivity(staff, 'booking.party.linked', { type: 'booking', id },
    { booking_ref: me.booking_ref, linked_to: other.booking_ref, party_id: partyId, size: ids.size })

  const party = await readParty(supabase, id)
  return NextResponse.json({ ok: true, members: party?.members ?? [], source: party?.source ?? 'staff' })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()
  const { data: me } = await supabase.from('bookings')
    .select('id, booking_ref, party_id').eq('id', id).maybeSingle()
  if (!me) return NextResponse.json({ error: 'ไม่พบการจองนี้' }, { status: 404 })

  // A fresh id, not NULL — see the note at the top of this file.
  const own = randomUUID()
  const { error } = await supabase.from('bookings').update({ party_id: own }).eq('id', id)
  if (error) {
    return NextResponse.json(
      { error: MISSING.test(error.message) ? 'ยังไม่ได้รัน migration 089' : error.message },
      { status: MISSING.test(error.message) ? 503 : 500 })
  }

  // A pair that loses one member leaves the other alone under an id only it
  // holds. That is correct and needs no tidying: a party of one behaves
  // exactly like a booking with no party, except that no guess can claim it.
  const staff = await getCurrentStaff().catch(() => null)
  await logActivity(staff, 'booking.party.unlinked', { type: 'booking', id },
    { booking_ref: me.booking_ref, was: me.party_id ?? null, now: own })

  const party = await readParty(supabase, id)
  return NextResponse.json({ ok: true, members: party?.members ?? [], source: party?.source ?? 'alone' })
}
