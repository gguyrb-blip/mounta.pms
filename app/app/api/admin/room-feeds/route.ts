// /api/admin/room-feeds — OTA calendar connections for ONE ROOM TYPE (migration 047)
// GET ?room_id=            → { export_url, feeds: { booking_com: url, ... } }
// PUT { room_id, source, url } → save a feed; empty url removes it
//
// Booking.com hands out one calendar connection per room type, so Thungsao's
// dorm, Family Room and Double Room each need their own pair of URLs. The
// property-level columns on `properties` stay as they are — they still drive
// Hatyai, where the whole house is a single unit.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { APP_URL } from '@/lib/app-url'
import { audit } from '@/lib/audit'

const SOURCES = ['booking_com', 'airbnb', 'agoda', 'trip_com']

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const roomId = req.nextUrl.searchParams.get('room_id')
  if (!roomId) return NextResponse.json({ error: 'room_id required' }, { status: 400 })

  const supabase = await createClient()
  const { data, error } = await supabase.from('room_ical_feeds')
    .select('source, url, last_sync_at').eq('room_id', roomId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const feeds: Record<string, { url: string; last_sync_at: string | null }> = {}
  for (const f of data ?? []) feeds[f.source] = { url: f.url, last_sync_at: f.last_sync_at }

  return NextResponse.json({ export_url: `${APP_URL}/api/ical/room/${roomId}.ics`, feeds })
}

export async function PUT(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const { room_id, source, url } = await req.json().catch(() => ({}))
  if (!room_id || !SOURCES.includes(source)) {
    return NextResponse.json({ error: 'room_id + valid source required' }, { status: 400 })
  }
  const supabase = await createClient()
  const clean = typeof url === 'string' ? url.trim() : ''

  if (!clean) {
    // Clearing the field disconnects the channel. Its imported closures go too,
    // otherwise the room type would stay blocked with nothing left to reopen it.
    const { data: room } = await supabase.from('rooms').select('id').eq('id', room_id).maybeSingle()
    if (!room) return NextResponse.json({ error: 'ไม่พบห้อง' }, { status: 404 })
    const { data: beds } = await supabase.from('beds').select('id').eq('room_id', room_id)
    const units = (beds ?? []).length ? (beds ?? []).map(b => b.id) : [room_id]
    await supabase.from('unit_closures').delete().in('unit_id', units).eq('source', `ical:${source}`)
    const { error } = await supabase.from('room_ical_feeds').delete().eq('room_id', room_id).eq('source', source)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await audit('ical.feed.remove', { type: 'room', id: room_id }, { source })
    return NextResponse.json({ ok: true, removed: true })
  }

  if (!/^https?:\/\//i.test(clean)) {
    return NextResponse.json({ error: 'ต้องเป็นลิงก์ http(s)://' }, { status: 400 })
  }

  const { error } = await supabase.from('room_ical_feeds')
    .upsert({ room_id, source, url: clean }, { onConflict: 'room_id,source' })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await audit('ical.feed.set', { type: 'room', id: room_id }, { source, url: clean })
  return NextResponse.json({ ok: true })
}
