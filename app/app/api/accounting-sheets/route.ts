// GET /api/accounting-sheets?month=YYYY-MM&property_id=  — ALL accounting-firm
// reports in one JSON payload (one entry per report) so Google Apps Script can
// write each to its own tab. Token-protected (env BACKUP_TOKEN), outside
// /api/admin so the admin-session middleware doesn't block the external puller.
//   header: x-backup-token: <BACKUP_TOKEN>   (or ?token=)
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { buildReport, REPORTS, REPORT_LABEL } from '@/lib/accounting-export'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const token = req.headers.get('x-backup-token') || req.nextUrl.searchParams.get('token')
  const expected = process.env.BACKUP_TOKEN
  if (!expected) return NextResponse.json({ error: 'BACKUP_TOKEN not configured' }, { status: 500 })
  if (!token || token !== expected) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const month = req.nextUrl.searchParams.get('month') || new Date().toISOString().slice(0, 7)
  const propertyId = req.nextUrl.searchParams.get('property_id')
  const supabase = await createClient()

  const reports: Record<string, { label: string; rows: unknown[][] }> = {}
  for (const r of REPORTS) {
    // billImages: expenses report gets an =IMAGE() thumbnail column for the Sheet.
    reports[r] = { label: REPORT_LABEL[r] ?? r, rows: await buildReport(supabase, propertyId, month, r, { billImages: true }) }
  }
  return NextResponse.json({ month, generated_at: new Date().toISOString(), reports })
}
