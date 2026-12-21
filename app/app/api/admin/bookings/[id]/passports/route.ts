import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'
import { findDuplicate, duplicateMessage } from '@/lib/duplicate-registration'
import { shrinkImage, extFor, PASSPORT } from '@/lib/image-shrink'

interface Params { params: Promise<{ id: string }> }

// GET — list booking_guests with signed photo URLs (1 hour expiry)
export async function GET(_req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()

  const { data: guests, error } = await supabase
    .from('booking_guests')
    .select('id, guest_index, full_name, nationality, date_of_birth, passport_number, gender, passport_photo_url, phone, email, is_primary')
    .eq('booking_id', id)
    .order('guest_index')

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Generate signed URLs for each passport photo
  const withSignedUrls = await Promise.all(
    (guests ?? []).map(async g => {
      let signedUrl: string | null = null
      if (g.passport_photo_url) {
        const { data: signed } = await supabase.storage
          .from('passports')
          .createSignedUrl(g.passport_photo_url, 3600)        // 1 hr
        signedUrl = signed?.signedUrl ?? null
      }
      return { ...g, signed_url: signedUrl }
    })
  )

  return NextResponse.json({ guests: withSignedUrls })
}

// POST — staff add a guest to this booking after the fact (e.g. a child who was
// listed on a parent's Border Pass). Accepts multipart form-data so a photo can
// be attached optionally. Fields: full_name (required), gender, nationality,
// date_of_birth, passport_number, plus optional `file` (image of the document).
export async function POST(req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()

  const form = await req.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Invalid form data' }, { status: 400 })

  const full_name = String(form.get('full_name') ?? '').trim()
  if (!full_name) return NextResponse.json({ error: 'Full name is required' }, { status: 400 })

  const genderRaw = String(form.get('gender') ?? '').trim().toUpperCase()
  const gender = genderRaw === 'M' || genderRaw === 'F' ? genderRaw : null
  const nationality = String(form.get('nationality') ?? '').trim() || null
  const dobRaw = String(form.get('date_of_birth') ?? '').trim()
  const date_of_birth = /^\d{4}-\d{2}-\d{2}$/.test(dobRaw) ? dobRaw : null
  const passport_number = String(form.get('passport_number') ?? '').trim() || null

  // Confirm the booking exists (and get num_guests for the counter bump).
  const { data: booking, error: bErr } = await supabase
    .from('bookings').select('id, num_guests, guest_id').eq('id', id).maybeSingle()
  if (bErr || !booking) return NextResponse.json({ error: 'Booking not found' }, { status: 404 })

  // Optional photo upload → private passports bucket, namespaced under the booking id.
  let passport_photo_url: string | null = null
  const file = form.get('file')
  if (file instanceof File && file.size > 0) {
    if (file.size > 10 * 1024 * 1024) return NextResponse.json({ error: 'ไฟล์ใหญ่เกิน 10 MB' }, { status: 400 })
    if (!/^image\//.test(file.type || '')) return NextResponse.json({ error: 'กรุณาแนบไฟล์รูปภาพ' }, { status: 400 })
    const ext = (file.name.split('.').pop()?.toLowerCase() ?? 'jpg')
    const safeExt = ['jpg', 'jpeg', 'png', 'heic', 'webp'].includes(ext) ? ext : 'jpg'
    const shrunk = await shrinkImage(await file.arrayBuffer(), file.type, PASSPORT)
    const path = `${id}/admin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extFor(shrunk, safeExt)}`
    const { error: upErr } = await supabase.storage.from('passports')
      .upload(path, shrunk.bytes, { contentType: shrunk.contentType, upsert: false })
    if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 })
    passport_photo_url = path
  }

  // The same person twice on one booking is a false TM.30 filing, and it has
  // reached production three ways: two photos of one document during self
  // check-in, an import of the same guest's other document, and this form.
  // See lib/duplicate-registration.
  const { data: already } = await supabase.from('booking_guests')
    .select('guest_index, full_name, passport_number').eq('booking_id', id)
  const clash = findDuplicate((already ?? []) as never[], { full_name, passport_number })
  if (clash) return NextResponse.json({ error: duplicateMessage(clash) }, { status: 409 })

  // Next guest_index = current max + 1.
  const { data: existing } = await supabase
    .from('booking_guests').select('guest_index').eq('booking_id', id).order('guest_index', { ascending: false }).limit(1)
  const nextIndex = ((existing?.[0]?.guest_index as number | undefined) ?? 0) + 1

  const { data: inserted, error: insErr } = await supabase
    .from('booking_guests')
    .insert({
      booking_id: id, guest_index: nextIndex, full_name, gender, nationality,
      date_of_birth, passport_number, passport_photo_url,
      // Guest one IS the primary — a booking whose first card was added here
      // by hand used to have none, and everything that looks a card up by
      // is_primary found nothing.
      is_primary: nextIndex === 1,
    })
    .select('id, guest_index, full_name, nationality, date_of_birth, passport_number, passport_photo_url, phone, email, is_primary')
    .single()
  if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500 })

  // Keep the booking's occupancy count in step so the TM.30 "expected" tally is right.
  if (nextIndex > (booking.num_guests ?? 0)) {
    await supabase.from('bookings').update({ num_guests: nextIndex }).eq('id', id)
  }

  // First card on a booking that had none is the customer's own, so the guest
  // record learns the name off the document rather than keeping the channel's
  // transliteration. Same reasoning as the PATCH below.
  if (nextIndex === 1 && full_name && booking.guest_id) {
    const gp: Record<string, unknown> = { full_name }
    if (passport_number) gp.passport_number = passport_number
    if (nationality) gp.nationality = nationality
    if (date_of_birth) gp.date_of_birth = date_of_birth
    if (gender) gp.gender = gender
    await supabase.from('guests').update(gp).eq('id', booking.guest_id).then(() => null, () => null)
  }

  let signed_url: string | null = null
  if (passport_photo_url) {
    const { data: signed } = await supabase.storage.from('passports').createSignedUrl(passport_photo_url, 3600)
    signed_url = signed?.signedUrl ?? null
  }
  return NextResponse.json({ guest: { ...inserted, signed_url } })
}

