// Public iCal EXPORT feed for ONE ROOM TYPE — give this URL to the matching
// room type on Booking.com / Airbnb / Agoda:
//   https://app.sannstay.com/api/ical/room/<roomId>.ics
// The room UUID acts as the secret token. No guest names are exposed.
//
// Why per room type: Booking.com lists Thungsao's dorm, Family Room and Double
// Room as three separate room types, each with its own calendar connection. The
// property-level feed (/api/ical/<propertyId>.ics) blocks EVERYTHING, so giving
// it to all three would close the Family Room whenever the dorm sold out.
//
// Dorm rooms are sold per bed but Booking.com's room-type calendar is
// all-or-nothing — it cannot express "3 of 10 beds left". So a dorm exports a
// block ONLY on nights where every bed is taken or closed. Partial availability
// stays open on the OTA, which is the best iCal can do; keeping the OTA's own
// allotment at or below the bed count is still a manual job.
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { ADMIN_HOST, BRAND_NAME } from '@/lib/brand'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ymd = (d: string) => d.replace(/-/g, '')
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')
const nextDay = (d: string) => new Date(Date.parse(d + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10)

function escapeText(s: string) {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')
}

/** Every night in [start, end) — iCal DTEND is exclusive, same as a check-out date. */
function nightsIn(start: string, end: string): string[] {
  const out: string[] = []
  let t = Date.parse(start + 'T00:00:00Z')
  const stop = Date.parse(end + 'T00:00:00Z')
  if (Number.isNaN(t) || Number.isNaN(stop)) return out
  while (t < stop) { out.push(new Date(t).toISOString().slice(0, 10)); t += 86_400_000 }
  return out
}

/** Collapse sorted single dates into [start, endExclusive) runs — one VEVENT per run. */
function toRanges(dates: string[]): { start: string; end: string }[] {
  const sorted = [...new Set(dates)].sort()
  const ranges: { start: string; end: string }[] = []
  for (const d of sorted) {
    const last = ranges[ranges.length - 1]
    if (last && last.end === d) last.end = nextDay(d)
    else ranges.push({ start: d, end: nextDay(d) })
  }
  return ranges
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ room: string }> }) {
  const { room } = await params
  const roomId = room.replace(/\.ics$/i, '')
  if (!/^[0-9a-f-]{8,}$/i.test(roomId)) return new Response('Not found', { status: 404 })

  const supabase = await createClient()
  const { data: roomRow } = await supabase
    .from('rooms').select('id, room_number, property_id').eq('id', roomId).maybeSingle()
  if (!roomRow) return new Response('Not found', { status: 404 })

  // Read in a separate, failure-tolerant query: this feed is consumed by the
  // OTAs, and serving a 404 because migration 048 hasn't run yet could make
  // them drop the calendar entirely. Missing column → no reserve, old behaviour.
  const { data: allotRow } = await supabase
    .from('rooms').select('ota_allotment').eq('id', roomId).maybeSingle()

  const today = new Date().toISOString().slice(0, 10)
  const horizon = new Date(Date.now() + 540 * 86_400_000).toISOString().slice(0, 10) // ~18 months

  const [{ data: beds }, { data: bookings }, { data: propClosed }] = await Promise.all([
    supabase.from('beds').select('id').eq('room_id', roomId),
    supabase.from('bookings')
      .select('id, bed_id, check_in_date, check_out_date')
      .eq('room_id', roomId)
      .gte('check_out_date', today)
      .not('status', 'in', '(cancelled,no_show)')
      .order('check_in_date'),
    // Both close kinds block this feed: `closed` (everywhere) and `closed_ota`
    // (channels only) — an OTA reading this calendar is exactly who closed_ota
    // is aimed at. select('*') keeps the feed alive before migration 057.
    supabase.from('daily_rates')
      .select('*').eq('property_id', roomRow.property_id).gte('date', today),
  ])

  const bedIds = (beds ?? []).map(b => b.id)
  const unitIds = bedIds.length ? bedIds : [roomId]
  const { data: closures } = await supabase
    .from('unit_closures').select('unit_id, date').in('unit_id', unitIds).gte('date', today).lte('date', horizon)

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Mounta PMS//Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(roomRow.room_number ?? `${BRAND_NAME} room`)}`,
  ]
  const dtstamp = stamp()
  const blocked: string[] = []

  if (bedIds.length > 0) {
    // Dorm — a night is only unavailable once EVERY bed is taken or closed.
    const takenByNight = new Map<string, Set<string>>()
    const mark = (night: string, unit: string) => {
      if (!takenByNight.has(night)) takenByNight.set(night, new Set())
      takenByNight.get(night)!.add(unit)
    }
    for (const b of bookings ?? []) {
      // A dorm booking always names a bed; a bed-less one would be a whole-room
      // hold, so treat it as taking every bed.
      const units = b.bed_id ? [b.bed_id] : bedIds
      for (const night of nightsIn(b.check_in_date, b.check_out_date)) {
        for (const u of units) mark(night, u)
      }
    }
    for (const c of closures ?? []) mark(c.date, c.unit_id)
    // Close once free beds drop to the OTA's allotment, not at zero. While the
    // feed is open there are then strictly more beds free than the OTAs can
    // sell, so their un-imported reservations always have somewhere to go —
    // that gap is what iCal cannot express. 0/NULL keeps the old behaviour.
    // Capped below the bed count: an allotment equal to it would close every
    // night including empty ones, i.e. hand the OTAs a permanently dead listing.
    const allotment = Math.min(
      Math.max(0, Number(allotRow?.ota_allotment) || 0),
      Math.max(0, bedIds.length - 1),
    )
    for (const [night, units] of takenByNight) {
      if (bedIds.length - units.size <= allotment) blocked.push(night)
    }
  } else {
    // Private room — sold whole, so any booking or closure blocks the night.
    for (const b of bookings ?? []) blocked.push(...nightsIn(b.check_in_date, b.check_out_date))
    for (const c of closures ?? []) blocked.push(c.date)
  }

  // A property-wide close-out (holiday, deep clean, or OTA-only) shuts every
  // room type on the channels.
  for (const c of (propClosed ?? []) as { date: string; closed?: boolean; closed_ota?: boolean }[]) {
    if (c.closed || c.closed_ota) blocked.push(c.date)
  }

  for (const r of toRanges(blocked.filter(d => d >= today))) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:room-${roomId}-${ymd(r.start)}@${ADMIN_HOST}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${ymd(r.start)}`,
      `DTEND;VALUE=DATE:${ymd(r.end)}`,
      'SUMMARY:Not available',
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')

  return new Response(lines.join('\r\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="mt-room-${roomId}.ics"`,
      'Cache-Control': 'public, max-age=300',
    },
  })
}
