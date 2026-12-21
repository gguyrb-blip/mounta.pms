// /api/admin/housekeepers
// GET    — list all housekeepers
// POST   — create new housekeeper { name, pin, phone? }
// PATCH  — update { id, name?, pin?, phone?, active?, property_ids? }
// DELETE — body { id }

import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'

export async function GET() {
  const guard = await requireStaff(); if (guard) return guard
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('housekeepers')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ housekeepers: data ?? [] })
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json()
  const name = (body?.name ?? '').toString().trim()
  const pin  = (body?.pin  ?? '').toString().trim()
  const phone = body?.phone ? body.phone.toString().trim() : null
  const property_ids = Array.isArray(body?.property_ids) ? body.property_ids : []

  if (!name) return NextResponse.json({ error: 'name required' }, { status: 400 })
  if (!/^[0-9]{4}$/.test(pin)) return NextResponse.json({ error: 'pin must be 4 digits' }, { status: 400 })

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('housekeepers')
    .insert({ name, pin, phone, property_ids })
    .select()
    .single()

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json({ error: 'PIN already in use — choose a different one' }, { status: 409 })
    }
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  await audit('housekeeper.create', { type: 'housekeeper', id: data?.id }, { name })
  return NextResponse.json({ housekeeper: data })
}

export async function PATCH(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json()
  const { id, ...patch } = body
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  // Validate PIN if provided
  if (patch.pin && !/^[0-9]{4}$/.test(patch.pin)) {
    return NextResponse.json({ error: 'pin must be 4 digits' }, { status: 400 })
  }

  patch.updated_at = new Date().toISOString()

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('housekeepers')
    .update(patch)
    .eq('id', id)
    .select()
    .single()

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json({ error: 'PIN already in use' }, { status: 409 })
    }
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  await audit('housekeeper.update', { type: 'housekeeper', id }, {
    name: data?.name, fields: Object.keys(patch).filter(k => k !== 'updated_at'),
  })
  return NextResponse.json({ housekeeper: data })
}

export async function DELETE(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json().catch(() => ({}))
  const id = body?.id
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  const supabase = await createClient()
  const { data: gone } = await supabase.from('housekeepers').select('name').eq('id', id).maybeSingle()
  const { error } = await supabase.from('housekeepers').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await audit('housekeeper.delete', { type: 'housekeeper', id }, { name: gone?.name })
  return NextResponse.json({ ok: true })
}
