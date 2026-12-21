import { NextRequest, NextResponse } from 'next/server'
import { HOLD_COLUMNS, holdsBetween, type HoldFields } from '@/lib/stay-hold'
import { cleanRequests } from '@/lib/special-requests'
import { checkoutNoticesSince } from '@/lib/stay-requests'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { nextBookingRef, isOwnRef } from '@/lib/booking-ref'
import { audit } from '@/lib/audit'
import { beamPaidBookingIds } from '@/lib/payment-source'
import { groupsOf, type BookingGroupInfo, type GroupableBooking } from '@/lib/booking-group'
import { NOT_A_STAY } from '@/lib/booking-status'
import { closedUnitIds, CLOSED_MESSAGE } from '@/lib/unit-closures'
import { handledBySasani } from '@/lib/sasani-mark'

// GET — list bookings with filters
export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const propertyId = req.nextUrl.searchParams.get('property_id')
  const status = req.nextUrl.searchParams.get('status')
  const source = req.nextUrl.searchParams.get('source')
  const search = req.nextUrl.searchParams.get('q')
  // Date range, on whichever axis the list is sorted by: when guests ARRIVE, or
  // when the reservation was MADE. Same range control, two different questions.
  const from = req.nextUrl.searchParams.get('from')
  const to = req.nextUrl.searchParams.get('to')
  // check_in · check_out · booked — "who leaves today" is as ordinary a
  // question as "who arrives today", and only the first was answerable.
  const rawField = req.nextUrl.searchParams.get('date_field')
  const dateField = rawField === 'booked' ? 'booked' : rawField === 'check_out' ? 'check_out' : 'check_in'
  const isDate = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v)
  // A range is a deliberate narrowing, so it may legitimately return more rows
  // than the default page of recent bookings.
  const limit = parseInt(req.nextUrl.searchParams.get('limit') ?? (isDate(from) || isDate(to) ? '500' : '100'))

  const supabase = await createClient()

  // vehicle_plates arrives with migration 078. Until that has run the column
  // does not exist, and naming it here would fail the WHOLE list rather than
  // just losing a tag — so the query is built twice and the second one drops
  // it. The detail route is unaffected; it selects *.
  const columns = (withVehicles: boolean) => `
      id, booking_ref, ota_reservation_number, booked_at, check_in_date, check_out_date, nights, num_guests,
      room_type, total_amount, paid_amount, payment_status, booking_source,
      status, ota_guest_name, checkin_form_sent_at, checkin_form_completed_at,
      door_code, created_at, special_requests, internal_notes,${withVehicles ? '\n      vehicle_plates,' : ''}
      guests(full_name, phone, nationality, email),
      rooms(room_number, type, key_box_number),
      beds(bed_code, position)
    `

  const buildQuery = (select: string) => {
  let query = supabase
    .from('bookings')
    .select(select)
    .order('check_in_date', { ascending: false })
    .limit(limit)

  if (propertyId) query = query.eq('property_id', propertyId)
  if (status && status !== 'all') {
    const statusList = status.split(',').map(s => s.trim()).filter(Boolean)
    if (statusList.length === 1) query = query.eq('status', statusList[0])
    else query = query.in('status', statusList)
  }
  if (source && source !== 'all') query = query.eq('booking_source', source)

  if (isDate(from) || isDate(to)) {
    if (dateField === 'check_in' || dateField === 'check_out') {
      const col = dateField === 'check_in' ? 'check_in_date' : 'check_out_date'
      if (isDate(from)) query = query.gte(col, from!)
      if (isDate(to)) query = query.lte(col, to!)
    } else {
      // booked_at is the date the reservation was taken, but OTA imports and
      // older rows leave it null — created_at is when it reached us, so those
      // rows are matched on that instead of vanishing from the range.
      const lo = isDate(from) ? from! : '1970-01-01'
      const hi = isDate(to) ? to! : '2999-12-31'
      query = query.or(
        `and(booked_at.gte.${lo},booked_at.lte.${hi}),` +
        `and(booked_at.is.null,created_at.gte.${lo}T00:00:00,created_at.lte.${hi}T23:59:59.999)`,
      )
    }
  }
  // Staff paste whatever the guest quotes them — our SANN####, the OTA's
  // confirmation code, or a name.
  if (search) {
    const safe = search.replace(/["\\]/g, '')
    query = query.or(`booking_ref.ilike."%${safe}%",ota_guest_name.ilike."%${safe}%",ota_reservation_number.ilike."%${safe}%"`)
  }
    return query
  }

  let { data, error } = await buildQuery(columns(true))
  if (error && /vehicle_plates/i.test(error.message)) {
    console.warn('[bookings] no vehicle_plates column yet — run migration 078')
    ;({ data, error } = await buildQuery(columns(false)))
  }
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Building the select at runtime costs the inferred row type, so it is named
  // here. Only `id` is read below; the rest is passed straight through.
  const rows = (data ?? []) as unknown as ({ id: string } & Record<string, unknown>)[]

  // Which of these were paid through the gateway — one extra query for the whole
  // page, so the list can say "paid online via Beam" rather than just "paid".
  const beam = await beamPaidBookingIds(supabase, rows.map(b => b.id)).catch(() => new Set<string>())

  // Guests who have said they are leaving. The stay pass no longer checks
  // anyone out, so this mark is what stops a room going unclosed — and it has
  // to be visible without opening every booking. Thirty days covers any stay
  // still open; older notices belong to stays somebody has long since closed.
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const said = await checkoutNoticesSince(supabase, since).catch(() => ({} as Record<string, string>))

  // The beds that came in on one OTA reservation.
  //
  // The siblings are fetched rather than grouped out of `rows`, because this
  // list is filtered and paged: a party of three with one bed cancelled, or
  // one bed below the page limit, would otherwise be counted as a party of
  // two, and a marker that is sometimes wrong is worse than none. One extra
  // query for the page, by reservation number only — the source is matched
  // afterwards, in groupsOf.
  const resNos = [...new Set(rows
    .map(b => String(b.ota_reservation_number ?? '').trim())
    .filter(Boolean))]
  let groups = new Map<string, BookingGroupInfo>()
  if (resNos.length) {
    const { data: sibs } = await supabase.from('bookings')
      .select('id, booking_source, ota_reservation_number, status, rooms(room_number, key_box_number), beds(bed_code)')
      .in('ota_reservation_number', resNos)
    groups = groupsOf((sibs ?? []) as unknown as (GroupableBooking & {
      rooms?: { room_number?: string | number | null; key_box_number?: string | null } | null
      beds?: { bed_code?: string | null } | null
    })[], b => {
      const bed = Array.isArray(b.beds) ? b.beds[0] : b.beds
      const room = Array.isArray(b.rooms) ? b.rooms[0] : b.rooms
      return bed?.bed_code ?? (room?.key_box_number || (room?.room_number != null ? String(room.room_number) : null)) ?? null
    })
  }

  return NextResponse.json({
    // internal_notes is read only to tell whether Sasani handled the booking,
    // and is NOT sent: it holds door PINs and key-box codes, which belong on
    // the booking page, not in a list of every booking.
    bookings: rows.map(({ internal_notes, ...b }) => ({
      ...b,
      sasani: handledBySasani(internal_notes as string | null | undefined),
      paid_via_beam: beam.has(b.id),
      guest_said_checkout_at: said[b.id] ?? null,
      group: groups.get(b.id) ?? null,
    })),
  })
}

// POST — create booking manually (Booking.com, FIT, direct, etc.)
// Accepts: { property_id, check_in_date, check_out_date, booking_source,
//           guest: { full_name, phone, email, nationality },
//           num_guests, total_amount, paid_amount, payment_status,
//           door_code, internal_notes, ota_guest_name, room_id? }
export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json()
  const supabase = await createClient()

  if (!body.property_id) return NextResponse.json({ error: 'property_id required' }, { status: 400 })
  if (!body.check_in_date || !body.check_out_date) {
    return NextResponse.json({ error: 'check_in_date and check_out_date required' }, { status: 400 })
  }

  // Calculate nights
  const ci = new Date(body.check_in_date + 'T00:00:00Z').getTime()
  const co = new Date(body.check_out_date + 'T00:00:00Z').getTime()
  const nights = Math.max(1, Math.round((co - ci) / 86_400_000))
  if (co <= ci) return NextResponse.json({ error: 'Check-out must be after check-in' }, { status: 400 })

  // Resolve room — default to the property's first active room if not specified
  let roomId: string | null = body.room_id ?? null
  let roomType: string | null = body.room_type ?? null
  if (!roomId) {
    const { data: rooms } = await supabase
      .from('rooms').select('id, type').eq('property_id', body.property_id).eq('active', true).order('created_at').limit(1)
    if (rooms?.[0]) { roomId = rooms[0].id; roomType = rooms[0].type }
  } else if (!roomType) {
    const { data: room } = await supabase.from('rooms').select('type').eq('id', roomId).maybeSingle()
    if (room) roomType = room.type
  }
  const bedId: string | null = body.bed_id ?? null

  // A reservation can cover several units — a hostel stay is stored as one row
  // per room/bed, same as the website booking engine. `units` is the multi form;
  // a bare room_id/bed_id still works and means a single unit.
  interface Unit { room_id: string | null; bed_id: string | null; room_type?: string | null }
  const units: Unit[] = Array.isArray(body.units) && body.units.length
    ? body.units.map((u: { room_id?: string; bed_id?: string; room_type?: string }) => ({
        room_id: u.room_id ?? null, bed_id: u.bed_id ?? null, room_type: u.room_type ?? null,
      }))
    : [{ room_id: roomId, bed_id: bedId, room_type: roomType }]

  // Availability guard — refuse to book an occupied room / bed for these dates.
  // Overlap = existing.check_in < new.check_out AND existing.check_out > new.check_in.
  {
    const { data: overlapping } = await supabase.from('bookings')
      .select(`room_id, bed_id, booking_ref, ${HOLD_COLUMNS}`)
      .eq('property_id', body.property_id).not('status', 'in', NOT_A_STAY)
      .lt('check_in_date', body.check_out_date).gt('check_out_date', body.check_in_date)
    // A guest checked out ahead of their dates no longer holds the unit
    // (lib/stay-hold) — the desk can sell the bed they left.
    const rows = ((overlapping ?? []) as (HoldFields & { room_id: string | null; bed_id: string | null; booking_ref: string })[])
      .filter(o => holdsBetween(o, body.check_in_date, body.check_out_date))
    const seen = new Set<string>()
    for (const u of units) {
      if (!u.room_id && !u.bed_id) continue
      const key = u.bed_id ?? u.room_id!
      // The picker shouldn't allow it, but a duplicated unit would otherwise
      // create two bookings on the same bed.
      if (seen.has(key)) {
        return NextResponse.json({ error: 'เลือกห้อง/เตียงซ้ำกัน', code: 'DUPLICATE_UNIT' }, { status: 400 })
      }
      seen.add(key)
      const clash = u.bed_id
        ? rows.find(o => o.bed_id === u.bed_id)                          // dorm: same bed taken
        : rows.find(o => o.room_id === u.room_id && !o.bed_id)           // private room already booked
      if (clash) {
        return NextResponse.json(
          { error: `ห้อง/เตียงนี้ไม่ว่างในช่วงวันที่เลือก (ชนกับ ${clash.booking_ref})`, code: 'ROOM_UNAVAILABLE' },
          { status: 409 })
      }
    }
    // Closed on the timeline is out of inventory, for the desk as much as for
    // a guest — a bed in its own room's closed room is closed too.
    const closed = await closedUnitIds(supabase,
      units.flatMap(u => [u.bed_id, u.room_id]), body.check_in_date, body.check_out_date)
    if (units.some(u => (u.bed_id && closed.has(u.bed_id)) || (u.room_id && closed.has(u.room_id)))) {
      return NextResponse.json({ error: CLOSED_MESSAGE, code: 'UNIT_CLOSED' }, { status: 409 })
    }
  }

  // Get property for default pricing (channel-specific with base fallback)
  const { data: prop } = await supabase
    .from('properties')
    .select('base_price_per_night, channel_prices')
    .eq('id', body.property_id)
    .maybeSingle()
  const basePrice    = Number(prop?.base_price_per_night ?? 0)
  const source       = body.booking_source ?? 'direct'
  const channelRates = (prop?.channel_prices ?? {}) as Record<string, number>
  const channelRate  = channelRates[source] != null ? Number(channelRates[source]) : basePrice

  // Build rate_lines (per-night breakdown)
  // Priority: 1) provided rate_lines → 2) total_amount divided evenly → 3) channel_rate per night
  type RateLine = { date: string; rate: number }
  let rateLines: RateLine[] = []
  if (Array.isArray(body.rate_lines) && body.rate_lines.length > 0) {
    rateLines = body.rate_lines.map((r: { date: string; rate: number | string }) => ({
      date: r.date,
      rate: Number(r.rate) || 0,
    }))
  } else {
    // Generate from check_in to check_out
    const ciDate = new Date(body.check_in_date + 'T00:00:00Z')
    const defaultRate = body.total_amount != null && nights > 0
      ? Number(body.total_amount) / nights
      : channelRate
    for (let i = 0; i < nights; i++) {
      const d = new Date(ciDate.getTime() + i * 86_400_000)
      rateLines.push({ date: d.toISOString().slice(0, 10), rate: Math.round(defaultRate * 100) / 100 })
    }
  }

  const sumLines = rateLines.reduce((s, r) => s + (Number(r.rate) || 0), 0)

  // Extra fees (cleaning, service charge, etc.)
  type ExtraFee = { type: string; amount: number; note?: string }
  const extraFees: ExtraFee[] = Array.isArray(body.extra_fees)
    ? body.extra_fees.map((f: { type?: string; label?: string; amount?: number | string; note?: string }) => ({
        type: String(f.type ?? f.label ?? 'misc'),
        amount: Number(f.amount) || 0,
        note: f.note ? String(f.note) : '',
      }))
    : []
  const sumFees = extraFees.reduce((s, f) => s + (Number(f.amount) || 0), 0)

  const total = body.total_amount != null ? Number(body.total_amount) : (sumLines + sumFees)
  const paid  = body.paid_amount  != null ? Number(body.paid_amount)  : 0

  // Auto payment status if not provided
  let paymentStatus = body.payment_status
  if (!paymentStatus) {
    if (paid <= 0)            paymentStatus = 'pending'
    else if (paid < total)    paymentStatus = 'partial'
    else                       paymentStatus = 'paid'
  }

  // ── Who is this? ──────────────────────────────────────────────────────
  //
  // Three ways to arrive at a guest, in descending order of certainty:
  //
  //   1. the desk picked one from the search box  → use it, full stop
  //   2. the document number matches somebody     → the same person
  //   3. neither                                  → a new guest
  //
  // Only the document number is trusted without a human. Matching on name
  // would merge histories that cannot be unmerged — "Guy" is four rows in this
  // database and almost certainly four people — so the name searches and the
  // desk decides.
  //
  // Before this, every booking inserted a new row without looking, which is how
  // 221 bookings produced 277 guests and why nobody could count a repeat stay.
  let guestId: string | null = null
  const docNo = String(body.guest?.passport_number ?? '').toUpperCase().replace(/[\s-]/g, '')

  if (body.guest_id) {
    // Chosen in the UI. Verified rather than trusted: a stale id from a guest
    // deleted meanwhile would otherwise write a booking pointing at nothing.
    const { data: picked } = await supabase.from('guests')
      .select('id').eq('id', String(body.guest_id)).maybeSingle()
    if (!picked) return NextResponse.json({ error: 'ไม่พบผู้เข้าพักที่เลือกไว้ — กรุณาค้นหาใหม่' }, { status: 400 })
    guestId = picked.id
    // Fill only what is blank on the existing record: the desk may have typed a
    // phone number this guest did not have, and a returning guest's details
    // should grow rather than be overwritten by whatever was keyed today.
    const patch: Record<string, unknown> = {}
    for (const f of ['phone', 'email', 'nationality', 'passport_number', 'date_of_birth'] as const) {
      const incoming = (body.guest as Record<string, unknown> | undefined)?.[f]
      if (incoming == null || String(incoming).trim() === '') continue
      const { data: cur } = await supabase.from('guests').select(f).eq('id', guestId).maybeSingle()
      const existing = (cur as Record<string, unknown> | null)?.[f]
      if (existing == null || String(existing).trim() === '') patch[f] = incoming
    }
    if (Object.keys(patch).length) await supabase.from('guests').update(patch).eq('id', guestId)

  } else if (body.guest && (body.guest.full_name || body.guest.phone || body.guest.email)) {
    if (docNo.length >= 5) {
      const { data: same } = await supabase.from('guests')
        .select('id').ilike('passport_number', docNo).limit(1)
      if (same?.length) guestId = same[0].id
    }
    if (!guestId) {
      const { data: g, error: gErr } = await supabase
        .from('guests')
        .insert({
          full_name:       body.guest.full_name || body.ota_guest_name || 'Guest',
          phone:           body.guest.phone || null,
          email:           body.guest.email || null,
          nationality:     body.guest.nationality || null,
          passport_number: body.guest.passport_number || null,
          date_of_birth:   body.guest.date_of_birth || null,
        })
        .select('id')
        .single()
      if (gErr) return NextResponse.json({ error: `Guest creation failed: ${gErr.message}` }, { status: 500 })
      guestId = g.id
    }
  }
  // Only a guest this request CREATED may be rolled back on failure below.
  const guestIsNew = !!guestId && !body.guest_id

  if (source === 'travel_agent' && !body.agent_id) {
    if (guestIsNew && guestId) await supabase.from('guests').delete().eq('id', guestId)
    return NextResponse.json({ error: 'agent_id is required for travel_agent bookings' }, { status: 400 })
  }

  // Fill in each unit's room_type from its room record.
  const unitRoomIds = [...new Set(units.map(u => u.room_id).filter((x): x is string => !!x))]
  const { data: unitRooms } = unitRoomIds.length
    ? await supabase.from('rooms').select('id, type').in('id', unitRoomIds)
    : { data: [] as { id: string; type: string }[] }
  const typeByRoom = new Map((unitRooms ?? []).map(r => [r.id, r.type]))

  // Money is entered once for the whole reservation, so split it across the
  // units. Remainders land on the first booking, keeping the sum of the rows
  // exactly equal to the amount the guest was quoted.
  const n = units.length
  const splitMoney = (amount: number, i: number) => {
    const each = Math.floor((amount / n) * 100) / 100
    return i === 0 ? Math.round((amount - each * (n - 1)) * 100) / 100 : each
  }
  const guestsPerUnit = Math.max(1, Math.ceil((Number(body.num_guests) || 1) / n))

  const created: { id: string; booking_ref: string }[] = []
  let failure: string | null = null

  for (let i = 0; i < n; i++) {
    const u = units[i]
    const uRoomType = u.room_type ?? (u.room_id ? typeByRoom.get(u.room_id) ?? null : roomType)
    // Manual ref override only makes sense for a single unit, and only when it
    // is one of OURS — an OTA number pasted here would replace the internal
    // reference instead of being recorded as the channel's.
    const uRef = i === 0 && isOwnRef(body.booking_ref)
      ? String(body.booking_ref).trim()
      : await nextBookingRef(supabase)

    const insertPayload: Record<string, unknown> = {
      booking_ref: uRef,
      property_id: body.property_id,
      room_id: u.room_id,
      bed_id: u.bed_id,
      room_type: uRoomType,
      guest_id: guestId,
      booked_at: body.booked_at ?? new Date().toISOString().slice(0, 10),
      check_in_date: body.check_in_date,
      check_out_date: body.check_out_date,
      nights,
      num_guests: n === 1 ? (body.num_guests ?? 1) : guestsPerUnit,
      total_amount: splitMoney(total, i),
      paid_amount: splitMoney(paid, i),
      payment_status: paymentStatus,
      booking_source: source,
      status: body.status ?? 'confirmed',
      ota_reservation_number: body.ota_reservation_number ? String(body.ota_reservation_number).trim() : null,
      ota_guest_name: body.ota_guest_name ?? body.guest?.full_name ?? null,
      door_code: body.door_code ?? null,
      internal_notes: body.internal_notes ?? null,
      special_requests: cleanRequests(body.special_requests),
      rate_lines: n === 1 ? rateLines : rateLines.map(r => ({ date: r.date, rate: splitMoney(r.rate, i) })),
      extra_fees: n === 1 ? extraFees : extraFees.map(f => ({ ...f, amount: splitMoney(f.amount, i) })),
    }

    if (source === 'travel_agent') {
      insertPayload.agent_id = body.agent_id
      insertPayload.agent_voucher_number = body.agent_voucher_number ?? null
      insertPayload.agent_commission_amount =
        n === 1 ? (body.agent_commission_amount ?? null)
                : splitMoney(Number(body.agent_commission_amount) || 0, i)
    }

    const { data, error } = await supabase
      .from('bookings')
      .insert(insertPayload)
      .select('id, booking_ref, check_in_date, check_out_date, booking_source, status')
      .single()

    if (error || !data) { failure = error?.message ?? 'insert failed'; break }
    created.push(data)
  }

  // All or nothing: a half-created group would leave rooms held with no way for
  // staff to tell which rows belonged together.
  if (failure) {
    if (created.length) await supabase.from('bookings').delete().in('id', created.map(c => c.id))
    if (guestIsNew && guestId) await supabase.from('guests').delete().eq('id', guestId)
    return NextResponse.json({ error: failure }, { status: 500 })
  }

  await audit('booking.create', { type: 'booking', id: created[0]?.id }, {
    refs: created.map(c => c.booking_ref),
    check_in: body.check_in_date, check_out: body.check_out_date,
    source, units: created.length,
  })
  return NextResponse.json({ booking: created[0], bookings: created })
}
