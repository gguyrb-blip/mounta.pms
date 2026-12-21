// POST /api/inbound/trip — a Trip.com reservation email, forwarded here by the
// Gmail Apps Script on the hotel inbox (see docs/inbound-email.md).
//
// Two things can happen, and never a third:
//   • the reservation number is already in the system → RECONCILE it (fix the
//     channel, the price, the guest name) — never a duplicate booking
//   • it is new → create the booking on a free unit
//
// Money: total_amount is the SELLING price (Trip.com's "Original room rate"),
// because that is what the room was sold for and what the rate calendar is
// measured against. What survives their commission goes in net_amount, the
// field Accounting and the P&L already read.
// Anything the parser could not read, a room type we cannot match, no free
// unit: nothing is written and the hotel is emailed to key it by hand.
// Guessing here means a phantom booking or a double-sold bed. A cancellation
// cancels the booking it names (lib/inbound/ota-cancel.ts).
//
// Trust: email FROM headers are trivially forged, so this endpoint is gated on a
// shared secret the forwarder holds, and only accepts a trip.com sender. Gmail
// has already run SPF/DKIM before the script ever sees the message.
import { NextRequest, NextResponse } from 'next/server'
import { preferLowerBunks } from '@/lib/bed-order'
import { closedUnitIds } from '@/lib/unit-closures'
import { createClient } from '@/lib/supabase/server'
import { parseTripEmail, matchRoom } from '@/lib/inbound/trip-com'
import { matchProperty, type PropertyLike } from '@/lib/inbound/property-match'
import { nextBookingRef } from '@/lib/booking-ref'
import { sendHotelNotification, autoCreatedNote } from '@/lib/email'
import { audit } from '@/lib/audit'
import { cancelFromOta, cancelledByOta, notifyOtaCancelled } from '@/lib/inbound/ota-cancel'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ALLOWED_SENDER = /(^|[@.])trip\.com$/i

/**
 * Ask staff to handle it, and say exactly why. Always HTTP 200: a retry from
 * the forwarder would just deliver the same unparseable mail again.
 *
 * Sent ONCE per reservation per reason. The same handful of emails — a
 * cancellation, a room we cannot match — is re-read on every replay, and mailing
 * staff about them again each time buries the one message that is new.
 */
async function handOver(subject: string, detail: Record<string, unknown>, ota?: string | null) {
  const already = ota ? await alreadyReported(ota, subject) : false
  if (!already) {
    await sendHotelNotification(`📥 Trip.com: ${subject}`, {
      ...detail,
      'ต้องทำ': detail['ต้องทำ'] ?? 'คีย์การจองนี้ในระบบเอง (Bookings → New booking)',
    }, {
      push: { topic: 'urgent', title: `Trip.com: ต้องตรวจสอบเอง`, body: subject, url: '/admin/bookings' },
    }).catch(() => null)
    if (ota) await audit('booking.inbound.skipped', undefined, { ota, reason: subject }).catch(() => null)
  }
  return NextResponse.json({ ok: true, action: 'handed_to_staff', reason: subject, notified: !already })
}

/** Have we already emailed staff about this reservation for this reason? */
async function alreadyReported(ota: string, reason: string): Promise<boolean> {
  try {
    const supabase = await createClient()
    const { data } = await supabase.from('staff_activity_log')
      .select('id').eq('action', 'booking.inbound.skipped')
      .eq('meta->>ota', ota).eq('meta->>reason', reason).limit(1)
    return (data ?? []).length > 0
  } catch { return false }
}

