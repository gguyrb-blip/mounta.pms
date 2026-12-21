// /api/admin/guests/[id] — one guest, everything we know about them.
//
// GET   → identity, documents, every stay, and what those stays reveal.
// PATCH → the two things staff own: the VIP mark and the notes.
//
// FAVOURITES ARE COUNTED, NOT STORED.
//
// "Which bed do they always ask for?" is a fact about their bookings, and the
// bookings already hold it. A stored answer needs a human to keep it true and
// goes quietly wrong the first time the guest changes their mind; a counted one
// is right every time it is read. So the profile derives the usual unit, the
// usual property, the usual length of stay and how they book, and leaves the
// notes field for the things no count can know — the bottom bunk, the early
// bus, the allergy.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { NOT_A_STAY_SET } from '@/lib/booking-status'
import { audit } from '@/lib/audit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */

interface Params { params: Promise<{ id: string }> }

/**
 * Which document is this?
 *
 * Thirteen digits and nothing else is a Thai national ID card; everything else
 * is a passport or a border pass. Worth naming on the profile, because a guest
 * who has checked in on both is exactly how one person's history ends up split
 * in two — the numbers never match, so nothing links the stays.
 */
function documentType(n: unknown): 'national_id' | 'passport' | null {
  const s = String(n ?? '').trim()
  if (!s) return null
  return /^\d{13}$/.test(s) ? 'national_id' : 'passport'
}

/** The most common value, and how many times it came up. */
function commonest<T>(values: T[]): { value: T; count: number } | null {
  const tally = new Map<T, number>()
  for (const v of values) if (v != null) tally.set(v, (tally.get(v) ?? 0) + 1)
  let best: { value: T; count: number } | null = null
  for (const [value, count] of tally) if (!best || count > best.count) best = { value, count }
  return best
}

