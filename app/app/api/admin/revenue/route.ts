import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { isGivenAway } from '@/lib/complimentary'

export async function GET(req: NextRequest) {
  const guard = await requirePermission('revenue'); if (guard) return guard
  const propertyId = req.nextUrl.searchParams.get('property_id')
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })

  const supabase = await createClient()

  // Last 90 days of bookings
  const today = new Date()
  const ninetyDaysAgo = new Date(today)
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90)

  const { data: bookings } = await supabase
    .from('bookings')
    .select('check_in_date, paid_amount, total_amount, booking_source, nights')
    .eq('property_id', propertyId)
    .gte('check_in_date', ninetyDaysAgo.toISOString().slice(0, 10))
    .in('status', ['confirmed', 'checked_in', 'checked_out'])

  const rows = bookings ?? []

  // Daily trend (last 30 days)
  const daily: Record<string, number> = {}
  for (let i = 29; i >= 0; i--) {
    const d = new Date(today)
    d.setDate(d.getDate() - i)
    daily[d.toISOString().slice(0, 10)] = 0
  }
  rows.forEach(b => {
    const day = b.check_in_date as string
    if (day in daily) daily[day] += Number(b.paid_amount ?? 0)
  })

  // By source
  const bySource: Record<string, number> = {}
  rows.forEach(b => {
    const src = b.booking_source ?? 'direct'
    bySource[src] = (bySource[src] ?? 0) + Number(b.paid_amount ?? 0)
  })

  // MTD vs LM
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1)
  const lmStart = new Date(today.getFullYear(), today.getMonth() - 1, 1)
  const lmEnd = new Date(today.getFullYear(), today.getMonth(), 0)

  const mtdTotal = rows
    .filter(b => new Date(b.check_in_date) >= monthStart)
    .reduce((s, b) => s + Number(b.paid_amount ?? 0), 0)

  const lmTotal = rows
    .filter(b => {
      const d = new Date(b.check_in_date)
      return d >= lmStart && d <= lmEnd
    })
    .reduce((s, b) => s + Number(b.paid_amount ?? 0), 0)

  // ADR (avg daily rate) MTD
  const mtdRows = rows.filter(b => new Date(b.check_in_date) >= monthStart)
  const totalNights = mtdRows.reduce((s, b) => s + Number(b.nights ?? 0), 0)
  // Complimentary nights are occupied but not sold — see lib/complimentary.
  const soldNights = mtdRows.reduce(
    (s, b) => s + (isGivenAway(b) ? 0 : Number(b.nights ?? 0)), 0)
  const adr = soldNights > 0 ? Math.round(mtdTotal / soldNights) : 0

  // Booking count
  const mtdCount = mtdRows.length
  const lmCount = rows.filter(b => {
    const d = new Date(b.check_in_date)
    return d >= lmStart && d <= lmEnd
  }).length

  return NextResponse.json({
    daily,
    by_source: bySource,
    mtd_total: mtdTotal,
    lm_total: lmTotal,
    adr,
    mtd_count: mtdCount,
    lm_count: lmCount,
  })
}
