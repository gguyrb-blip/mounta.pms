// /api/admin/property-rates — default Direct rate tiers + cleaning fee per property
// GET ?property_id=  → { weekday, weekend, peaks, cleaning_fee }
// PUT body { property_id, weekday?, weekend?, peaks?, cleaning_fee? }
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { audit, auditChanges, diffFields } from '@/lib/audit'

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const propertyId = req.nextUrl.searchParams.get('property_id')
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })

  const supabase = await createClient()
  const { data: p } = await supabase
    .from('properties')
    .select('base_price_per_night, channel_prices, rate_weekend, rate_peaks, cleaning_fee')
    .eq('id', propertyId).maybeSingle()
  const ch = (p?.channel_prices ?? {}) as Record<string, number>
  return NextResponse.json({
    weekday: ch.direct != null ? Number(ch.direct) : Number(p?.base_price_per_night ?? 0),
    weekend: p?.rate_weekend ?? null,
    peaks: p?.rate_peaks ?? [],
    cleaning_fee: p?.cleaning_fee ?? 0,
  })
}

export async function PUT(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json()
  const propertyId = body.property_id
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })

  const supabase = await createClient()
  const { data: cur } = await supabase
    .from('properties').select('channel_prices').eq('id', propertyId).maybeSingle()

  const patch: Record<string, unknown> = {}
  if (body.weekday !== undefined && body.weekday !== '') {
    const ch = { ...((cur?.channel_prices ?? {}) as Record<string, number>) }
    ch.direct = Number(body.weekday)
    patch.channel_prices = ch
  }
  if (body.weekend !== undefined) patch.rate_weekend = body.weekend === '' || body.weekend === null ? null : Number(body.weekend)
  if (body.peaks !== undefined) patch.rate_peaks = Array.isArray(body.peaks) ? body.peaks : []
  if (body.cleaning_fee !== undefined) patch.cleaning_fee = body.cleaning_fee === '' || body.cleaning_fee === null ? 0 : Number(body.cleaning_fee)

  if (Object.keys(patch).length === 0) return NextResponse.json({ error: 'nothing to update' }, { status: 400 })

  const { error } = await supabase.from('properties').update(patch).eq('id', propertyId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await auditChanges('rate.property.update', { type: 'property', id: propertyId },
    diffFields(cur ?? {}, patch))
  return NextResponse.json({ ok: true })
}
