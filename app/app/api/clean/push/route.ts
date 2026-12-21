// /api/clean/push — a housekeeper's phone notifications (cleaning requests and
// guests who say they have left). Signed in by PIN, like the rest of /clean.
// See lib/push-route.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { pushGet, pushPost, pushDelete } from '@/lib/push-route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function owner(req: NextRequest) {
  const id = req.cookies.get('hk_session')?.value
  if (!id) return null
  const supabase = await createClient()
  const { data } = await supabase.from('housekeepers').select('id, active').eq('id', id).maybeSingle()
  return data?.active ? { housekeeperId: data.id as string } : null
}
const denied = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

export async function GET(req: NextRequest) { const o = await owner(req); return o ? pushGet(req, o) : denied() }
export async function POST(req: NextRequest) { const o = await owner(req); return o ? pushPost(req, o) : denied() }
export async function DELETE(req: NextRequest) { const o = await owner(req); return o ? pushDelete(req, o) : denied() }
