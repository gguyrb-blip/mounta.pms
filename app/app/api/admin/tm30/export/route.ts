// POST /api/admin/tm30/export — build the TM30 .xls file from (reviewed) rows.
// Body: { rows: Tm30Row[], filename?: string }
// Returns the .xls binary as a download (application/vnd.ms-excel).
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { buildTm30Xls, type Tm30Row } from '@/lib/tm30/export'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard

  let body: { rows?: Tm30Row[]; filename?: string }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'invalid JSON' }, { status: 400 }) }

  const rows = Array.isArray(body.rows) ? body.rows : []
  if (rows.length === 0) return NextResponse.json({ error: 'ไม่มีข้อมูลสำหรับส่งออก' }, { status: 400 })
  if (rows.length > 1000) return NextResponse.json({ error: 'TM30 รับได้ไม่เกิน 1,000 รายการต่อไฟล์' }, { status: 400 })

  const buf = buildTm30Xls(rows)
  const filename = (body.filename || `TM30-${new Date().toISOString().slice(0, 10)}`).replace(/[^A-Za-z0-9_-]/g, '') + '.xls'

  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.ms-excel',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  })
}
