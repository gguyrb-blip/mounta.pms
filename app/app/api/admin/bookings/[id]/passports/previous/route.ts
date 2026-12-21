// /api/admin/bookings/[id]/passports/previous — the same guest, already
// registered on an earlier stay.
//
// A guest who extends gets a NEW booking, and the desk was re-typing a passport
// number it had captured three days earlier — off a document the guest has to
// be asked for again. The details are already in the building; this finds them.
//
// WHAT COUNTS AS "the same guest". Two signals, and they are not equally good:
//
//   • The stay lines up. A booking that ended on the day this one begins, in
//     the same unit, is the same person continuing — that is what extending IS,
//     and it holds even when the name is spelled differently on the two
//     channels, which is exactly when re-typing goes wrong.
//   • The identity matches. Same name, phone or email on the lead guest.
//
// Both are offered, never applied on their own: staff choose, because a name
// match is a guess and a passport number written onto the wrong guest is a
// false TM.30 filing.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { syncGuestFromIdCard } from '@/lib/guest-identity'
import { findDuplicate, duplicateMessage } from '@/lib/duplicate-registration'
import { audit } from '@/lib/audit'

/* eslint-disable @typescript-eslint/no-explicit-any */

interface Params { params: Promise<{ id: string }> }

/** How far back a returning guest is still worth offering. */
const LOOKBACK_DAYS = 400

const shiftDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

const norm = (s: unknown) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ')

/** Phone numbers are written every which way; compare the digits that matter. */
const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '').replace(/^0+/, '').slice(-9)

/** % and _ are wildcards to ILIKE. A guest called "S_M" must match "S_M". */
const likeSafe = (s: string) => s.replace(/[\\%_]/g, c => `\\${c}`)

/** The one shape the UI renders, so a searched row and a suggested one cannot
 *  drift apart. */
const shape = (g: any, from_ref: string, stayed_until: string, reason: string, rank: number) => ({
  id: g.id,
  full_name: g.full_name,
  nationality: g.nationality,
  date_of_birth: g.date_of_birth,
  passport_number: g.passport_number,
  gender: g.gender,
  has_photo: !!g.passport_photo_url,
  phone: g.phone,
  email: g.email,
  from_ref, stayed_until, reason, rank,
})

/** Worth offering only if it saves typing: a row holding nothing but a name
 *  would import a placeholder over a real registration. */
const hasDetails = (g: any) => !!(g.passport_number || g.passport_photo_url || g.nationality || g.date_of_birth)

