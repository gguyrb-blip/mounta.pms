// GET /api/clean/me — returns the current logged-in housekeeper (from cookie)
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function GET(req: NextRequest) {
  const hkId = req.cookies.get('hk_session')?.value
  if (!hkId) return NextResponse.json({ housekeeper: null }, { status: 401 })

  const supabase = await createClient()
  const { data: hk } = await supabase
    .from('housekeepers')
    .select('id, name, active, property_ids')
    .eq('id', hkId)
    .maybeSingle()

  if (!hk || !hk.active) {
    return NextResponse.json({ housekeeper: null }, { status: 401 })
  }

  return NextResponse.json({
    housekeeper: { id: hk.id, name: hk.name, property_ids: hk.property_ids ?? [] },
  })
}
