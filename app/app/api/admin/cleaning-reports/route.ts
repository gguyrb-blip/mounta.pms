// GET /api/admin/cleaning-reports?property_id=...&limit=30 — list recent supply reports
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const propertyId = req.nextUrl.searchParams.get('property_id')
  const limit = parseInt(req.nextUrl.searchParams.get('limit') ?? '30')

  const supabase = await createClient()
  let q = supabase
    .from('cleaning_reports')
    .select('id, property_id, housekeeper_name, report_date, supplies, otteri_cost, notes, created_at')
    .order('created_at', { ascending: false })
    .limit(limit)

  if (propertyId) q = q.eq('property_id', propertyId)

  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ reports: data ?? [] })
}