export async function GET(_req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()

  // ?q=<name> — staff looked the guest up themselves.
  //
  // The automatic suggestions below only fire when the booking itself carries
  // a matching name, phone, email or unit, and a returning guest often carries
  // none of them: they booked through a different channel, the name is spelled
  // another way, or they stayed at the other property last time. The desk
  // recognises them anyway, so this lets the desk say so.
  //
  // Both properties are searched, deliberately. The same person stays at both,
  // and their passport does not change between buildings.
  const q = String(_req.nextUrl.searchParams.get('q') ?? '').trim()
  if (q) {
    if (q.length < 2) return NextResponse.json({ candidates: [], query: q })
    const { data: hits } = await supabase.from('booking_guests')
      .select('id, booking_id, full_name, nationality, date_of_birth, passport_number, gender, passport_photo_url, phone, email, bookings(booking_ref, check_in_date, check_out_date, status, properties(name))')
      .ilike('full_name', `%${likeSafe(q)}%`)
      // Comfortably above the whole guest register today, so a common
      // substring cannot silently drop the match staff are looking for.
      .limit(400)

    const { data: mineNow } = await supabase.from('booking_guests')
      .select('full_name, passport_number').eq('booking_id', id)
    const onThis = new Set((mineNow ?? []).map((g: any) => `${norm(g.full_name)}|${norm(g.passport_number)}`))

    const seenQ = new Set<string>()
    const found = ((hits ?? []) as any[])
      .filter(g => g.booking_id !== id && hasDetails(g))
      // A cancelled stay's registration is still a real passport, but a
      // pending one may never have happened at all.
      .filter(g => g.bookings && !['pending'].includes(String(g.bookings.status)))
      .map(g => shape(
        g,
        g.bookings?.booking_ref ?? '—',
        g.bookings?.check_out_date ?? '—',
        `Name search · ${g.bookings?.properties?.name ?? 'unknown property'}${g.bookings?.status === 'cancelled' ? ' · that booking was cancelled' : ''}`,
        3,
      ))
      // Most recent stay first: the newest registration is the one whose
      // document has not expired.
      .sort((a, b2) => (a.stayed_until < b2.stayed_until ? 1 : -1))
      .filter(g => {
        const key = `${norm(g.full_name)}|${norm(g.passport_number)}`
        if (onThis.has(key) || seenQ.has(key)) return false
        seenQ.add(key)
        return true
      })
      .slice(0, 40)

    return NextResponse.json({ candidates: found, query: q })
  }

  const { data: bk } = await supabase.from('bookings')
    .select('id, property_id, room_id, bed_id, check_in_date, ota_guest_name, guests(full_name, phone, email)')
    .eq('id', id).maybeSingle()
  if (!bk) return NextResponse.json({ error: 'Booking not found' }, { status: 404 })

  const b = bk as any
  const leadName = norm(b.guests?.full_name || b.ota_guest_name)
  const leadPhone = digits(b.guests?.phone)
  const leadEmail = norm(b.guests?.email)
  const unitId = b.bed_id ?? b.room_id

  // Everything at this property that ended on or before this stay begins.
  const { data: rows } = await supabase.from('bookings')
    .select('id, booking_ref, room_id, bed_id, check_in_date, check_out_date, status, ota_guest_name, guests(full_name, phone, email)')
    .eq('property_id', b.property_id)
    .neq('id', id)
    .not('status', 'in', '(cancelled,pending)')
    .lte('check_out_date', b.check_in_date)
    .gte('check_out_date', shiftDays(b.check_in_date, -LOOKBACK_DAYS))
    .order('check_out_date', { ascending: false })
    .limit(400)

  const scored = new Map<string, { reason: string; rank: number; ref: string; out: string }>()
  for (const r of (rows ?? []) as any[]) {
    const sameUnit = unitId && (r.bed_id ?? r.room_id) === unitId
    const name = norm(r.guests?.full_name || r.ota_guest_name)

    // Rank 0 is the strong one: this stay continues that one, in the same unit.
    if (sameUnit && r.check_out_date === b.check_in_date) {
      scored.set(r.id, { reason: 'Continues this unit — checked out the day this stay starts', rank: 0, ref: r.booking_ref, out: r.check_out_date })
      continue
    }
    if (leadName && name && name === leadName) {
      scored.set(r.id, { reason: 'Same guest name', rank: 1, ref: r.booking_ref, out: r.check_out_date })
      continue
    }
    if (leadPhone && digits(r.guests?.phone) === leadPhone) {
      scored.set(r.id, { reason: 'Same phone number', rank: 1, ref: r.booking_ref, out: r.check_out_date })
      continue
    }
    if (leadEmail && norm(r.guests?.email) === leadEmail) {
      scored.set(r.id, { reason: 'Same email address', rank: 1, ref: r.booking_ref, out: r.check_out_date })
      continue
    }
    // Rank 2: the unit's previous occupant, offered only because a guest who
    // moved rooms mid-stay is common and matches nothing above.
    if (sameUnit && r.check_out_date >= shiftDays(b.check_in_date, -3)) {
      scored.set(r.id, { reason: 'Previous guest in this unit', rank: 2, ref: r.booking_ref, out: r.check_out_date })
    }
  }
  if (!scored.size) return NextResponse.json({ candidates: [] })

  const { data: guests } = await supabase.from('booking_guests')
    .select('id, booking_id, full_name, nationality, date_of_birth, passport_number, gender, passport_photo_url, phone, email')
    .in('booking_id', [...scored.keys()])
    .order('guest_index')

  // Already on this booking? Then there is nothing to import for that person.
  const { data: mine } = await supabase.from('booking_guests')
    .select('full_name, passport_number').eq('booking_id', id)
  const here = new Set((mine ?? []).map((g: any) => `${norm(g.full_name)}|${norm(g.passport_number)}`))

  const seen = new Set<string>()
  const candidates = ((guests ?? []) as any[])
    .filter(hasDetails)
    .map(g => {
      const s = scored.get(g.booking_id)!
      return shape(g, s.ref, s.out, s.reason, s.rank)
    })
    .sort((a, b2) => a.rank - b2.rank || (a.stayed_until < b2.stayed_until ? 1 : -1))
    .filter(g => {
      const key = `${norm(g.full_name)}|${norm(g.passport_number)}`
      if (here.has(key) || seen.has(key)) return false
      seen.add(key)
      return true
    })

  return NextResponse.json({ candidates })
}

/**
 * POST { guest_ids: [...] } — copy those registrations onto this booking.
 *
 * The photo is COPIED rather than pointed at. Deleting a guest deletes their
 * stored image, and a shared path would take the new booking's TM.30 evidence
 * with it — the two stays have to be able to outlive each other.
 */
