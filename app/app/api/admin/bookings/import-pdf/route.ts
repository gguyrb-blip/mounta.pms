// POST /api/admin/bookings/import-pdf — an OTA reservation page, saved as PDF
// and dropped in by staff.
//
// The channels' new-booking emails carry a number and a link and nothing else,
// so this is the shortest honest path from a reservation to a booking: no
// credentials shared, no scraping, and the figures come from the document
// rather than from a calendar we would have to guess at.
//
// One endpoint for every channel: the file says which one it came from, and an
// unrecognised document is refused by name rather than parsed on a hunch.
//
// The rules match the Trip.com email importer, because they are the same rules:
//   • reservation number already here → RECONCILE, never a duplicate
//   • n units → n bookings, one per bed/room, money split as the document says
//   • total_amount is the SELLING price; commission goes to net_amount
//   • anything unreadable or unmatched → nothing written, staff told why
import { NextRequest, NextResponse } from 'next/server'
import { preferLowerBunks } from '@/lib/bed-order'
import { closedUnitIds } from '@/lib/unit-closures'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { pdfToText } from '@/lib/inbound/pdf-text'
import { parseOtaPdf, CHANNEL_NAME } from '@/lib/inbound/ota-pdf'
import { matchRoom } from '@/lib/inbound/trip-com'
import { nextBookingRef } from '@/lib/booking-ref'
import { audit } from '@/lib/audit'
import { sendHotelNotification, autoCreatedNote } from '@/lib/email'
import { NOT_A_STAY } from '@/lib/booking-status'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BYTES = 10 * 1024 * 1024

interface Room { id: string; room_number: string; capacity?: number | null }

/**
 * A calendar import writes "Reserved" or "Not available" where the channel
 * hides the guest's name. That is an absent name wearing a label, so a real
 * name from the document should replace it.
 */
