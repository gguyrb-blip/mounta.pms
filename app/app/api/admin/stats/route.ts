import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff } from '@/lib/auth'
import { unitCountsOn } from '@/lib/sellable-units'
import { NOT_A_STAY } from '@/lib/booking-status'
import { isGivenAway } from '@/lib/complimentary'

// Map raw booking_source → high-level channel bucket
function channelBucket(source: string | null | undefined): 'direct' | 'ota' | 'walkin' {
  if (source === 'walk_in') return 'walkin'
  if (source === 'direct' || source === 'line_oa' || source === 'travel_agent') return 'direct'
  return 'ota' // airbnb, booking_com, agoda, etc.
}

export async function GET(req: NextRequest) {
  const propertyId = req.nextUrl.searchParams.get('property_id')
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })

  const supabase = await createClient()
  const me = await getCurrentStaff().catch(() => null)
  // All "today"/month/year windows are anchored to Thailand time — the server
  // (Vercel) runs in UTC, so a plain toISOString() date rolls over 7h early and
  // would count late-night arrivals/bookings on the wrong calendar day.
  const TZ = 'Asia/Bangkok'
  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  // Safe YYYY-MM-DD day math (noon anchor sidesteps any TZ/rounding edge).
  const addDaysStr = (ymd: string, n: number) => {
    const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
  }
  const [thYear, thMonth] = todayStr.split('-')
  const monthStart = `${thYear}-${thMonth}-01`
  const yearStart = `${thYear}-01-01`
  const lastMonthEnd = addDaysStr(monthStart, -1)          // last day of previous month
  const lastMonthStart = `${lastMonthEnd.slice(0, 7)}-01`  // first day of previous month
  // created_at is a UTC timestamp → express the Thailand day as UTC instants.
  const todayStartUtc = new Date(todayStr + 'T00:00:00+07:00').toISOString()
  const todayEndUtc = new Date(todayStr + 'T23:59:59.999+07:00').toISOString()
  const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000) // rolling 7×24h, TZ-independent

  // ── Today's check-ins / outs
  const { data: checkinsToday } = await supabase
    .from('bookings')
    .select('id, booking_ref, check_in_date, check_out_date, status, ota_guest_name, num_guests, booking_source, guests(full_name, phone, nationality)')
    .eq('property_id', propertyId)
    .eq('check_in_date', todayStr)
    .in('status', ['confirmed', 'checked_in'])

  const { data: checkoutsToday } = await supabase
    .from('bookings')
    .select('id, booking_ref, check_in_date, check_out_date, status, ota_guest_name, num_guests, booking_source, guests(full_name)')
    .eq('property_id', propertyId)
    .eq('check_out_date', todayStr)
    // Including the ones already processed. Check-ins count the whole day
    // (confirmed + checked_in), so check-outs must too — otherwise the card
    // emptied itself as staff worked, and a housekeeper reading "0 check-outs"
    // at noon would never learn that two beds had been stripped that morning.
    .in('status', ['checked_in', 'checked_out'])

  // ── Currently in-house: checked in, and tonight is still theirs. Without the
  // date bound a booking left in 'checked_in' by mistake counts forever.
  const { data: inHouse } = await supabase
    .from('bookings')
    .select('id, num_guests, room_type')
    .eq('property_id', propertyId)
    .eq('status', 'checked_in')
    .lte('check_in_date', todayStr).gt('check_out_date', todayStr)

  // ── New bookings today
  const { count: newToday } = await supabase
    .from('bookings')
    .select('id', { count: 'exact', head: true })
    .eq('property_id', propertyId)
    .gte('created_at', todayStartUtc)
    .lte('created_at', todayEndUtc)

  // Revenue is recognised when collected into our bank (payment_status 'paid').
  // "paid_online" = guest paid the channel but money not received yet → excluded.
  const received = (b: { payment_status?: string | null; net_amount?: number | string | null; total_amount?: number | string | null }) =>
    b.payment_status === 'paid' ? (b.net_amount != null ? Number(b.net_amount) : Number(b.total_amount ?? 0)) : 0

  // ── Revenue MTD
  const { data: mtdPayments } = await supabase
    .from('bookings')
    .select('total_amount, net_amount, payment_status, nights, check_in_date, booking_source')
    .eq('property_id', propertyId)
    .gte('check_in_date', monthStart)
    .in('status', ['confirmed', 'checked_in', 'checked_out'])

  // Two different questions, so two different sums.
  //
  // Revenue is money COLLECTED — an OTA payout still owed to us is not in the
  // bank, and counting it there would overstate what the hotel actually holds.
  //
  // ADR is the average price a sold unit-night fetched, which is a question
  // about SELLING, not about collection: a night sold through Booking.com was
  // sold at its price whether or not the channel has paid out yet. Sharing the
  // collected-only sum made Thungsao's ADR ฿312 on nights that averaged ฿682,
  // because almost everything there is paid_online.
  let revenueMtd = 0
  let soldMtd = 0, soldNightsMtd = 0
  for (const b of mtdPayments ?? []) {
    revenueMtd += received(b)
    const gross = Number(b.total_amount ?? 0)
    const nights = Number(b.nights ?? 0)
    // The same rule the rest of the admin uses: a giveaway is not a sale.
    if (!isGivenAway(b) && nights > 0) { soldMtd += gross; soldNightsMtd += nights }
  }
  const adr = soldNightsMtd > 0 ? Math.round(soldMtd / soldNightsMtd) : 0

  // ── Revenue today
  const { data: todayPayments } = await supabase
    .from('bookings')
    .select('total_amount, net_amount, payment_status')
    .eq('property_id', propertyId)
    .eq('check_in_date', todayStr)
    .in('status', ['confirmed', 'checked_in', 'checked_out'])
  const revenueToday = (todayPayments ?? []).reduce((s, b) => s + received(b), 0)

  // ── Revenue EXPECTED today — what tonight is worth, not what has landed.
  //
  // The Overview tile read cash collected, which on a night with seven rooms
  // sold showed ฿150: almost everything here is paid online or settled by the
  // channel on its own cycle, so "cash received today" measures the payout
  // calendar rather than the day. Expected revenue is every stay in house
  // tonight at its own nightly rate.
  //
  // Per night = total ÷ nights, the same way lib/insights spreads a stay's
  // revenue across the nights it covers, so a figure here and a figure there
  // are the same figure. A giveaway totals ฿0 and contributes nothing, which
  // is correct: tonight's room is not expected to earn anything.
  const { data: tonightStays } = await supabase
    .from('bookings')
    .select('total_amount, nights, check_in_date, check_out_date, booking_source')
    .eq('property_id', propertyId)
    .lte('check_in_date', todayStr).gt('check_out_date', todayStr)
    .in('status', ['confirmed', 'checked_in', 'checked_out'])
  const revenueExpectedToday = (tonightStays ?? []).reduce((s, b) => {
    const ci = Date.parse(b.check_in_date + 'T00:00:00Z')
    const co = Date.parse(b.check_out_date + 'T00:00:00Z')
    const n = Number(b.nights) || Math.max(1, Math.round((co - ci) / 86_400_000))
    return s + (n > 0 ? Number(b.total_amount ?? 0) / n : 0)
  }, 0)

  // ── Revenue YTD (collected, by check-in within this year)
  const { data: ytdPayments } = await supabase
    .from('bookings')
    .select('total_amount, net_amount, payment_status')
    .eq('property_id', propertyId)
    .gte('check_in_date', yearStart)
    .in('status', ['confirmed', 'checked_in', 'checked_out'])
  const revenueYtd = (ytdPayments ?? []).reduce((s, b) => s + received(b), 0)

  // ── Revenue LM
  const { data: lmPayments } = await supabase
    .from('bookings')
    .select('total_amount, net_amount, payment_status')
    .eq('property_id', propertyId)
    .gte('check_in_date', lastMonthStart)
    .lte('check_in_date', lastMonthEnd)
    .in('status', ['confirmed', 'checked_in', 'checked_out'])
  const revenueLm = (lmPayments ?? []).reduce((s, b) => s + received(b), 0)

  // ── Channels (last 7 days)
  const { data: weekBookings } = await supabase
    .from('bookings')
    .select('booking_source')
    .eq('property_id', propertyId)
    .gte('created_at', sevenDaysAgo.toISOString())
  const channels: Record<string, number> = {}
  ;(weekBookings ?? []).forEach(b => {
    const src = b.booking_source ?? 'direct'
    channels[src] = (channels[src] ?? 0) + 1
  })

  // ── Occupancy + Room status
  let occupancyPct = 0
  const roomStatus: Record<string, number> = {
    cleaning: 0, dirty: 0, inspection: 0, clean: 0, out_of_order: 0, out_of_service: 0,
    // Kept so an old client reading `maintenance` still gets a number rather
    // than undefined; 063 moved the rows to out_of_order.
    maintenance: 0,
  }

  // Sellable units, not rooms — and the same counting on both sides of the
  // ratio. The hostel branch used to count dorm beds only, so Thungsao showed
  // 10 units instead of 12 and the two private rooms could be full without ever
  // reaching the numerator.
  const { total, occupied, outOfOrder, closed } = await unitCountsOn(supabase, propertyId, todayStr)

  // Clean status per SELLABLE unit, so every line in the legend is out of the
  // same total as Occupied and Vacant. Counting rooms here made Thungsao read
  // "Dirty 3" beside "12 units" when 3 was the number of ROOMS — and the bed
  // statuses housekeeping actually sets were never shown at all.
  const { data: roomsRaw } = await supabase
    .from('rooms').select('id, clean_status').eq('property_id', propertyId).eq('active', true)
  const { data: bedRows } = await supabase
    .from('beds').select('id, status, clean_status, room_id, rooms!inner(property_id)')
    .eq('rooms.property_id', propertyId)
  const bedsOf = new Map<string, { status?: string | null; clean_status?: string | null }[]>()
  for (const b of (bedRows ?? []) as { room_id: string; status?: string | null; clean_status?: string | null }[]) {
    const arr = bedsOf.get(b.room_id) ?? []
    arr.push(b); bedsOf.set(b.room_id, arr)
  }
  const bumpStatus = (cleanStatus?: string | null, status?: string | null) => {
    // beds.status is the sellability axis and outranks the cleaning one: a bed
    // pulled out of service is out of service whatever state it was left in.
    if (status === 'maintenance') { roomStatus.out_of_order += 1; return }
    const cs = cleanStatus === 'maintenance' ? 'out_of_order' : (cleanStatus ?? 'clean')
    if (cs in roomStatus) roomStatus[cs] += 1
  }
  for (const r of (roomsRaw ?? []) as { id: string; clean_status?: string | null }[]) {
    const beds = bedsOf.get(r.id)
    if (beds?.length) beds.forEach(b => bumpStatus(b.clean_status, b.status))
    else bumpStatus(r.clean_status, null)
  }
  if (total > 0) occupancyPct = Math.round((occupied / total) * 100)

  // ── Upcoming arrivals next 7 days
  const next7Str = addDaysStr(todayStr, 7)
  const { data: upcoming } = await supabase
    .from('bookings')
    .select('id, booking_ref, check_in_date, check_out_date, booking_source, ota_guest_name, num_guests, status, checkin_form_completed_at, checkin_form_sent_at, guests(full_name)')
    .eq('property_id', propertyId)
    .gt('check_in_date', todayStr)
    .lte('check_in_date', next7Str)
    .in('status', ['confirmed'])
    .order('check_in_date', { ascending: true })

  // ── 14-day revenue series, split by channel bucket (direct / ota / walkin)
  // Revenue is spread evenly across occupied nights, then grouped per day.
  const today14StartStr = addDaysStr(todayStr, -13)
  const tomorrowStr = addDaysStr(todayStr, 1)

  const { data: span14 } = await supabase
    .from('bookings')
    .select('check_in_date, check_out_date, nights, total_amount, booking_source, status')
    .eq('property_id', propertyId)
    .lt('check_in_date', tomorrowStr)
    .gte('check_out_date', today14StartStr)
    .not('status', 'in', NOT_A_STAY)

  // Pre-fill 14 days with zeros
  const revenue14: { date: string; direct: number; ota: number; walkin: number; total: number }[] = []
  for (let i = 0; i < 14; i++) {
    revenue14.push({ date: addDaysStr(today14StartStr, i), direct: 0, ota: 0, walkin: 0, total: 0 })
  }
  const dayIndex: Record<string, number> = {}
  revenue14.forEach((r, i) => { dayIndex[r.date] = i })

  for (const b of span14 ?? []) {
    const ci = new Date(b.check_in_date + 'T00:00:00Z').getTime()
    const co = new Date(b.check_out_date + 'T00:00:00Z').getTime()
    const bn = Number(b.nights) || Math.max(1, Math.round((co - ci) / 86_400_000))
    const perNight = (Number(b.total_amount) || 0) / Math.max(1, bn)
    const bucket = channelBucket(b.booking_source)
    // Iterate each night of the stay
    for (let t = ci; t < co; t += 86_400_000) {
      const day = new Date(t).toISOString().slice(0, 10)
      const idx = dayIndex[day]
      if (idx == null) continue
      revenue14[idx][bucket] += perNight
      revenue14[idx].total += perNight
    }
  }
  // Round to whole baht
  revenue14.forEach(r => {
    r.direct = Math.round(r.direct)
    r.ota    = Math.round(r.ota)
    r.walkin = Math.round(r.walkin)
    r.total  = Math.round(r.total)
  })

  // ── Recent activity, for THIS property only.
  //
  // The log has no property column, so the target is resolved instead: a
  // booking, room or bed belongs to exactly one hotel, and a property-level
  // action names one directly. Reading the newest 8 rows unfiltered mixed both
  // hotels into one feed — Hatyai's check-outs appeared under Thungsao.
  //
  // An event that cannot be attributed (a staff login) is left out rather than
  // shown under whichever hotel happens to be open.
  const activity: { time: string; who: string; what: string; type: string }[] = []
  const isUuid = (v: unknown) => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)
  const { data: actRaw } = await supabase
    .from('staff_activity_log')
    .select('action, staff_email, target_type, target_id, meta, created_at')
    .order('created_at', { ascending: false })
    .limit(150)

  const idsOfType = (...types: string[]) => [...new Set((actRaw ?? [])
    .filter(a => types.includes(String(a.target_type)) && isUuid(a.target_id))
    .map(a => a.target_id as string))]
  const mine = new Set<string>()
  const collect = async (table: string, ids: string[], viaRoom = false) => {
    if (!ids.length) return
    const q = supabase.from(table).select('id').in('id', ids)
    const { data } = viaRoom
      ? await q.select('id, rooms!inner(property_id)').eq('rooms.property_id', propertyId)
      : await q.eq('property_id', propertyId)
    for (const r of (data ?? []) as { id: string }[]) mine.add(r.id)
  }
  await collect('bookings', idsOfType('booking'))
  await collect('rooms', idsOfType('room', 'unit'))
  await collect('beds', idsOfType('room', 'unit'), true)

  const actRows = (actRaw ?? []).filter(a =>
    String(a.target_type) === 'property'
      ? a.target_id === propertyId
      : isUuid(a.target_id) && mine.has(a.target_id as string),
  ).slice(0, 8)

  for (const a of actRows ?? []) {
    const meta = (a.meta ?? {}) as Record<string, unknown>
    const ref = (meta.booking_ref as string) ?? (meta.ref as string) ?? ''
    const who = (meta.guest_name as string) ?? a.staff_email ?? '—'
    let type = 'self_checkin'
    let what = a.action
    switch (a.action) {
      case 'booking.create':   type = 'walk_in';     what = ref ? `new booking · ${ref}` : 'new booking'; break
      case 'booking.checkin':  type = 'self_checkin'; what = ref ? `check-in · ${ref}`   : 'check-in';    break
      case 'booking.checkout': type = 'check_out';   what = ref ? `check-out · ${ref}`   : 'check-out';   break
      case 'booking.cancel':   type = 'check_out';   what = ref ? `cancelled · ${ref}`   : 'cancelled';   break
      case 'form.completed':   type = 'self_checkin'; what = ref ? `form filled · ${ref}` : 'form filled'; break
      case 'room.cleaning':    type = 'cleaning';    what = 'cleaning marked';                            break
    }
    const t = new Date(a.created_at)
    // Format in Thailand time — the server (Vercel) runs in UTC, so without an
    // explicit timeZone the clock would read 7 hours behind.
    const time = t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' })
    activity.push({ time, who, what, type })
  }

  // Fallback: synthesize from today's check-ins/outs when no log exists yet
  // (supabase types `guests` as array on joins; access first element to satisfy TS)
  const guestName = (g: unknown): string | null => {
    if (!g) return null
    if (Array.isArray(g)) return (g[0] as { full_name?: string } | undefined)?.full_name ?? null
    return (g as { full_name?: string }).full_name ?? null
  }
  if (activity.length === 0) {
    ;(checkinsToday ?? []).filter(b => b.status === 'checked_in').slice(0, 3).forEach(b => {
      const who = guestName(b.guests) || b.ota_guest_name || 'Guest'
      activity.push({ time: '—', who, what: `self check-in · ${b.booking_ref}`, type: 'self_checkin' })
    })
    ;(checkoutsToday ?? []).slice(0, 3).forEach(b => {
      const who = guestName(b.guests) || b.ota_guest_name || 'Guest'
      activity.push({ time: '—', who, what: `check-out · ${b.booking_ref}`, type: 'check_out' })
    })
  }

  return NextResponse.json({
    greeting_name: me?.full_name?.split(' ')?.[0] ?? 'there',
    checkins_today: checkinsToday ?? [],
    checkouts_today: checkoutsToday ?? [],
    new_bookings_today: newToday ?? 0,
    // Units sold for tonight — the occupancy numerator.
    in_house: occupied,
    // Parties physically checked in right now, which is a different question.
    checked_in_now: (inHouse ?? []).length,
    // Units versus people: three beds in use can be three guests or a family
    // of six in one room, and the desk needs the second number too.
    in_house_guests: (inHouse ?? []).reduce((s: number, b: { num_guests?: number | null }) => s + (Number(b.num_guests) || 0), 0),
    capacity: total,
    // Reported alongside capacity so a screen can explain a shrunken
    // denominator instead of appearing to have lost rooms.
    out_of_order: outOfOrder,
    closed_units: closed,
    occupancy_pct: occupancyPct,
    revenue_mtd: revenueMtd,
    revenue_ytd: revenueYtd,
    revenue_lm: revenueLm,
    revenue_today: revenueToday,
    revenue_expected_today: Math.round(revenueExpectedToday),
    // How many stays that figure covers, so the tile can say what it counted.
    expected_today_stays: (tonightStays ?? []).length,
    adr,
    upcoming: upcoming ?? [],
    channels,
    activity,
    room_status: roomStatus,
    revenue_series_14d: revenue14,
  })
}
