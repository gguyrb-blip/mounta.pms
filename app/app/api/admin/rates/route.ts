// /api/admin/rates — daily rate calendar management (staff-auth)
// GET  ?property_id=&from=YYYY-MM-DD&to=YYYY-MM-DD → { default_rate, rates: [{date,price,min_nights,closed,closed_ota}] }
// PUT  body { property_id, from, to, price?, min_nights?, closed?, closed_ota?, dows? } → bulk upsert
//      across the range. dows = optional array of weekdays (0=Sun..6=Sat) to limit
//      which days in the range are changed (Booking.com-style bulk edit).
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'

function defaultRate(prop: { base_price_per_night?: number | null; channel_prices?: Record<string, number> | null } | null): number {
  const ch = (prop?.channel_prices ?? {}) as Record<string, number>
  if (ch.direct != null) return Number(ch.direct)
  return Number(prop?.base_price_per_night ?? 0)
}

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const propertyId = req.nextUrl.searchParams.get('property_id')
  const from = req.nextUrl.searchParams.get('from')
  const to   = req.nextUrl.searchParams.get('to')
  if (!propertyId || !from || !to) {
    return NextResponse.json({ error: 'property_id, from, to required' }, { status: 400 })
  }

  const supabase = await createClient()
  const { data: prop } = await supabase
    .from('properties').select('base_price_per_night, channel_prices').eq('id', propertyId).maybeSingle()

  // select('*') rather than naming columns: before migration 057 is run, naming
  // closed_ota would fail the query and blank the whole rate calendar.
  const { data: rates, error } = await supabase
    .from('daily_rates')
    .select('*')
    .eq('property_id', propertyId)
    .gte('date', from)
    .lte('date', to)
    .order('date')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // ── Booked dates (any channel) — mark them occupied in the calendar ──
  const toExclusive = new Date(new Date(to + 'T00:00:00Z').getTime() + 86_400_000).toISOString().slice(0, 10)
  const { data: bookings } = await supabase
    .from('bookings')
    .select('check_in_date, check_out_date, booking_source, booking_ref, ota_guest_name')
    .eq('property_id', propertyId)
    .lt('check_in_date', toExclusive)
    .gt('check_out_date', from)
    // include checked_out so past days still show which channel booked them
    .in('status', ['confirmed', 'checked_in', 'checked_out', 'pending'])

  // Expand to occupied dates within [from, to] (check-in .. check-out-1)
  const booked: { date: string; source: string; ref: string; guest: string | null }[] = []
  const fromT = new Date(from + 'T00:00:00Z').getTime()
  const toT   = new Date(to + 'T00:00:00Z').getTime()
  for (const b of bookings ?? []) {
    let t = new Date(b.check_in_date + 'T00:00:00Z').getTime()
    const end = new Date(b.check_out_date + 'T00:00:00Z').getTime()
    while (t < end) {
      if (t >= fromT && t <= toT) {
        booked.push({
          date: new Date(t).toISOString().slice(0, 10),
          source: b.booking_source ?? 'other',
          ref: b.booking_ref,
          guest: b.ota_guest_name ?? null,
        })
      }
      t += 86_400_000
    }
  }

  return NextResponse.json({ default_rate: defaultRate(prop), rates: rates ?? [], booked })
}

export async function PUT(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json()
  const { property_id, from, to } = body as { property_id?: string; from?: string; to?: string }
  if (!property_id || !from || !to) {
    return NextResponse.json({ error: 'property_id, from, to required' }, { status: 400 })
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return NextResponse.json({ error: 'invalid dates' }, { status: 400 })
  }

  const start = new Date(from + 'T00:00:00Z').getTime()
  const end   = new Date(to + 'T00:00:00Z').getTime()
  if (isNaN(start) || isNaN(end) || end < start) {
    return NextResponse.json({ error: 'to must be >= from' }, { status: 400 })
  }

  // Build the patch — only fields that were provided
  const patch: { price?: number | null; min_nights?: number; closed?: boolean; closed_source?: string | null; closed_ota?: boolean } = {}
  if (body.price !== undefined)      patch.price = body.price === null || body.price === '' ? null : Number(body.price)
  if (body.min_nights !== undefined) patch.min_nights = Math.max(1, Number(body.min_nights) || 1)
  // Tag owner closes as 'manual' so the Booking.com sync never auto-reopens them.
  if (body.closed !== undefined)   { patch.closed = !!body.closed; patch.closed_source = body.closed ? 'manual' : null }
  // OTA-only close: blocks the channels' iCal feeds, leaves direct/walk-in open.
  if (body.closed_ota !== undefined) patch.closed_ota = !!body.closed_ota
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: 'nothing to update (price / min_nights / closed / closed_ota)' }, { status: 400 })
  }

  // Optional weekday filter (0=Sun..6=Sat). Empty/absent = every day in the range.
  const dows = Array.isArray(body.dows)
    ? (body.dows as unknown[]).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6)
    : null

  const supabase = await createClient()

  // Upsert each date in range (inclusive), honoring the weekday filter
  const rows: { property_id: string; date: string; price?: number | null; min_nights?: number; closed?: boolean; closed_source?: string | null; closed_ota?: boolean; updated_at: string }[] = []
  for (let t = start; t <= end; t += 86_400_000) {
    const d = new Date(t)
    if (dows && dows.length && !dows.includes(d.getUTCDay())) continue
    rows.push({
      property_id,
      date: d.toISOString().slice(0, 10),
      ...patch,
      updated_at: new Date().toISOString(),
    })
  }
  if (rows.length === 0) return NextResponse.json({ error: 'no dates match the selected weekdays' }, { status: 400 })

  const { error } = await supabase
    .from('daily_rates')
    .upsert(rows, { onConflict: 'property_id,date' })
  if (error) {
    if (/closed_ota/.test(error.message)) {
      return NextResponse.json({
        error: 'ยังไม่ได้รัน migration 057 (closed_ota) — รันใน Supabase SQL Editor ก่อนใช้ปุ่มปิดเฉพาะ OTA',
      }, { status: 400 })
    }
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  await audit('rate.calendar.set', { type: 'property', id: property_id },
    { from, to, dates: rows.length, ...patch, ...(dows?.length ? { weekdays: dows } : {}) })
  return NextResponse.json({ ok: true, updated: rows.length })
}

// DELETE — clear overrides back to default for a range
// body { property_id, from, to }
export async function DELETE(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json().catch(() => ({}))
  const { property_id, from, to } = body as { property_id?: string; from?: string; to?: string }
  if (!property_id || !from || !to) {
    return NextResponse.json({ error: 'property_id, from, to required' }, { status: 400 })
  }
  const supabase = await createClient()
  const { error } = await supabase
    .from('daily_rates')
    .delete()
    .eq('property_id', property_id)
    .gte('date', from)
    .lte('date', to)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await audit('rate.calendar.clear', { type: 'property', id: property_id }, { from, to })
  return NextResponse.json({ ok: true })
}
