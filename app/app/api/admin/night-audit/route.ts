// /api/admin/night-audit — the daily close ("ปิดรอบวัน").
// GET  ?property_id=&date=YYYY-MM-DD → preview: in-house bookings for that night,
//                                      room rate + unposted extra fees + status.
// POST { property_id?, date? }       → post one room charge per in-house booking to
//        its folio (ref 'room:DATE'), PLUS the booking's extra fees once (ref
//        'fee:N'). OTA also gets matching City Ledger settlements so the folio
//        stays 0. Idempotent. Returns { posted, fees_posted }.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff, logActivity } from '@/lib/auth'
import { inHouseForNight, roomRateForNight, bookingFees, isOTA } from '@/lib/night-audit'

const num = (v: unknown) => Number(v) || 0
const guestName = (b: { guests?: { full_name?: string } | null; ota_guest_name?: string | null }) =>
  b.guests?.full_name || b.ota_guest_name || '—'
const bkkToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

type SB = Awaited<ReturnType<typeof createClient>>
// bookings that already have a room charge for `date`
async function roomPostedSet(supabase: SB, ids: string[], date: string) {
  if (!ids.length) return new Set<string>()
  const { data } = await supabase.from('folio_transactions').select('booking_id').eq('ref', `room:${date}`).in('booking_id', ids)
  return new Set((data ?? []).map(r => r.booking_id as string))
}
// bookings that already have their extra fees posted (ref 'fee:%')
async function feePostedSet(supabase: SB, ids: string[]) {
  if (!ids.length) return new Set<string>()
  const { data } = await supabase.from('folio_transactions').select('booking_id').like('ref', 'fee:%').in('booking_id', ids)
  return new Set((data ?? []).map(r => r.booking_id as string))
}

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const url = req.nextUrl
  const propertyId = url.searchParams.get('property_id')
  const date = url.searchParams.get('date') || bkkToday()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'date ไม่ถูกต้อง' }, { status: 400 })

  const supabase = await createClient()
  const bookings = await inHouseForNight(supabase, propertyId, date)
  const ids = bookings.map(b => b.id)
  const roomPosted = await roomPostedSet(supabase, ids, date)
  const feePosted = await feePostedSet(supabase, ids)

  const rows = bookings.map(b => {
    const rate = roomRateForNight(b, date)
    const fees = feePosted.has(b.id) ? [] : bookingFees(b)
    const feesTotal = fees.reduce((s, f) => s + f.amount, 0)
    return {
      id: b.id, booking_ref: b.booking_ref, guest: guestName(b),
      source: b.booking_source, is_ota: isOTA(b.booking_source),
      rate, room_posted: roomPosted.has(b.id),
      fees_unposted: Math.round(feesTotal * 100) / 100, fee_labels: fees.map(f => f.label),
    }
  })
  const toPostAmount = rows.reduce((s, r) => s + (r.room_posted ? 0 : r.rate) + r.fees_unposted, 0)
  const toPost = rows.filter(r => !r.room_posted || r.fees_unposted > 0).length
  return NextResponse.json({ date, bookings: rows, to_post: toPost, total: Math.round(toPostAmount * 100) / 100 })
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json().catch(() => ({}))
  const propertyId = body.property_id ? String(body.property_id) : null
  const date = String(body.date ?? '').trim() || bkkToday()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'date ไม่ถูกต้อง' }, { status: 400 })

  const supabase = await createClient()
  const bookings = await inHouseForNight(supabase, propertyId, date)
  const ids = bookings.map(b => b.id)
  const roomPosted = await roomPostedSet(supabase, ids, date)
  const feePosted = await feePostedSet(supabase, ids)

  const roomRows: Record<string, unknown>[] = []
  const feeRows: Record<string, unknown>[] = []
  let postedCount = 0, feesPostedCount = 0

  // Night audit only POSTS charges (room + extra fees). Settlement — including
  // City Ledger for OTA — is done manually in the Cashier.
  for (const b of bookings) {
    const base = { booking_id: b.id, property_id: b.property_id ?? null, posted_date: date }

    // Room charge for this night
    if (!roomPosted.has(b.id)) {
      const rate = roomRateForNight(b, date)
      if (rate > 0) {
        roomRows.push({ ...base, kind: 'charge', type: 'room', description: `ค่าห้อง คืน ${date}`, amount: rate, ref: `room:${date}` })
        postedCount++
      }
    }
    // Extra fees — once per booking
    if (!feePosted.has(b.id)) {
      const fees = bookingFees(b)
      if (fees.length) feesPostedCount++
      fees.forEach((f, i) => {
        feeRows.push({ ...base, kind: 'charge', type: f.type, description: f.label, amount: f.amount, ref: `fee:${i}` })
      })
    }
  }

  // Insert rooms and fees separately so a stray conflict on one doesn't block the other.
  for (const batch of [roomRows, feeRows]) {
    if (!batch.length) continue
    const { error } = await supabase.from('folio_transactions').insert(batch)
    if (error && !/duplicate key|unique/i.test(error.message)) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
  }

  const me = await getCurrentStaff().catch(() => null)
  await logActivity(me, 'night_audit.close', { type: 'property', id: propertyId ?? 'all' }, { date, posted: postedCount, fees: feesPostedCount })

  return NextResponse.json({ ok: true, date, posted: postedCount, fees_posted: feesPostedCount })
}
