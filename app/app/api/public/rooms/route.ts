// PUBLIC room catalogue — what a property HAS, with no date range attached.
// GET /api/public/rooms?property_slug=thungsao
//
// The website's property pages (sannstay.com/sann-thungsao-hostel) show rooms,
// photos and facilities as marketing content; availability is a separate
// question answered by /api/public/stay-options once the guest picks dates.
// Keeping them apart means a property page never implies a room is free.
//
// SECURITY: same rule as stay-options — no bed ids, no key-box combos.
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { corsJson, preflight } from '@/lib/cors'
import { resolveAmenities, type Amenity } from '@/lib/room-amenities'

export const dynamic = 'force-dynamic'

export function OPTIONS(req: NextRequest) { return preflight(req) }

export interface PublicRoom {
  key: string
  kind: 'whole' | 'dorm' | 'room'
  label: string
  bedInfo: string | null
  description: string | null
  photos: string[]
  amenities: Amenity[]
  capacity: number          // guests per unit (dorm = 1, it is sold per bed)
  bedCount: number | null   // dorm: how many beds the room holds
  priceFrom: number         // base nightly rate; real quote comes from stay-options
}

export async function GET(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get('property_slug')
  if (!slug) return corsJson(req, { error: 'ต้องระบุ property_slug' }, 400)

  const supabase = await createClient()
  const { data: prop } = await supabase.from('properties')
    .select('id, name, slug, property_type, check_in_time, check_out_time, base_price_per_night, channel_prices')
    .eq('slug', slug).eq('active', true).maybeSingle()
  if (!prop) return corsJson(req, { error: 'ไม่พบที่พัก' }, 404)

  const { data: rooms, error } = await supabase.from('rooms')
    .select('id, room_number, type, capacity, price_per_night, bed_info, description, photos, amenities')
    .eq('property_id', prop.id).eq('active', true)
    .order('floor').order('room_number')
  if (error) return corsJson(req, { error: error.message }, 500)

  const roomIds = (rooms ?? []).map(r => r.id)
  const { data: beds } = roomIds.length
    ? await supabase.from('beds').select('id, room_id').in('room_id', roomIds)
    : { data: [] as { id: string; room_id: string }[] }
  const bedCounts = new Map<string, number>()
  for (const b of beds ?? []) bedCounts.set(b.room_id, (bedCounts.get(b.room_id) ?? 0) + 1)

  const photoUrl = (path: string) =>
    supabase.storage.from('room-photos').getPublicUrl(path).data.publicUrl

  const isHouse = prop.property_type !== 'hostel'
  // A whole-house stay is priced on the PROPERTY (direct channel rate, the same
  // number computeQuote starts from) — rooms.price_per_night is not what a guest
  // pays, so showing it here would quote a price the booking engine contradicts.
  const channel = (prop.channel_prices ?? {}) as Record<string, number>
  const housePrice = channel.direct != null
    ? Number(channel.direct)
    : Number(prop.base_price_per_night) || 0
  const units: PublicRoom[] = (rooms ?? []).map(r => {
    const bedCount = bedCounts.get(r.id) ?? 0
    const kind: PublicRoom['kind'] = isHouse ? 'whole' : bedCount > 0 ? 'dorm' : 'room'
    return {
      key: r.id,
      kind,
      // The house's single row is named "WHOLE" internally — guests see the property name.
      label: isHouse ? prop.name : r.room_number,
      bedInfo: r.bed_info ?? null,
      description: r.description ?? null,
      photos: (Array.isArray(r.photos) ? r.photos as string[] : []).map(photoUrl),
      amenities: resolveAmenities(r.amenities),
      capacity: kind === 'dorm' ? 1 : Number(r.capacity) || 2,
      bedCount: bedCount || null,
      priceFrom: isHouse ? housePrice : Number(r.price_per_night) || 0,
    }
  })

  return corsJson(req, {
    property: {
      slug: prop.slug, name: prop.name, type: prop.property_type,
      check_in_time: prop.check_in_time, check_out_time: prop.check_out_time,
    },
    units,
  })
}