function isPlaceholderName(name: string | null | undefined): boolean {
  const n = String(name ?? '').trim()
  return !n || /^(reserved|not available|closed|guest|blocked)$/i.test(n)
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard

  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  const propertyId = String(form?.get('property_id') ?? '')
  if (!(file instanceof File)) return NextResponse.json({ error: 'กรุณาแนบไฟล์ PDF' }, { status: 400 })
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'ไฟล์ใหญ่เกิน 10MB' }, { status: 400 })

  const buf = Buffer.from(await file.arrayBuffer())
  if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') {
    return NextResponse.json({ error: 'ไฟล์นี้ไม่ใช่ PDF' }, { status: 400 })
  }

  const text = pdfToText(buf)
  if (!text.trim()) {
    return NextResponse.json({
      error: 'อ่านข้อความใน PDF ไม่ได้ — ไฟล์นี้อาจเป็นภาพสแกน กรุณาบันทึกหน้า Reservation details เป็น PDF จากเบราว์เซอร์โดยตรง',
    }, { status: 422 })
  }

  // Which channel produced this? Each words its document differently, and
  // parsing one channel's PDF with another's rules invents numbers.
  const { channel, reservation: r } = parseOtaPdf(text)
  if (!r) {
    return NextResponse.json({
      error: channel === 'unknown'
        ? 'ไม่รู้จักรูปแบบไฟล์นี้ — ตอนนี้อ่านได้เฉพาะ PDF การจองของ Booking.com · Airbnb · Trip.com'
        : `ยังอ่าน PDF ของ ${CHANNEL_NAME[channel]} ไม่ได้ — ตอนนี้อ่านได้เฉพาะ Booking.com · Airbnb · Trip.com กรุณาคีย์การจองนี้เอง`,
      channel,
    }, { status: 422 })
  }
  const channelName = CHANNEL_NAME[channel]
  if (!r.reservationNo || !r.checkIn || !r.checkOut) {
    return NextResponse.json({
      error: 'อ่านรายละเอียดการจองไม่ครบ (เลขจอง / วันเข้าพัก)',
      parsed: r,
    }, { status: 422 })
  }
  // The price in the system is the selling price and nothing else — no falling
  // back to a post-commission figure, which would understate every sale.
  if (r.totalPrice == null && !r.units.length) {
    return NextResponse.json({ error: 'อ่านราคาไม่ได้ — กรุณาคีย์การจองนี้เอง', parsed: r }, { status: 422 })
  }

  const supabase = await createClient()

  // ── Already here? Reconcile, never duplicate ──────────────────────────
  const COLS = 'id, booking_ref, booking_source, total_amount, net_amount, num_guests, ota_guest_name, ota_reservation_number, status'
  const { data: existingRows } = await supabase.from('bookings')
    .select(COLS)
    .eq('ota_reservation_number', r.reservationNo)
  let live = (existingRows ?? []).filter(x => x.status !== 'cancelled')

  // The calendar got here first.
  //
  // Airbnb's iCal feed creates the booking the moment it syncs, but the feed
  // carries no guest and often no confirmation code — just "Reserved" on a set
  // of dates, priced from our own rate table rather than from what the guest
  // actually paid. Matching only on the code therefore misses exactly those
  // rows, and the PDF then creates a SECOND booking on the same nights: one
  // real, one a ghost holding the unit.
  //
  // So a row with no code of its own, on this property, this channel and these
  // exact dates, is that same reservation wearing a placeholder. It is claimed
  // and corrected rather than duplicated.
  //
  // A row that already carries a DIFFERENT code is never absorbed: two guests
  // can hold the same dates in a hostel, and merging them would delete one.
  if (!live.length && r.checkIn && r.checkOut) {
    const { data: sameDates } = await supabase.from('bookings')
      .select(COLS)
      .eq('property_id', propertyId)
      .eq('booking_source', channel)
      .eq('check_in_date', r.checkIn)
      .eq('check_out_date', r.checkOut)
      .not('status', 'in', NOT_A_STAY)
    const claimable = (sameDates ?? []).filter(x =>
      !x.ota_reservation_number && isPlaceholderName(x.ota_guest_name))
    if (claimable.length === 1) {
      live = claimable
      await supabase.from('bookings')
        .update({ ota_reservation_number: r.reservationNo }).eq('id', claimable[0].id)
      await audit('booking.inbound.claim_ical', { type: 'booking', id: claimable[0].id }, {
        booking_ref: claimable[0].booking_ref, source: `${channel}_pdf`,
        reservation_no: r.reservationNo, check_in: r.checkIn, check_out: r.checkOut,
      })
    }
  }
  if (live.length) {
    const patch: Record<string, unknown> = {}
    if (live[0].booking_source !== channel) patch.booking_source = channel
    if (r.guestName && isPlaceholderName(live[0].ota_guest_name)) patch.ota_guest_name = r.guestName
    // Money only when this reservation is a single booking here: the document's
    // figures cover the whole party, and writing them onto one bed would
    // multiply the party's value by the number of beds.
    const net = r.totalPrice != null && r.commission != null
      ? Math.round((r.totalPrice - r.commission) * 100) / 100 : null
    if (live.length === 1 && r.totalPrice != null
        && Math.abs(Number(live[0].total_amount) - r.totalPrice) > 0.01) {
      patch.total_amount = r.totalPrice
      patch.paid_amount = r.totalPrice
      patch.rate_lines = null
      if (net != null) patch.net_amount = net
    } else if (live.length === 1 && net != null && live[0].net_amount == null) {
      // The price was keyed correctly by hand, but what the channel actually
      // pays out is only in this document. Filling it in changes no sale — it
      // just stops the payout report guessing.
      patch.net_amount = net
    }
    if (Object.keys(patch).length) {
      await supabase.from('bookings').update(patch).eq('id', live[0].id)
      await audit('booking.inbound.reconcile', { type: 'booking', id: live[0].id },
        { booking_ref: live[0].booking_ref, source: `${channel}_pdf`, ...patch })
    }
    return NextResponse.json({
      ok: true, action: Object.keys(patch).length ? 'reconciled' : 'already_correct',
      booking_refs: live.map(x => x.booking_ref), parsed: r,
    })
  }

  // ── New reservation ───────────────────────────────────────────────────
  const { data: rooms } = await supabase.from('rooms')
    .select('id, room_number, capacity').eq('property_id', propertyId).eq('active', true)
  const roomList = (rooms ?? []) as Room[]

  // One unit line per booking. Where the document gives no lines, fall back to
  // the unit count with the total split evenly.
  const wanted = r.units.length
    ? r.units
    : Array.from({ length: Math.max(1, r.unitCount ?? 1) }, () => ({
        roomName: '', amount: (r.totalPrice ?? 0) / Math.max(1, r.unitCount ?? 1),
      }))

  // Resolve every unit to one of our rooms BEFORE writing anything: a
  // half-imported party is worse than none.
  const resolved: { room: Room; amount: number; roomName: string }[] = []
  for (const u of wanted) {
    // A property with one sellable room has nothing to choose between — Hatyai
    // sells the whole house, and its room is named "WHOLE", which no channel's
    // wording would ever score against.
    const m = roomList.length === 1 ? { room: roomList[0] } : matchRoom(u.roomName, roomList)
    const room = m.room ? roomList.find(x => x.id === m.room!.id) : null
    if (!room) {
      return NextResponse.json({
        error: `จับคู่ห้องไม่ได้: "${u.roomName || '(ไม่ระบุ)'}"`,
        hint: `ห้องในระบบ: ${roomList.map(x => x.room_number).join(' · ')}`,
        parsed: r,
      }, { status: 422 })
    }
    resolved.push({ room, amount: u.amount, roomName: u.roomName })
  }

  // Free units for those nights, per room.
  const { data: beds } = await supabase.from('beds').select('id, bed_code, room_id, position')
    .in('room_id', roomList.map(x => x.id))
  const { data: clash } = await supabase.from('bookings').select('id, room_id, bed_id')
    .eq('property_id', propertyId)
    .not('status', 'in', NOT_A_STAY)
    .lt('check_in_date', r.checkOut).gt('check_out_date', r.checkIn)
  const takenBeds = new Set((clash ?? []).map(c => c.bed_id).filter(Boolean) as string[])
  const takenRooms = new Set((clash ?? []).filter(c => !c.bed_id).map(c => c.room_id) as string[])
  // Closed on the timeline counts as taken — for the room, and every bed in a
  // closed room.
  const closed = await closedUnitIds(supabase,
    [...roomList.map(x => x.id), ...(beds ?? []).map(b => b.id)], r.checkIn, r.checkOut)
  for (const id of closed) { takenBeds.add(id); takenRooms.add(id) }
  for (const b of beds ?? []) if (closed.has(b.room_id)) takenBeds.add(b.id)

  const assignments: { room: Room; bedId: string | null; bedCode: string | null; amount: number }[] = []
  for (const u of resolved) {
    // Lower bunks first — nobody chose the top one, the sort order did.
    const roomBeds = preferLowerBunks((beds ?? []).filter(b => b.room_id === u.room.id))
    if (roomBeds.length) {
      const free = roomBeds.find(b => !takenBeds.has(b.id))
      if (!free) {
        return NextResponse.json({ error: `เตียงว่างไม่พอในห้อง ${u.room.room_number} ช่วง ${r.checkIn} → ${r.checkOut}`, parsed: r }, { status: 409 })
      }
      takenBeds.add(free.id)
      assignments.push({ room: u.room, bedId: free.id, bedCode: free.bed_code, amount: u.amount })
    } else {
      if (takenRooms.has(u.room.id)) {
        return NextResponse.json({ error: `ห้อง ${u.room.room_number} ไม่ว่างช่วง ${r.checkIn} → ${r.checkOut}`, parsed: r }, { status: 409 })
      }
      takenRooms.add(u.room.id)
      assignments.push({ room: u.room, bedId: null, bedCode: null, amount: u.amount })
    }
  }

  const nights = r.nights
    ?? Math.max(1, Math.round((Date.parse(r.checkOut) - Date.parse(r.checkIn)) / 86_400_000))
  const totalAll = r.totalPrice ?? assignments.reduce((s, a) => s + a.amount, 0)
  // Commission is charged on the reservation; spread it the way the money is.
  const commissionRate = r.commission != null && totalAll > 0 ? r.commission / totalAll : 0
  const guestsTotal = (r.adults ?? assignments.length) + (r.children ?? 0)

  // Booking.com gives an alias email, Airbnb a phone; take whichever is there.
  const { data: guest } = await supabase.from('guests')
    .insert({
      full_name: r.guestName ?? `${channelName} guest`,
      email: r.guestEmail ?? null,
      phone: r.guestPhone ?? null,
    })
    .select('id').single()

  const created: string[] = []
  let firstId: string | null = null
  for (const a of assignments) {
    const ref = await nextBookingRef(supabase)
    const net = commissionRate ? Math.round(a.amount * (1 - commissionRate) * 100) / 100 : null
    const { data: row, error } = await supabase.from('bookings').insert({
      booking_ref: ref,
      property_id: propertyId,
      room_id: a.room.id,
      bed_id: a.bedId,
      guest_id: guest?.id ?? null,
      ota_guest_name: r.guestName,
      ota_reservation_number: r.reservationNo,
      booking_source: channel,
      check_in_date: r.checkIn,
      check_out_date: r.checkOut,
      nights,
      num_guests: Math.max(1, Math.round(guestsTotal / assignments.length)),
      total_amount: Math.round(a.amount * 100) / 100,
      paid_amount: Math.round(a.amount * 100) / 100,
      net_amount: net,
      // Prepaid through Booking.com: the guest has paid, the payout reaches us
      // later, so it belongs in City Ledger until then.
      payment_status: 'paid_online',
      status: 'confirmed',
      booked_at: new Date().toISOString().slice(0, 10),
      internal_notes: `นำเข้าจาก PDF ${channelName} · ราคาขายรวม ${totalAll} · ค่าคอมฯ ${r.commission ?? '—'}${assignments.length > 1 ? ` · แบ่ง ${assignments.length} ยูนิต` : ''}`,
    }).select('id, booking_ref').single()
    if (error) {
      return NextResponse.json({
        error: `สร้างการจองไม่สำเร็จ: ${error.message}`, created, parsed: r,
      }, { status: 500 })
    }
    created.push(row!.booking_ref)
    firstId = firstId ?? row!.id
  }

  await audit('booking.inbound.create', { type: 'booking', id: firstId! },
    { booking_ref: created.join(', '), source: `${channel}_pdf`, ota: r.reservationNo, units: created.length })

  await sendHotelNotification(`🆕 ${channelName}: การจองใหม่ ${created.join(' + ')}`, {
    'ช่องทาง': channelName,
    'เลขจอง OTA': r.reservationNo,
    'ผู้เข้าพัก': r.guestName ?? '—',
    'ติดต่อ': r.guestEmail ?? r.guestPhone ?? '—',
    'เข้าพัก': `${r.checkIn} → ${r.checkOut} (${nights} คืน)`,
    'ผู้เข้าพัก (คน)': `${guestsTotal} ท่าน`,
    'ยูนิต': assignments.map(a => a.bedCode ? `เตียง ${a.bedCode}` : a.room.room_number).join(' · '),
    'ราคาขาย': '฿' + totalAll.toLocaleString(),
    'ค่าคอมฯ': r.commission != null ? '฿' + r.commission.toLocaleString() : '—',
    'รับสุทธิ': r.commission != null ? '฿' + (Math.round((totalAll - r.commission) * 100) / 100).toLocaleString() : '—',
    'ที่มา': 'นำเข้าจากไฟล์ PDF โดยพนักงาน',
  }, {
    footnote: { text: autoCreatedNote(`ไฟล์ PDF ของ ${channelName}`, 'ห้อง · วันที่ · ราคาขาย · ค่าคอมฯ') },
    push: {
      topic: 'booking', title: `การจองใหม่ · ${channelName} · ${created.join(' + ')}`,
      body: `${r.guestName ?? 'ผู้เข้าพัก'} · ${r.checkIn} → ${r.checkOut} · ฿${totalAll.toLocaleString()}`,
      url: firstId ? `/admin/bookings/${firstId}` : '/admin/bookings', propertyId, tag: firstId ? `booking-${firstId}` : undefined,
    },
  }).catch(() => null)

  return NextResponse.json({
    ok: true, action: 'created', channel, booking_refs: created,
    units: assignments.map(a => ({ room: a.room.room_number, bed: a.bedCode, amount: Math.round(a.amount * 100) / 100 })),
    parsed: r,
  })
}
