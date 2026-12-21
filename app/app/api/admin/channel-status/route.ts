// /api/admin/channel-status?property_id= — what the Channels page shows.
//
// Connection state has to come from BOTH places: the property-level iCal columns
// (a whole-house rental is one unit) and room_ical_feeds (a hostel's OTA
// calendars hang off each room type). Reading only the former made Thungsao
// report "Not connected" on every channel while four room feeds were syncing.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { NOT_A_STAY } from '@/lib/booking-status'

export const dynamic = 'force-dynamic'

const SOURCES = ['airbnb', 'booking_com', 'agoda', 'trip_com'] as const
type Source = typeof SOURCES[number]
const PROP_COL: Record<Source, string> = {
  airbnb: 'airbnb_ical_url', booking_com: 'booking_com_ical_url',
  agoda: 'agoda_ical_url', trip_com: 'trip_com_ical_url',
}

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const propertyId = req.nextUrl.searchParams.get('property_id')
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })

  const supabase = await createClient()
  const { data: prop } = await supabase.from('properties')
    .select('id, name, property_type, ical_last_sync_at, airbnb_ical_url, booking_com_ical_url, agoda_ical_url, trip_com_ical_url')
    .eq('id', propertyId).maybeSingle()
  if (!prop) return NextResponse.json({ error: 'property not found' }, { status: 404 })

  const { data: rooms } = await supabase.from('rooms')
    .select('id, room_number, type, ota_allotment').eq('property_id', propertyId).eq('active', true)
  const roomIds = (rooms ?? []).map(r => r.id)
  const roomById = new Map((rooms ?? []).map(r => [r.id, r]))

  const { data: feeds } = roomIds.length
    ? await supabase.from('room_ical_feeds').select('room_id, source, url, last_sync_at').in('room_id', roomIds)
    : { data: [] as { room_id: string; source: string; url: string; last_sync_at: string | null }[] }

  // Real booking counts per channel — the page used to hardcode 0, so the
  // numbers said nothing no matter how many reservations came through.
  const today = new Date().toISOString().slice(0, 10)
  const { data: allBookings } = await supabase.from('bookings')
    .select('booking_source, created_at, status')
    .eq('property_id', propertyId).not('status', 'in', NOT_A_STAY)
  const totalBy = new Map<string, number>()
  const todayBy = new Map<string, number>()
  for (const b of allBookings ?? []) {
    const s = b.booking_source ?? 'direct'
    totalBy.set(s, (totalBy.get(s) ?? 0) + 1)
    if ((b.created_at ?? '').slice(0, 10) === today) todayBy.set(s, (todayBy.get(s) ?? 0) + 1)
  }

  const isDorm = (t: string) => /dorm/.test(t)

  const channels = SOURCES.map(source => {
    const propUrl = (prop as unknown as Record<string, string | null>)[PROP_COL[source]] ?? null
    const roomFeeds = (feeds ?? []).filter(f => f.source === source)
    const lastSyncs = [
      ...(propUrl ? [prop.ical_last_sync_at] : []),
      ...roomFeeds.map(f => f.last_sync_at),
    ].filter(Boolean) as string[]

    const units = roomFeeds.map(f => {
      const r = roomById.get(f.room_id)
      return {
        room_id: f.room_id,
        room_number: r?.room_number ?? '—',
        // A dorm feed is never imported (a room-type calendar cannot say which
        // bed sold) — the allotment reserve is what protects it.
        dorm: r ? isDorm(r.type) : false,
        allotment: r?.ota_allotment ?? null,
      }
    })

    return {
      source,
      connected: !!propUrl || roomFeeds.length > 0,
      scope: propUrl ? 'property' : roomFeeds.length ? 'rooms' : null,
      units,
      last_sync_at: lastSyncs.sort().slice(-1)[0] ?? null,
      bookings_total: totalBy.get(source) ?? 0,
      bookings_today: todayBy.get(source) ?? 0,
    }
  })

  return NextResponse.json({
    property: { id: prop.id, name: prop.name, type: prop.property_type },
    channels,
    direct: {
      bookings_total: (totalBy.get('direct') ?? 0) + (totalBy.get('walk_in') ?? 0),
      bookings_today: (todayBy.get('direct') ?? 0) + (todayBy.get('walk_in') ?? 0),
    },
    line_oa: { bookings_total: totalBy.get('line_oa') ?? 0, bookings_today: todayBy.get('line_oa') ?? 0 },
  })
}
