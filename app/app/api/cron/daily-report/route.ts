// Nightly shareholder report.
// GET  — triggered by Vercel Cron (23:00 Asia/Bangkok = 16:00 UTC). If CRON_SECRET
//        is set, the request must carry `Authorization: Bearer <CRON_SECRET>`.
// POST — manual "Send report now" from the admin (staff-authenticated).
import { NextRequest, NextResponse } from 'next/server'
import { sendDailyReport } from '@/lib/daily-report'
import { requireStaff } from '@/lib/require-staff'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (secret) {
    const auth = req.headers.get('authorization')
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
  }
  const res = await sendDailyReport()
  return NextResponse.json(res)
}

export async function POST() {
  const guard = await requireStaff(); if (guard) return guard
  const res = await sendDailyReport()
  return NextResponse.json(res)
}
