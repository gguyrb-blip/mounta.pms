// lib/chat-media.ts — photos and videos in the guest chat, server side.
//
// THE FILE NEVER PASSES THROUGH VERCEL
// A phone video is tens of megabytes; Vercel functions take 4.5 MB at most and
// bill CPU for every byte they shovel. So the server only hands out a one-time
// signed upload ticket for a path under this booking's folder, the phone PUTs
// the file straight to Supabase Storage, and the message that follows carries
// the path. The server checks that path belongs to the booking and exists
// before it lets the line through.
//
// PRIVATE
// Bucket "chat-media" is private and made on first use. Both sides see files
// through signed links that last a day; nothing is ever public, because a
// guest's photo of their passport or their room is nobody else's business.
//
// KEPT 30 DAYS
// Storage on this project has filled up before (guest ID photos, 1.5 GB). The
// daily cron removes chat files 30 days after they were sent; the line stays,
// saying the file was removed.
/* eslint-disable @typescript-eslint/no-explicit-any */

export const CHAT_BUCKET = 'chat-media'
/** Photos are shrunk on the phone first; this is the ceiling after that. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
/** Supabase's free plan refuses single files above 50 MB. */
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024
export const MEDIA_DAYS = 30

export interface Attachment { path: string; type: string; size: number }

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic', 'image/heif': 'heif',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/3gpp': '3gp', 'video/x-m4v': 'm4v',
}

export const isAllowedType = (t: string) => t in EXT
export const kindOf = (t: string | null | undefined) => (String(t ?? '').startsWith('video/') ? 'video' : 'image')

let bucketReady = false
async function ensureBucket(supabase: any) {
  if (bucketReady) return
  const { data } = await supabase.storage.getBucket(CHAT_BUCKET)
  if (!data) {
    const { error } = await supabase.storage.createBucket(CHAT_BUCKET, { public: false })
    // Two first uploads racing: the loser's "already exists" is fine.
    if (error && !/exist/i.test(error.message)) throw new Error(error.message)
  }
  bucketReady = true
}

/** Why this file cannot be sent, or null. Messages in Thai and English. */
export function refuseFile(type: string, size: number): { th: string; en: string } | null {
  if (!isAllowedType(type)) return { th: 'ส่งได้เฉพาะรูปภาพและวิดีโอ', en: 'Only photos and videos can be sent' }
  const max = kindOf(type) === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES
  if (!(size > 0) || size > max) {
    const mb = Math.round(max / 1024 / 1024)
    return kindOf(type) === 'video'
      ? { th: `วิดีโอใหญ่เกิน ${mb} MB กรุณาส่งคลิปที่สั้นลง`, en: `Video is over ${mb} MB — please send a shorter clip` }
      : { th: `รูปใหญ่เกิน ${mb} MB`, en: `Photo is over ${mb} MB` }
  }
  return null
}

/** A one-time ticket to PUT one file under this booking's folder. */
export async function uploadTicket(supabase: any, bookingId: string, type: string) {
  await ensureBucket(supabase)
  const rand = Math.random().toString(36).slice(2, 10)
  const path = `${bookingId}/${Date.now()}-${rand}.${EXT[type]}`
  const { data, error } = await supabase.storage.from(CHAT_BUCKET).createSignedUploadUrl(path)
  if (error || !data) throw new Error(error?.message ?? 'upload ticket failed')
  return { path, signedUrl: data.signedUrl as string, token: data.token as string }
}

/**
 * The attachment a message claims, if it really is a file this booking just
 * uploaded. Null when absent; throws when it is wrong.
 */
export async function checkAttachment(supabase: any, bookingId: string, raw: any): Promise<Attachment | null> {
  if (!raw) return null
  const path = String(raw.path ?? '')
  const type = String(raw.type ?? '')
  const size = Number(raw.size ?? 0)
  if (!path.startsWith(`${bookingId}/`) || path.includes('..') || !isAllowedType(type)) throw new Error('bad attachment')
  const name = path.slice(bookingId.length + 1)
  const { data } = await supabase.storage.from(CHAT_BUCKET).list(bookingId, { search: name, limit: 1 })
  if (!data?.some((f: any) => f.name === name)) throw new Error('file not uploaded')
  return { path, type, size: Number.isFinite(size) ? Math.round(size) : 0 }
}

/** Signed links (one day) for the attachments in these rows, keyed by path. */
export async function signedLinks(supabase: any, rows: any[]): Promise<Map<string, string>> {
  const paths = [...new Set(rows.map(r => r.attachment_path).filter(Boolean))] as string[]
  const out = new Map<string, string>()
  if (!paths.length) return out
  const { data } = await supabase.storage.from(CHAT_BUCKET).createSignedUrls(paths, 86_400)
  for (const d of (data ?? []) as any[]) if (d?.signedUrl && d.path) out.set(d.path, d.signedUrl)
  return out
}

/** The media part of a message as both sides receive it. */
export function mediaOf(row: any, links: Map<string, string>) {
  if (row.attachment_path) {
    const url = links.get(row.attachment_path)
    return url ? { kind: kindOf(row.attachment_type), url, type: row.attachment_type as string } : null
  }
  return null
}

/** What a lock screen or the inbox shows for a line that is only a file. */
export const mediaLabel = (type: string | null | undefined, lang: 'th' | 'en' = 'th') =>
  kindOf(type) === 'video' ? (lang === 'th' ? '🎬 วิดีโอ' : '🎬 Video') : (lang === 'th' ? '📷 รูปภาพ' : '📷 Photo')

/** Daily: remove chat files older than MEDIA_DAYS. The lines stay. */
export async function purgeChatMedia(supabase: any, limit = 300) {
  const cutoff = new Date(Date.now() - MEDIA_DAYS * 86_400_000).toISOString()
  const { data: rows, error } = await supabase.from('chat_messages').select('id, body, attachment_path')
    .not('attachment_path', 'is', null).lt('created_at', cutoff).limit(limit)
  if (error || !rows?.length) return 0
  const { error: rmErr } = await supabase.storage.from(CHAT_BUCKET).remove(rows.map((r: any) => r.attachment_path))
  if (rmErr) return 0
  const empty = rows.filter((r: any) => !r.body).map((r: any) => r.id)
  // A line that was only a file still needs some text once the file is gone.
  if (empty.length) await supabase.from('chat_messages').update({ body: '(ไฟล์ถูกลบอัตโนมัติหลัง 30 วัน · file removed after 30 days)' }).in('id', empty)
  await supabase.from('chat_messages').update({ attachment_path: null }).in('id', rows.map((r: any) => r.id))
  return rows.length
}
