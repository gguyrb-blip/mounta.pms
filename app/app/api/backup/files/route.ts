// GET /api/backup/files — the documents, so they can be copied somewhere else.
//
//   header: x-backup-token: <BACKUP_TOKEN>   (or ?token=<BACKUP_TOKEN>)
//
// /api/backup writes out the rows. The rows say a guest presented passport
// A6273743; the PICTURE of that passport is a file in a bucket, and no backup
// has ever included one. For a hotel that is the wrong half to lose: the ร.ร.3
// card is the evidence an officer asks to see, and TM.30 was filed from it.
//
// This lists every stored file with a short-lived signed URL, so an external
// job — Apps Script into Drive, a script into R2 or B2 — can fetch each one
// without holding any Supabase credential. It copies nothing itself, because
// where the copy should live is the operator's decision, not this codebase's.
//
// PAGED, because the URLs expire. Fetch a page, download it, come back with
// the cursor; a page that took too long can simply be asked for again.
//
//   ?bucket=passports|receipts|room-photos   default: all
//   ?cursor=<from a previous reply>          continue where it stopped
//   ?limit=50                                files per page (max 200)
//   ?since=2026-09-01                        only files stored on or after
//   ?ttl=7200                                seconds a URL stays valid (max 24h)
//   ?meta=1                                  counts and bytes, no URLs
//
// The signed URLs are readable by anyone holding them for as long as they last,
// so the reply is as sensitive as the documents themselves — the token is what
// stands between it and the open internet, and `ttl` should stay short.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/* eslint-disable @typescript-eslint/no-explicit-any */

const BUCKETS = ['passports', 'receipts', 'room-photos'] as const
type Bucket = (typeof BUCKETS)[number]

interface StoredFile { bucket: Bucket; path: string; size: number; created_at: string | null }

/** Everything directly inside one prefix, paged. */
async function listPrefix(supabase: any, bucket: Bucket, prefix: string) {
  const entries: any[] = []
  let offset = 0
  for (;;) {
    const { data } = await supabase.storage.from(bucket).list(prefix, { limit: 100, offset })
    if (!data?.length) break
    entries.push(...data)
    if (data.length < 100) break
    offset += 100
  }
  return entries
}

/** Deepest nesting followed. Three covers receipts/laundry/<batch>/<file>. */
const MAX_DEPTH = 4

/**
 * Walk a bucket, however it nests.
 *
 * Two things this has to get right, and an earlier version of it got both
 * wrong:
 *
 * SPEED. `passports` holds one folder per booking, nearly four hundred of
 * them, and listing those one after another took long enough that a caller
 * paging through the bucket paid for the whole walk again on every page. Each
 * level is listed twenty at a time now — a couple of seconds, without opening
 * four hundred sockets at once.
 *
 * DEPTH. It stopped at two levels, which is the shape of `passports` and not
 * the shape of `receipts`: laundry bills sit at laundry/<batch>/<file>, three
 * deep, and seven of them — 12.5 MB — were quietly absent from the listing and
 * so from any copy made from it. A backup that skips files without saying so
 * is the failure this whole endpoint exists to prevent, so anything below
 * MAX_DEPTH is followed and anything below THAT is reported, never dropped in
 * silence.
 */
async function listBucket(
  supabase: any,
  bucket: Bucket,
): Promise<{ files: StoredFile[]; tooDeep: string[] }> {
  const files: StoredFile[] = []
  const tooDeep: string[] = []
  const BATCH = 20

  let level: string[] = ['']
  for (let depth = 0; depth < MAX_DEPTH && level.length; depth++) {
    const next: string[] = []
    for (let i = 0; i < level.length; i += BATCH) {
      const chunk = level.slice(i, i + BATCH)
      const results = await Promise.all(chunk.map(p => listPrefix(supabase, bucket, p)))
      results.forEach((entries, j) => {
        const prefix = chunk[j]
        for (const f of entries) {
          const path = prefix ? `${prefix}/${f.name}` : f.name
          // A folder comes back with a null id.
          if (f.id === null) next.push(path)
          else files.push({ bucket, path, size: f.metadata?.size ?? 0, created_at: f.created_at ?? null })
        }
      })
    }
    level = next
  }
  // Anything still unvisited is deeper than this walk goes. Name it.
  for (const p of level) tooDeep.push(`${bucket}/${p}`)
  return { files, tooDeep }
}

