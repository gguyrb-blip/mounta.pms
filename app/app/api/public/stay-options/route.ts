// PUBLIC stay options — the website booking engine calls this to show what's
// bookable for a date range, for EITHER property type in one normalised shape:
//   house  (Hatyai)   → a single "whole property" option priced by computeQuote
//   hostel (Thungsao) → one option per unit (dorm sold per bed, private rooms whole)
// GET /api/public/stay-options?property_slug=thungsao&from=YYYY-MM-DD&to=YYYY-MM-DD
//
// SECURITY: never exposes bed ids or key-box combos — those only appear after a
// booking is paid (see lib/stay-info). The guest picks a QUANTITY; the server
// assigns the actual beds at booking time.
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { computeQuote } from '@/lib/pricing'
import { getHostelAvailability } from '@/lib/hostel-availability'
import { corsJson, preflight } from '@/lib/cors'
import { resolveAmenities, type Amenity } from '@/lib/room-amenities'

export const dynamic = 'force-dynamic'

export function OPTIONS(req: NextRequest) { return preflight(req) }

export interface PublicUnit {
  key: string                 // pass back to /api/public/booking
  kind: 'whole' | 'dorm' | 'room'
  label: string               // the room's name/number exactly as staff typed it
  bedInfo: string | null      // sleeping arrangement, staff-authored (rooms.bed_info)
  description: string | null  // blurb, staff-authored (rooms.description)
  photos: string[]            // public image URLs, first one is the cover
  amenities: Amenity[]        // resolved here so the website needs no catalogue
  roomNumber: string | null
  capacity: number            // guests per unit (dorm = 1 per bed)
  pricePerNight: number
  total: number               // for the whole stay, one unit
  availableCount: number      // how many can still be booked
  maxQty: number              // cap for the quantity picker
}

const isDate = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s)

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams
  const from = sp.get('from')
  const to = sp.get('to')
  if (!isDate(from) || !isDate(to) || to <= from) {
    return corsJson(req, { error: 'from/to ต้องเป็น YYYY-MM-DD และ to ต้องหลัง from' }, 400)
  }
  const lang = sp.get('lang') === 'en' ? 'en' : 'th'

  const supabase = await createClient()
  // Stored as bucket paths; the booking page needs absolute URLs.
  const photoUrl = (path: string) =>
    supabase.storage.from('room-photos').getPublicUrl(path).data.publicUrl

  // Resolve the property by slug — no silent default, the engine always names one.
  const slug = sp.get('property_slug')
  if (!slug) return corsJson(req, { error: 'ต้องระบุ property_slug' }, 400)
  const { data: prop } = await supabase.from('properties')
    .select('id, name, slug, property_type, check_in_time, check_out_time')
    .eq('slug', slug).eq('active', true).maybeSingle()
  if (!prop) return corsJson(req, { error: 'ไม่พบที่พัก' }, 404)

  const nights = Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

  const property = {
    slug: prop.slug, name: prop.name, type: prop.property_type,
    check_in_time: prop.check_in_time, check_out_time: prop.check_out_time,
  }

  // ── Hostel: per-unit availability (dorm per bed, private rooms whole) ──
  if (prop.property_type === 'hostel') {
    let avail
    try {
      avail = await getHostelAvailability(supabase, prop.id, from, to, lang)
    } catch (e) {
      // A real error must not look like "no rooms available" to the guest.
      console.error('[stay-options]', e)
      return corsJson(req, { error: 'ระบบห้องพักขัดข้องชั่วคราว กรุณาลองใหม่' }, 500)
    }
    const units: PublicUnit[] = avail.units.map(u => ({
      key: u.key,
      kind: u.kind,
      label: u.label,
      bedInfo: u.bedInfo,
      description: u.description,
      photos: u.photos.map(photoUrl),
      amenities: resolveAmenities(u.amenityKeys),
      roomNumber: u.roomNumber ?? null,
      capacity: u.capacity,
      pricePerNight: u.pricePerNight,
      total: u.total,
      availableCount: u.availableCount,
      maxQty: u.kind === 'dorm' ? u.availableCount : Math.min(1, u.availableCount),
    }))
    return corsJson(req, {
      property, from, to, nights,
      closed: avail.closed,
      cleaning_fee: 0,
      units,
    })
  }

  // ── House: the whole place is the single bookable unit ──
  const q = await computeQuote(supabase, prop.id, from, to)
  const { data: room } = await supabase.from('rooms')
    .select('room_number, capacity, bed_info, description, photos, amenities').eq('property_id', prop.id).eq('active', true)
    .order('created_at').limit(1).maybeSingle()

  const units: PublicUnit[] = [{
    key: 'whole',
    kind: 'whole',
    // The house's single room row is called "WHOLE" internally, so the property
    // name is the guest-facing label here — bed_info/description still come
    // from that row so staff can edit the copy in Admin → Rooms.
    label: prop.name,
    bedInfo: room?.bed_info ?? null,
    description: room?.description ?? null,
    photos: (Array.isArray(room?.photos) ? room!.photos as string[] : []).map(photoUrl),
    amenities: resolveAmenities(room?.amenities),
    roomNumber: room?.room_number ?? null,
    capacity: Number(room?.capacity) || 8,
    pricePerNight: nights > 0 ? Math.round(q.rooms_total / nights) : 0,
    // ROOMS ONLY — the cleaning fee is returned separately below so the booking
    // engine can show it as its own line instead of an unexplained gap between
    // "฿3,200 / night × 1 night" and the total.
    total: q.rooms_total,
    availableCount: q.available ? 1 : 0,
    maxQty: q.available ? 1 : 0,
  }]

  return corsJson(req, {
    property, from, to, nights,
    closed: !q.available,
    reason: q.reason ?? null,
    min_nights: q.min_nights,
    cleaning_fee: q.cleaning_fee,
    units,
  })
}
