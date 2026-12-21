// /api/admin/rooms — room configuration (staff-auth)
// GET    ?property_id=            → rooms (incl. inactive) + beds + upcoming bookings
// POST   { property_id, room_number, floor, type, capacity, price_per_night,
//          key_box_code?, bed_count?, bed_info?, description? }
//                                          → create room (+ auto beds 1..N for dorms)
// PATCH  { id, ...room fields } | { id, add_beds } | { id, remove_bed_id }
//        | { id, update_bed: { id, bed_code?, position?, key_box_code? } }
// DELETE ?id=                    → delete room; 409 if bookings reference it (deactivate instead)
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { isAmenityKey } from '@/lib/room-amenities'
import { audit, auditChanges, diffFields } from '@/lib/audit'

/** A TTLock lockId is a plain integer; anything else clears it. */
const lockIdOf = (v: unknown) => { const n = Number(String(v ?? '').replace(/\D/g, '')); return n > 0 ? n : null }

const ROOM_TYPES = ['mixed_dorm', 'female_dorm', 'male_dorm', 'private_twin', 'private_queen']

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const propertyId = req.nextUrl.searchParams.get('property_id')
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })

  const supabase = await createClient()

  const { data: rooms, error } = await supabase
    .from('rooms')
    .select('id, room_number, floor, type, capacity, price_per_night, active, key_box_code, key_box_number, ttlock_lock_id, bed_info, description, ota_allotment, photos, amenities')
    .eq('property_id', propertyId)
    .order('floor').order('room_number')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  interface BedRow { id: string; room_id: string; bed_code: string; position: string; key_box_code: string | null }
  const roomIds = (rooms ?? []).map(r => r.id)
  let bedRows: BedRow[] = []
  if (roomIds.length) {
    const { data: beds } = await supabase.from('beds').select('id, room_id, bed_code, position, key_box_code').in('room_id', roomIds)
    bedRows = (beds ?? []) as BedRow[]
  }
  const bedsByRoom = new Map<string, BedRow[]>()
  for (const b of bedRows) {
    if (!bedsByRoom.has(b.room_id)) bedsByRoom.set(b.room_id, [])
    bedsByRoom.get(b.room_id)!.push(b)
  }

  // Current + upcoming 30-day bookings (for the occupancy cards)
  const today = new Date().toISOString().slice(0, 10)
  const future = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)
  const { data: bookings } = await supabase
    .from('bookings')
    .select('id, booking_ref, room_id, check_in_date, check_out_date, status, ota_guest_name, guests(full_name)')
    .eq('property_id', propertyId)
    .gte('check_out_date', today)
    .lte('check_in_date', future)
    .in('status', ['confirmed', 'checked_in'])
  const bookingsByRoom = new Map<string, NonNullable<typeof bookings>>()
  for (const b of bookings ?? []) {
    if (!b.room_id) continue
    if (!bookingsByRoom.has(b.room_id)) bookingsByRoom.set(b.room_id, [])
    bookingsByRoom.get(b.room_id)!.push(b)
  }

  return NextResponse.json({
    rooms: (rooms ?? []).map(r => ({
      ...r,
      beds: (bedsByRoom.get(r.id) ?? []).sort((a, b) => (Number(a.bed_code) - Number(b.bed_code)) || a.bed_code.localeCompare(b.bed_code)),
      bookings: bookingsByRoom.get(r.id) ?? [],
    })),
  })
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json()
  const { property_id, room_number, type } = body
  if (!property_id || !room_number?.toString().trim()) return NextResponse.json({ error: 'กรอกชื่อ/เลขห้อง' }, { status: 400 })
  if (!ROOM_TYPES.includes(type)) return NextResponse.json({ error: 'ประเภทห้องไม่ถูกต้อง' }, { status: 400 })
  const price = Number(body.price_per_night)
  if (!(price >= 0)) return NextResponse.json({ error: 'กรอกราคาต่อคืน' }, { status: 400 })

  const supabase = await createClient()
  const { data: room, error } = await supabase.from('rooms').insert({
    property_id,
    room_number: String(room_number).trim(),
    floor: Number(body.floor) || 1,
    type,
    capacity: Math.max(1, Number(body.capacity) || 1),
    price_per_night: price,
    key_box_code: body.key_box_code?.toString().trim() || null,
    key_box_number: body.key_box_number?.toString().trim() || null,
    ttlock_lock_id: lockIdOf(body.ttlock_lock_id),
    // Guest-facing copy shown on the website booking engine (migration 046)
    bed_info: body.bed_info?.toString().trim() || null,
    description: body.description?.toString().trim() || null,
    ota_allotment: body.ota_allotment === undefined || body.ota_allotment === '' ? null : Math.max(0, Number(body.ota_allotment) || 0),
    amenities: Array.isArray(body.amenities) ? body.amenities.map(String).filter(isAmenityKey) : [],
    active: true,
  }).select('id').single()
  if (error) {
    const msg = /duplicate|unique/i.test(error.message) ? 'มีห้องชื่อ/เลขนี้อยู่แล้ว' : error.message
    return NextResponse.json({ error: msg }, { status: 400 })
  }

  // Dorm: auto-create beds 1..N (odd = lower bunk, even = upper)
  const bedCount = Math.max(0, Math.min(50, Number(body.bed_count) || 0))
  if (bedCount > 0) {
    const rows = Array.from({ length: bedCount }, (_, i) => ({
      room_id: room.id,
      bed_code: String(i + 1),
      position: (i + 1) % 2 === 1 ? 'lower' : 'upper',
    }))
    const { error: bErr } = await supabase.from('beds').insert(rows)
    if (bErr) return NextResponse.json({ error: bErr.message }, { status: 500 })
  }

  await audit('room.create', { type: 'room', id: room.id }, {
    name: String(room_number).trim(), type, price_per_night: price, beds: bedCount,
  })
  return NextResponse.json({ ok: true, id: room.id })
}