export async function GET(req: NextRequest) {
  const token = req.headers.get('x-backup-token') || req.nextUrl.searchParams.get('token')
  const expected = process.env.BACKUP_TOKEN
  if (!expected) return NextResponse.json({ error: 'BACKUP_TOKEN not configured' }, { status: 500 })
  if (!token || token !== expected) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const sp = req.nextUrl.searchParams
  const only = sp.get('bucket') as Bucket | null
  if (only && !BUCKETS.includes(only)) {
    return NextResponse.json({ error: `unknown bucket — one of ${BUCKETS.join(', ')}` }, { status: 400 })
  }
  const limit = Math.max(1, Math.min(200, Number(sp.get('limit')) || 50))
  const ttl = Math.max(60, Math.min(86_400, Number(sp.get('ttl')) || 7200))
  const since = sp.get('since')
  const cursor = sp.get('cursor')

  const supabase = await createClient()
  const buckets = only ? [only] : [...BUCKETS]

  let files: StoredFile[] = []
  const tooDeep: string[] = []
  for (const b of buckets) {
    const r = await listBucket(supabase, b)
    files.push(...r.files)
    tooDeep.push(...r.tooDeep)
  }

  if (since) files = files.filter(f => (f.created_at ?? '') >= since)
  // Stable order, so a cursor means the same thing on the next call even after
  // new files have been uploaded in between.
  files.sort((a, b) => a.bucket.localeCompare(b.bucket) || a.path.localeCompare(b.path))

  const totalBytes = files.reduce((s, f) => s + f.size, 0)
  if (sp.get('meta') === '1') {
    const per: Record<string, { files: number; bytes: number }> = {}
    for (const f of files) {
      per[f.bucket] ??= { files: 0, bytes: 0 }
      per[f.bucket].files++; per[f.bucket].bytes += f.size
    }
    return NextResponse.json({
      generated_at: new Date().toISOString(),
      total_files: files.length, total_bytes: totalBytes,
      total_mb: Math.round(totalBytes / 1048576 * 10) / 10, per_bucket: per,
      not_listed: tooDeep,
    })
  }

  const start = cursor ? files.findIndex(f => `${f.bucket}/${f.path}` === cursor) + 1 : 0
  if (cursor && start === 0) {
    return NextResponse.json({ error: 'cursor no longer exists — start again without it' }, { status: 409 })
  }
  const page = files.slice(start, start + limit)

  // What each file belongs to, so the copy is a filed document rather than a
  // heap of UUIDs. The booking id is the first path segment for passports.
  const bookingIds = [...new Set(page.filter(f => f.bucket === 'passports').map(f => f.path.split('/')[0]))]
  const labels = new Map<string, string>()
  if (bookingIds.length) {
    const { data } = await supabase.from('bookings')
      .select('id, booking_ref, check_in_date, guests(full_name)').in('id', bookingIds)
    for (const b of (data ?? []) as any[]) {
      labels.set(b.id, [b.booking_ref, b.check_in_date, b.guests?.full_name].filter(Boolean).join(' · '))
    }
  }

  const items = await Promise.all(page.map(async f => {
    const { data } = await supabase.storage.from(f.bucket).createSignedUrl(f.path, ttl)
    return {
      bucket: f.bucket,
      path: f.path,
      // A filename that means something in a Drive folder a year from now.
      suggested_name: `${f.bucket}/${f.path.replace(/\//g, '_')}`,
      belongs_to: f.bucket === 'passports' ? labels.get(f.path.split('/')[0]) ?? null : null,
      size: f.size,
      created_at: f.created_at,
      url: data?.signedUrl ?? null,
    }
  }))

  const last = page[page.length - 1]
  const nextCursor = start + limit < files.length && last ? `${last.bucket}/${last.path}` : null

  return NextResponse.json({
    generated_at: new Date().toISOString(),
    total_files: files.length,
    total_bytes: totalBytes,
    returned: items.length,
    url_expires_in: ttl,
    next_cursor: nextCursor,
    done: nextCursor === null,
    // Folders nested deeper than this walk goes. Always empty in practice;
    // if it ever is not, files are being stored somewhere the backup cannot
    // reach and that must be visible rather than assumed away.
    not_listed: tooDeep,
    files: items,
  })
}