export async function POST(req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()

  const body = await req.json().catch(() => ({}))
  const ids: string[] = Array.isArray(body?.guest_ids) ? body.guest_ids.filter((x: unknown) => typeof x === 'string') : []
  if (!ids.length) return NextResponse.json({ error: 'guest_ids required' }, { status: 400 })

  const { data: booking } = await supabase.from('bookings').select('id, num_guests').eq('id', id).maybeSingle()
  if (!booking) return NextResponse.json({ error: 'Booking not found' }, { status: 404 })

  // Contact details come along too. The picker lists a returning guest WITH
  // their phone and email — staff choose a row partly by recognising them — and
  // importing a row that then showed neither made the import look like it had
  // dropped half of what was on screen. A registration carries its own pair;
  // where it has none, the earlier booking's guest record does.
  const { data: src } = await supabase.from('booking_guests')
    .select('id, booking_id, full_name, nationality, date_of_birth, passport_number, gender, phone, email, passport_photo_url, bookings(guests(phone, email))')
    .in('id', ids)
  if (!src?.length) return NextResponse.json({ error: 'Nothing found to import' }, { status: 404 })

  // A guest who has stayed on both a Thai ID and a passport appears twice in
  // the picker — once per document — and importing the second one filed the
  // same person as two occupants of one bed. SANN00296 reached immigration
  // that way. See lib/duplicate-registration for what counts as the same
  // person inside one booking, and why the rule there is looser than the one
  // used to merge guest records.
  const { data: already } = await supabase.from('booking_guests')
    .select('guest_index, full_name, passport_number').eq('booking_id', id)
  for (const g of src as any[]) {
    const clash = findDuplicate((already ?? []) as any[], g)
    if (clash) return NextResponse.json({ error: duplicateMessage(clash) }, { status: 409 })
  }

  const { data: existing } = await supabase.from('booking_guests')
    .select('guest_index').eq('booking_id', id).order('guest_index', { ascending: false }).limit(1)
  let nextIndex = ((existing?.[0]?.guest_index as number | undefined) ?? 0) + 1

  const created: any[] = []
  for (const g of src as any[]) {
    let photo: string | null = null
    if (g.passport_photo_url) {
      const ext = g.passport_photo_url.split('.').pop()?.toLowerCase() || 'jpg'
      const path = `${id}/imported-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
      const { error: cpErr } = await supabase.storage.from('passports').copy(g.passport_photo_url, path)
      // A missing source image must not lose the passport NUMBER as well: the
      // registration is still worth having without its picture.
      if (!cpErr) photo = path
    }
    const prev = g.bookings?.guests ?? null
    const { data: row, error } = await supabase.from('booking_guests').insert({
      booking_id: id,
      guest_index: nextIndex,
      full_name: g.full_name,
      nationality: g.nationality,
      date_of_birth: g.date_of_birth,
      passport_number: g.passport_number,
      gender: g.gender,
      phone: g.phone || prev?.phone || null,
      email: g.email || prev?.email || null,
      passport_photo_url: photo,
      // A booking with nothing registered yet takes its first import as guest
      // one, and guest one IS the primary — leaving that false left a booking
      // whose card the ร.ร.3 and the guest-record sync both look for by
      // is_primary with no card they could find.
      is_primary: nextIndex === 1,
    }).select('id, guest_index, full_name, nationality, date_of_birth, passport_number, gender, passport_photo_url, phone, email, is_primary').single()
    if (error) return NextResponse.json({ error: error.message, created }, { status: 500 })

    let signed_url: string | null = null
    if (photo) {
      const { data: signed } = await supabase.storage.from('passports').createSignedUrl(photo, 3600)
      signed_url = signed?.signedUrl ?? null
    }
    created.push({ ...row, signed_url })
    nextIndex += 1
  }

  // Keep the occupancy count in step, the way an added guest already does —
  // the TM.30 "expected" tally is read off it.
  const total = nextIndex - 1
  if (total > (booking.num_guests ?? 0)) {
    await supabase.from('bookings').update({ num_guests: total }).eq('id', id)
  }

  // Guest Information reads `guests`, not the cards. Importing a returning
  // guest filled the registration and left that panel blank beside it, which
  // is the whole complaint: the passport block knew the person and the block
  // under it did not. Filling blanks only, so a detail staff corrected on this
  // booking is never overwritten by a card from an older stay.
  if (created.some(g => g.guest_index === 1)) {
    await syncGuestFromIdCard(supabase, id)
  }

  await audit('booking.guests_imported', { type: 'booking', id }, {
    count: created.length,
    names: created.map(g => g.full_name),
  })

  return NextResponse.json({ guests: created })
}
