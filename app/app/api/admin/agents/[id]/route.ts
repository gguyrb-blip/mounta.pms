import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await ctx.params
  const supabase = await createClient()
  const { data, error } = await supabase.from('agents').select('*').eq('id', id).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'not found' }, { status: 404 })
  return NextResponse.json({ agent: data })
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await ctx.params
  const body = await req.json()
  const supabase = await createClient()

  const patch: Record<string, unknown> = {}
  for (const key of ['name','company_name','contact_person','phone','email','address','tax_id','commission_rate','payment_terms','notes','active','portal_enabled'] as const) {
    if (body[key] !== undefined) patch[key] = body[key]
  }
  if (body.net_rate !== undefined) patch.net_rate = body.net_rate === '' || body.net_rate === null ? null : Number(body.net_rate)
  if (body.net_rate_weekend !== undefined) patch.net_rate_weekend = body.net_rate_weekend === '' || body.net_rate_weekend === null ? null : Number(body.net_rate_weekend)
  if (body.net_rate_peaks !== undefined) patch.net_rate_peaks = Array.isArray(body.net_rate_peaks) ? body.net_rate_peaks : []
  if (body.access_code !== undefined) patch.access_code = body.access_code ? String(body.access_code).trim().toUpperCase() : null

  const { error } = await supabase.from('agents').update(patch).eq('id', id)
  if (error) {
    if (error.code === '23505' && /access_code/i.test(error.message)) {
      return NextResponse.json({ error: 'รหัสเข้าระบบนี้ถูกใช้แล้ว' }, { status: 409 })
    }
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await ctx.params
  const supabase = await createClient()

  // Check if any bookings reference this agent
  const { count } = await supabase
    .from('bookings').select('*', { count: 'exact', head: true }).eq('agent_id', id)

  if ((count ?? 0) > 0) {
    return NextResponse.json({
      error: `Cannot delete — ${count} bookings reference this agent. Disable instead.`
    }, { status: 400 })
  }

  const { error } = await supabase.from('agents').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
