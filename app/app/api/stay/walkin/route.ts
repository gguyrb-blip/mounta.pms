// POST /api/stay/walkin — create a Thungsao walk-in booking (payment pending).
// Body: { from, to, unitKey | unitKeys[], num_guests, bedIds?: string[],
//         guest: { full_name, phone?, nationality?, passport_number?, date_of_birth?, gender?, email?, tm30_consent? },
//         guests?: [{ full_name, nationality?, passport_number?, date_of_birth?, gender?, id_type? }], lang? }
// Capacity rules (validated server-side, mirroring the UI locks):
//   room  → one booking per room; num_guests must fit the rooms chosen, together
//   dorm  → 1 bed per guest: bedIds.length must equal num_guests, all beds free;
//           creates ONE booking per bed (same guest), paid together via /api/stay/pay.
//
// A party can take more than one private room in a single walk-in — a family
// with five people and a four-bed room needs the second room on the same visit,
// and sending them round the flow twice would give them two references, two
// payments and two stay passes for one arrival. Each room is still its own
// booking row (that is what a room_id is), but they are created together and
// settled together, exactly as the dorm's per-bed bookings already are.
import { NextRequest, NextResponse } from 'next/server'
import { syncBedStatus } from '@/lib/bed-status'
import { createClient } from '@/lib/supabase/server'
import { getHostelAvailability } from '@/lib/hostel-availability'
import { nextBookingRef } from '@/lib/booking-ref'
import { holdFields } from '@/lib/payments/holds'
import { SASANI_WALKIN_NOTE } from '@/lib/sasani-mark'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Write one booking_guests row (so admin sees every registered guest, TM-30).
async function putGuestRow(supabase: any, bookingId: string, idx: number, gin: Record<string, string>, isPrimary: boolean) {
  await supabase.from('booking_guests').delete().eq('booking_id', bookingId).eq('guest_index', idx)
  await supabase.from('booking_guests').insert({
    booking_id: bookingId,
    guest_index: idx,
    is_primary: isPrimary,
    full_name: (gin.full_name || '').trim() || 'Guest',
    nationality: gin.nationality || null,
    passport_number: gin.passport_number || null,
    // TM.30 asks for sex and date of birth by name, and the ร.ร.3 card has a
    // row for each. Collected on the form now, so they belong on the card.
    gender: gin.gender === 'M' || gin.gender === 'F' ? gin.gender : null,
    date_of_birth: /^\d{4}-\d{2}-\d{2}$/.test(gin.date_of_birth || '') ? gin.date_of_birth : null,
  })
}

