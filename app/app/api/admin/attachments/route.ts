// /api/admin/attachments — documents attached to an expense or a booking.
// GET    ?entity_type=&entity_id=      → list (newest last)
// POST   multipart { file, entity_type, entity_id, kind?, note? } → upload + attach
// DELETE ?id=                          → detach and remove the stored file
//
// One transaction often needs several documents (transfer slip + vendor receipt
// + tax invoice), which the single expenses.receipt_url could not hold.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { shrinkImage, extFor, DOCUMENT } from '@/lib/image-shrink'

const ENTITIES = ['expense', 'booking']

/** Filesystem-safe, and readable by someone who does not speak our schema. */
const slug = (v: unknown, max = 24) =>
  String(v ?? '').trim().toLowerCase()
    .replace(/[^a-z0-9ก-๙]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, max) || 'x'

/**
 * The words that go into a filename, taken from the thing the document belongs
 * to. Falls back to today and the entity type when the row cannot be read —
 * an opaque name is worse than a good one, but far better than a failed upload.
 */
async function describeEntity(
  supabase: Awaited<ReturnType<typeof createClient>>, type: string, id: string,
): Promise<{ month: string; stem: string }> {
  const today = new Date().toISOString().slice(0, 10)
  try {
    if (type === 'expense') {
      const { data } = await supabase.from('expenses')
        .select('date, category, amount').eq('id', id).maybeSingle()
      if (data) {
        return {
          month: String(data.date).slice(0, 7),
          stem: `${data.date}_${slug(data.category)}_${Math.round(Number(data.amount) || 0)}`,
        }
      }
    } else {
      const { data } = await supabase.from('bookings')
        .select('booking_ref, check_in_date').eq('id', id).maybeSingle()
      if (data) {
        return {
          month: String(data.check_in_date ?? today).slice(0, 7),
          stem: `${data.check_in_date ?? today}_${slug(data.booking_ref, 16)}`,
        }
      }
    }
  } catch { /* fall through */ }
  return { month: today.slice(0, 7), stem: `${today}_${slug(type)}` }
}
const KINDS = ['slip', 'receipt', 'tax_invoice', 'other']
const EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic',
  'image/webp': 'webp', 'application/pdf': 'pdf',
}

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const sp = req.nextUrl.searchParams
  const entityType = sp.get('entity_type')
  const entityId = sp.get('entity_id')
  if (!entityType || !entityId) return NextResponse.json({ error: 'entity_type + entity_id required' }, { status: 400 })

  const supabase = await createClient()
  const { data, error } = await supabase.from('document_attachments')
    .select('id, path, kind, note, created_at')
    .eq('entity_type', entityType).eq('entity_id', entityId)
    .order('created_at')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ attachments: data ?? [] })
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const form = await req.formData()
  const file = form.get('file')
  const entityType = String(form.get('entity_type') ?? '')
  const entityId = String(form.get('entity_id') ?? '')
  const kind = String(form.get('kind') ?? 'other')
  const note = String(form.get('note') ?? '').trim()

  if (!file || !(file instanceof File)) return NextResponse.json({ error: 'ไม่พบไฟล์' }, { status: 400 })
  if (file.size > 10 * 1024 * 1024) return NextResponse.json({ error: 'ไฟล์ใหญ่เกิน 10 MB' }, { status: 400 })
  if (!ENTITIES.includes(entityType) || !entityId) return NextResponse.json({ error: 'entity ไม่ถูกต้อง' }, { status: 400 })
  if (!KINDS.includes(kind)) return NextResponse.json({ error: 'ประเภทเอกสารไม่ถูกต้อง' }, { status: 400 })

  const supabase = await createClient()
  const ext = EXT[file.type] ?? (file.name.split('.').pop()?.toLowerCase() ?? 'jpg')
  // The name has to survive leaving this system. The monthly export is a CSV
  // the accounting firm reads on its own, and "1789292232886-4dybjo.jpg" tells
  // them nothing about which line it belongs to. So the path spells out the
  // date, the category and the amount of the transaction, plus what kind of
  // document it is:
  //
  //   2026-09/2026-09-13_cleaning_400_slip_4dybjo.jpg
  //
  // Sortable, matchable to a CSV row by eye, still unique from the tail.
  const meta = await describeEntity(supabase, entityType, entityId)
  const tail = Math.random().toString(36).slice(2, 8)
  const shrunk = await shrinkImage(await file.arrayBuffer(), file.type, DOCUMENT)
  const path = `${meta.month}/${meta.stem}_${kind}_${tail}.${extFor(shrunk, ext)}`

  const { error: upErr } = await supabase.storage.from('receipts')
    // Anything may be attached here — a PDF invoice, a spreadsheet — so only
    // images are shrunk and everything else is stored exactly as it came.
    .upload(path, shrunk.bytes, { contentType: shrunk.changed ? shrunk.contentType : (file.type || 'application/octet-stream'), upsert: false })
  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 })

  const { data, error } = await supabase.from('document_attachments')
    .insert({ entity_type: entityType, entity_id: entityId, path, kind, note: note || null })
    .select('id, path, kind, note, created_at').single()
  if (error) {
    // Don't leave an orphan object behind if the row fails to insert.
    await supabase.storage.from('receipts').remove([path])
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  // Keep the legacy single-receipt field pointing at the first expense document
  // so the Google Sheet export and the existing 📎 button keep working.
  if (entityType === 'expense') {
    const { data: exp } = await supabase.from('expenses').select('receipt_url').eq('id', entityId).maybeSingle()
    if (exp && !exp.receipt_url) await supabase.from('expenses').update({ receipt_url: path }).eq('id', entityId)
  }

  return NextResponse.json({ ok: true, attachment: data })
}

export async function DELETE(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const id = req.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  const supabase = await createClient()
  const { data: row } = await supabase.from('document_attachments')
    .select('id, path, entity_type, entity_id').eq('id', id).maybeSingle()
  if (!row) return NextResponse.json({ error: 'ไม่พบเอกสาร' }, { status: 404 })

  const { error } = await supabase.from('document_attachments').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await supabase.storage.from('receipts').remove([row.path])

  // If this was the expense's legacy receipt, promote whatever is left so the
  // row doesn't keep pointing at a file that no longer exists.
  if (row.entity_type === 'expense') {
    const { data: exp } = await supabase.from('expenses').select('receipt_url').eq('id', row.entity_id).maybeSingle()
    if (exp?.receipt_url === row.path) {
      const { data: next } = await supabase.from('document_attachments')
        .select('path').eq('entity_type', 'expense').eq('entity_id', row.entity_id)
        .order('created_at').limit(1).maybeSingle()
      await supabase.from('expenses').update({ receipt_url: next?.path ?? null }).eq('id', row.entity_id)
    }
  }

  return NextResponse.json({ ok: true })
}
