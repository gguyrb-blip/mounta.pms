import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { shrinkImage, extFor, PASSPORT } from '@/lib/image-shrink'
import { removeSupersededPhotos } from '@/lib/passport-photo'

// POST — upload a single passport photo, returns the storage path
// Body: multipart/form-data with field 'file' and 'guest_index'
export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params

  const supabase = await createClient()

  // Verify token → get booking_id
  const { data: booking, error: bErr } = await supabase
    .from('bookings').select('id').eq('checkin_form_token', token).maybeSingle()

  if (bErr || !booking) {
    return NextResponse.json({ error: 'Invalid token' }, { status: 404 })
  }

  const form = await req.formData()
  const file = form.get('file')
  const guestIndex = form.get('guest_index')?.toString() ?? '1'

  if (!file || !(file instanceof File)) {
    return NextResponse.json({ error: 'No file provided' }, { status: 400 })
  }

  if (file.size > 10 * 1024 * 1024) {
    return NextResponse.json({ error: 'File too large (max 10 MB)' }, { status: 400 })
  }

  const ext = file.name.split('.').pop()?.toLowerCase() ?? 'jpg'
  const safeExt = ['jpg', 'jpeg', 'png', 'heic', 'webp'].includes(ext) ? ext : 'jpg'

  // Straight off a phone camera this is 2 MB, and none of that resolution is
  // read by anyone. Shrunk first; an image that cannot be decoded is stored
  // exactly as it arrived rather than costing the guest their check-in.
  const shrunk = await shrinkImage(await file.arrayBuffer(), file.type, PASSPORT)
  const path = `${booking.id}/guest-${guestIndex}-${Date.now()}.${extFor(shrunk, safeExt)}`

  const { error: upErr } = await supabase.storage
    .from('passports')
    .upload(path, shrunk.bytes, {
      contentType: shrunk.contentType,
      upsert: false,
    })

  if (upErr) {
    return NextResponse.json({ error: upErr.message }, { status: 500 })
  }

  // A retake supersedes the attempt before it. See lib/passport-photo.
  await removeSupersededPhotos(supabase, booking.id, Number(guestIndex), path)

  return NextResponse.json({ path, guest_index: Number(guestIndex) })
}
