// GET /api/admin/chat          — the inbox: every thread with messages in the last
//                                30 days, then everyone in house today with no thread yet
// GET /api/admin/chat?count=1[&booking_id=…] — just the unread count, for a badge
//
// Every property the staff member covers, not the one picked in the top bar:
// a phone left on Hat Yai showed an empty inbox while a Thungsao guest was
// writing, and the notification it had just buzzed led nowhere.
//
// Both also return the Realtime channel the admin screens listen on, so the
// list refreshes when a guest writes instead of asking on a timer.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff } from '@/lib/auth'
import { mediaLabel } from '@/lib/chat-media'
import { BOOKING_COLS, bangkokToday, chatClosedReason, chatScope, guestNameOf, staffChannel, unitOf } from '@/lib/guest-chat'
import { BRAND_WORD_RE } from '@/lib/brand'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const supabase = await createClient()
  const scope = chatScope(await getCurrentStaff().catch(() => null))

  if (req.nextUrl.searchParams.get('count')) {
    let q = supabase.from('chat_messages').select('id', { count: 'exact', head: true })
      .eq('sender', 'guest').is('read_by_staff_at', null)
    if (scope) q = q.in('property_id', scope)
    // ?booking_id= narrows it to one stay (the booking page's chat button).
    const one = req.nextUrl.searchParams.get('booking_id')
    if (one) q = q.eq('booking_id', one)
    const { count, error } = await q
    if (error) return NextResponse.json({ unread: 0, channel: null, missing: true })
    return NextResponse.json({ unread: count ?? 0, channel: staffChannel() })
  }

  // '*' so a database without migration 083's attachment columns still reads.
  let mq = supabase.from('chat_messages').select('*')
    .gte('created_at', new Date(Date.now() - 30 * 86_400_000).toISOString())
    .order('created_at', { ascending: false }).limit(1500)
  if (scope) mq = mq.in('property_id', scope)
  const { data: msgs, error } = await mq
  if (error) {
    return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูลสำหรับแชท (migration 082)' }, { status: 503 })
  }

  const byBooking = new Map<string, { last: any; unread: number }>()
  for (const m of (msgs ?? []) as any[]) {
    const t = byBooking.get(m.booking_id)
    const unread = m.sender === 'guest' && !m.read_by_staff_at ? 1 : 0
    if (t) t.unread += unread
    else byBooking.set(m.booking_id, { last: m, unread })
  }

  const today = bangkokToday()
  let hq = supabase.from('bookings').select(BOOKING_COLS)
    .in('status', ['confirmed', 'checked_in']).lte('check_in_date', today).gte('check_out_date', today)
  if (scope) hq = hq.in('property_id', scope)
  const [{ data: inHouse }, { data: threaded }, { data: props }] = await Promise.all([
    hq,
    byBooking.size ? supabase.from('bookings').select(BOOKING_COLS).in('id', [...byBooking.keys()]) : Promise.resolve({ data: [] as any[] }),
    supabase.from('properties').select('id, name'),
  ])
  // "SANN Stay Hatyai - 4BR House" → "Hatyai", to tell the two apart on a row.
  const propName = new Map(((props ?? []) as any[]).map(p => [p.id, String(p.name ?? '')
    .split(' - ')[0].replace(BRAND_WORD_RE, '').replace(/\b(Stay|Hostel|Hotel|House)\b/gi, '').replace(/\s+/g, ' ').trim()]))

  const seen = new Set<string>()
  const row = (b: any) => {
    seen.add(b.id)
    const t = byBooking.get(b.id)
    return {
      bookingId: b.id, ref: b.booking_ref, guest: guestNameOf(b), unit: unitOf(b),
      property: propName.get(b.property_id) || null,
      status: b.status, checkIn: b.check_in_date, checkOut: b.check_out_date,
      closed: chatClosedReason(b),
      last: t ? { body: t.last.body || mediaLabel(t.last.attachment_type), sender: t.last.sender, at: t.last.created_at } : null,
      unread: t?.unread ?? 0,
    }
  }
  const threads = ((threaded ?? []) as any[]).map(row)
    .sort((a, b) => (a.last!.at < b.last!.at ? 1 : -1))
  const quiet = ((inHouse ?? []) as any[]).filter(b => !seen.has(b.id)).map(row)
    .sort((a, b) => String(a.unit ?? '').localeCompare(String(b.unit ?? ''), 'th', { numeric: true }))

  return NextResponse.json({
    channel: staffChannel(),
    threads: [...threads, ...quiet],
    unread: threads.reduce((n, t) => n + t.unread, 0),
  })
}
