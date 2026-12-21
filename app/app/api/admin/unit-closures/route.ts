// Per-unit open/close for the hostel Timeline (a dorm bed or a private room).
//   GET    ?property_id=&from=&to=  → closures grouped by unit_id → { unit_id: [dates] }
//   POST   { unit_id, from, to }    → close that unit for every date in [from, to]
//   DELETE ?unit_id=&from=&to=      → re-open (remove closures) in [from, to]
// unit_id = a bed id (dorm) or a room id (private room) — matches the Timeline lane key.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'

const isDate = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)

function dateRange(from: string, to: string): string[] {
  const out: string[] = []
  const d = new Date(from + 'T00:00:00Z'); const end = new Date(to + 'T00:00:00Z')
  while (d <= end && out.length < 400) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1) }
  return out
}

// All unit ids (bed ids + room ids) belonging to a property.
async function unitIdsFor(supabase: Awaited<ReturnType<typeof createClient>>, propertyId: string): Promise<string[]> {
  const { data: rooms } = await supabase.from('rooms').select('id').eq('property_id', propertyId)
  const roomIds = (rooms ?? []).map(r => r.id)
  const { data: beds } = roomIds.length
    ? await supabase.from('beds').select('id').in('room_id', roomIds)
    : { data: [] as { id: string }[] }
  return [...roomIds, ...(beds ?? []).map(b => b.id)]
}

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const sp = req.nextUrl.searchParams
  const propertyId = sp.get('property_id')
  const from = sp.get('from'); const to = sp.get('to')
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })
  const supabase = await createClient()

  const unitIds = await unitIdsFor(supabase, propertyId)
  if (!unitIds.length) return NextResponse.json({ closures: {} })

  let q = supabase.from('unit_closures').select('unit_id, date').in('unit_id', unitIds)
  if (isDate(from)) q = q.gte('date', from!)
  if (isDate(to)) q = q.lte('date', to!)
  const { data } = await q

  const byUnit: Record<string, string[]> = {}
  for (const c of data ?? []) { (byUnit[c.unit_id] ??= []).push(c.date) }
  return NextResponse.json({ closures: byUnit })
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const { unit_id, from, to } = await req.json().catch(() => ({}))
  if (!unit_id || !isDate(from) || !isDate(to) || to < from) {
    return NextResponse.json({ error: 'unit_id + valid from/to required' }, { status: 400 })
  }
  const supabase = await createClient()
  const rows = dateRange(from, to).map(date => ({ unit_id, date }))
  const { error } = await supabase.from('unit_closures').upsert(rows, { onConflict: 'unit_id,date', ignoreDuplicates: true })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await audit('closure.create', { type: 'unit', id: unit_id }, { from, to, nights: rows.length })
  return NextResponse.json({ ok: true, closed: rows.length })
}

export async function DELETE(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const sp = req.nextUrl.searchParams
  const unitId = sp.get('unit_id'); const from = sp.get('from'); const to = sp.get('to')
  if (!unitId || !isDate(from) || !isDate(to)) {
    return NextResponse.json({ error: 'unit_id + valid from/to required' }, { status: 400 })
  }
  const supabase = await createClient()
  const { error } = await supabase.from('unit_closures').delete()
    .eq('unit_id', unitId).gte('date', from!).lte('date', to!)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await audit('closure.delete', { type: 'unit', id: unitId }, { from, to })
  return NextResponse.json({ ok: true })
}
