// PUBLIC availability — called by the website to know which dates are taken
// GET /api/public/availability?property_slug=hatyai (or property_id=...)
// Returns: { booked: [{ from, to }], unavailable_dates: ["YYYY-MM-DD", ...] }
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { tieredRateFor, type PeakPeriod } from '@/lib/rate-tiers'
import { corsJson, preflight } from '@/lib/cors'

export async function OPTIONS(req: NextRequest) {
  return preflight(req)
}

export async function GET(req: NextRequest) {
  const supabase = await createClient()

  let propertyId = req.nextUrl.searchParams.get('property_id')
  const slug = req.nextUrl.searchParams.get('property_slug')
  if (!propertyId && slug) {
    const { data: p } = await supabase.from('properties').select('id').eq('slug', slug).maybeSingle()
    propertyId = p?.id ?? null
  }
  if (!propertyId) {
    // Default to the website property (Hatyai) — NOT "first active", so activating
    // another property (e.g. Thungsao) never hijacks the public booking site.
    const { data: p } = await supabase.from('properties').select('id').eq('slug', 'hatyai').maybeSingle()
    propertyId = p?.id ?? null
  }
  if (!propertyId) return corsJson(req, { error: 'property not found' }, 404)

  const today = new Date().toISOString().slice(0, 10)

  // Active bookings from today onward
  const { data: bookings } = await supabase
    .from('bookings')
    .select('check_in_date, check_out_date')
    .eq('property_id', propertyId)
    .gte('check_out_date', today)
    .in('status', ['confirmed', 'checked_in', 'pending'])
    .order('check_in_date')

  const booked = (bookings ?? []).map(b => ({ from: b.check_in_date, to: b.check_out_date }))

  // Expand to a flat list of occupied dates (check-in .. check-out-1)
  const set = new Set<string>()
  for (const b of booked) {
    let t = new Date(b.from + 'T00:00:00Z').getTime()
    const end = new Date(b.to + 'T00:00:00Z').getTime()
    while (t < end) {
      set.add(new Date(t).toISOString().slice(0, 10))
      t += 86_400_000
    }
  }

  // ── Property pricing config ──
  const { data: prop } = await supabase
    .from('properties').select('base_price_per_night, channel_prices, rate_weekend, rate_peaks, cleaning_fee').eq('id', propertyId).maybeSingle()
  const ch = (prop?.channel_prices ?? {}) as Record<string, number>
  const weekdayBase = ch.direct != null ? Number(ch.direct) : Number(prop?.base_price_per_night ?? 0)
  const cleaningFee = prop?.cleaning_fee != null ? Number(prop.cleaning_fee) : 0
  const propRate = tieredRateFor({ base: weekdayBase, weekend: prop?.rate_weekend, peaks: (prop?.rate_peaks ?? []) as PeakPeriod[] })

  // Daily overrides + closed + min nights (next ~6 months)
  const horizonD = new Date(today + 'T00:00:00Z'); horizonD.setUTCDate(horizonD.getUTCDate() + 180)
  const horizonStr = horizonD.toISOString().slice(0, 10)
  const { data: rateRows } = await supabase
    .from('daily_rates')
    .select('date, price, min_nights, closed')
    .eq('property_id', propertyId)
    .gte('date', today)
    .lte('date', horizonStr)

  const overrideMap = new Map<string, number>()
  const minNights: Record<string, number> = {}
  for (const r of rateRows ?? []) {
    if (r.closed) set.add(r.date)
    else if (r.price != null) overrideMap.set(r.date, Number(r.price))
    if (r.min_nights && r.min_nights > 1) minNights[r.date] = r.min_nights
  }

  // Effective price per day = override > property tier (weekday/weekend/peak)
  const rates: Record<string, number> = {}
  const startT = new Date(today + 'T00:00:00Z').getTime()
  for (let i = 0; i < 180; i++) {
    const d = new Date(startT + i * 86_400_000).toISOString().slice(0, 10)
    rates[d] = overrideMap.has(d) ? overrideMap.get(d)! : propRate(d)
  }

  return corsJson(req, {
    property_id: propertyId,
    default_rate: weekdayBase,
    cleaning_fee: cleaningFee,
    booked,
    unavailable_dates: Array.from(set).sort(),
    rates,        // effective per-date price (date → THB)
    min_nights: minNights,
  })
}
