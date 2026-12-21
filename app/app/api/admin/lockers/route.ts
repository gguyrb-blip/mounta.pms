import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'

function randomCode() {
  return String(Math.floor(1000 + Math.random() * 9000))
}

// GET — list all lockers with booking info
export async function GET() {
  const guard = await requireStaff(); if (guard) return guard
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('lockers')
    .select(`*, bookings(booking_ref, check_out_date, status, guests(full_name))`)
    .order('locker_number', { ascending: true, nullsFirst: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ lockers: data ?? [] })
}

// POST — reset codes: body { ids?: string[], all_available?: boolean }
export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const supabase = await createClient()
  const body = await req.json().catch(() => ({}))

  // Reset ALL available lockers (daily reset)
  if (body.all_available) {
    const { data: available } = await supabase
      .from('lockers')
      .select('id')
      .eq('status', 'available')

    if (!available?.length) return NextResponse.json({ updated: 0 })

    const updates = available.map(l => ({
      id: l.id,
      current_code: randomCode(),
      code_valid_until: null,
    }))

    const results = await Promise.all(
      updates.map(u =>
        supabase.from('lockers').update({
          current_code: u.current_code,
          code_valid_until: u.code_valid_until,
        }).eq('id', u.id)
      )
    )
    const failed = results.filter(r => r.error).length
    return NextResponse.json({ updated: updates.length - failed, failed })
  }

  // Reset specific lockers by ids
  if (Array.isArray(body.ids) && body.ids.length > 0) {
    const results = await Promise.all(
      body.ids.map((id: string) =>
        supabase.from('lockers').update({
          current_code: randomCode(),
          code_valid_until: null,
        }).eq('id', id)
      )
    )
    const failed = results.filter(r => r.error).length
    return NextResponse.json({ updated: body.ids.length - failed, failed })
  }

  return NextResponse.json({ error: 'provide ids or all_available:true' }, { status: 400 })
}
