import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function POST(req: NextRequest) {
  const { query } = await req.json() as { query: string }
  if (!query?.trim()) return NextResponse.json({ error: 'query required' }, { status: 400 })

  const supabase = await createClient()
  const q = query.trim().toUpperCase()

  // Try booking ref first
  let { data, error } = await supabase
    .from('bookings')
    .select(`*, guests(*), rooms(*, beds(*))`)
    .eq('booking_ref', q)
    .in('status', ['confirmed', 'checked_in'])
    .single()

  // Then try phone
  if (!data && !error?.message?.includes('multiple')) {
    const { data: guest } = await supabase
      .from('guests')
      .select('id')
      .eq('phone', query.trim())
      .single()

    if (guest) {
      const res = await supabase
        .from('bookings')
        .select(`*, guests(*), rooms(*, beds(*))`)
        .eq('guest_id', guest.id)
        .in('status', ['confirmed', 'checked_in'])
        .gte('check_out_date', new Date().toISOString().slice(0, 10))
        .order('check_in_date', { ascending: true })
        .limit(1)
        .single()
      data = res.data
      error = res.error
    }
  }

  if (!data) return NextResponse.json({ error: 'Booking not found' }, { status: 404 })
  return NextResponse.json({ booking: data })
}
