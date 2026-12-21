import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { audit, auditChanges, diffFields } from '@/lib/audit'

// GET — all properties or single by property_id
export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const propertyId = req.nextUrl.searchParams.get('property_id')
  const supabase = await createClient()

  if (propertyId) {
    const { data, error } = await supabase
      .from('properties').select('*').eq('id', propertyId).single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ property: data })
  }

  const { data, error } = await supabase
    .from('properties')
    .select('*')
    .eq('active', true)
    .order('created_at', { ascending: true })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ properties: data ?? [] })
}

// PATCH — update property (e.g. iCal URLs)
export async function PATCH(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json()
  const { id, ...patch } = body
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  // Sasani's settings belong to /api/admin/sasani (Settings permission, its own
  // line in the activity log). The Settings page saves by sending back the
  // whole record it loaded — so a "Save changes" pressed after switching Sasani
  // on carried the stale `sasani_enabled: false` with it and switched her off
  // again, every time. Her columns are not this endpoint's to write.
  for (const k of Object.keys(patch)) if (k.startsWith('sasani_')) delete patch[k]

  const supabase = await createClient()
  const { data: before } = await supabase.from('properties').select('*').eq('id', id).maybeSingle()
  const { data, error } = await supabase
    .from('properties')
    .update(patch)
    .eq('id', id)
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await auditChanges('property.update', { type: 'property', id }, diffFields(before, patch),
    { name: before?.name })
  return NextResponse.json({ property: data })
}
