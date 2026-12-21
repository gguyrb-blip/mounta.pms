// /api/admin/accounting/export — monthly CSV report for the accounting firm.
// GET ?property_id=&month=YYYY-MM&report=revenue|expenses|cashflow|receivables|director|pnl
// Returns a single CSV file (one report). Logic lives in lib/accounting-export.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { buildReport } from '@/lib/accounting-export'
import { BRAND_NAME } from '@/lib/brand'

// CSV with UTF-8 BOM so Thai shows correctly in Excel.
const cell = (v: unknown) => {
  const s = v == null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const toCSV = (rows: unknown[][]) => '﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n')

export async function GET(req: NextRequest) {
  const guard = await requirePermission('accounting'); if (guard) return guard
  const url = req.nextUrl
  const propertyId = url.searchParams.get('property_id')
  const month = url.searchParams.get('month') || new Date().toISOString().slice(0, 7)
  const report = url.searchParams.get('report') || 'pnl'
  const supabase = await createClient()

  const rows = await buildReport(supabase, propertyId, month, report)
  const csv = toCSV(rows)
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${BRAND_NAME}-${report}-${month}.csv"`,
    },
  })
}
