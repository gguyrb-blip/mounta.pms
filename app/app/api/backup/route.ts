// GET /api/backup — an off-site copy of the business.
//
// Protected by a secret token (env BACKUP_TOKEN), NOT a staff session, so an
// external scheduler (Google Apps Script) can pull it. Lives OUTSIDE /api/admin
// so the admin-session middleware doesn't block it.
//   header: x-backup-token: <BACKUP_TOKEN>   (or ?token=<BACKUP_TOKEN>)
//
// This is the ONLY backup this project has. The Supabase organisation is on the
// free plan, which takes no automatic backups at all — if the project were lost
// tomorrow, what this endpoint last wrote out is what survives.
//
// It used to export nine tables of thirty-three, and ask for 20000 rows from an
// API that returns at most a thousand without saying so. Both are fixed here:
// the table list is in lib/backup-tables with the reason for each, and every
// read is paged until it ends. A backup that silently drops rows is worse than
// no backup, because it is believed.
//
// Query parameters:
//   ?tables=bookings,booking_guests   just these (the list grows; a scheduler
//                                     with a time limit can walk it in pieces)
//   ?meta=1                           row counts only — a cheap integrity check
//                                     against what the copy holds
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { BACKUP_TABLES, readAll, scrub } from '@/lib/backup-tables'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(req: NextRequest) {
  const token = req.headers.get('x-backup-token') || req.nextUrl.searchParams.get('token')
  const expected = process.env.BACKUP_TOKEN
  if (!expected) return NextResponse.json({ error: 'BACKUP_TOKEN not configured' }, { status: 500 })
  if (!token || token !== expected) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const sp = req.nextUrl.searchParams
  const asked = (sp.get('tables') ?? '').split(',').map(s => s.trim()).filter(Boolean)
  const wanted = asked.length
    ? BACKUP_TABLES.filter(t => asked.includes(t))
    : [...BACKUP_TABLES]
  if (asked.length && !wanted.length) {
    return NextResponse.json({ error: `unknown table(s): ${asked.join(', ')}` }, { status: 400 })
  }

  const supabase = await createClient()

  // Counts only — what a scheduler compares against its own copy to notice a
  // backup that has quietly stopped keeping up.
  if (sp.get('meta') === '1') {
    const counts: Record<string, number | null> = {}
    for (const t of wanted) {
      const { count, error } = await supabase.from(t).select('*', { count: 'exact', head: true })
      counts[t] = error ? null : (count ?? 0)
    }
    return NextResponse.json({
      generated_at: new Date().toISOString(),
      tables: wanted, counts,
      total_rows: Object.values(counts).reduce((a: number, b) => a + (b ?? 0), 0),
    })
  }

  const tables: Record<string, unknown[]> = {}
  const rows: Record<string, number> = {}
  // Anything that did not come back whole is named, not swallowed. A caller
  // that sees this non-empty knows the snapshot is partial.
  const incomplete: { table: string; got: number; reason: string }[] = []

  for (const t of wanted) {
    const { rows: got, complete, error } = await readAll(supabase, t)
    tables[t] = scrub(t, got)
    rows[t] = got.length
    if (!complete) incomplete.push({ table: t, got: got.length, reason: error ?? 'unknown' })
  }

  return NextResponse.json({
    generated_at: new Date().toISOString(),
    ok: incomplete.length === 0,
    tables,
    row_counts: rows,
    total_rows: Object.values(rows).reduce((a, b) => a + b, 0),
    incomplete,
    // Said out loud so whoever restores from this knows what is NOT in it.
    excluded: {
      columns: 'housekeepers.pin · agents.access_code · room_ical_feeds.url · payment_intents payloads',
      reason: 'live credentials and bulk markup — a stolen backup must not be a working key',
      files: 'ID photos, receipts and room photos are files, not rows — back them up from /api/backup/files',
    },
  })
}
