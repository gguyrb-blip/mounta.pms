// /api/admin/room-rates — per-unit base price for multi-unit (hostel) properties.
// The Direct rate for a hostel lives on each room (rooms.price_per_night); the
// Rates page edits these so the owner can change unit prices anytime.
// GET ?property_id=  → { units: [{ id, room_number, floor, type, capacity, price_per_night, beds }] }
// PUT body { property_id, prices: { <roomId>: number } }  → update each room's price
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const propertyId = req.nextUrl.searchParams.get('property_id')
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })

  const supabase = await createClient()
  const { data: rooms, error } = await supabase
    .from('rooms')
    .select('id, room_number, floor, type, capacity, price_per_night')
    .eq('property_id', propertyId)
    .order('floor').order('room_number')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Bed count per room (dorms are sold per bed; the room price = price per bed).
  const ids = (rooms ?? []).map(r => r.id)
  const bedCount: Record<string, number> = {}
  if (ids.length) {
    const { data: beds } = await supabase.from('beds').select('room_id').in('room_id', ids)
    for (const b of beds ?? []) bedCount[b.room_id] = (bedCount[b.room_id] || 0) + 1
  }
  const units = (rooms ?? []).map(r => ({ ...r, beds: bedCount[r.id] ?? 0 }))
  return NextResponse.json({ units })
}

export async function PUT(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json()
  const propertyId = body.property_id as string | undefined
  const prices = (body.prices ?? {}) as Record<string, unknown>
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })

  const supabase = await createClient()
  // Only touch rooms that actually belong to this property (guard against stray ids).
  const { data: owned } = await supabase.from('rooms').select('id').eq('property_id', propertyId)
  const ownedIds = new Set((owned ?? []).map(r => r.id))

  const updates = Object.entries(prices)
    .filter(([id, v]) => ownedIds.has(id) && v !== '' && v != null && !Number.isNaN(Number(v)))
    .map(([id, v]) => ({ id, price: Number(v) }))
  if (updates.length === 0) return NextResponse.json({ error: 'nothing to update' }, { status: 400 })

  for (const u of updates) {
    const { error } = await supabase.from('rooms').update({ price_per_night: u.price }).eq('id', u.id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ ok: true, updated: updates.length })
}
