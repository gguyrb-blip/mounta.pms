// GET /api/clean/properties — list properties the housekeeper has access to
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function GET(req: NextRequest) {
  const hkId = req.cookies.get('hk_session')?.value
  if (!hkId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = await createClient()

  // Get housekeeper to determine property access
  const { data: hk } = await supabase
    .from('housekeepers')
    .select('id, name, active, property_ids')
    .eq('id', hkId)
    .maybeSingle()

  if (!hk || !hk.active) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Get properties (filtered by housekeeper's access list, or all if empty)
  let query = supabase.from('properties').select('id, name, active').eq('active', true)
  if (hk.property_ids && hk.property_ids.length > 0) {
    query = query.in('id', hk.property_ids)
  }
  const { data: properties, error } = await query.order('name')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ properties: properties ?? [] })
}
