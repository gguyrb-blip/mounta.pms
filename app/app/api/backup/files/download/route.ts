// GET /api/backup/files/download?path=<bucket>/<path> — the bytes, plainly.
//
//   header: x-backup-token: <BACKUP_TOKEN>   (or ?token=<BACKUP_TOKEN>)
//
// A fallback for one specific, stubborn failure. /api/backup/files hands out
// signed URLs that point straight at Supabase, which is the right way to move
// 124 MB — the bytes never touch this server. But Google Apps Script's
// UrlFetchApp refuses some of them:
//
//   ⚠️ Exception: Unexpected error: …/2026-05-26_cleaning_450_receipt.heic
//
// Five receipts photographed on an iPhone are stored as image/heic, and
// UrlFetchApp throws on that content type before the caller ever sees a byte.
// The files are perfectly good — 0.5 to 1.25 MB, valid HEIC, HTTP 200 from a
// normal client — so the backup was failing on the format alone, and a backup
// that skips a file type is not a backup.
//
// This streams the same bytes as application/octet-stream, which every client
// takes without opinion. The backup script tries the direct URL first and only
// comes here when that throws, so this stays the exception it was built to be
// rather than a second copy of the whole bucket's egress.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const BUCKETS = ['passports', 'receipts', 'room-photos']

export async function GET(req: NextRequest) {
  const token = req.headers.get('x-backup-token') || req.nextUrl.searchParams.get('token')
  const expected = process.env.BACKUP_TOKEN
  if (!expected) return NextResponse.json({ error: 'BACKUP_TOKEN not configured' }, { status: 500 })
  if (!token || token !== expected) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const full = req.nextUrl.searchParams.get('path') ?? ''
  const slash = full.indexOf('/')
  const bucket = slash > 0 ? full.slice(0, slash) : ''
  const path = slash > 0 ? full.slice(slash + 1) : ''
  // The bucket must be one of ours and the path must not climb out of it.
  if (!BUCKETS.includes(bucket) || !path || path.includes('..')) {
    return NextResponse.json({ error: 'bad path' }, { status: 400 })
  }

  const supabase = await createClient()
  const { data, error } = await supabase.storage.from(bucket).download(path)
  if (error || !data) {
    return NextResponse.json({ error: error?.message ?? 'not found' }, { status: 404 })
  }

  return new NextResponse(await data.arrayBuffer(), {
    headers: {
      // Deliberately neutral: naming the real type is what broke the caller.
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${path.split('/').pop()}"`,
      'Cache-Control': 'no-store',
    },
  })
}