export async function GET(_req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()

  const { data: guest } = await supabase.from('guests')
    .select('id, full_name, nationality, passport_number, phone, email, date_of_birth, gender, tm30_consent, is_vip, notes, created_at')
    .eq('id', id).maybeSingle()
  if (!guest) return NextResponse.json({ error: 'Guest not found' }, { status: 404 })

  const { data: rawStays } = await supabase.from('bookings')
    .select('id, booking_ref, ota_reservation_number, booking_source, check_in_date, check_out_date, actual_check_in_at, actual_check_out_at, nights, num_guests, status, total_amount, paid_amount, payment_status, room_id, bed_id, property_id, special_requests, internal_notes')
    .eq('guest_id', id)
    .order('check_in_date', { ascending: false })

  const stays = (rawStays ?? []) as any[]

  // Unit and property names, resolved once rather than per row.
  const [rooms, beds, props] = await Promise.all([
    supabase.from('rooms').select('id, room_number, key_box_number, room_type, property_id')
      .in('id', [...new Set(stays.map(s => s.room_id).filter(Boolean))].length
        ? [...new Set(stays.map(s => s.room_id).filter(Boolean))] : ['00000000-0000-0000-0000-000000000000']),
    supabase.from('beds').select('id, bed_code, room_id')
      .in('id', [...new Set(stays.map(s => s.bed_id).filter(Boolean))].length
        ? [...new Set(stays.map(s => s.bed_id).filter(Boolean))] : ['00000000-0000-0000-0000-000000000000']),
    supabase.from('properties').select('id, name, slug'),
  ])
  const roomById = new Map((rooms.data ?? []).map((r: any) => [r.id, r]))
  const bedById = new Map((beds.data ?? []).map((b: any) => [b.id, b]))
  const propById = new Map((props.data ?? []).map((p: any) => [p.id, p]))

  const unitLabel = (s: any) => {
    const bed = s.bed_id ? bedById.get(s.bed_id) : null
    if (bed) return `เตียง ${bed.bed_code}`
    const room = s.room_id ? roomById.get(s.room_id) : null
    if (!room) return '—'
    if (room.room_number === 'WHOLE') return 'ทั้งหลัง'
    return `ห้อง ${room.key_box_number?.trim() || room.room_number}`
  }

  // Every registration card this person has ever been on, with a viewable photo.
  const { data: rawCards } = stays.length
    ? await supabase.from('booking_guests')
        .select('id, booking_id, guest_index, is_primary, full_name, nationality, passport_number, date_of_birth, gender, phone, email, passport_photo_url')
        .in('booking_id', stays.map(s => s.id)).eq('guest_index', 1)
    : { data: [] }
  const cards = (rawCards ?? []) as any[]

  const refOf = new Map(stays.map(s => [s.id, s.booking_ref]))
  const dateOf = new Map(stays.map(s => [s.id, s.check_in_date]))
  const documents = await Promise.all(
    cards
      .sort((a, b) => String(dateOf.get(b.booking_id) ?? '').localeCompare(String(dateOf.get(a.booking_id) ?? '')))
      .map(async (c: any) => ({
        booking_id: c.booking_id,
        ref: refOf.get(c.booking_id) ?? null,
        taken_on: dateOf.get(c.booking_id) ?? null,
        full_name: c.full_name,
        nationality: c.nationality,
        passport_number: c.passport_number,
        date_of_birth: c.date_of_birth,
        gender: c.gender,
        document_type: documentType(c.passport_number),
        photo_url: c.passport_photo_url
          ? (await supabase.storage.from('passports').createSignedUrl(c.passport_photo_url, 3600)).data?.signedUrl ?? null
          : null,
      })),
  )

  // Identity: the record wins where it has a value, the newest card fills blanks.
  const newest = documents[0] ?? null
  const identity: any = { ...guest }
  for (const k of ['nationality', 'passport_number', 'date_of_birth', 'gender'] as const) {
    if (!identity[k] && newest?.[k]) identity[k] = newest[k]
  }
  if (!identity.full_name?.trim() && newest?.full_name) identity.full_name = newest.full_name

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
  const real = stays.filter(s => !NOT_A_STAY_SET.has(String(s.status)))
  const past = real.filter(s => s.check_out_date <= today)
  const upcoming = real.filter(s => s.check_out_date > today)

  const unit = commonest(past.map(unitLabel).filter(u => u !== '—'))
  const property = commonest(past.map(s => propById.get(s.property_id)?.name).filter(Boolean))
  const source = commonest(past.map(s => s.booking_source).filter(Boolean))
  const nights = past.map(s => Number(s.nights) || 0).filter(n => n > 0)
  const requests = past.flatMap(s => Array.isArray(s.special_requests) ? s.special_requests : [])

  return NextResponse.json({
    guest: identity,
    documents,
    // Distinct document numbers across all their cards: more than one means
    // they have checked in on two different documents.
    document_numbers: [...new Set(documents.map(d => d.passport_number).filter(Boolean))],
    stays: stays.map(s => ({
      id: s.id,
      ref: s.booking_ref,
      ota_ref: s.ota_reservation_number ?? null,
      source: s.booking_source,
      property: propById.get(s.property_id)?.name ?? null,
      unit: unitLabel(s),
      check_in: s.check_in_date,
      check_out: s.check_out_date,
      left_on: s.actual_check_out_at ?? null,
      nights: s.nights,
      guests: s.num_guests,
      status: s.status,
      total: Number(s.total_amount) || 0,
      paid: Number(s.paid_amount) || 0,
      payment_status: s.payment_status,
      requests: Array.isArray(s.special_requests) ? s.special_requests : [],
    })),
    summary: {
      stays: past.length,
      upcoming: upcoming.length,
      cancelled: stays.length - real.length,
      first_stay: past.length ? past[past.length - 1].check_in_date : null,
      last_stay: past.length ? past[0].check_in_date : null,
      last_checkout: past.length ? (past[0].actual_check_out_at ?? past[0].check_out_date) : null,
      total_nights: nights.reduce((a, b) => a + b, 0),
      total_spent: Math.round(real.reduce((s, b) => s + (Number(b.total_amount) || 0), 0) * 100) / 100,
    },
    favourites: {
      unit: unit && unit.count > 1 ? unit : null,
      property: property ?? null,
      books_via: source ?? null,
      usual_nights: nights.length ? Math.round((nights.reduce((a, b) => a + b, 0) / nights.length) * 10) / 10 : null,
      // Anything they have asked for more than once is a preference, not a one-off.
      repeated_requests: [...new Map(
        requests.map(r => [r, requests.filter(x => x === r).length]),
      )].filter(([, n]) => n > 1).map(([request, times]) => ({ request, times })),
    },
  })
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const body = await req.json().catch(() => ({}))

  const patch: Record<string, unknown> = {}
  if (body.is_vip !== undefined) patch.is_vip = !!body.is_vip
  if (body.notes !== undefined) patch.notes = String(body.notes ?? '').trim() || null
  if (!Object.keys(patch).length) {
    return NextResponse.json({ error: 'ไม่มีข้อมูลให้แก้ไข' }, { status: 400 })
  }

  const supabase = await createClient()
  const { data: before } = await supabase.from('guests')
    .select('full_name, is_vip, notes').eq('id', id).maybeSingle()
  if (!before) return NextResponse.json({ error: 'Guest not found' }, { status: 404 })

  const { error } = await supabase.from('guests').update(patch).eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await audit('guest.update', { type: 'guest', id }, { name: before.full_name, ...patch })
  return NextResponse.json({ ok: true })
}