// DELETE — staff remove a guest row (?guestId=). Also removes its stored photo.
// PATCH ?guestId=… — correct a registration.
// The OCR reads what it sees, and what it sees on a Malaysian passport page is
// often the place of issue rather than the name. TM-30 is filed from these rows,
// so they have to be correctable without deleting and re-uploading the photo.
export async function PATCH(req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const guestId = new URL(req.url).searchParams.get('guestId')
  if (!guestId) return NextResponse.json({ error: 'guestId required' }, { status: 400 })
  const body = await req.json().catch(() => ({}))

  const patch: Record<string, unknown> = {}
  const str = (v: unknown) => String(v ?? '').trim()
  if (body.full_name !== undefined) {
    if (!str(body.full_name)) return NextResponse.json({ error: 'ต้องมีชื่อ-นามสกุล' }, { status: 400 })
    patch.full_name = str(body.full_name)
  }
  if (body.passport_number !== undefined) patch.passport_number = str(body.passport_number) || null
  if (body.nationality !== undefined) patch.nationality = str(body.nationality).toUpperCase() || null
  if (body.date_of_birth !== undefined) patch.date_of_birth = str(body.date_of_birth) || null
  if (body.gender !== undefined) {
    const g = str(body.gender).toUpperCase()
    if (g && g !== 'M' && g !== 'F') return NextResponse.json({ error: 'เพศต้องเป็น M หรือ F' }, { status: 400 })
    patch.gender = g || null
  }
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: 'ไม่มีข้อมูลให้แก้ไข' }, { status: 400 })

  const supabase = await createClient()
  // Scoped to this booking so a guestId from elsewhere cannot be edited through it.
  const { data: before } = await supabase.from('booking_guests')
    .select('id, full_name, is_primary, guest_index').eq('id', guestId).eq('booking_id', id).maybeSingle()
  if (!before) return NextResponse.json({ error: 'ไม่พบผู้เข้าพัก' }, { status: 404 })

  const { error } = await supabase.from('booking_guests')
    .update(patch).eq('id', guestId).eq('booking_id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // ── The ID card wins, and Guest Information has to hear about it ──────
  //
  // These two tables hold the same person twice. booking_guests is who slept
  // here, filed for TM-30; `guests` is the customer record, and it is what the
  // Guest Information panel, the guest list and the repeat-stay history all
  // read. Correcting a name against the card updated the first and left the
  // second saying whatever the channel had transliterated — so a booking whose
  // ID clearly read "Mr. Theerachai Anuwongjaroen" went on being filed under
  // "ANUWONGJAROEN/THEERACHAI" everywhere a human would look for it.
  //
  // Only the primary guest. The others sleep here but are not the customer,
  // and copying the second person's name onto the booking's guest record would
  // rename the booking after whoever happened to be edited last.
  //
  // The channel's own spelling is not lost: bookings.ota_guest_name still
  // holds it, which is what an OTA extranet has to be searched by.
  const isPrimary = (before as any).is_primary || (before as any).guest_index === 1
  if (isPrimary) {
    const { data: bk } = await supabase.from('bookings').select('guest_id').eq('id', id).maybeSingle()
    if (bk?.guest_id) {
      // Only the fields an identity document actually establishes — never the
      // phone or email, which the guest gave us and the card knows nothing about.
      const gp: Record<string, unknown> = {}
      for (const k of ['full_name', 'passport_number', 'nationality', 'date_of_birth', 'gender'] as const) {
        if (patch[k] !== undefined) gp[k] = patch[k]
      }
      if (Object.keys(gp).length) {
        await supabase.from('guests').update(gp).eq('id', bk.guest_id).then(() => null, () => null)
      }
    }
  }

  await audit('booking.guest.update', { type: 'booking', id },
    { guest_id: guestId, was: before.full_name, primary: isPrimary, ...patch })
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const guestId = new URL(req.url).searchParams.get('guestId')
  if (!guestId) return NextResponse.json({ error: 'guestId required' }, { status: 400 })
  const supabase = await createClient()

  // Look up the row (scoped to this booking) so we can also clean up its photo.
  const { data: row } = await supabase
    .from('booking_guests').select('id, passport_photo_url, is_primary')
    .eq('id', guestId).eq('booking_id', id).maybeSingle()
  if (!row) return NextResponse.json({ error: 'Guest not found' }, { status: 404 })
  if (row.is_primary) return NextResponse.json({ error: 'Cannot remove the primary guest' }, { status: 400 })

  const { error: delErr } = await supabase.from('booking_guests').delete().eq('id', guestId).eq('booking_id', id)
  if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 })

  if (row.passport_photo_url) {
    await supabase.storage.from('passports').remove([row.passport_photo_url]).catch(() => null)
  }
  return NextResponse.json({ ok: true })
}
