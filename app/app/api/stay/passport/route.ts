// POST /api/stay/passport — upload the lead guest's passport photo during the
// /stay self check-in / walk-in flow. Same storage + table the admin reads
// (bucket 'passports' + booking_guests.passport_photo_url), so the photo shows
// on the admin booking page immediately.
// multipart form: bookingId, file, full_name?, nationality?, passport_number?,
//                 gender?, date_of_birth?
import { NextRequest, NextResponse } from 'next/server'
import { syncGuestFromIdCard } from '@/lib/guest-identity'
import { createClient } from '@/lib/supabase/server'
import { shrinkImage, extFor, PASSPORT } from '@/lib/image-shrink'
import { removeSupersededPhotos } from '@/lib/passport-photo'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const form = await req.formData()
  const bookingId = form.get('bookingId')?.toString()
  const file = form.get('file')
  if (!bookingId) return NextResponse.json({ error: 'bookingId required' }, { status: 400 })
  // The photo is optional here on purpose. TM-30 wants every overnight guest on
  // the record; refusing the whole registration because one person's photo
  // failed to attach loses the name too, which is worse than a missing image.
  const hasFile = file instanceof File && file.size > 0
  if (hasFile && (file as File).size > 10 * 1024 * 1024) {
    return NextResponse.json({ error: 'File too large (max 10 MB)' }, { status: 400 })
  }

  const supabase = await createClient()
  const { data: booking } = await supabase.from('bookings')
    .select('id, status, guests(full_name)').eq('id', bookingId).maybeSingle()
  if (!booking || booking.status === 'cancelled') {
    return NextResponse.json({ error: 'booking not found' }, { status: 404 })
  }

  const guestIndex = Math.max(1, Number(form.get('guest_index')) || 1)
  let path: string | null = null
  if (hasFile) {
    const f = file as File
    const ext = f.name.split('.').pop()?.toLowerCase() ?? 'jpg'
    const safeExt = ['jpg', 'jpeg', 'png', 'heic', 'webp'].includes(ext) ? ext : 'jpg'
    const shrunk = await shrinkImage(await f.arrayBuffer(), f.type, PASSPORT)
    path = `${booking.id}/guest-${guestIndex}-${Date.now()}.${extFor(shrunk, safeExt)}`
    const { error: upErr } = await supabase.storage.from('passports')
      .upload(path, shrunk.bytes, { contentType: shrunk.contentType, upsert: false })
    if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 })
    // A retake supersedes the attempt before it, and every attempt used to be
    // kept for ever. See lib/passport-photo.
    await removeSupersededPhotos(supabase, booking.id, guestIndex, path)
  }

  // Upsert this guest's booking_guests row so admin sees the photo. If /stay/walkin
  // already created the row (name/nationality), just attach the photo — don't wipe it.
  const g = (booking as { guests?: { full_name?: string } | null }).guests
  const fullName = form.get('full_name')?.toString().trim() || g?.full_name || 'Guest'
  const nationality = form.get('nationality')?.toString().trim() || null
  const passportNumber = form.get('passport_number')?.toString().trim() || null
  // Sex and date of birth: prescribed particulars of a TM.30 notification, and
  // two of the rows on the ร.ร.3 card. Validated here rather than trusted,
  // because a free-typed date reaches a date column as an error otherwise.
  const genderRaw = form.get('gender')?.toString().trim().toUpperCase()
  const gender = genderRaw === 'M' || genderRaw === 'F' ? genderRaw : null
  const dobRaw = form.get('date_of_birth')?.toString().trim() ?? ''
  const dateOfBirth = /^\d{4}-\d{2}-\d{2}$/.test(dobRaw) ? dobRaw : null

  const { data: existing } = await supabase.from('booking_guests')
    .select('id').eq('booking_id', booking.id).eq('guest_index', guestIndex).maybeSingle()
  const bgErr = existing
    ? (await supabase.from('booking_guests').update({
        // Never blank an existing photo just because this call had none.
        ...(path ? { passport_photo_url: path } : {}),
        ...(form.get('full_name') ? { full_name: fullName } : {}),
        ...(nationality ? { nationality } : {}),
        ...(passportNumber ? { passport_number: passportNumber } : {}),
        ...(gender ? { gender } : {}),
        ...(dateOfBirth ? { date_of_birth: dateOfBirth } : {}),
      }).eq('id', existing.id)).error
    : (await supabase.from('booking_guests').insert({
        booking_id: booking.id,
        guest_index: guestIndex,
        is_primary: guestIndex === 1,
        full_name: fullName,
        nationality,
        passport_number: passportNumber,
        gender,
        date_of_birth: dateOfBirth,
        passport_photo_url: path,
      })).error
  if (bgErr) return NextResponse.json({ error: bgErr.message }, { status: 500 })

  // The card is the better record of who this is — see lib/guest-identity for
  // what it refuses to copy. Only the lead guest's card names the booking.
  if (guestIndex === 1) await syncGuestFromIdCard(supabase, booking.id)

  return NextResponse.json({ ok: true, path })
}
