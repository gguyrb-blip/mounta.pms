// POST /api/public/upload-slip — website booking: upload the PromptPay transfer
// slip BEFORE the booking is created. Returns a storage path that the booking
// request then carries (slip_path); /api/public/booking attaches the file to the
// hotel notification email. Stored in the private 'passports' bucket under slips/.
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { corsJson, preflight } from '@/lib/cors'
import { shrinkImage, extFor, DOCUMENT } from '@/lib/image-shrink'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export function OPTIONS(req: NextRequest) { return preflight(req) }

export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!file || !(file instanceof File)) return corsJson(req, { error: 'No file provided' }, 400)
  if (file.size > 10 * 1024 * 1024) return corsJson(req, { error: 'ไฟล์ใหญ่เกิน 10 MB' }, 400)
  if (!/^image\//.test(file.type || '')) return corsJson(req, { error: 'กรุณาแนบไฟล์รูปภาพ' }, 400)

  const ext = file.name.split('.').pop()?.toLowerCase() ?? 'jpg'
  const safeExt = ['jpg', 'jpeg', 'png', 'heic', 'webp'].includes(ext) ? ext : 'jpg'
  const shrunk = await shrinkImage(await file.arrayBuffer(), file.type, DOCUMENT)
  const path = `slips/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extFor(shrunk, safeExt)}`

  const supabase = await createClient()
  const { error } = await supabase.storage.from('passports')
    .upload(path, shrunk.bytes, { contentType: shrunk.contentType, upsert: false })
  if (error) return corsJson(req, { error: error.message }, 500)

  return corsJson(req, { path })
}
