// POST /api/admin/laundry/bill — attach the laundry's own slip to a batch
// after the fact.
//
// multipart { id, file } → { path }
//
// WHY THIS EXISTS BESIDE /api/laundry/bill
//
// The public one is for the housekeeper standing at the van, and it closes the
// moment the return is recorded — deliberately, because an open endpoint that
// let anyone swap the evidence onto a counted batch would be worth nothing as
// evidence. That rule is right for a link with no login behind it.
//
// It is the wrong rule for the manager reviewing the queue. The slip gets
// missed: the phone would not focus, the shop had not written it yet, the
// housekeeper was holding four bags. Sixteen batches are sitting in รอตรวจสอบ
// and the ones marked "ไม่ได้แนบบิลจากโรงซัก" had no way back — the only
// route that accepted a bill had already shut, so the gap was permanent and
// the month's figures were checked against our count alone.
//
// What makes this safe where the open one would not be is the login: staff,
// with the housekeeping permission, and every attach written to the audit log.
// So this accepts any status, verified included.
//
// REPLACING. Allowed, and recorded with the path it replaced. The old file is
// NOT deleted: it is a few hundred kilobytes, and a correction that destroys
// what it corrected is the one thing this table was built to prevent.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { getCurrentStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { shrinkImage, extFor, DOCUMENT } from '@/lib/image-shrink'
import { audit } from '@/lib/audit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** What a phone camera or a scan app actually produces. */
const EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png',
  'image/heic': 'heic', 'image/heif': 'heic', 'image/webp': 'webp',
  'application/pdf': 'pdf',
}
const ALLOWED = new Set(Object.values(EXT))

export async function POST(req: NextRequest) {
  const guard = await requirePermission('housekeeping'); if (guard) return guard
  const staff = await getCurrentStaff()

  const form = await req.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'ส่งไฟล์ไม่สำเร็จ' }, { status: 400 })

  const id = String(form.get('id') ?? '')
  const file = form.get('file')
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: 'ไม่พบไฟล์' }, { status: 400 })
  }
  // 4.5 MB, because Vercel refuses a function body over that before this
  // handler is entered. The admin page shrinks first, so this is the floor
  // under that rather than the limit anyone meets. See lib/photo-shrink.
  if (file.size > 4.5 * 1024 * 1024) {
    return NextResponse.json({ error: 'ไฟล์ใหญ่เกิน 4.5 MB' }, { status: 400 })
  }

  const supabase = await createClient()
  const { data: batch } = await supabase.from('laundry_batches')
    .select('id, status, sent_date, property_id, bill_photo_url').eq('id', id).maybeSingle()
  if (!batch) return NextResponse.json({ error: 'ไม่พบรายการนี้' }, { status: 404 })

  const b = batch as { id: string; status: string; sent_date: string; property_id: string; bill_photo_url: string | null }

  const byName = file.name.split('.').pop()?.toLowerCase() ?? ''
  const ext = EXT[file.type] ?? (ALLOWED.has(byName) ? byName : null)
  if (!ext) return NextResponse.json({ error: 'รองรับเฉพาะรูปภาพ หรือ PDF' }, { status: 400 })

  const shrunk = await shrinkImage(await file.arrayBuffer(), file.type, DOCUMENT)
  const path = `laundry/${b.id}/${Date.now()}.${extFor(shrunk, ext)}`
  const { error: upErr } = await supabase.storage.from('receipts')
    .upload(path, shrunk.bytes, {
      contentType: shrunk.contentType || file.type || 'application/octet-stream',
      upsert: false,
    })
  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 })

  // Written to the row here, unlike the public route — there the path travels
  // back to the phone and is submitted with the count, and there is no count
  // being submitted this time.
  const { error } = await supabase.from('laundry_batches')
    .update({ bill_photo_url: path }).eq('id', b.id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await audit('laundry.bill_attached', { type: 'laundry_batch', id: b.id }, {
    property_id: b.property_id,
    sent_date: b.sent_date,
    status: b.status,
    by: staff?.full_name ?? null,
    path,
    replaced: b.bill_photo_url,
    bytes: shrunk.after,
  }).catch(() => null)

  return NextResponse.json({ ok: true, path, replaced: b.bill_photo_url })
}