export async function POST(req: NextRequest) {
  const secret = process.env.INBOUND_EMAIL_SECRET
  if (!secret) return NextResponse.json({ error: 'inbound email not configured' }, { status: 503 })
  if (req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const body = await req.json().catch(() => null) as
    | { from?: string; subject?: string; text?: string; verified?: boolean; ping?: boolean } | null

  // A heartbeat from the forwarder, sent every run whether or not there is mail.
  //
  // Without it, "no bookings arrived today" and "the Apps Script stopped
  // running a week ago" look exactly the same from here — and Google disables a
  // failing trigger quietly, so the second one is not rare. A ping makes the
  // difference visible: silence now means the forwarder is gone, not that
  // nobody booked.
  if (body?.ping) {
    await audit('booking.inbound.ping', undefined, { at: new Date().toISOString() }).catch(() => null)
    return NextResponse.json({ ok: true, pong: true })
  }

  if (!body?.text) return NextResponse.json({ error: 'text required' }, { status: 400 })

  const from = String(body.from ?? '')
  const domain = from.split('@').pop()?.replace(/[>\s]/g, '') ?? ''
  if (!ALLOWED_SENDER.test(domain)) {
    return NextResponse.json({ error: `sender not allowed: ${domain}` }, { status: 403 })
  }

  const r = parseTripEmail({ subject: body.subject, text: body.text })
  const label = `${r.reservationNo ?? '—'} · ${r.guestName ?? '—'}`

  // Recorded BEFORE anything can go wrong with it. Every other log line here
  // describes an outcome; this one describes an arrival, which is the only way
  // to tell "the email never reached us" from "it reached us and we threw".
  await audit('booking.inbound.received', undefined, {
    ota: r.reservationNo ?? null,
    subject: body.subject ?? null,
    guest: r.guestName ?? null,
  }).catch(() => null)

  // A cancellation cancels — see lib/inbound/ota-cancel.ts for what it will
  // and won't touch.
  if (r.cancelled) {
    if (!r.reservationNo) {
      return handOver('อีเมลแจ้งยกเลิก แต่อ่านเลขจองไม่ได้', {
        'ผู้เข้าพัก': r.guestName ?? '—', 'หัวข้ออีเมล': body.subject ?? '—',
        'ต้องทำ': 'ค้นหาการจองจากชื่อใน Bookings แล้วยกเลิกเอง',
      })
    }
    const c = await cancelFromOta(await createClient(), { reservationNo: r.reservationNo, channel: 'trip_com', label: 'Trip.com' })
    if (c.kind === 'cancelled') {
      await notifyOtaCancelled(c, { channel: 'Trip.com', reservationNo: r.reservationNo, guestName: r.guestName ?? null })
      return NextResponse.json({ ok: true, action: 'cancelled', booking_refs: c.refs })
    }
    if (c.kind === 'already') return NextResponse.json({ ok: true, action: 'already_cancelled', booking_refs: c.refs })
    if (c.kind === 'in_house') {
      return handOver('อีเมลแจ้งยกเลิก แต่ลูกค้าเช็คอินแล้ว', {
        'เลขจอง Trip.com': r.reservationNo, 'ผู้เข้าพัก': r.guestName ?? '—',
        'การจองในระบบ': `${c.refs.join(', ')} · ${c.status}`,
        'หมายเหตุ': 'ระบบไม่ยกเลิกการจองที่ลูกค้าเข้าพักแล้ว',
        'ต้องทำ': 'ตรวจสอบกับลูกค้า / Trip.com แล้วปรับสถานะเอง',
      }, r.reservationNo)
    }
    return handOver('อีเมลแจ้งยกเลิก แต่ไม่พบการจองในระบบ', {
      'เลขจอง Trip.com': r.reservationNo, 'ผู้เข้าพัก': r.guestName ?? '—',
      'หมายเหตุ': 'ไม่มีการจองที่มีเลขนี้ — ถ้าไม่เคยคีย์ไว้ ไม่ต้องทำอะไร',
      'ต้องทำ': 'ถ้าเคยคีย์ไว้โดยไม่ได้ใส่เลขจอง Trip.com ให้ค้นหาจากชื่อแล้วยกเลิกเอง',
    }, r.reservationNo)
  }
  if (!r.reservationNo || !r.checkIn || !r.checkOut) {
    return handOver('อ่านอีเมลไม่ครบ', {
      'อ่านได้': JSON.stringify(r), 'หัวข้ออีเมล': body.subject ?? '—',
    }, r.reservationNo)
  }
  // The price in the system is the "Original room rate" and nothing else. No
  // fallback to the final (post-commission) figure: guessing with it would
  // understate the sale and disagree with the rate calendar, which is worse
  // than asking a human to key one booking.
  if (r.grossAmount == null) {
    return handOver('อ่านราคาขายไม่ได้ (Original room rate)', {
      'เลขจอง': label, 'วันที่': `${r.checkIn} → ${r.checkOut}`,
      'ยอดสุทธิที่อ่านได้': r.netAmount != null ? `฿${r.netAmount}` : '—',
      'หมายเหตุ': 'ระบบไม่ใช้ยอดสุทธิแทนราคาขาย — ต้องคีย์ราคาขายเอง',
    }, r.reservationNo)
  }

  const supabase = await createClient()

  // ── Already here? Reconcile rather than duplicate ──────────────────────
  // A list, not maybeSingle(): one Trip.com number routinely covers several
  // beds, and maybeSingle() ERRORS on multiple rows — which read as "not found"
  // and created a duplicate of the whole party, twice.
  const { data: existingRows } = await supabase.from('bookings')
    .select('id, booking_ref, booking_source, total_amount, net_amount, num_guests, ota_guest_name, status, cancellation_notes')
    .eq('ota_reservation_number', r.reservationNo)
  // Cancelled rows do not hold the number: a stay that was cancelled and rebooked
  // under the same number should come back.
  const live = (existingRows ?? []).filter(x => x.status !== 'cancelled')
  // ...unless Trip.com itself cancelled it: then this is the original
  // confirmation read again, and booking it would undo the cancellation.
  if (!live.length && cancelledByOta(existingRows ?? [])) {
    return NextResponse.json({ ok: true, action: 'already_cancelled' })
  }
  const existing = live[0] ?? null
  const unitsHeld = live.length

  if (existing) {
    const patch: Record<string, unknown> = {}
    // Keyed against the wrong channel is the common slip, and the channel drives
    // commission and the P&L.
    if (existing.booking_source !== 'trip_com') patch.booking_source = 'trip_com'
    // total_amount is the SELLING price — the rate before the channel takes its
    // cut. What actually reaches the bank goes in net_amount, which is the field
    // Accounting and the P&L already read.
    // Only when this reservation is ONE booking here. The email's figures cover
    // the whole reservation, so writing them onto one bed of a multi-bed party
    // would multiply the party's value by the number of beds.
    if (unitsHeld === 1) {
      if (r.grossAmount && Math.abs(Number(existing.total_amount) - r.grossAmount) > 0.01) {
        patch.total_amount = r.grossAmount
        patch.paid_amount = r.grossAmount
        patch.rate_lines = null
      }
      if (r.netAmount != null && existing.net_amount == null) patch.net_amount = r.netAmount
      if (r.guests && Number(existing.num_guests) !== r.guests) patch.num_guests = r.guests
    }
    if (r.guestName && !existing.ota_guest_name) patch.ota_guest_name = r.guestName

    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ ok: true, action: 'already_correct', booking_ref: existing.booking_ref })
    }
    await supabase.from('bookings').update(patch).eq('id', existing.id)
    await audit('booking.inbound.reconcile', { type: 'booking', id: existing.id },
      { booking_ref: existing.booking_ref, source: 'trip_com_email', ...patch })
    await sendHotelNotification(`✅ Trip.com: อัปเดตการจอง ${existing.booking_ref}`, {
      'เลขจอง Trip.com': r.reservationNo,
      'ผู้เข้าพัก': r.guestName ?? '—',
      'แก้ไขให้': Object.entries(patch).map(([k, v]) => `${k} → ${v}`).join(' · '),
      'ราคาขาย (ก่อนหักคอมฯ)': r.grossAmount != null ? `฿${r.grossAmount}` : '—',
      'ยอดรับสุทธิ': r.netAmount != null ? `฿${r.netAmount}` : '—',
    }).catch(() => null)
    return NextResponse.json({ ok: true, action: 'reconciled', booking_ref: existing.booking_ref, patch })
  }

  // ── New reservation ───────────────────────────────────────────────────
  const { data: properties } = await supabase.from('properties').select('id, slug, name')
  if (!(properties ?? []).length) return handOver('ไม่พบที่พัก', { 'เลขจอง': label })

  // WHICH BUILDING. This used to be the constant 'thungsao', which was true for
  // as long as Thungsao was our only listing. Hat Yai's first Trip.com
  // reservation was then scored against Thungsao's three room types, matched
  // none, and was reported as an unmatchable room type — a message about the
  // wrong problem entirely.
  //
  // The room is looked up across BOTH properties first, the way the Airbnb route
  // already does it, because a room name that belongs to one property answers
  // the property question too. The listing name only has to decide it when the
  // room type cannot.
  const { data: rooms } = await supabase.from('rooms')
    .select('id, room_number, capacity, property_id').eq('active', true)

  // Match on distinctive words, not on the whole string: Trip.com sells our
  // "10-Bed Male Dormitory Room" as "Bed in Dormitory Room (Male Only)" with the
  // rate plan tacked on, so no prefix or substring of ours appears in it.
  const match = matchRoom(r.roomType, (rooms ?? []) as { id: string; room_number: string }[])
  let room = match.room ? (rooms ?? []).find(x => x.id === match.room!.id)! : null

  const pm = matchProperty(r.hotelName, (properties ?? []) as PropertyLike[])
  // The whole email only as a fallback: the listing line is the precise field,
  // and the body carries words ("dormitory", "house") that belong to prose.
  const propMatch = pm.property ? pm : matchProperty(body.text ?? null, (properties ?? []) as PropertyLike[])

  // A property that sells one thing has already answered the room question.
  // Hat Yai is the whole four-bedroom house — a single room row, named WHOLE,
  // which shares no word with "Sann Four-Bedroom House" and never will. There is
  // nothing to match and nothing to get wrong: one active room is the room.
  if (!room && propMatch.property) {
    const mine = (rooms ?? []).filter(x => x.property_id === propMatch.property!.id)
    if (mine.length === 1) room = mine[0]
  }

  if (!room) {
    return handOver('จับคู่ประเภทห้องไม่ได้', {
      'ที่พักที่อ่านได้': propMatch.property ? propMatch.property.name : `ไม่ทราบ (${r.hotelName ?? 'ไม่มีชื่อในอีเมล'})`,
      'ห้องในอีเมล': r.roomType ?? '—',
      'ห้องในระบบ': (rooms ?? []).map(x => x.room_number).join(' · '),
      'คะแนนที่คำนวณได้': match.scores.map(x => `${x.room_number}: ${x.score}`).join(' · '),
      'เลขจอง': label, 'วันที่': `${r.checkIn} → ${r.checkOut}`,
    }, r.reservationNo)
  }

  // The room decides the property, not the other way round: a booking row whose
  // property_id disagrees with its room_id is invisible on the room board.
  const prop = (properties ?? []).find(p => p.id === room!.property_id)
  if (!prop) return handOver('ไม่พบที่พักของห้องนี้', { 'เลขจอง': label, 'ห้อง': room.room_number })

  // The listing said one building and the room belongs to another. Both signals
  // are usually right, so their disagreeing means one of them was read wrong —
  // and keying a stay against the wrong building is not discovered until a guest
  // is standing at a door nobody held for them.
  if (propMatch.property && propMatch.property.id !== prop.id) {
    return handOver('ที่พักในอีเมลไม่ตรงกับห้องที่จับคู่ได้', {
      'ที่พักในอีเมล': `${propMatch.property.name} (${r.hotelName ?? '—'})`,
      'ห้องที่จับคู่ได้': `${room.room_number} — ${prop.name}`,
      'ห้องในอีเมล': r.roomType ?? '—',
      'เลขจอง': label, 'วันที่': `${r.checkIn} → ${r.checkOut}`,
    }, r.reservationNo)
  }

  // Free on those nights? Dorm beds are sold individually; private rooms whole.
  const { data: beds } = await supabase.from('beds').select('id, bed_code, position').eq('room_id', room.id)
  const { data: clash } = await supabase.from('bookings')
    .select('id, bed_id').eq('room_id', room.id)
    .not('status', 'in', '(cancelled,no_show)')
    .lt('check_in_date', r.checkOut).gt('check_out_date', r.checkIn)

  // "| 2 room(s)" means the guest bought two beds, and each bed is its own
  // booking here — one row holding both would leave the second bed sellable.
  //
  // A count we could not read is NOT one room. Reservation 1433814530776440 was
  // for two beds; the line wrapped, the count came back empty, `|| 1` turned
  // that into a confident single booking holding both beds' money, and the
  // second bed went back on sale for a guest who had already paid for it.
  // Unknown goes to a human, the same way an unreadable price already does.
  if (r.rooms == null) {
    return handOver('อ่านจำนวนห้องไม่ได้', {
      'เลขจอง': label, 'วันที่': `${r.checkIn} → ${r.checkOut}`,
      'ประเภทห้อง': r.roomType ?? '—',
      'หมายเหตุ': 'อีเมลไม่ได้บอกจำนวนห้องชัดเจน หรือบอกไม่ตรงกันหลายที่ — คีย์เองเพื่อไม่ให้ตกห้อง',
    }, r.reservationNo)
  }
  const wantUnits = Math.max(1, Math.min(10, r.rooms))
  let bedIds: (string | null)[] = [null]
  // Closed on the timeline is taken: a bed under repair is no bed to sell.
  const closed = await closedUnitIds(supabase, [room.id, ...(beds ?? []).map(b => b.id)], r.checkIn, r.checkOut)
  if (closed.has(room.id)) {
    return handOver('ห้องถูกปิดในช่วงวันดังกล่าว', { 'เลขจอง': label, 'ห้อง': room.room_number, 'วันที่': `${r.checkIn} → ${r.checkOut}` }, r.reservationNo)
  }
  if ((beds ?? []).length > 0) {
    const taken = new Set((clash ?? []).map(c => c.bed_id).filter(Boolean) as string[])
    for (const id of closed) taken.add(id)
    // Lower bunks first — nobody chose the top one, the sort order did.
    const free = preferLowerBunks((beds ?? []).filter(b => !taken.has(b.id)))
    if (free.length < wantUnits) {
      return handOver('เตียงว่างไม่พอ', {
        'เลขจอง': label, 'ห้อง': room.room_number, 'วันที่': `${r.checkIn} → ${r.checkOut}`,
        'ต้องการ': `${wantUnits} เตียง`, 'ว่างจริง': `${free.length} เตียง`,
      }, r.reservationNo)
    }
    bedIds = free.slice(0, wantUnits).map(b => b.id)
  } else {
    if ((clash ?? []).length > 0) {
      return handOver('ห้องไม่ว่างในช่วงวันดังกล่าว', { 'เลขจอง': label, 'ห้อง': room.room_number, 'วันที่': `${r.checkIn} → ${r.checkOut}` }, r.reservationNo)
    }
    if (wantUnits > 1) {
      return handOver('จองหลายห้อง แต่ห้องนี้ขายทั้งห้อง', {
        'เลขจอง': label, 'ห้อง': room.room_number, 'จำนวนห้องในอีเมล': String(wantUnits),
      }, r.reservationNo)
    }
  }

  const nights = r.nights
    ?? Math.max(1, Math.round((Date.parse(r.checkOut) - Date.parse(r.checkIn)) / 86_400_000))
  // The selling price is the rate before Trip.com's discounts and commission —
  // that is what the room was sold for, and what the rate calendar is measured
  // against. The post-commission figure is money received, not price.
  // The selling price is "Original room rate (incl. taxes and fees)" and nothing
  // else. Falling back to the post-commission figure when that line is missing
  // silently books the stay at the payout instead of the price — which is how
  // SANN00183/00184 landed at 688.82 for two beds sold at 420 each. No gross,
  // no booking: staff key it rather than the system understating the sale.
  if (r.grossAmount == null) {
    return handOver('อ่านยอด Original room rate ไม่ได้', {
      'เลขจอง': label, 'วันที่': `${r.checkIn} → ${r.checkOut}`,
      'ยอดที่อ่านได้': `Final room rate: ${r.netAmount ?? '—'}`,
      'หมายเหตุ': 'ระบบจะบันทึกราคาขายจากบรรทัด "Original room rate (incl. taxes and fees)" เท่านั้น',
    })
  }
  // The email totals cover the WHOLE reservation, so split them across the units.
  const totalAll = r.grossAmount
  const netAll = r.netAmount != null && r.netAmount !== totalAll ? r.netAmount : null
  const total = Math.round((totalAll / bedIds.length) * 100) / 100
  const net = netAll != null ? Math.round((netAll / bedIds.length) * 100) / 100 : null
  // Guests likewise: 2 adults over 2 beds is one person per bed.
  const guestsPerUnit = Math.max(1, Math.round((r.guests ?? bedIds.length) / bedIds.length))

  const { data: guest } = await supabase.from('guests')
    .insert({ full_name: r.guestName ?? 'Trip.com guest' }).select('id').single()

  const createdRefs: string[] = []
  let createErr: string | null = null
  let createdId: string | null = null
  for (const bedId of bedIds) {
    const ref = await nextBookingRef(supabase)
    const { data: row, error: e } = await supabase.from('bookings').insert({
    booking_ref: ref,
    property_id: prop.id,
    room_id: room.id,
    bed_id: bedId,
    guest_id: guest?.id ?? null,
    ota_guest_name: r.guestName,
    ota_reservation_number: r.reservationNo,
    booking_source: 'trip_com',
    check_in_date: r.checkIn,
    check_out_date: r.checkOut,
    nights,
    num_guests: guestsPerUnit,
    total_amount: total,
    paid_amount: total,
    // Money actually received after the channel's cut — read by Accounting and
    // the P&L, and otherwise keyed in by hand for every OTA booking.
    net_amount: net,
    // Prepaid to Trip.com: the money reaches us on their payout cycle, so it is
    // paid_online (a receivable), not cash in our bank.
    payment_status: 'paid_online',
    status: 'confirmed',
    booked_at: new Date().toISOString().slice(0, 10),
    internal_notes: `สร้างอัตโนมัติจากอีเมล Trip.com · ราคาขาย ${r.grossAmount ?? '—'} · รับสุทธิหลังหักคอมฯ ${r.netAmount ?? '—'}${bedIds.length > 1 ? ` · แบ่ง ${bedIds.length} เตียง` : ''}`,
    }).select('id, booking_ref').single()

    if (e) { createErr = e.message; break }
    createdRefs.push(row!.booking_ref)
    createdId = createdId ?? row!.id
  }

  if (createErr || !createdRefs.length) {
    return handOver('สร้างการจองไม่สำเร็จ', { 'เลขจอง': label, 'ข้อผิดพลาด': createErr ?? 'ไม่ทราบสาเหตุ', 'สร้างไปแล้ว': createdRefs.join(', ') || '—' })
  }

  await audit('booking.inbound.create', { type: 'booking', id: createdId! },
    { booking_ref: createdRefs.join(', '), source: 'trip_com_email', ota: r.reservationNo, units: createdRefs.length })
  const bedNames = bedIds.map(id => (beds ?? []).find(b => b.id === id)?.bed_code).filter(Boolean)
  await sendHotelNotification(`🆕 Trip.com: การจองใหม่ ${createdRefs.join(' + ')}`, {
    'ผู้เข้าพัก': r.guestName ?? '—',
    // Which building, on every notification: with two listings live, "Double
    // Room" alone no longer tells the desk where to go.
    'ที่พัก': prop.name,
    'ห้อง': `${room.room_number}${bedNames.length ? ` · เตียง ${bedNames.join(', ')}` : ''}`,
    'เข้าพัก': `${r.checkIn} → ${r.checkOut} (${nights} คืน)`,
    'จำนวนผู้เข้าพัก': `${r.guests ?? 1} ท่าน${bedIds.length > 1 ? ` · ${bedIds.length} เตียง` : ''}`,
    'ราคาขายรวม': `฿${totalAll.toLocaleString()}${bedIds.length > 1 ? ` (เตียงละ ฿${total.toLocaleString()})` : ''}`,
    'รับสุทธิหลังหักคอมฯ': netAll != null ? `฿${netAll.toLocaleString()}` : '—',
    'เลขจอง Trip.com': r.reservationNo,
    'หมายเหตุ': 'สร้างอัตโนมัติจากอีเมล — กรุณาตรวจสอบความถูกต้อง',
  }, {
    property: prop.name,
    footnote: { text: autoCreatedNote('อีเมล Trip.com', 'ห้อง · วันที่ · ราคาขาย') },
    push: {
      topic: 'booking', title: `การจองใหม่ · Trip.com · ${createdRefs.join(' + ')}`,
      body: `${r.guestName ?? 'ผู้เข้าพัก'} · ${room.room_number} · ${r.checkIn} → ${r.checkOut} · ฿${totalAll.toLocaleString()}`,
      url: createdId ? `/admin/bookings/${createdId}` : '/admin/bookings', propertyId: prop?.id, tag: createdId ? `booking-${createdId}` : undefined,
    },
  }).catch(() => null)

  return NextResponse.json({ ok: true, action: 'created', booking_refs: createdRefs })
}
