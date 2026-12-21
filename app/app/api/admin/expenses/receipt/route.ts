// /api/admin/expenses/receipt — expense receipt (bill) attachment (staff-auth)
// POST   multipart { file }       → upload to private 'receipts' bucket → { path }
// DELETE ?path=...                → remove an upload whose expense never saved
// GET   ?path=...                 → short-lived signed URL to view the bill
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { shrinkImage, extFor, DOCUMENT } from '@/lib/image-shrink'

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic', 'image/webp': 'webp', 'application/pdf': 'pdf' }

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const form = await req.formData()
  const file = form.get('file')
  if (!file || !(file instanceof File)) return NextResponse.json({ error: 'No file provided' }, { status: 400 })
  if (file.size > 10 * 1024 * 1024) return NextResponse.json({ error: 'ไฟล์ใหญ่เกิน 10 MB' }, { status: 400 })

  const ext = EXT[file.type] ?? (file.name.split('.').pop()?.toLowerCase() ?? 'jpg')
  const shrunk = await shrinkImage(await file.arrayBuffer(), file.type, DOCUMENT)
  const path = `${new Date().toISOString().slice(0, 7)}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extFor(shrunk, ext)}`

  const supabase = await createClient()
  const { error } = await supabase.storage.from('receipts').upload(path, shrunk.bytes, {
    contentType: shrunk.contentType, upsert: false,
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ path })
}

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const path = req.nextUrl.searchParams.get('path')
  if (!path) return NextResponse.json({ error: 'path required' }, { status: 400 })
  const supabase = await createClient()
  const { data, error } = await supabase.storage.from('receipts').createSignedUrl(path, 3600)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ url: data?.signedUrl ?? null })
}

/**
 * Throw away a bill that was uploaded for an expense which then failed to save.
 *
 * The page uploads the file first so the slow, failure-prone part happens
 * before anything is written — but when the expense insert is rejected (a
 * category that cannot be linked to a booking, an amount typed wrong) the file
 * has already landed, and nothing ever came back for it. Three such files were
 * sitting in the bucket on the day this was found, one of them from a save the
 * user believed had worked.
 *
 * Scoped to the receipts bucket and to a path shape this route mints, so an
 * arbitrary storage key cannot be deleted through it. Never removes a path any
 * expense still points at — belt and braces, since the caller only sends paths
 * whose insert failed.
 */
export async function DELETE(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const path = req.nextUrl.searchParams.get('path') ?? ''
  if (!/^\d{4}-\d{2}\/\d+-[a-z0-9]+\.[a-z0-9]+$/i.test(path)) {
    return NextResponse.json({ error: 'path ไม่ถูกต้อง' }, { status: 400 })
  }
  const supabase = await createClient()
  const { data: used } = await supabase.from('expenses')
    .select('id').eq('receipt_url', path).limit(1)
  if (used?.length) return NextResponse.json({ error: 'ไฟล์นี้ถูกใช้อยู่' }, { status: 409 })

  const { error } = await supabase.storage.from('receipts').remove([path])
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
