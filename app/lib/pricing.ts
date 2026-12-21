// lib/pricing.ts — daily-rate quote computation shared by quote + booking endpoints
import type { SupabaseClient } from '@supabase/supabase-js'
import { tieredRateFor, type PeakPeriod } from '@/lib/rate-tiers'
import { releaseExpiredHolds } from '@/lib/payments/holds'

export interface QuoteLine { date: string; price: number }
export interface QuoteResult {
  available: boolean
  reason?: string
  nights: number
  lines: QuoteLine[]
  rooms_total: number   // sum of nightly room rates
  cleaning_fee: number  // flat fee added once per booking
  total: number         // rooms_total + cleaning_fee
  min_nights: number
  default_rate: number
}

// Compute a quote for [checkIn, checkOut).
// Direct (no rateFn) pricing priority per night:
//   daily_rates override > property peak > property weekend > property weekday(base)
// Agent (rateFn provided) uses its own per-night tier function.
// Adds the property cleaning fee once to the total. Also checks closed dates,
// booking overlaps, and min-nights (based on check-in date).
export async function computeQuote(
  supabase: SupabaseClient,
  propertyId: string,
  checkIn: string,
  checkOut: string,
  rateFn?: (date: string) => number,
): Promise<QuoteResult> {
  // Release abandoned holds first — otherwise a guest who walked away from the
  // payment page keeps the house looking booked.
  await releaseExpiredHolds(supabase, propertyId).catch(() => [])

  const ci = new Date(checkIn + 'T00:00:00Z').getTime()
  const co = new Date(checkOut + 'T00:00:00Z').getTime()
  const nights = Math.round((co - ci) / 86_400_000)

  // Property pricing config
  const { data: prop } = await supabase
    .from('properties')
    .select('base_price_per_night, channel_prices, rate_weekend, rate_peaks, cleaning_fee')
    .eq('id', propertyId).maybeSingle()
  const ch = (prop?.channel_prices ?? {}) as Record<string, number>
  const weekdayBase = ch.direct != null ? Number(ch.direct) : Number(prop?.base_price_per_night ?? 0)
  const cleaningFee = prop?.cleaning_fee != null ? Number(prop.cleaning_fee) : 0
  // Property tier fn (weekday/weekend/peak) for Direct
  const propRate = tieredRateFor({
    base: weekdayBase,
    weekend: prop?.rate_weekend,
    peaks: (prop?.rate_peaks ?? []) as PeakPeriod[],
  })

  const base: QuoteResult = {
    available: false, nights, lines: [], rooms_total: 0, cleaning_fee: cleaningFee,
    total: 0, min_nights: 1, default_rate: weekdayBase,
  }
  if (nights < 1) return { ...base, reason: 'ช่วงวันที่ไม่ถูกต้อง' }

  // Daily rate overrides + closed flags across the stay
  const lastNight = new Date(co - 86_400_000).toISOString().slice(0, 10)
  const { data: rates } = await supabase
    .from('daily_rates')
    .select('date, price, min_nights, closed')
    .eq('property_id', propertyId)
    .gte('date', checkIn)
    .lte('date', lastNight)
  const rateMap = new Map<string, { price: number | null; min_nights: number; closed: boolean }>()
  ;(rates ?? []).forEach(r => rateMap.set(r.date, r))

  const minNights = rateMap.get(checkIn)?.min_nights ?? 1

  const withFee = (linesSum: number) => Math.round((linesSum + cleaningFee) * 100) / 100

  const lines: QuoteLine[] = []
  for (let t = ci; t < co; t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10)
    const r = rateMap.get(day)
    if (r?.closed) return { ...base, min_nights: minNights, reason: `วันที่ ${day} ปิดรับจอง` }
    // priority: agent rateFn → daily override → property tier
    const price = rateFn ? rateFn(day) : (r?.price != null ? Number(r.price) : propRate(day))
    lines.push({ date: day, price })
  }
  const roomsTotal = lines.reduce((s, l) => s + l.price, 0)

  if (nights < minNights) {
    return { ...base, lines, rooms_total: roomsTotal, total: withFee(roomsTotal), min_nights: minNights,
      reason: `ต้องจองขั้นต่ำ ${minNights} คืน` }
  }

  // Overlap with existing active bookings
  const { data: clashes } = await supabase
    .from('bookings')
    .select('id')
    .eq('property_id', propertyId)
    .lt('check_in_date', checkOut)
    .gt('check_out_date', checkIn)
    .in('status', ['confirmed', 'checked_in', 'pending'])
    .limit(1)
  if (clashes && clashes.length > 0) {
    return { ...base, lines, rooms_total: roomsTotal, total: withFee(roomsTotal), min_nights: minNights,
      reason: 'ช่วงวันที่นี้ถูกจองแล้ว' }
  }

  return {
    available: true, nights, lines, rooms_total: roomsTotal,
    cleaning_fee: cleaningFee, total: withFee(roomsTotal),
    min_nights: minNights, default_rate: weekdayBase,
  }
}
