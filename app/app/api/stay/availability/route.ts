// GET /api/stay/availability?from=YYYY-MM-DD&to=YYYY-MM-DD
// Public (guest phone via on-site QR). Per-unit availability + price for Thungsao.
// Bed ids / key-box combos are NOT leaked — the server assigns a bed on booking.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getHostelAvailability } from '@/lib/hostel-availability'
import { resolveAmenities } from '@/lib/room-amenities'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const from = req.nextUrl.searchParams.get('from')
  const to = req.nextUrl.searchParams.get('to')
  if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to <= from) {
    return NextResponse.json({ error: 'from/to invalid' }, { status: 400 })
  }
  const qLang = req.nextUrl.searchParams.get('lang')
  const lang = qLang != null && qLang !== 'th' ? 'en' : 'th'
  const supabase = await createClient()
  const { data: prop } = await supabase.from('properties')
    .select('id, check_in_time, check_out_time').eq('slug', 'thungsao').maybeSingle()
  if (!prop) return NextResponse.json({ error: 'property not found' }, { status: 404 })

  const avail = await getHostelAvailability(supabase, prop.id, from, to, lang)
  // Room photos are public (bucket room-photos); the page needs whole URLs.
  const photoUrl = (path: string) => supabase.storage.from('room-photos').getPublicUrl(path).data.publicUrl
  return NextResponse.json({
    from: avail.from, to: avail.to, nights: avail.nights, closed: avail.closed,
    // The screens used to hardcode "12:00"; the property owns this now.
    checkInTime: (prop.check_in_time ?? '15:00').slice(0, 5),
    checkOutTime: (prop.check_out_time ?? '12:00').slice(0, 5),
    units: avail.units.map(u => ({
      key: u.key, kind: u.kind, roomNumber: u.roomNumber, label: u.label,
      // Room type — the walk-in screen shows identical rooms as one card with
      // a count, and this is what "identical" is decided on.
      type: u.type,
      // Staff-authored copy from Admin → Rooms (migration 046)
      bedInfo: u.bedInfo, description: u.description,
      // For the room cards in Sasani's chat. Shrunk JPEGs (~100 KB); the card
      // loads only the cover, the rest load when the guest opens the photos.
      photos: (u.photos ?? []).slice(0, 10).map(photoUrl),
      amenities: resolveAmenities(u.amenityKeys).map(a => a.key),
      pricePerNight: u.pricePerNight, total: u.total, availableCount: u.availableCount,
      capacity: u.capacity,
      // Dorm: expose free bed ids/codes so the guest can pick a specific bed.
      // (Key-box combos are NOT included — those only appear after payment.)
      freeBeds: (u.freeBeds ?? []).map(b => ({ id: b.id, bedCode: b.bedCode, position: b.position })),
      // ALL beds (real codes 101-110) + free flag → the picker renders these directly.
      beds: (u.beds ?? []).map(b => ({ id: b.id, bedCode: b.bedCode, position: b.position, free: b.free })),
      bedCount: u.bedCount,
    })),
  })
}
