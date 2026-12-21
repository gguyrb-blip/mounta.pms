// Per-unit per-date price override (yield / period rates) for the hostel Timeline.
//   GET    ?property_id=&from=&to=  → { rates: { room_id: [{from, to, price}] } } (grouped periods)
//   POST   { room_id, from, to, price } → set that price for every date in [from, to]
//   DELETE ?room_id=&from=&to=      → clear overrides (back to base) in [from, to]
// room_id = a room (dorm price = per bed). Dates inclusive.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'

const isDate = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
const nextDay = (d: string) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10) }

function dateRange(from: string, to: string): string[] {
  const out: string[] = []
  const d = new Date(from + 'T00:00:00Z'); const end = new Date(to + 'T00:00:00Z')
  while (d <= end && out.length < 400) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1) }
  return out
}

// Collapse a room's {date, price} rows into contiguous same-price periods.
function groupPeriods(rows: { date: string; price: number }[]): { from: string; to: string; price: number }[] {
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date))
  const out: { from: string; to: string; price: number }[] = []
  for (const r of sorted) {
    const last = out[out.length - 1]
    if (last && last.price === r.price && nextDay(last.to) === r.date) last.to = r.date
    else out.push({ from: r.date, to: r.date, price: r.price })
  }
  return out
}

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const sp = req.nextUrl.searchParams
  const propertyId = sp.get('property_id'); const from = sp.get('from'); const to = sp.get('to')
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })
  const supabase = await createClient()

  const { data: rooms } = await supabase.from('rooms').select('id').eq('property_id', propertyId)
  const roomIds = (rooms ?? []).map(r => r.id)
  if (!roomIds.length) return NextResponse.json({ rates: {} })

  let q = supabase.from('unit_rates').select('room_id, date, price').in('room_id', roomIds)
  if (isDate(from)) q = q.gte('date', from!)
  if (isDate(to)) q = q.lte('date', to!)
  const { data } = await q

  const byRoom: Record<string, { date: string; price: number }[]> = {}
  for (const r of data ?? []) { (byRoom[r.room_id] ??= []).push({ date: r.date, price: Number(r.price) }) }
  const rates: Record<string, { from: string; to: string; price: number }[]> = {}
  for (const [rid, rows] of Object.entries(byRoom)) rates[rid] = groupPeriods(rows)
  return NextResponse.json({ rates })
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const { room_id, from, to, price } = await req.json().catch(() => ({}))
  const p = Number(price)
  if (!room_id || !isDate(from) || !isDate(to) || to < from || !(p >= 0)) {
    return NextResponse.json({ error: 'room_id + valid from/to + price required' }, { status: 400 })
  }
  const supabase = await createClient()
  const rows = dateRange(from, to).map(date => ({ room_id, date, price: p }))
  const { error } = await supabase.from('unit_rates').upsert(rows, { onConflict: 'room_id,date' })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await audit('rate.unit.set', { type: 'room', id: room_id }, { from, to, price: p, nights: rows.length })
  return NextResponse.json({ ok: true, set: rows.length })
}

export async function DELETE(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const sp = req.nextUrl.searchParams
  const roomId = sp.get('room_id'); const from = sp.get('from'); const to = sp.get('to')
  if (!roomId || !isDate(from) || !isDate(to)) {
    return NextResponse.json({ error: 'room_id + valid from/to required' }, { status: 400 })
  }
  const supabase = await createClient()
  const { error } = await supabase.from('unit_rates').delete()
    .eq('room_id', roomId).gte('date', from!).lte('date', to!)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await audit('rate.unit.clear', { type: 'room', id: roomId }, { from, to })
  return NextResponse.json({ ok: true })
}
