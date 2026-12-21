// GET /api/admin/forecast?property_id=...&days=90
// Forward-looking "on the books" forecast: future occupancy, revenue already
// booked, by-source split, monthly breakdown, and upcoming arrivals.
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient, getCurrentStaff } from '@/lib/auth'
import { guestDisplayName } from '@/lib/guest-name'
import { sellableUnits } from '@/lib/sellable-units'
import { isGivenAway } from '@/lib/complimentary'

const DAY = 86_400_000

export async function GET(req: NextRequest) {
  const me = await getCurrentStaff()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const url = new URL(req.url)
  const propertyId = url.searchParams.get('property_id')
  const days = Math.min(Math.max(parseInt(url.searchParams.get('days') || '90', 10) || 90, 7), 365)

  const todayStr = new Date().toISOString().slice(0, 10)
  const startMs = new Date(todayStr + 'T00:00:00Z').getTime()
  const horizonStr = new Date(startMs + days * DAY).toISOString().slice(0, 10)

  const admin = createAdminClient()

  // Future / in-progress bookings overlapping [today, horizon)
  let q = admin
    .from('bookings')
    .select('id, booking_ref, check_in_date, check_out_date, nights, total_amount, status, booking_source, ota_guest_name, guests(full_name)')
    .gte('check_out_date', todayStr)
    .lt('check_in_date', horizonStr)
    .in('status', ['confirmed', 'checked_in', 'pending'])
  if (propertyId) q = q.eq('property_id', propertyId)

  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const bookings = data ?? []

  // Occupancy denominator = sellable units (dorm sells per bed, whole-house = 1).
  const roomCount = await sellableUnits(admin, propertyId)

  const occByDay = new Array(days).fill(0)
  const monthly: Record<string, { roomNights: number; revenue: number }> = {}
  const bySource: Record<string, { revenue: number; roomNights: number }> = {}
  let onBooksRevenue = 0
  let futureRoomNights = 0
  // Occupancy counts a comped night; ADR must not — see lib/complimentary.
  let futureSoldNights = 0

  for (const b of bookings) {
    const ci = new Date(b.check_in_date + 'T00:00:00Z').getTime()
    const co = new Date(b.check_out_date + 'T00:00:00Z').getTime()
    const total = Number(b.total_amount) || 0
    const totalNights = Math.max(1, Math.round((co - ci) / DAY))
    const perNight = total / totalNights

    for (let t = ci; t < co; t += DAY) {
      const idx = Math.round((t - startMs) / DAY)
      if (idx < 0 || idx >= days) continue
      occByDay[idx]++
      futureRoomNights++
      if (!isGivenAway(b)) futureSoldNights++
      onBooksRevenue += perNight
      const ym = new Date(t).toISOString().slice(0, 7)
      ;(monthly[ym] ??= { roomNights: 0, revenue: 0 }).roomNights++
      monthly[ym].revenue += perNight
      const src = b.booking_source || 'other'
      ;(bySource[src] ??= { revenue: 0, roomNights: 0 }).revenue += perNight
      bySource[src].roomNights++
    }
  }

  const availableNights = roomCount * days
  const occupancyPct = availableNights > 0 ? (futureRoomNights / availableNights) * 100 : 0

  // Daily occupancy ratio (capped at room count)
  const daily = occByDay.map((c, i) => ({
    date: new Date(startMs + i * DAY).toISOString().slice(0, 10),
    pct: roomCount > 0 ? Math.min(c / roomCount, 1) * 100 : 0,
  }))

  // Monthly with occupancy % (count window-days per month)
  const monthDays: Record<string, number> = {}
  for (let i = 0; i < days; i++) {
    const ym = new Date(startMs + i * DAY).toISOString().slice(0, 7)
    monthDays[ym] = (monthDays[ym] || 0) + 1
  }
  const monthlyArr = Object.keys(monthly).sort().map((ym) => ({
    month: ym,
    roomNights: monthly[ym].roomNights,
    revenue: Math.round(monthly[ym].revenue),
    occupancyPct: roomCount * (monthDays[ym] || 1) > 0
      ? Math.min(monthly[ym].roomNights / (roomCount * (monthDays[ym] || 1)), 1) * 100
      : 0,
  }))

  const by_source = Object.entries(bySource)
    .map(([source, v]) => ({ source, revenue: Math.round(v.revenue), roomNights: v.roomNights }))
    .sort((a, b) => b.revenue - a.revenue)

  const arrivals = bookings
    .filter((b) => b.check_in_date >= todayStr)
    .sort((a, b) => a.check_in_date.localeCompare(b.check_in_date))
    .slice(0, 12)
    .map((b) => ({
      booking_ref: b.booking_ref,
      guest: guestDisplayName(b),
      check_in: b.check_in_date,
      check_out: b.check_out_date,
      nights: b.nights,
      source: b.booking_source,
      total: Number(b.total_amount) || 0,
    }))

  return NextResponse.json({
    days,
    room_count: roomCount,
    horizon: horizonStr,
    summary: {
      bookings: bookings.length,
      room_nights: futureRoomNights,
      available_nights: availableNights,
      occupancy_pct: occupancyPct,
      on_books_revenue: Math.round(onBooksRevenue),
      adr: futureSoldNights > 0 ? Math.round(onBooksRevenue / futureSoldNights) : 0,
    },
    daily,
    monthly: monthlyArr,
    by_source,
    arrivals,
  })
}
