// POST /api/clean/report — housekeeper submits supply report (PIN auth)
// Body: { supplies: {...}, otteri_cost?: number, notes?: string, property_id?: string }
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { notifySupplyReport } from '@/lib/clean-notify'

interface Housekeeper { id: string; name: string; active: boolean; property_ids: string[] }

async function getHK(req: NextRequest): Promise<Housekeeper | null> {
  const hkId = req.cookies.get('hk_session')?.value
  if (!hkId) return null
  const supabase = await createClient()
  const { data } = await supabase.from('housekeepers')
    .select('id, name, active, property_ids').eq('id', hkId).maybeSingle()
  if (!data || !data.active) return null
  return { ...data, property_ids: data.property_ids ?? [] }
}

export async function POST(req: NextRequest) {
  const hk = await getHK(req)
  if (!hk) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const supabase = await createClient()

  // resolve property: provided, or housekeeper's first, or property's first active
  let propertyId: string | null = body.property_id ?? null
  if (!propertyId) {
    if (hk.property_ids.length > 0) propertyId = hk.property_ids[0]
    else {
      const { data: p } = await supabase.from('properties').select('id').eq('active', true).order('name').limit(1).maybeSingle()
      propertyId = p?.id ?? null
    }
  }

  // sanitize supplies to numbers
  const rawSupplies = (body.supplies ?? {}) as Record<string, unknown>
  const supplies: Record<string, number> = {}
  for (const [k, v] of Object.entries(rawSupplies)) {
    const n = Number(v)
    if (!Number.isNaN(n) && n !== 0) supplies[k] = n
  }

  const otteriCost = body.otteri_cost != null && body.otteri_cost !== '' ? Number(body.otteri_cost) : null

  const { data, error } = await supabase.from('cleaning_reports').insert({
    property_id: propertyId,
    housekeeper_id: hk.id,
    housekeeper_name: hk.name,
    supplies,
    otteri_cost: otteriCost,
    notes: body.notes ? String(body.notes) : null,
  }).select('id, created_at').single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // The desk had no way of knowing a report had arrived. Bell only, not a
  // buzz: supplies are bought on a weekly trip, not answered within the hour.
  if (propertyId) {
    const { data: p } = await supabase.from('properties').select('name').eq('id', propertyId).maybeSingle()
    await notifySupplyReport({
      propertyId, housekeeper: hk.name,
      lines: Object.keys(supplies).length, propertyName: p?.name ?? null,
    }).catch(() => null)
  }
  return NextResponse.json({ ok: true, report: data })
}
