import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'

// GET — list agents (?active_only=1 to filter)
export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const activeOnly = req.nextUrl.searchParams.get('active_only') === '1'
  const supabase = await createClient()

  let q = supabase
    .from('agents')
    .select('id, name, company_name, contact_person, phone, email, address, tax_id, commission_rate, payment_terms, notes, active, net_rate, net_rate_weekend, net_rate_peaks, access_code, portal_enabled, created_at, updated_at')
    .order('name', { ascending: true })

  if (activeOnly) q = q.eq('active', true)

  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Add booking count + revenue per agent
  const agents = data ?? []
  const ids = agents.map(a => a.id)
  if (ids.length > 0) {
    const { data: stats } = await supabase
      .from('bookings')
      .select('agent_id, total_amount, status')
      .in('agent_id', ids)
      .neq('status', 'cancelled')

    const statMap: Record<string, { count: number; revenue: number }> = {}
    for (const b of stats ?? []) {
      const key = b.agent_id as string
      if (!statMap[key]) statMap[key] = { count: 0, revenue: 0 }
      statMap[key].count++
      statMap[key].revenue += Number(b.total_amount) || 0
    }
    for (const a of agents) {
      Object.assign(a, statMap[a.id] ?? { count: 0, revenue: 0 })
    }
  }

  return NextResponse.json({ agents })
}

// POST — create new agent
export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json()
  if (!body.name) return NextResponse.json({ error: 'name required' }, { status: 400 })

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('agents')
    .insert({
      name:            body.name,
      company_name:    body.company_name || null,
      contact_person:  body.contact_person || null,
      phone:           body.phone || null,
      email:           body.email || null,
      address:         body.address || null,
      tax_id:          body.tax_id || null,
      commission_rate: body.commission_rate ?? 10,
      payment_terms:   body.payment_terms || 'Net 30',
      notes:           body.notes || null,
      active:          body.active ?? true,
      net_rate:         body.net_rate != null && body.net_rate !== '' ? Number(body.net_rate) : null,
      net_rate_weekend: body.net_rate_weekend != null && body.net_rate_weekend !== '' ? Number(body.net_rate_weekend) : null,
      net_rate_peaks:   Array.isArray(body.net_rate_peaks) ? body.net_rate_peaks : [],
      access_code:      body.access_code ? String(body.access_code).trim().toUpperCase() : null,
      portal_enabled:   body.portal_enabled ?? true,
    })
    .select()
    .single()

  if (error) {
    if (error.code === '23505' && /access_code/i.test(error.message)) {
      return NextResponse.json({ error: 'รหัสเข้าระบบนี้ถูกใช้แล้ว' }, { status: 409 })
    }
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  await audit('agent.create', { type: 'agent', id: data?.id }, {
    name: body.name, commission_rate: body.commission_rate ?? 10,
  })
  return NextResponse.json({ agent: data })
}
