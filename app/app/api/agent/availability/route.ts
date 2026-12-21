// GET /api/agent/availability — unavailable dates for the agent's date picker
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getAgent } from '@/lib/agent-auth'
import { agentRateFor } from '@/lib/agent-rate'

export async function GET(req: NextRequest) {
  const agent = await getAgent(req)
  if (!agent) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = await createClient()
  const { data: prop } = await supabase
    .from('properties').select('id, cleaning_fee').eq('slug', 'hatyai').maybeSingle()
  const propertyId = req.nextUrl.searchParams.get('property_id') ?? prop?.id
  if (!propertyId) return NextResponse.json({ error: 'ไม่พบที่พัก' }, { status: 404 })
  const cleaningFee = prop?.cleaning_fee != null ? Number(prop.cleaning_fee) : 0

  const today = new Date().toISOString().slice(0, 10)
  const horizon = new Date(); horizon.setUTCFullYear(horizon.getUTCFullYear() + 1)

  const { data: bookings } = await supabase
    .from('bookings')
    .select('check_in_date, check_out_date')
    .eq('property_id', propertyId)
    .gte('check_out_date', today)
    .in('status', ['confirmed', 'checked_in', 'pending'])

  const set = new Set<string>()
  for (const b of bookings ?? []) {
    let t = new Date(b.check_in_date + 'T00:00:00Z').getTime()
    const end = new Date(b.check_out_date + 'T00:00:00Z').getTime()
    while (t < end) { set.add(new Date(t).toISOString().slice(0, 10)); t += 86_400_000 }
  }

  // closed dates from rate calendar
  const { data: closedRows } = await supabase
    .from('daily_rates')
    .select('date')
    .eq('property_id', propertyId)
    .eq('closed', true)
    .gte('date', today)
    .lte('date', horizon.toISOString().slice(0, 10))
  for (const r of closedRows ?? []) set.add(r.date)

  // Per-day net rate for the calendar (today → +180 days)
  const rateFn = agentRateFor(agent)
  const rates: Record<string, number> = {}
  const start = new Date(today + 'T00:00:00Z').getTime()
  for (let i = 0; i < 180; i++) {
    const d = new Date(start + i * 86_400_000).toISOString().slice(0, 10)
    rates[d] = rateFn(d)
  }

  return NextResponse.json({ unavailable_dates: Array.from(set).sort(), rates, cleaning_fee: cleaningFee })
}
