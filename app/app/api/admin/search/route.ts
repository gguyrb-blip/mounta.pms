// GET /api/admin/search?q=…&property_id=… — the box in the top bar.
//
// One query string, five things it might be: our booking number, the OTA's own
// confirmation code, a guest's name, a phone number, or a room or bed. Staff
// type whichever one is in front of them — a guest reads out the code from
// their Booking.com app, the phone rings and shows a number, housekeeping says
// "111" — so the box works out which it is rather than making them choose.
//
// Property-scoped like the rest of the top bar. Rooms and beds only belong to
// the chosen property; bookings are filtered the same way, because a result
// list mixing two buildings is how the wrong booking gets opened.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */

interface Hit {
  kind: 'booking' | 'guest' | 'unit'
  title: string
  sub: string
  href: string
  badge?: string | null
}

/** Digits only, no country code, so "+66 81 234 5678" finds "081-234-5678". */
const phoneKey = (s: string) => s.replace(/\D/g, '').replace(/^0+/, '').slice(-9)

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard

  const q = String(req.nextUrl.searchParams.get('q') ?? '').trim()
  const propertyId = req.nextUrl.searchParams.get('property_id') || null
  if (q.length < 2) return NextResponse.json({ hits: [] })

  const supabase = await createClient()
  // Quoted, so a query with a comma or a bracket in it cannot break out of the
  // PostgREST or() filter and become a second condition.
  const safe = q.replace(/["\\]/g, '')
  const digits = phoneKey(q)
  const hits: Hit[] = []

  const fmt = (d: string) => d?.slice(8, 10) + '/' + d?.slice(5, 7)

  // ── Bookings, by either number or the guest's name ────────────────────
  let bq = supabase.from('bookings')
    .select('id, booking_ref, ota_reservation_number, booking_source, check_in_date, check_out_date, status, property_id, ota_guest_name, rooms(room_number, key_box_number), guests(full_name, phone)')
    .not('status', 'eq', 'pending')
    .order('check_in_date', { ascending: false })
    .limit(12)
  if (propertyId) bq = bq.eq('property_id', propertyId)
  bq = bq.or(`booking_ref.ilike."%${safe}%",ota_reservation_number.ilike."%${safe}%",ota_guest_name.ilike."%${safe}%"`)
  const { data: byRef } = await bq

  // The guest's name and phone live on the guest record, which the filter
  // above cannot reach — PostgREST will not OR across an embedded table — so
  // matching guests are found first and their bookings fetched by id.
  let gq = supabase.from('guests')
    .select('id, full_name, phone, email')
    .limit(10)
  gq = digits.length >= 6
    ? gq.or(`full_name.ilike."%${safe}%",phone.ilike."%${digits}%"`)
    : gq.ilike('full_name', `%${safe}%`)
  const { data: guests } = await gq

  let byGuest: any[] = []
  if ((guests ?? []).length) {
    let q2 = supabase.from('bookings')
      .select('id, booking_ref, ota_reservation_number, booking_source, check_in_date, check_out_date, status, property_id, ota_guest_name, rooms(room_number, key_box_number), guests(full_name, phone)')
      .in('guest_id', (guests ?? []).map((g: any) => g.id))
      .not('status', 'eq', 'pending')
      .order('check_in_date', { ascending: false })
      .limit(12)
    if (propertyId) q2 = q2.eq('property_id', propertyId)
    byGuest = ((await q2).data ?? []) as any[]
  }

  const seen = new Set<string>()
  const unit = (b: any) => b.rooms?.key_box_number || b.rooms?.room_number || null
  for (const b of [...((byRef ?? []) as any[]), ...byGuest]) {
    if (seen.has(b.id)) continue
    seen.add(b.id)
    const name = (Array.isArray(b.guests) ? b.guests[0]?.full_name : b.guests?.full_name) || b.ota_guest_name || '—'
    const u = unit(b)
    hits.push({
      kind: 'booking',
      title: `${b.booking_ref} · ${name}`,
      sub: [
        `${fmt(b.check_in_date)}–${fmt(b.check_out_date)}`,
        u && u !== 'WHOLE' ? `ห้อง ${u}` : u === 'WHOLE' ? 'ทั้งหลัง' : null,
        b.ota_reservation_number ? `OTA ${b.ota_reservation_number}` : null,
      ].filter(Boolean).join(' · '),
      href: `/admin/bookings/${b.id}`,
      badge: b.status,
    })
  }

  // ── Guests with no booking in scope ───────────────────────────────────
  // A name that matched a guest whose stays are all at the other property
  // still deserves to appear: the desk is often looking up the person, not the
  // stay, and an empty result reads as "we have never had them".
  for (const g of (guests ?? []) as any[]) {
    if (hits.some(h => h.title.includes(g.full_name))) continue
    hits.push({
      kind: 'guest',
      title: g.full_name || '—',
      sub: [g.phone, g.email].filter(Boolean).join(' · ') || 'ผู้เข้าพัก',
      href: `/admin/guests?q=${encodeURIComponent(g.full_name ?? '')}`,
    })
  }

  // ── A room or a bed ───────────────────────────────────────────────────
  let rq = supabase.from('rooms')
    .select('id, room_number, key_box_number, floor, property_id')
    .or(`room_number.ilike."%${safe}%",key_box_number.ilike."%${safe}%"`)
    .limit(6)
  if (propertyId) rq = rq.eq('property_id', propertyId)
  const { data: rooms } = await rq
  for (const r of (rooms ?? []) as any[]) {
    const num = r.key_box_number || r.room_number
    hits.push({
      kind: 'unit',
      title: num === 'WHOLE' ? '🏠 ทั้งหลัง' : `ห้อง ${num}`,
      sub: [r.key_box_number ? r.room_number : null, r.floor ? `ชั้น ${r.floor}` : null].filter(Boolean).join(' · ') || 'ห้องพัก',
      href: '/admin/room-board',
    })
  }

  const { data: beds } = await supabase.from('beds')
    .select('id, bed_code, room_id, rooms(property_id, room_number)')
    .ilike('bed_code', `%${safe}%`)
    .limit(6)
  for (const b of (beds ?? []) as any[]) {
    if (propertyId && b.rooms?.property_id !== propertyId) continue
    hits.push({
      kind: 'unit',
      title: `เตียง ${b.bed_code}`,
      sub: b.rooms?.room_number ?? 'เตียงในห้องรวม',
      href: '/admin/room-board',
    })
  }

  return NextResponse.json({ q, hits: hits.slice(0, 20) })
}
