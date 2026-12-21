// /api/clean/lost-found — lost property, from the round. See lib/lost-found-route.
//
// The housekeeper is the one who finds things, so this is the end that matters
// most. She may also mark an item collected: the owner was explicit that
// handing a charger back at the gate should not need a manager. She may not
// delete — the record is what protects her when a guest says they left a watch.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { lostGet, lostPost, lostPatch, type LostOwner } from '@/lib/lost-found-route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function owner(req: NextRequest): Promise<LostOwner | null> {
  const id = req.cookies.get('hk_session')?.value
  if (!id) return null
  const supabase = await createClient()
  const { data } = await supabase.from('housekeepers')
    .select('id, name, active, property_ids').eq('id', id).maybeSingle()
  if (!data?.active) return null
  return {
    name: data.name,
    propertyIds: data.property_ids?.length ? data.property_ids : null,
    housekeeperId: data.id,
    canDelete: false,
  }
}
const denied = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

export async function GET(req: NextRequest) { const o = await owner(req); return o ? lostGet(req, o) : denied() }
export async function POST(req: NextRequest) { const o = await owner(req); return o ? lostPost(req, o) : denied() }
export async function PATCH(req: NextRequest) { const o = await owner(req); return o ? lostPatch(req, o) : denied() }
