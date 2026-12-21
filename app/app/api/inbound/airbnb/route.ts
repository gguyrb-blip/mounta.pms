// POST /api/inbound/airbnb — an Airbnb "Reservation confirmed" email, forwarded
// here by the Gmail Apps Script on the hotel inbox (see docs/inbound-email.md).
//
// Airbnb differs from Trip.com in two ways that shape this whole file:
//
//   1. THE CALENDAR GOT HERE FIRST. Airbnb's iCal feed usually creates the
//      booking minutes after the guest books — as "Reserved", on the right
//      nights, priced from our own rate table rather than from what the guest
//      actually paid. So the ordinary outcome here is not "create", it is
//      "find that row and make it true". Creating instead would leave two
//      bookings on one bed: one real, one a ghost that still holds the unit.
//
//   2. IT SELLS BOTH PROPERTIES. Trip.com only lists Thungsao, so its route
//      names the property outright. Here the listing title is the only thing
//      that says which building, so the room is matched across both and the
//      property comes from whichever room won.
//
// Money: total_amount is the SELLING price — Airbnb's payout plus the host
// service fee it kept. Both come from the Host payout block, so they cannot
// disagree about which fees are included; see lib/inbound/airbnb-email.
//
// Anything unreadable or unmatched writes nothing and emails staff to key it
// by hand. Guessing here means a phantom booking or a double-sold bed. A
// cancellation cancels the booking it names (lib/inbound/ota-cancel.ts).
import { NextRequest, NextResponse } from 'next/server'
import { preferLowerBunks } from '@/lib/bed-order'
import { closedUnitIds } from '@/lib/unit-closures'
import { matchProperty, type PropertyLike } from '@/lib/inbound/property-match'
import { createClient } from '@/lib/supabase/server'
import { parseAirbnbEmail } from '@/lib/inbound/airbnb-email'
import { matchRoom } from '@/lib/inbound/trip-com'
import { nextBookingRef } from '@/lib/booking-ref'
import { audit } from '@/lib/audit'
import { cancelFromOta, cancelledByOta, notifyOtaCancelled } from '@/lib/inbound/ota-cancel'
import { sendHotelNotification, autoCreatedNote } from '@/lib/email'
import { NOT_A_STAY } from '@/lib/booking-status'

/* eslint-disable @typescript-eslint/no-explicit-any */

export const dynamic = 'force-dynamic'

const ALLOWED_SENDER = /(^|[@.])airbnb\.com$/i

/** A calendar import writes "Reserved" where Airbnb hides the guest's name. */
function isPlaceholderName(name: string | null | undefined): boolean {
  const n = String(name ?? '').trim()
  return !n || /^(reserved|not available|closed|guest|blocked|airbnb guest)$/i.test(n)
}

/**
 * Ask staff to handle it, and say exactly why. Always HTTP 200: a retry from
 * the forwarder would just deliver the same unreadable mail again.
 *
 * Sent ONCE per reservation per reason — the same handful of emails is re-read
 * on every replay, and mailing staff each time buries the one that is new.
 */
