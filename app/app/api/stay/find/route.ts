// POST /api/stay/find — self check-in: locate a Thungsao booking.
// Body: { ref } | { name, arrivalDate } | { name, phone }
//
// Why three ways: an OTA guest usually cannot use the first one. Trip.com and
// Agoda show the guest a different reservation number from the one the hotel
// receives, and the phone the OTA passes us is often a relay number that routes
// through their app rather than the guest's own. What both sides always share is
// the NAME on the booking and the ARRIVAL DATE — so that pair is the lookup that
// actually works for OTA arrivals.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { buildStayInfo } from '@/lib/stay-info'
import { matchesGuestName } from '@/lib/guest-name-match'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const body = await req.json()
  const ref = (body.ref ?? '').toString().trim()
  const name = (body.name ?? '').toString().trim()
  const phone = (body.phone ?? '').toString().trim()
  const arrivalDate = (body.arrivalDate ?? '').toString().trim()
  const lang = body.lang != null && body.lang !== 'th' ? 'en' : 'th'
  const m = (th: string, en: string) => (lang === 'en' ? en : th)

  const supabase = await createClient()
  const { data: prop } = await supabase.from('properties')
    .select('id, check_in_time, check_out_time').eq('slug', 'thungsao').maybeSingle()
  if (!prop) return NextResponse.json({ error: m('ไม่พบที่พัก', 'Property not found') }, { status: 404 })

  let q = supabase.from('bookings')
    .select('id, booking_ref, property_id, num_guests, ota_guest_name, ota_reservation_number, booking_source, check_in_date, check_out_date, total_amount, paid_amount, payment_status, status, room_id, bed_id, door_code, door_pin_expires_at, guests(full_name, phone)')
    .eq('property_id', prop.id)
    .not('status', 'in', '(cancelled,no_show)')
    .order('check_in_date', { ascending: false })
    // NOT limited to one: a single OTA confirmation number routinely covers
    // several beds, and the guest must see every one of them.
    .limit(20)

  // Guests arriving from an OTA hold Booking.com/Airbnb's own confirmation
  // number, not our SANN####. Accept either — quoted so a ref containing a
  // comma or parenthesis can't break out of the PostgREST or() filter.
  if (ref) {
    const safe = ref.replace(/["\\]/g, '')
    q = q.or(`booking_ref.ilike."${safe}",ota_reservation_number.ilike."${safe}"`)
  }
  else if (name && arrivalDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(arrivalDate)) {
      return NextResponse.json({ error: m('รูปแบบวันที่ไม่ถูกต้อง', 'Invalid date') }, { status: 400 })
    }
    q = q.eq('check_in_date', arrivalDate)
  }
  else if (name && phone) q = q.ilike('guests.phone', `%${phone}%`)
  else return NextResponse.json({ error: m('กรุณากรอกเลขการจอง หรือ ชื่อ + วันเข้าพัก', 'Enter your booking number, or your name + arrival date') }, { status: 400 })

  const { data: rows } = await q
  let all = (rows ?? []) as Record<string, unknown>[]

  // Name matching, for both name-based paths. A booking carries the name in up
  // to three places — the guest record, the OTA's own spelling, and the per-unit
  // registration — and the guest may type any of them, first name or last.
  if (!ref && name) {
    const { data: bgNames } = all.length
      ? await supabase.from('booking_guests').select('booking_id, full_name').in('booking_id', all.map(x => x.id as string))
      : { data: [] as { booking_id: string; full_name: string }[] }
    all = all.filter(row => matchesGuestName(name, [
      (row.guests as { full_name?: string } | null)?.full_name,
      row.ota_guest_name,
      ...(bgNames ?? []).filter(g => g.booking_id === row.id).map(g => g.full_name),
    ]))
  }

  const b = all[0]
  if (!b) {
    return NextResponse.json({
      error: arrivalDate
        ? m('ไม่พบการจองด้วยชื่อและวันเข้าพักนี้ — ลองตรวจการสะกดชื่อตามที่จองไว้ หรือติดต่อทีมงาน',
            'No booking found for that name and arrival date — check the spelling used on the booking, or message us')
        : m('ไม่พบการจอง — ลองใหม่ หรือใช้ walk-in', 'Booking not found — try again or use walk-in'),
    }, { status: 404 })
  }

  // One confirmation number can span several stays over time; only the arrival
  // the guest is standing in front of belongs in this check-in.
  const group = all.filter(x => x.check_in_date === b.check_in_date && x.check_out_date === b.check_out_date)

  // Per-unit guest names come from booking_guests (each bed is registered to a
  // person); the shared reservation name is the fallback.
  const { data: bgs } = await supabase.from('booking_guests')
    .select('booking_id, full_name, guest_index')
    .in('booking_id', group.map(x => x.id as string))
    .eq('guest_index', 1)
  const nameFor = (row: Record<string, unknown>) =>
    (bgs ?? []).find((g: { booking_id: string }) => g.booking_id === row.id)?.full_name
      ?? (row.guests as { full_name?: string } | null)?.full_name
      ?? (row.ota_guest_name as string | null)
      ?? null

  // How many people each unit can actually sleep — the ceiling on the count the
  // guest is asked to confirm at check-in. A bed is one person whatever the OTA
  // sent; a private room takes its capacity from the room record.
  const roomIds = [...new Set(group.map(x => x.room_id as string | null).filter(Boolean))] as string[]
  const { data: roomCaps } = roomIds.length
    ? await supabase.from('rooms').select('id, capacity').in('id', roomIds)
    : { data: [] as { id: string; capacity: number | null }[] }
  const capacityOf = (row: Record<string, unknown>) => row.bed_id
    ? 1
    : Math.max(1, Number((roomCaps ?? []).find(r => r.id === row.room_id)?.capacity) || Number(row.num_guests) || 1)

  const units = await Promise.all(group.map(async row => ({
    bookingId: row.id as string,
    ref: row.booking_ref as string,
    guestName: nameFor(row),
    unitLabel: (await buildStayInfo(supabase, row, lang)).unitLabel,
    isBed: !!row.bed_id,
    // Every overnight guest must be registered (TM-30), not just the booker.
    // A dorm bed sleeps exactly one person whatever num_guests happens to say —
    // some imported rows carry a party size rather than a per-bed count, and
    // asking for 14 registrations against 9 beds would be nonsense.
    numGuests: row.bed_id ? 1 : Math.max(1, Number(row.num_guests) || 1),
    // The OTA's party size is a default, not the truth — the guest confirms the
    // real number at check-in, up to what the unit sleeps.
    capacity: capacityOf(row),
    total: Number(row.total_amount) || 0,
    paymentStatus: row.payment_status as string,
  })))
  // Guests read their own name first, so that is the order they get.
  units.sort((x, y) => (x.guestName ?? '').localeCompare(y.guestName ?? '', 'th'))

  const info = await buildStayInfo(supabase, b, lang)
  return NextResponse.json({
    bookingId: b.id,
    // Every booking under this confirmation number, so the guest can check that
    // all of their beds/rooms are here before continuing.
    bookingIds: group.map(x => x.id),
    units,
    groupTotal: units.reduce((t, u) => t + u.total, 0),
    ref: b.booking_ref,
    // Shown on the confirm screen so the guest can see they matched the right
    // reservation before going any further.
    guestName: (b as { guests?: { full_name?: string } | null }).guests?.full_name
      ?? (b as { ota_guest_name?: string | null }).ota_guest_name ?? null,
    checkIn: b.check_in_date,
    checkOut: b.check_out_date,
    total: b.total_amount,
    paymentStatus: b.payment_status,
    // An OTA guest already paid the platform, so the screen shows who they
    // booked through and their confirmation code instead of our rate.
    bookingSource: b.booking_source ?? null,
    otaReservationNumber: b.ota_reservation_number ?? null,
    hasPin: !!b.door_code,
    // Already through the whole flow: every unit checked in, paid, and holding a
    // code. The screen offers those codes straight back instead of asking the
    // guest to re-type their passport details to see them again.
    checkedIn: group.every(x =>
      x.status === 'checked_in' &&
      !!x.door_code &&
      ['paid', 'paid_online', 'refunded'].includes(String(x.payment_status)),
    ),
    unitLabel: info.unitLabel,
    checkInTime: (prop.check_in_time ?? '15:00').slice(0, 5),
    checkOutTime: (prop.check_out_time ?? '12:00').slice(0, 5),
  })
}
