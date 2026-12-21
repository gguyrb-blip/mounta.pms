// Public iCal EXPORT feed — give this URL to OTAs (Booking.com / Airbnb /
// Agoda / Trip.com) so they block dates when a booking comes from anywhere.
//   https://app.sannstay.com/api/ical/<propertyId>.ics
// The property UUID acts as the secret token. No guest names are exposed.
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { ADMIN_HOST, BRAND_NAME } from '@/lib/brand'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ymd = (d: string) => d.replace(/-/g, '')           // 2026-06-18 -> 20260618
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')

function escapeText(s: string) {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ property: string }> }) {
  const { property } = await params
  const propertyId = property.replace(/\.ics$/i, '')
  if (!/^[0-9a-f-]{8,}$/i.test(propertyId)) {
    return new Response('Not found', { status: 404 })
  }

  const supabase = await createClient()
  const { data: prop } = await supabase
    .from('properties').select('id, name').eq('id', propertyId).maybeSingle()
  if (!prop) return new Response('Not found', { status: 404 })

  const today = new Date().toISOString().slice(0, 10)
  const { data: bookings } = await supabase
    .from('bookings')
    .select('id, check_in_date, check_out_date, booking_source')
    .eq('property_id', propertyId)
    .gte('check_out_date', today)
    .not('status', 'in', '(cancelled,no_show)')
    .order('check_in_date')

  // Close-outs from the rate calendar (one all-day block each). Two kinds land
  // here: `closed` shuts the date everywhere, `closed_ota` shuts it on the
  // channels only — this feed IS the channels, so both block.
  // select('*') so a database without migration 057 still serves the feed
  // rather than 500-ing at the OTAs.
  const { data: rateRows } = await supabase
    .from('daily_rates')
    .select('*')
    .eq('property_id', propertyId)
    .gte('date', today)
  const closed = (rateRows ?? []).filter((r: { closed?: boolean; closed_ota?: boolean }) => r.closed || r.closed_ota)

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Mounta PMS//Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(prop.name ?? `${BRAND_NAME}`)}`,
  ]
  const dtstamp = stamp()

  for (const b of bookings ?? []) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:booking-${b.id}@${ADMIN_HOST}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${ymd(b.check_in_date)}`,
      `DTEND;VALUE=DATE:${ymd(b.check_out_date)}`,
      'SUMMARY:Reserved',
      'END:VEVENT',
    )
  }
  for (const c of closed ?? []) {
    const end = new Date(Date.parse(c.date + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10)
    lines.push(
      'BEGIN:VEVENT',
      `UID:closed-${c.date}@${ADMIN_HOST}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${ymd(c.date)}`,
      `DTEND;VALUE=DATE:${ymd(end)}`,
      'SUMMARY:Not available',
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')

  return new Response(lines.join('\r\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="sann-${propertyId}.ics"`,
      'Cache-Control': 'public, max-age=300',
    },
  })
}