export async function PATCH(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json()
  const { id } = body
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const supabase = await createClient()

  // ── Bed operations ──
  if (body.add_beds) {
    const n = Math.max(1, Math.min(50, Number(body.add_beds) || 1))
    const { data: existing } = await supabase.from('beds').select('bed_code').eq('room_id', id)
    const maxNum = Math.max(0, ...(existing ?? []).map(b => Number(b.bed_code) || 0))
    const rows = Array.from({ length: n }, (_, i) => {
      const num = maxNum + i + 1
      return { room_id: id, bed_code: String(num), position: num % 2 === 1 ? 'lower' : 'upper' }
    })
    const { error } = await supabase.from('beds').insert(rows)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await audit('room.beds.add', { type: 'room', id }, { added: n, codes: rows.map(r => r.bed_code) })
    return NextResponse.json({ ok: true })
  }
  if (body.remove_bed_id) {
    const { count } = await supabase.from('bookings').select('*', { count: 'exact', head: true })
      .eq('bed_id', body.remove_bed_id)
    if ((count ?? 0) > 0) return NextResponse.json({ error: `เตียงนี้มีการจองผูกอยู่ ${count} รายการ — ลบไม่ได้` }, { status: 409 })
    const { error } = await supabase.from('beds').delete().eq('id', body.remove_bed_id).eq('room_id', id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await audit('room.beds.remove', { type: 'room', id }, { bed_id: body.remove_bed_id })
    return NextResponse.json({ ok: true })
  }
  if (body.update_bed?.id) {
    const bp: Record<string, unknown> = {}
    if (body.update_bed.bed_code !== undefined) bp.bed_code = String(body.update_bed.bed_code).trim()
    if (body.update_bed.position !== undefined) bp.position = body.update_bed.position
    if (body.update_bed.key_box_code !== undefined) bp.key_box_code = body.update_bed.key_box_code?.toString().trim() || null
    if (!Object.keys(bp).length) return NextResponse.json({ error: 'nothing to update' }, { status: 400 })
    const { error } = await supabase.from('beds').update(bp).eq('id', body.update_bed.id).eq('room_id', id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await audit('room.bed.update', { type: 'room', id },
      { bed_id: body.update_bed.id, fields: Object.keys(bp) })
    return NextResponse.json({ ok: true })
  }

  // ── Room fields ──
  const patch: Record<string, unknown> = {}
  if (body.room_number !== undefined) patch.room_number = String(body.room_number).trim()
  if (body.floor !== undefined) patch.floor = Number(body.floor) || 1
  if (body.type !== undefined) {
    if (!ROOM_TYPES.includes(body.type)) return NextResponse.json({ error: 'ประเภทห้องไม่ถูกต้อง' }, { status: 400 })
    patch.type = body.type
  }
  if (body.capacity !== undefined) patch.capacity = Math.max(1, Number(body.capacity) || 1)
  if (body.price_per_night !== undefined) patch.price_per_night = Number(body.price_per_night) || 0
  if (body.key_box_code !== undefined) patch.key_box_code = body.key_box_code?.toString().trim() || null
  if (body.key_box_number !== undefined) patch.key_box_number = body.key_box_number?.toString().trim() || null
  if (body.ttlock_lock_id !== undefined) patch.ttlock_lock_id = lockIdOf(body.ttlock_lock_id)
  if (body.bed_info !== undefined) patch.bed_info = body.bed_info?.toString().trim() || null
  if (body.description !== undefined) patch.description = body.description?.toString().trim() || null
  // Dorm only: beds the OTAs may sell. Blank clears the cap.
  // Unknown keys are dropped so the website only ever renders what it can label.
  if (body.amenities !== undefined) {
    patch.amenities = Array.isArray(body.amenities) ? body.amenities.map(String).filter(isAmenityKey) : []
  }
  if (body.ota_allotment !== undefined) {
    patch.ota_allotment = body.ota_allotment === '' || body.ota_allotment === null
      ? null : Math.max(0, Number(body.ota_allotment) || 0)
  }
  if (body.active !== undefined) patch.active = !!body.active
  if (!Object.keys(patch).length) return NextResponse.json({ error: 'nothing to update' }, { status: 400 })

  const { data: before } = await supabase.from('rooms')
    .select('room_number, floor, type, capacity, price_per_night, key_box_code, key_box_number, bed_info, description, amenities, ota_allotment, active')
    .eq('id', id).maybeSingle()

  const { error } = await supabase.from('rooms').update(patch).eq('id', id)
  if (error) {
    const msg = /duplicate|unique/i.test(error.message) ? 'มีห้องชื่อ/เลขนี้อยู่แล้ว' : error.message
    return NextResponse.json({ error: msg }, { status: 400 })
  }
  await auditChanges('room.update', { type: 'room', id }, diffFields(before, patch),
    { name: before?.room_number })
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const id = req.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const supabase = await createClient()

  // Bookings keep history — never orphan them. Suggest deactivating instead.
  const { count } = await supabase.from('bookings').select('*', { count: 'exact', head: true }).eq('room_id', id)
  if ((count ?? 0) > 0) {
    return NextResponse.json({
      error: `ห้องนี้มีการจองผูกอยู่ ${count} รายการ — ลบไม่ได้ ใช้ "ปิดใช้งาน" แทน`,
    }, { status: 409 })
  }
  const { data: doomed } = await supabase.from('rooms').select('room_number, type').eq('id', id).maybeSingle()
  const { error } = await supabase.from('rooms').delete().eq('id', id) // beds cascade
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await audit('room.delete', { type: 'room', id }, { name: doomed?.room_number, type: doomed?.type })
  return NextResponse.json({ ok: true })
}
