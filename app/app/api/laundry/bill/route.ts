// POST /api/laundry/bill — attach a photo of the laundry's own bill to a batch.
//
// multipart { id, file } → { path }
//
// Unauthenticated, like the rest of /api/laundry: the person holding the slip
// is a housekeeper with no staff account, standing next to the van. What keeps
// an open upload endpoint from being a file dump is that it will only accept a
// photo against a batch that EXISTS and is still out — a random caller would
// need a live batch UUID, and the window closes the moment the return is
// recorded. Beyond that the file itself is bounded: images and PDFs only, one
// per request, 4.5 MB, into a private bucket nothing serves publicly.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { shrinkImage, extFor, DOCUMENT } from '@/lib/image-shrink'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** What a phone camera or a scan app actually produces. */
const EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png',
  'image/heic': 'heic', 'image/heif': 'heic', 'image/webp': 'webp',
  'application/pdf': 'pdf',
}
const ALLOWED = new Set(Object.values(EXT))

/** Where a batch's bill lives — the same shape /api/laundry checks on the way
 *  in. Not exported: a route module may only export its handlers. */
const billPrefix = (batchId: string) => `laundry/${batchId}/`

export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'ส่งไฟล์ไม่สำเร็จ' }, { status: 400 })

  const id = String(form.get('id') ?? '')
  const file = form.get('file')
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: 'ไม่พบไฟล์' }, { status: 400 })
  }
  // 4.5 MB, not the 10 MB this used to claim. Vercel refuses a function body
  // over 4.5 MB before this handler is entered, with its own plain-text 413 —
  // so the old limit could never be reached and the only thing it did was
  // promise a housekeeper eight megabytes that the platform was never going to
  // carry. The client shrinks to a few hundred KB before sending; this stays as
  // the floor under that, for a caller that is not our page.
  if (file.size > 4.5 * 1024 * 1024) {
    return NextResponse.json({ error: 'ไฟล์ใหญ่เกิน 4.5 MB' }, { status: 400 })
  }

  const supabase = await createClient()
  // Still out, so still being received. A batch already counted back has had
  // its say; letting a bill be swapped onto it afterwards would make the
  // evidence editable by anyone who kept the link.
  const { data: batch } = await supabase.from('laundry_batches')
    .select('id, status').eq('id', id).maybeSingle()
  if (!batch) return NextResponse.json({ error: 'ไม่พบรายการนี้' }, { status: 404 })
  if ((batch as any).status !== 'sent') {
    return NextResponse.json({ error: 'รายการนี้บันทึกรับผ้าไปแล้ว' }, { status: 409 })
  }

  const byName = file.name.split('.').pop()?.toLowerCase() ?? ''
  const ext = EXT[file.type] ?? (ALLOWED.has(byName) ? byName : null)
  if (!ext) return NextResponse.json({ error: 'รองรับเฉพาะรูปภาพ หรือ PDF' }, { status: 400 })

  const shrunk = await shrinkImage(await file.arrayBuffer(), file.type, DOCUMENT)
  const path = `${billPrefix(batch.id)}${Date.now()}.${extFor(shrunk, ext)}`
  const { error } = await supabase.storage.from('receipts')
    .upload(path, shrunk.bytes, {
      // The type of what is being STORED, not of what arrived. shrinkImage
      // re-encodes to JPEG, so a bill photographed on an iPhone was going in
      // labelled image/heic while actually being a JPEG — and everything
      // downstream believes the label. The backup script has a whole fallback
      // path for HEIC that such a file would take for no reason.
      contentType: shrunk.contentType || file.type || 'application/octet-stream',
      upsert: false,
    })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ ok: true, path })
}
