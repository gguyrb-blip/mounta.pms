import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient, getCurrentStaff } from '@/lib/auth'
import { sellableUnits, closedUnitNights } from '@/lib/sellable-units'
import { NOT_A_STAY } from '@/lib/booking-status'
import { requirePermission } from '@/lib/require-permission'
import { isGivenAway, compValueOf, loadComps } from '@/lib/complimentary'

interface Booking {
  id: string
  check_in_date: string
  check_out_date: string
  nights: number | null
  total_amount: number | string
  paid_amount: number | string
  status: string
  booking_source: string
  created_at: string
  booked_at: string | null   // ← new
  property_id: string
  guest_id: string | null
}

interface Guest { id: string; nationality: string | null }

// GET /api/admin/reports?property_id=...&from=YYYY-MM-DD&to=YYYY-MM-DD
export async function GET(req: NextRequest) {
  const guard = await requirePermission('reports'); if (guard) return guard
  const me = await getCurrentStaff()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const url = new URL(req.url)
  const propertyId = url.searchParams.get('property_id')
  const fromStr    = url.searchParams.get('from')
  const toStr      = url.searchParams.get('to')
  if (!fromStr || !toStr) {
    return NextResponse.json({ error: 'from and to are required (YYYY-MM-DD)' }, { status: 400 })
  }

  const from = new Date(fromStr + 'T00:00:00Z')
  const to   = new Date(toStr + 'T00:00:00Z')
  if (isNaN(from.getTime()) || isNaN(to.getTime()) || from >= to) {
    return NextResponse.json({ error: 'Invalid date range' }, { status: 400 })
  }

  const periodNights = Math.round((to.getTime() - from.getTime()) / 86_400_000)

  const admin = createAdminClient()
  // Empty until migration 081 is run — see lib/complimentary.
  const comps = await loadComps(admin, propertyId)

  // ── Fetch bookings overlapping the period ──
  let q = admin.from('bookings')
    .select('id, check_in_date, check_out_date, nights, total_amount, paid_amount, status, booking_source, created_at, booked_at, property_id, guest_id')
    .lt('check_in_date', toStr)
    .gte('check_out_date', fromStr)
    .not('status', 'in', NOT_A_STAY)

  if (propertyId) q = q.eq('property_id', propertyId)

  const { data: rawBookings, error: bErr } = await q
  if (bErr) return NextResponse.json({ error: bErr.message }, { status: 500 })
  const bookings = (rawBookings ?? []) as Booking[]

  // ── Available units for the occupancy denominator ──
  // Sellable units, not rooms: a dorm sells per bed. Counting rooms made
  // Thungsao 3 units and put occupancy at 4× the truth.
  const roomCount = await sellableUnits(admin, propertyId)
  // Nights a unit was closed on the timeline were never for sale.
  const closedNights = await closedUnitNights(admin, propertyId, fromStr, toStr)
  const availableUnitNights = Math.max(0, periodNights * roomCount - closedNights)

  // ── Compute booked-nights for each booking (clipped to period) ──
  let occupiedNights = 0
  // Sold nights drive ADR; complimentary ones are occupied but not sold.
  let soldNights = 0
  let compNights = 0
  let compValue = 0
  let totalRevenue = 0
  const revenueByDay: Record<string, number> = {}
  const sourceCounts: Record<string, { count: number; revenue: number; nights: number }> = {}
  const bookingsByDay: Record<string, number> = {}

  for (const b of bookings) {
    const ci = new Date(b.check_in_date + 'T00:00:00Z').getTime()
    const co = new Date(b.check_out_date + 'T00:00:00Z').getTime()
    const start = Math.max(ci, from.getTime())
    const end   = Math.min(co, to.getTime())
    const clippedNights = Math.max(0, Math.round((end - start) / 86_400_000))
    if (clippedNights === 0) continue
    occupiedNights += clippedNights
    if (isGivenAway(b, comps)) {
      compNights += clippedNights
      // Only the part of the giveaway that falls inside the window — a
      // 2-night comp clipped to one night gave away one night's value.
      const full = b.nights ?? clippedNights
      compValue += compValueOf(b, comps) * (full > 0 ? clippedNights / full : 1)
    } else {
      soldNights += clippedNights
    }

    const bookingNights = b.nights ?? Math.round((co - ci) / 86_400_000) ?? 1
    const total = Number(b.total_amount) || 0
    const portion = bookingNights > 0 ? clippedNights / bookingNights : 1
    const revenueShare = total * portion
    totalRevenue += revenueShare

    // Spread revenue across the clipped nights
    const perNight = revenueShare / clippedNights
    for (let t = start; t < end; t += 86_400_000) {
      const day = new Date(t).toISOString().slice(0, 10)
      revenueByDay[day] = (revenueByDay[day] || 0) + perNight
    }

    // Booking sources
    const src = b.booking_source
    if (!sourceCounts[src]) sourceCounts[src] = { count: 0, revenue: 0, nights: 0 }
    sourceCounts[src].count += 1
    sourceCounts[src].revenue += revenueShare
    sourceCounts[src].nights += clippedNights

    // Bookings created in period
    const createdDay = b.created_at.slice(0, 10)
    if (createdDay >= fromStr && createdDay <= toStr) {
      bookingsByDay[createdDay] = (bookingsByDay[createdDay] || 0) + 1
    }
  }

  // ── KPIs ──
  const occupancyRate = availableUnitNights > 0 ? (occupiedNights / availableUnitNights) * 100 : 0
  // Rooms SOLD, not rooms occupied — a room given away was never sold, and
  // dividing by it reports a rate no guest was ever charged.
  const adr    = soldNights > 0 ? totalRevenue / soldNights : 0
  const revpar = availableUnitNights > 0 ? totalRevenue / availableUnitNights : 0

  // Average lead time + length of stay + distributions
  let totalLeadDays = 0, leadCount = 0
  let totalLOS = 0, losCount = 0

  // Book window buckets (days ahead of check-in)
  const bookWindowBuckets = {
    same_day:    { label: 'Same day',    min: 0,    max: 0,   count: 0 },
    days_1_3:    { label: '1–3 days',    min: 1,    max: 3,   count: 0 },
    days_4_7:    { label: '4–7 days',    min: 4,    max: 7,   count: 0 },
    days_8_14:   { label: '8–14 days',   min: 8,    max: 14,  count: 0 },
    days_15_30:  { label: '15–30 days',  min: 15,   max: 30,  count: 0 },
    days_31_90:  { label: '31–90 days',  min: 31,   max: 90,  count: 0 },
    days_90plus: { label: '90+ days',    min: 91,   max: 9999, count: 0 },
  }
  // LOS buckets (number of nights)
  const losBuckets = {
    n_1:    { label: '1 night',    min: 1,  max: 1,   count: 0 },
    n_2:    { label: '2 nights',   min: 2,  max: 2,   count: 0 },
    n_3:    { label: '3 nights',   min: 3,  max: 3,   count: 0 },
    n_4_7:  { label: '4–7 nights', min: 4,  max: 7,   count: 0 },
    n_8plus:{ label: '8+ nights',  min: 8,  max: 999, count: 0 },
  }

  for (const b of bookings) {
    const ci = new Date(b.check_in_date + 'T00:00:00Z').getTime()
    const co = new Date(b.check_out_date + 'T00:00:00Z').getTime()
    // Prefer booked_at (actual reservation date), fallback to created_at
    const bookedAt = b.booked_at
      ? new Date(b.booked_at + 'T00:00:00Z').getTime()
      : new Date(b.created_at).getTime()
    const lead = Math.round((ci - bookedAt) / 86_400_000)
    if (lead >= 0) {
      totalLeadDays += lead
      leadCount++
      // Bucket assignment
      for (const k of Object.keys(bookWindowBuckets) as (keyof typeof bookWindowBuckets)[]) {
        const bk = bookWindowBuckets[k]
        if (lead >= bk.min && lead <= bk.max) { bk.count++; break }
      }
    }
    const los = Math.round((co - ci) / 86_400_000)
    if (los > 0) {
      totalLOS += los
      losCount++
      for (const k of Object.keys(losBuckets) as (keyof typeof losBuckets)[]) {
        const lb = losBuckets[k]
        if (los >= lb.min && los <= lb.max) { lb.count++; break }
      }
    }
  }
  const avgLeadTime = leadCount > 0 ? totalLeadDays / leadCount : 0
  const avgLOS      = losCount > 0 ? totalLOS / losCount : 0

  const bookWindowDistribution = Object.values(bookWindowBuckets).map(b => ({ label: b.label, count: b.count }))
  const losDistribution        = Object.values(losBuckets).map(b => ({ label: b.label, count: b.count }))

  // ── Nationalities ──
  const guestIds = Array.from(new Set(bookings.map(b => b.guest_id).filter(Boolean) as string[]))
  let nationalities: { nationality: string; count: number }[] = []
  if (guestIds.length > 0) {
    const { data: guests } = await admin.from('guests').select('id, nationality').in('id', guestIds)
    const natMap: Record<string, number> = {}
    for (const g of (guests ?? []) as Guest[]) {
      const key = g.nationality?.trim() || 'Unknown'
      natMap[key] = (natMap[key] || 0) + 1
    }
    nationalities = Object.entries(natMap)
      .map(([nationality, count]) => ({ nationality, count }))
      .sort((a, b) => b.count - a.count)
  }

  // ── Daily revenue series (zero-fill) ──
  const revenueSeries: { date: string; revenue: number; bookings: number }[] = []
  for (let t = from.getTime(); t < to.getTime(); t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10)
    revenueSeries.push({
      date: day,
      revenue: Math.round((revenueByDay[day] || 0) * 100) / 100,
      bookings: bookingsByDay[day] || 0,
    })
  }

  // ── Booking sources array ──
  const sources = Object.entries(sourceCounts).map(([source, v]) => ({
    source,
    count: v.count,
    revenue: Math.round(v.revenue * 100) / 100,
    nights: v.nights,
  })).sort((a, b) => b.revenue - a.revenue)

  // ── Period-over-period delta (compare with previous equal period) ──
  const prevFrom = new Date(from.getTime() - periodNights * 86_400_000).toISOString().slice(0, 10)
  const prevTo   = fromStr
  let prevQ = admin.from('bookings')
    .select('check_in_date, check_out_date, nights, total_amount, status')
    .lt('check_in_date', prevTo)
    .gte('check_out_date', prevFrom)
    .not('status', 'in', NOT_A_STAY)
  if (propertyId) prevQ = prevQ.eq('property_id', propertyId)
  const { data: prevRaw } = await prevQ
  const prevBookings = (prevRaw ?? []) as Pick<Booking,'check_in_date'|'check_out_date'|'nights'|'total_amount'|'status'>[]

  let prevOccupied = 0, prevRevenue = 0
  const prevPeriodFrom = new Date(prevFrom + 'T00:00:00Z').getTime()
  const prevPeriodTo   = new Date(prevTo + 'T00:00:00Z').getTime()
  for (const b of prevBookings) {
    const ci = new Date(b.check_in_date + 'T00:00:00Z').getTime()
    const co = new Date(b.check_out_date + 'T00:00:00Z').getTime()
    const s = Math.max(ci, prevPeriodFrom)
    const e = Math.min(co, prevPeriodTo)
    const n = Math.max(0, Math.round((e - s) / 86_400_000))
    if (n === 0) continue
    prevOccupied += n
    const bn = b.nights ?? Math.round((co - ci) / 86_400_000)
    const portion = bn > 0 ? n / bn : 1
    prevRevenue += (Number(b.total_amount) || 0) * portion
  }
  const prevAvailable = Math.max(0, periodNights * roomCount - await closedUnitNights(admin, propertyId, prevFrom, prevTo))
  const prevOcc = prevAvailable > 0 ? (prevOccupied / prevAvailable) * 100 : 0
  const prevAdr = prevOccupied > 0 ? prevRevenue / prevOccupied : 0
  const prevRevpar = prevAvailable > 0 ? prevRevenue / prevAvailable : 0

  function delta(curr: number, prev: number) {
    if (prev === 0) return curr > 0 ? 100 : 0
    return ((curr - prev) / prev) * 100
  }

  return NextResponse.json({
    period: { from: fromStr, to: toStr, nights: periodNights, room_count: roomCount, closed_unit_nights: closedNights },
    kpis: {
      occupancy_rate:  Math.round(occupancyRate * 10) / 10,
      adr:             Math.round(adr),
      sold_nights:     soldNights,
      comp_nights:     compNights,
      comp_value:      Math.round(compValue),
      revpar:          Math.round(revpar),
      total_revenue:   Math.round(totalRevenue),
      occupied_nights: occupiedNights,
      available_unit_nights: availableUnitNights,
      bookings_count:  bookings.length,
      avg_lead_time:   Math.round(avgLeadTime * 10) / 10,
      avg_los:         Math.round(avgLOS * 10) / 10,
      delta: {
        occupancy: Math.round(delta(occupancyRate, prevOcc) * 10) / 10,
        adr:       Math.round(delta(adr, prevAdr) * 10) / 10,
        revpar:    Math.round(delta(revpar, prevRevpar) * 10) / 10,
        revenue:   Math.round(delta(totalRevenue, prevRevenue) * 10) / 10,
      },
    },
    revenue_series: revenueSeries,
    sources,
    nationalities,
    book_window_distribution: bookWindowDistribution,
    los_distribution:         losDistribution,
  })
}
