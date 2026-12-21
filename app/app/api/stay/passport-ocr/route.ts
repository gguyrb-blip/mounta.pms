// /api/stay/passport-ocr — AI reader for the Thungsao self check-in / walk-in flow.
// GET  → { enabled }                 : whether OCR is configured (drives the UI hint)
// POST multipart { file } → { ok, fields } : reads a passport / Thai-ID photo and
//   returns the fields to auto-fill (full_name, document_number, nationality,
//   gender, date_of_birth, document_type). Best-effort — NEVER blocks check-in.
//
// Unlike the check-in-form OCR this takes the image bytes directly (no booking
// token): during walk-in there's no booking yet when the guest snaps the photo.
// Env-gated on ANTHROPIC_API_KEY; the image is only sent to Claude, not stored here.
import { NextRequest, NextResponse } from 'next/server'
import { ocrPassportImage, ocrEnabled } from '@/lib/passport-ocr'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export function GET() {
  return NextResponse.json({ enabled: ocrEnabled() })
}

export async function POST(req: NextRequest) {
  if (!ocrEnabled()) return NextResponse.json({ ok: false, disabled: true })

  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!file || !(file instanceof File)) return NextResponse.json({ ok: false, error: 'no file' }, { status: 400 })
  if (file.size > 10 * 1024 * 1024) return NextResponse.json({ ok: false, error: 'file too large' }, { status: 400 })

  const bytes = await file.arrayBuffer()
  const result = await ocrPassportImage(bytes, file.type || 'image/jpeg')
  if (!result.ok) return NextResponse.json({ ok: false })
  return NextResponse.json({ ok: true, fields: result.fields })
}