export async function POST(req: NextRequest) {
  const body = await req.json()
  const { from, to, unitKey } = body as { from?: string; to?: string; unitKey?: string }
  // One key or several. Duplicates are dropped: a room is a single physical
  // room, so asking for it twice can only ever be a client bug.
  const rawKeys: unknown[] = Array.isArray(body.unitKeys) && body.unitKeys.length ? body.unitKeys : [unitKey]
  const unitKeys: string[] = [...new Set(rawKeys.filter((k): k is string => typeof k === 'string' && !!k))]
  // Accept a full guest list; fall back to the single-guest shape for compatibility.
  const guestsIn: Record<string, string>[] = Array.isArray(body.guests) && body.guests.length
    ? body.guests.map((x: Record<string, string>) => x || {})
    : [(body.guest ?? {}) as Record<string, string>]
  // The client sends both shapes, and they carry different halves of the lead.
  // `guests[]` is the register — one entry per person, with the name, document,
  // sex and date of birth off their own ID. `guest` is the party's contact
  // details and TM-30 consent, which belong to the lead alone and appear in no
  // entry. Reading the list and ignoring the other left the shared guest record
  // with no phone and no email — the two addresses the door code and the
  // confirmation are sent to — and tm30_consent false on every walk-in.
  const lead = guestsIn[0] ?? {}
  const guest: Record<string, string> = { ...((body.guest ?? {}) as Record<string, string>) }
  for (const [k, v] of Object.entries(lead)) {
    if (v !== '' && v != null) guest[k] = v as string
  }
  guestsIn[0] = guest // lead — shared guests record + validation
  const lang = body.lang != null && body.lang !== 'th' ? 'en' : 'th'
  const m = (th: string, en: string) => (lang === 'en' ? en : th)
  const numGuests = Math.max(1, Math.min(20, Number(body.num_guests) || 1))
  // Reservation was made now → stamp booked_at with today (Bangkok).
  const bookedOn = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())

  if (!from || !to || to <= from || !unitKeys.length) return NextResponse.json({ error: m('ข้อมูลวันเข้าพัก/ยูนิตไม่ครบ', 'Missing dates or unit') }, { status: 400 })
  if (!guest.full_name?.trim()) return NextResponse.json({ error: m('กรุณากรอกชื่อผู้เข้าพัก', 'Please enter the guest name') }, { status: 400 })

  const supabase = await createClient()
  // With a gateway in play the row starts as a HOLD: it reserves the unit while
  // the guest pays, and releases itself if they never do.
  const hold = await holdFields(supabase)
  const { data: prop } = await supabase.from('properties').select('id, name').eq('slug', 'thungsao').maybeSingle()
  if (!prop) return NextResponse.json({ error: m('ไม่พบที่พัก', 'Property not found') }, { status: 404 })

  const avail = await getHostelAvailability(supabase, prop.id, from, to)
  if (avail.closed) return NextResponse.json({ error: m('ช่วงวันนี้ปิดรับเข้าพัก', 'These dates are closed') }, { status: 409 })
  const picked = unitKeys.map(k => avail.units.find(u => u.key === k))
  if (picked.some(u => !u || u.availableCount < 1)) {
    return NextResponse.json({ error: m('ยูนิตนี้เต็มแล้ว กรุณาเลือกใหม่', 'This unit is sold out — please pick another') }, { status: 409 })
  }
  const units = picked as NonNullable<(typeof picked)[number]>[]
  if (units.filter(u => u.kind === 'dorm').length > 1) {
    return NextResponse.json({ error: m('กรุณาเลือกห้อง Dorm ครั้งละหนึ่งห้อง', 'Please pick one dorm room at a time') }, { status: 400 })
  }

  // ── The basket ──
  //
  // One line per booking row we are about to write: a dorm bed is a row, and so
  // is a whole room. Building the whole list before writing anything means the
  // beds, the rooms, the total and the guest registrations all come from the
  // same pass — there is no second place for them to disagree.
  const bedIds: string[] = Array.isArray(body.bedIds) ? body.bedIds.map(String) : []

  interface Line { unit: (typeof units)[number]; bedId: string | null; sleeps: number; guests: number }
  const lines: Line[] = []
  for (const u of units) {
    if (u.kind === 'dorm') {
      const freeIds = new Set((u.freeBeds ?? []).map(b => b.id))
      if (!bedIds.length) {
        return NextResponse.json({ error: m('กรุณาเลือกจำนวนเตียง', 'Please choose how many beds') }, { status: 400 })
      }
      if (bedIds.some(id => !freeIds.has(id))) {
        return NextResponse.json({ error: m('มีเตียงที่เพิ่งถูกจองไป กรุณาเลือกใหม่', 'A selected bed was just taken — please pick again') }, { status: 409 })
      }
      // A bed holds exactly one person — that is what a bed is.
      for (const id of bedIds) lines.push({ unit: u, bedId: id, sleeps: 1, guests: 1 })
    } else {
      lines.push({ unit: u, bedId: null, sleeps: u.capacity, guests: 1 })
    }
  }
  if (!lines.length) return NextResponse.json({ error: m('ยังไม่ได้เลือกที่พัก', 'Nothing selected') }, { status: 400 })

  // The party size comes from the guest; the basket says whether it fits. Every
  // line takes one person first, then the rooms fill up in the order they were
  // chosen — a party of five in a 4-bed and a 2-bed is registered 4 + 1 rather
  // than 3 + 2, and every person lands on exactly one booking for TM-30.
  const seats = lines.reduce((n, l) => n + l.sleeps, 0)
  if (numGuests > seats) {
    return NextResponse.json({
      error: m(`ที่พักที่เลือกรับได้ ${seats} ท่าน`, `The beds and rooms you picked hold ${seats} guests`),
    }, { status: 400 })
  }
  if (numGuests < lines.length) {
    return NextResponse.json({
      error: m(`เลือกไว้ ${lines.length} ที่ แต่มีผู้เข้าพัก ${numGuests} ท่าน กรุณาลดจำนวนที่พักหรือเพิ่มผู้เข้าพัก`,
               `You picked ${lines.length} beds/rooms for ${numGuests} guests — drop one, or add a guest`),
    }, { status: 400 })
  }
  let spare = numGuests - lines.length
  for (const l of lines) {
    const add = Math.min(l.sleeps - 1, spare)
    l.guests += add; spare -= add
  }

  // ── The shared guest record: found if we already have them, else created ──
  //
  // This used to insert unconditionally, and every returning walk-in guest
  // became a new person. Forty-two walk-ins had produced thirty separate
  // records, eight people were stored twice or more, and one regular's stay
  // history was split four ways — so the repeat-stay search, the VIP mark and
  // the counted favourites on their profile all looked at a stranger.
  //
  // Matched on the identity document and nothing else. A name is a coincidence
  // Thai and Malay names produce constantly, and a phone is a household: the
  // duplicate audit turned up a couple and a family behind one number. The
  // document number is the one key that means one human being, which is why it
  // is also the only rule the merges were ever run on.
  //
  // Compared with punctuation and spacing stripped, because the same ID card
  // reaches this table as "1 9098 00454 91 8" one visit and "1909800454918"
  // the next.
  const docKey = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const wanted = docKey(guest.passport_number)

  let guestId: string | null = null
  if (wanted.length >= 6) {
    const { data: known } = await supabase.from('guests')
      .select('id, passport_number').not('passport_number', 'is', null).limit(5000)
    guestId = (known ?? []).find((k: { passport_number: string }) => docKey(k.passport_number) === wanted)?.id ?? null
  }

  if (guestId) {
    // Blanks only. A returning guest may have given a new phone today, and
    // that is worth having — but staff may also have corrected a name or a
    // nationality by hand since the last visit, and this must not undo it.
    const { data: rec } = await supabase.from('guests').select('*').eq('id', guestId).maybeSingle()
    const patch: Record<string, unknown> = {}
    const fresh: Record<string, unknown> = {
      nationality: guest.nationality || null,
      date_of_birth: /^\d{4}-\d{2}-\d{2}$/.test(guest.date_of_birth || '') ? guest.date_of_birth : null,
      gender: guest.gender === 'M' || guest.gender === 'F' ? guest.gender : null,
      phone: guest.phone || null,
      email: guest.email || null,
    }
    for (const [k, v] of Object.entries(fresh)) if (v && !rec?.[k]) patch[k] = v
    if (guest.tm30_consent && !rec?.tm30_consent) patch.tm30_consent = true
    if (Object.keys(patch).length) await supabase.from('guests').update(patch).eq('id', guestId)
  } else {
    const { data: g, error: gErr } = await supabase.from('guests').insert({
      full_name: guest.full_name.trim(),
      nationality: guest.nationality || null,
      date_of_birth: /^\d{4}-\d{2}-\d{2}$/.test(guest.date_of_birth || '') ? guest.date_of_birth : null,
      gender: guest.gender === 'M' || guest.gender === 'F' ? guest.gender : null,
      passport_number: guest.passport_number || null,
      phone: guest.phone || null,
      email: guest.email || null,
      tm30_consent: !!guest.tm30_consent,
    }).select('id').single()
    if (gErr) return NextResponse.json({ error: gErr.message }, { status: 500 })
    guestId = g.id
  }
  const g = { id: guestId as string }

  // ── Write one booking per line, in basket order ──
  const bookingIds: string[] = []
  const guestCounts: number[] = []
  let firstRef = ''
  let total = 0
  let guestAt = 0
  for (const line of lines) {
    const u = line.unit
    const ref = await nextBookingRef(supabase)
    if (!firstRef) firstRef = ref
    const { data: booking, error: bErr } = await supabase.from('bookings').insert({
      booking_ref: ref, property_id: prop.id, guest_id: g.id,
      room_id: u.roomId, bed_id: line.bedId,
      booked_at: bookedOn,
      check_in_date: from, check_out_date: to, nights: avail.nights,
      room_type: u.type, total_amount: u.total, paid_amount: 0,
      payment_status: 'pending', booking_source: 'walk_in', ...hold, lang,
      num_guests: line.guests,
      ...(body.via === 'sasani' ? { internal_notes: SASANI_WALKIN_NOTE } : {}),
    }).select('id, total_amount').single()
    if (bErr) return NextResponse.json({ error: bErr.message }, { status: 500 })
    bookingIds.push(booking.id)
    guestCounts.push(line.guests)
    total += Number(booking.total_amount) || 0
    // Derived, not asserted. A walk-in booked for a future night — or one still
    // holding while the guest pays — must not mark the bed occupied tonight;
    // syncBedStatus works that out from the booking instead of assuming it.
    if (line.bedId) await syncBedStatus(supabase, line.bedId)
    // Register this line's share of the party (guest_index 1..N within it).
    for (let k = 0; k < line.guests; k++) {
      await putGuestRow(supabase, booking.id, k + 1, guestsIn[guestAt] ?? guest, guestAt === 0)
      guestAt++
    }
  }

  return NextResponse.json({
    bookingIds, ref: firstRef, total, nights: avail.nights,
    unitLabel: units.map(u => u.label).join(' + '),
    unitKind: units.some(u => u.kind === 'dorm') ? 'dorm' : 'room',
    // How many people went onto each booking, in the same order — the client
    // files each ID photo against the bed or room that person is sleeping in.
    guestCounts,
  })
}
