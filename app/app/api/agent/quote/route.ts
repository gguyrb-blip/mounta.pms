// GET /api/agent/quote?from=&to= — net-rate quote for the logged-in agent
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { computeQuote } from '@/lib/pricing'
import { getAgent } from '@/lib/agent-auth'
import { agentRateFor, ratesVary } from '@/lib/agent-rate'

async function firstProperty(supabase: Awaited<ReturnType<typeof createClient>>): Promise<string | null> {
  // Agent portal serves Hatyai — default to it (not "first active", which would
  // resolve to Thungsao now that it's active).
  const { data } = await supabase.from('properties').select('id').eq('slug', 'hatyai').maybeSingle()
  return data?.id ?? null
}

export async function GET(req: NextRequest) {
  const agent = await getAgent(req)
  if (!agent) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (agent.net_rate == null) {
    return NextResponse.json({ error: 'ยังไม่ได้ตั้งราคา Net rate กรุณาติดต่อโรงแรม' }, { status: 400 })
  }

  const from = req.nextUrl.searchParams.get('from') ?? ''
  const to   = req.nextUrl.searchParams.get('to') ?? ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return NextResponse.json({ error: 'from และ to ต้องเป็น YYYY-MM-DD' }, { status: 400 })
  }

  const supabase = await createClient()
  const propertyId = req.nextUrl.searchParams.get('property_id') ?? await firstProperty(supabase)
  if (!propertyId) return NextResponse.json({ error: 'ไม่พบที่พัก' }, { status: 404 })

  const rateFn = agentRateFor(agent)
  const q = await computeQuote(supabase, propertyId, from, to, rateFn)
  return NextResponse.json({
    available: q.available,
    reason: q.reason ?? null,
    nights: q.nights,
    net_rate: Number(agent.net_rate),
    varies: ratesVary(agent),
    rooms_total: q.rooms_total,
    cleaning_fee: q.cleaning_fee,
    total: q.total,
    min_nights: q.min_nights,
    breakdown: q.lines,
  })
}
