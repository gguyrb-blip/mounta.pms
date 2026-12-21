// lib/lost-found-store — the photo half of lost property. SERVER ONLY.
//
// Split from lib/lost-found because this reaches lib/image-shrink, which
// reaches sharp: a native Node module. The admin page and the housekeeper's
// sheet both import the labels and the stale rule from the other half, and
// pulling sharp into a browser bundle through that import breaks the build in
// a way typecheck does not catch.
//
// Photos are private. They are pictures of strangers' belongings, frequently
// with a name, a face or a lock screen in shot, so they are served as
// short-lived signed links and never from a public URL.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { shrinkImage, extFor, DOCUMENT } from '@/lib/image-shrink'

export const BUCKET = 'lost-found'

/** What a phone camera actually produces. PDFs are not lost property. */
const EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png',
  'image/heic': 'heic', 'image/heif': 'heic', 'image/webp': 'webp',
}
const ALLOWED = new Set(Object.values(EXT))

export function extOf(file: File): string | null {
  const byName = file.name.split('.').pop()?.toLowerCase() ?? ''
  return EXT[file.type] ?? (ALLOWED.has(byName) ? byName : null)
}

/**
 * Put the photo in the bucket and hand back its key.
 *
 * Shrunk here as well as in the browser: the browser copy (lib/photo-shrink)
 * exists so the upload fits under Vercel's 4.5 MB body cap, and this one so a
 * client that skipped it — an old phone, a desktop drag-and-drop — does not
 * leave a 12-megapixel original in the bucket forever.
 */
export async function putPhoto(supabase: any, itemId: string, file: File): Promise<string> {
  const ext = extOf(file)
  if (!ext) throw new Error('รองรับเฉพาะรูปภาพ')
  const shrunk = await shrinkImage(await file.arrayBuffer(), file.type, DOCUMENT)
  const path = `${itemId}/${Date.now()}.${extFor(shrunk, ext)}`
  const { error } = await supabase.storage.from(BUCKET)
    .upload(path, shrunk.bytes, {
      contentType: shrunk.contentType || file.type || 'application/octet-stream',
      upsert: false,
    })
  if (error) throw new Error(error.message)
  return path
}

/** Short-lived links for a page of rows, in one call rather than one each. */
export async function signPhotos(supabase: any, rows: any[]): Promise<Map<string, string>> {
  const paths = rows.map(r => r.photo_path).filter(Boolean) as string[]
  const out = new Map<string, string>()
  if (!paths.length) return out
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600)
  for (const d of data ?? []) if (d?.path && d.signedUrl) out.set(d.path, d.signedUrl)
  return out
}
