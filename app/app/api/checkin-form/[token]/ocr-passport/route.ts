import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { ocrPassportImage, ocrEnabled } from '@/lib/passport-ocr'

// POST — read an already-uploaded passport/ID photo with AI and return the
// fields to auto-fill the form. Body: { path } (storage path from upload-passport).
// This is best-effort: it NEVER blocks check-in. On any problem the client just
// keeps the manually-typed values.
export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params

  // Feature off (no ANTHROPIC_API_KEY) → tell the client so it hides the AI UI.
  if (!ocrEnabled()) return NextResponse.json({ ok: false, disabled: true })

  const supabase = await createClient()

  // Verify token → booking (same guard as upload-passport)
  const { data: booking, error: bErr } = await supabase
    .from('bookings').select('id').eq('checkin_form_token', token).maybeSingle()
  if (bErr || !booking) return NextResponse.json({ error: 'Invalid token' }, { status: 404 })

  const body = await req.json().catch(() => ({}))
  const path = typeof body.path === 'string' ? body.path : ''
  // Path must belong to this booking's folder — never let a token read another's file.
  if (!path || !path.startsWith(`${booking.id}/`)) {
    return NextResponse.json({ error: 'Invalid path' }, { status: 400 })
  }

  // Pull the image bytes back from storage (service-role) and read them.
  const { data: file, error: dErr } = await supabase.storage.from('passports').download(path)
  if (dErr || !file) return NextResponse.json({ error: 'File not found' }, { status: 404 })

  const bytes = await file.arrayBuffer()
  const mime = file.type || 'image/jpeg'
  const result = await ocrPassportImage(bytes, mime)

  if (!result.ok) {
    // Soft-fail: 200 with ok:false so the client silently ignores it.
    return NextResponse.json({ ok: false, disabled: result.disabled ?? false })
  }
  return NextResponse.json({ ok: true, fields: result.fields })
}