async function handOver(subject: string, detail: Record<string, unknown>, ota?: string | null) {
  const already = ota ? await alreadyReported(ota, subject) : false
  if (!already) {
    await sendHotelNotification(`📥 Airbnb: ${subject}`, {
      ...detail,
      'ต้องทำ': detail['ต้องทำ'] ?? 'คีย์การจองนี้ในระบบเอง (Bookings → New booking)',
    }, {
      push: { topic: 'urgent', title: `Airbnb: ต้องตรวจสอบเอง`, body: subject, url: '/admin/bookings' },
    }).catch(() => null)
    if (ota) await audit('booking.inbound.skipped', undefined, { ota, reason: subject }).catch(() => null)
  }
  return NextResponse.json({ ok: true, action: 'handed_to_staff', reason: subject, notified: !already })
}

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
    | { from?: string; subject?: string; text?: string; date?: string; ping?: boolean } | null

  if (body?.ping) {
    await audit('booking.inbound.ping', undefined, { channel: 'airbnb', at: new Date().toISOString() }).catch(() => null)
    return NextResponse.json({ ok: true, pong: true })
  }

  if (!body?.text) return NextResponse.json({ error: 'text required' }, { status: 400 })

  // FROM headers forge easily, so the secret above is the real gate; this only
  // keeps a misrouted forward from being read as a booking.
  const domain = String(body.from ?? '').split('@').pop()?.replace(/[>\s]/g, '') ?? ''
  if (!ALLOWED_SENDER.test(domain)) {
    return NextResponse.json({ error: `sender not allowed: ${domain}` }, { status: 403 })
  }

  const r = parseAirbnbEmail({ subject: body.subject, text: body.text, date: body.date })
  const label = `${r.reservationNo ?? '—'} · ${r.guestName ?? '—'}`

  // Recorded before anything can go wrong with it: the only way to tell "the
  // email never reached us" from "it reached us and we threw".
  await audit('booking.inbound.received', undefined, {
    channel: 'airbnb', ota: r.reservationNo ?? null,
    subject: body.subject ?? null, guest: r.guestName ?? null,
  }).catch(() => null)

  if (r.cancelled) {
    if (!r.reservationNo) {
      return handOver('อีเมลแจ้งยกเลิก แต่อ่านเลขยืนยันไม่ได้', {
        'ผู้เข้าพัก': r.guestName ?? '—', 'หัวข้ออีเมล': body.subject ?? '—',
        'ต้องทำ': 'ค้นหาการจองจากชื่อใน Bookings แล้วยกเลิกเอง',
      })
    }
    const c = await cancelFromOta(await createClient(), { reservationNo: r.reservationNo, channel: 'airbnb', label: 'Airbnb' })
    if (c.kind === 'cancelled') {
      await notifyOtaCancelled(c, { channel: 'Airbnb', reservationNo: r.reservationNo, guestName: r.guestName ?? null })
      return NextResponse.json({ ok: true, action: 'cancelled', booking_refs: c.refs })
    }
    if (c.kind === 'already') return NextResponse.json({ ok: true, action: 'already_cancelled', booking_refs: c.refs })
    if (c.kind === 'in_house') {
      return handOver('อีเมลแจ้งยกเลิก แต่ลูกค้าเช็คอินแล้ว', {
        'เลขยืนยัน Airbnb': r.reservationNo, 'ผู้เข้าพัก': r.guestName ?? '—',
        'การจองในระบบ': `${c.refs.join(', ')} · ${c.status}`,
        'หมายเหตุ': 'ระบบไม่ยกเลิกการจองที่ลูกค้าเข้าพักแล้ว',
        'ต้องทำ': 'ตรวจสอบกับลูกค้า / Airbnb แล้วปรับสถานะเอง',
      }, r.reservationNo)
    }
    // Not found by code: the stay may be an iCal placeholder that never got
    // its code. Matching it on dates could cancel another guest, so a person
    // picks it.
    return handOver('อีเมลแจ้งยกเลิก แต่ไม่พบเลขยืนยันนี้ในระบบ', {
      'เลขยืนยัน Airbnb': r.reservationNo, 'ผู้เข้าพัก': r.guestName ?? '—',
      'หมายเหตุ': 'iCal จะปล่อยวันคืนให้เอง แต่ถ้ามีการจองจากปฏิทิน (ชื่อ Reserved) ค้างอยู่ ระบบเลือกให้ไม่ได้',
      'ต้องทำ': 'เปิด Bookings → หาการจอง Airbnb ช่วงวันนั้น → ยกเลิก',
    }, r.reservationNo)
  }
  if (!r.reservationNo || !r.checkIn || !r.checkOut) {
    return handOver('อ่านอีเมลไม่ครบ', {
      'อ่านได้': JSON.stringify(r), 'หัวข้ออีเมล': body.subject ?? '—',
    }, r.reservationNo)
  }
  // No selling price, no booking. Falling back to the payout would book the
  // stay at what Airbnb pays rather than what the guest was charged, which
  // understates every sale and disagrees with the rate calendar.
  if (r.grossAmount == null) {
    return handOver('อ่านราคาขายไม่ได้', {
      'เลขยืนยัน': label, 'วันที่': `${r.checkIn} → ${r.checkOut}`,
      'ยอดที่อ่านได้': r.netAmount != null ? `You earn ฿${r.netAmount}` : '—',
      'หมายเหตุ': 'ราคาขาย = You earn + Host service fee — อ่านได้ไม่ครบทั้งคู่',
    }, r.reservationNo)
  }

  const supabase = await createClient()
  const nights = r.nights
    ?? Math.max(1, Math.round((Date.parse(r.checkOut) - Date.parse(r.checkIn)) / 86_400_000))

  // ── Already here? ─────────────────────────────────────────────────────
  const COLS = 'id, booking_ref, property_id, booking_source, total_amount, net_amount, num_guests, ota_guest_name, ota_reservation_number, check_in_date, check_out_date, status, cancellation_notes'
  const { data: byCode } = await supabase.from('bookings').select(COLS)
    .eq('ota_reservation_number', r.reservationNo)
  let live = (byCode ?? []).filter((x: any) => x.status !== 'cancelled')
  // Airbnb itself cancelled it: this is the old confirmation read again.
  if (!live.length && cancelledByOta(byCode ?? [])) {
    return NextResponse.json({ ok: true, action: 'already_cancelled' })
  }

  // The calendar's placeholder, claimed.
  //
  // Airbnb's feed does not always carry the confirmation code, so matching only
  // on it misses precisely the rows this endpoint exists to correct. A row on
  // these exact nights, on this channel, with no code of its own and only a
  // placeholder name IS this reservation.
  //
  // One that already carries a DIFFERENT code is never absorbed: two guests can
  // hold the same nights in a hostel, and merging them deletes one.
  if (!live.length) {
    const { data: sameDates } = await supabase.from('bookings').select(COLS)
      .eq('booking_source', 'airbnb')
      .eq('check_in_date', r.checkIn).eq('check_out_date', r.checkOut)
      .not('status', 'in', NOT_A_STAY)
    const claimable = (sameDates ?? []).filter((x: any) =>
      !x.ota_reservation_number && isPlaceholderName(x.ota_guest_name))
    if (claimable.length === 1) {
      live = claimable
      await supabase.from('bookings')
        .update({ ota_reservation_number: r.reservationNo }).eq('id', claimable[0].id)
      await audit('booking.inbound.claim_ical', { type: 'booking', id: claimable[0].id }, {
        booking_ref: claimable[0].booking_ref, source: 'airbnb_email',
        reservation_no: r.reservationNo, check_in: r.checkIn, check_out: r.checkOut,
      }).catch(() => null)
    } else if (claimable.length > 1) {
      return handOver('เจอการจองจากปฏิทินหลายใบในวันเดียวกัน — เลือกให้ไม่ได้', {
        'เลขยืนยัน': label, 'วันที่': `${r.checkIn} → ${r.checkOut}`,
        'ใบที่ตรงกัน': claimable.map((x: any) => x.booking_ref).join(' · '),
        'ต้องทำ': 'เปิดใบที่ถูกต้อง แล้วใส่เลขยืนยันนี้ลงไปเอง',
      }, r.reservationNo)
    }
  }

  if (live.length) {
    const existing: any = live[0]
    const unitsHeld = live.length
    const patch: Record<string, unknown> = {}
    if (existing.booking_source !== 'airbnb') patch.booking_source = 'airbnb'
    if (r.guestName && isPlaceholderName(existing.ota_guest_name)) patch.ota_guest_name = r.guestName
    // Money only when this reservation is one booking here: the email's figures
    // cover the whole party, and writing them onto one bed would multiply the
    // party's value by the number of beds.
    if (unitsHeld === 1) {
      if (Math.abs(Number(existing.total_amount) - r.grossAmount) > 0.01) {
        patch.total_amount = r.grossAmount
        patch.paid_amount = r.grossAmount
        patch.rate_lines = null
      }
      if (r.netAmount != null && existing.net_amount == null) patch.net_amount = r.netAmount
      if (r.guests && Number(existing.num_guests) !== r.guests) patch.num_guests = r.guests
    }

    if (!Object.keys(patch).length) {
      return NextResponse.json({ ok: true, action: 'already_correct', booking_ref: existing.booking_ref })
    }
    await supabase.from('bookings').update(patch).eq('id', existing.id)
    await audit('booking.inbound.reconcile', { type: 'booking', id: existing.id },
      { booking_ref: existing.booking_ref, source: 'airbnb_email', ...patch }).catch(() => null)
    await sendHotelNotification(`✅ Airbnb: อัปเดตการจอง ${existing.booking_ref}`, {
      'เลขยืนยัน Airbnb': r.reservationNo,
      'ผู้เข้าพัก': r.guestName ?? '—',
      'เข้าพัก': `${r.checkIn} → ${r.checkOut} (${nights} คืน)`,
      'แก้ไขให้': Object.entries(patch).map(([k, v]) => `${k} → ${v}`).join(' · '),
      'ราคาขาย': `฿${r.grossAmount.toLocaleString()}`,
      'รับสุทธิ': r.netAmount != null ? `฿${r.netAmount.toLocaleString()}` : '—',
      'หมายเหตุ': 'การจองนี้มาจากปฏิทิน Airbnb อยู่แล้ว — ระบบเติมข้อมูลจริงจากอีเมลให้',
    }).catch(() => null)
    return NextResponse.json({ ok: true, action: 'reconciled', booking_ref: existing.booking_ref, patch })
  }

  // ── New reservation ───────────────────────────────────────────────────
  // Which building? Only the listing title says, so every active room in both
  // properties is a candidate and the winner names the property.
  const { data: rooms } = await supabase.from('rooms')
    .select('id, room_number, capacity, property_id').eq('active', true)
  const roomList = (rooms ?? []) as any[]
  const match = matchRoom(r.roomType, roomList)
  let room = match.room ? roomList.find(x => x.id === match.room!.id) : null

  // The listing title names the BUILDING, not the room.
  //
  // "SANN Stay · 4BR House- 4 min walk to Lee Garden" is Hat Yai's whole house,
  // whose room row is called WHOLE — and the two share no word, so matchRoom
  // scored every candidate zero and HME5KWB28P was handed over as unmatchable.
  // The room was never the difficulty: a property that sells one thing has
  // already answered the question, and there is nothing to choose between.
  //
  // Same reasoning, and the same two helpers, as the Trip.com route.
  const { data: properties } = await supabase.from('properties').select('id, slug, name')
  const pm = matchProperty(r.roomType, (properties ?? []) as PropertyLike[])
  const propMatch = pm.property ? pm : matchProperty(body.text ?? null, (properties ?? []) as PropertyLike[])
  if (!room && propMatch.property) {
    const mine = roomList.filter(x => x.property_id === propMatch.property!.id)
    if (mine.length === 1) room = mine[0]
  }

  if (!room) {
    return handOver('จับคู่ห้องจากชื่อลิสติงไม่ได้', {
      'ที่พักที่อ่านได้': propMatch.property ? propMatch.property.name : `ไม่ทราบ (${r.roomType ?? 'ไม่มีชื่อลิสติงในอีเมล'})`,
      'ลิสติงในอีเมล': r.roomType ?? '—',
      'ห้องในระบบ': roomList.map(x => x.room_number).join(' · '),
      'คะแนน': match.scores.slice(0, 5).map((x: any) => `${x.room_number}: ${x.score.toFixed(2)}`).join(' · '),
      'เลขยืนยัน': label, 'วันที่': `${r.checkIn} → ${r.checkOut}`,
    }, r.reservationNo)
  }

  // The listing said one building and the room belongs to another. Both signals
  // are usually right, so a disagreement means one was read wrong — and a stay
  // keyed against the wrong building is not discovered until a guest is at a
  // door nobody held for them.
  if (propMatch.property && propMatch.property.id !== room.property_id) {
    const owner = (properties ?? []).find((p: any) => p.id === room!.property_id)
    return handOver('ที่พักในลิสติงไม่ตรงกับห้องที่จับคู่ได้', {
      'ที่พักในลิสติง': `${propMatch.property.name} (${r.roomType ?? '—'})`,
      'ห้องที่จับคู่ได้': `${room.room_number} — ${(owner as any)?.name ?? '—'}`,
      'เลขยืนยัน': label, 'วันที่': `${r.checkIn} → ${r.checkOut}`,
    }, r.reservationNo)
  }

  const { data: beds } = await supabase.from('beds').select('id, bed_code, position').eq('room_id', room.id)
  const { data: clash } = await supabase.from('bookings')
    .select('id, bed_id').eq('room_id', room.id)
    .not('status', 'in', NOT_A_STAY)
    .lt('check_in_date', r.checkOut).gt('check_out_date', r.checkIn)

  let bedId: string | null = null
  // Closed on the timeline is taken: a bed under repair is no bed to sell.
  const closed = await closedUnitIds(supabase, [room.id, ...(beds ?? []).map((b: any) => b.id)], r.checkIn, r.checkOut)
  if (closed.has(room.id)) {
    return handOver('ห้องถูกปิดในช่วงวันดังกล่าว', {
      'เลขยืนยัน': label, 'ห้อง': room.room_number, 'วันที่': `${r.checkIn} → ${r.checkOut}`,
    }, r.reservationNo)
  }
  if ((beds ?? []).length > 0) {
    const taken = new Set((clash ?? []).map((c: any) => c.bed_id).filter(Boolean))
    for (const id of closed) taken.add(id)
    // Lower bunks first — nobody chose the top one, the sort order did.
    const free = preferLowerBunks((beds ?? []).filter((b: any) => !taken.has(b.id)))
    if (!free.length) {
      return handOver('เตียงเต็มในช่วงวันดังกล่าว', {
        'เลขยืนยัน': label, 'ห้อง': room.room_number, 'วันที่': `${r.checkIn} → ${r.checkOut}`,
      }, r.reservationNo)
    }
    bedId = free[0].id
  } else if ((clash ?? []).length > 0) {
    return handOver('ห้องไม่ว่างในช่วงวันดังกล่าว', {
      'เลขยืนยัน': label, 'ห้อง': room.room_number, 'วันที่': `${r.checkIn} → ${r.checkOut}`,
    }, r.reservationNo)
  }

  const { data: guest } = await supabase.from('guests')
    .insert({ full_name: r.guestName ?? 'Airbnb guest' }).select('id').single()

  const ref = await nextBookingRef(supabase)
  const { data: row, error } = await supabase.from('bookings').insert({
    booking_ref: ref,
    property_id: room.property_id,
    room_id: room.id,
    bed_id: bedId,
    guest_id: guest?.id ?? null,
    ota_guest_name: r.guestName,
    ota_reservation_number: r.reservationNo,
    booking_source: 'airbnb',
    check_in_date: r.checkIn,
    check_out_date: r.checkOut,
    nights,
    num_guests: r.guests ?? 1,
    total_amount: r.grossAmount,
    paid_amount: r.grossAmount,
    net_amount: r.netAmount,
    // Airbnb collects from the guest and pays out on its own cycle, so this is
    // a receivable rather than cash in our bank.
    payment_status: 'paid_online',
    status: 'confirmed',
    booked_at: new Date().toISOString().slice(0, 10),
    internal_notes: `สร้างอัตโนมัติจากอีเมล Airbnb · ราคาขาย ${r.grossAmount} · รับสุทธิ ${r.netAmount ?? '—'}`,
  }).select('id, booking_ref').single()

  if (error || !row) {
    return handOver('สร้างการจองไม่สำเร็จ', {
      'เลขยืนยัน': label, 'ข้อผิดพลาด': error?.message ?? 'ไม่ทราบสาเหตุ',
    }, r.reservationNo)
  }

  await audit('booking.inbound.create', { type: 'booking', id: row.id },
    { booking_ref: row.booking_ref, source: 'airbnb_email', ota: r.reservationNo }).catch(() => null)
  const bedName = (beds ?? []).find((b: any) => b.id === bedId)?.bed_code
  await sendHotelNotification(`🆕 Airbnb: การจองใหม่ ${row.booking_ref}`, {
    'ผู้เข้าพัก': r.guestName ?? '—',
    'ห้อง': `${room.room_number}${bedName ? ` · เตียง ${bedName}` : ''}`,
    'เข้าพัก': `${r.checkIn} → ${r.checkOut} (${nights} คืน)`,
    'จำนวนผู้เข้าพัก': `${r.guests ?? 1} ท่าน`,
    'ราคาขาย': `฿${r.grossAmount.toLocaleString()}`,
    'รับสุทธิหลังหักคอมฯ': r.netAmount != null ? `฿${r.netAmount.toLocaleString()}` : '—',
    'เลขยืนยัน Airbnb': r.reservationNo,
  }, {
    footnote: {
      text: autoCreatedNote('อีเมล Airbnb', 'ห้อง · วันที่ · ราคาขาย')
        + ' · ไม่พบการจองจากปฏิทินที่ตรงกัน จึงสร้างเป็นรายการใหม่',
    },
    push: {
      topic: 'booking', title: `การจองใหม่ · Airbnb · ${row.booking_ref}`,
      body: `${r.guestName ?? 'ผู้เข้าพัก'} · ${room.room_number} · ${r.checkIn} → ${r.checkOut} · ฿${r.grossAmount.toLocaleString()}`,
      url: `/admin/bookings/${row.id}`, propertyId: room.property_id, tag: `booking-${row.id}`,
    },
  }).catch(() => null)

  return NextResponse.json({ ok: true, action: 'created', booking_ref: row.booking_ref })
}
