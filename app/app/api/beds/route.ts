import { NextRequest, NextResponse } from 'next/server'
import { HOLD_COLUMNS, holdsBetween } from '@/lib/stay-hold'
import { createClient } from '@/lib/supabase/server'

// GET /api/beds?room_id=&from=YYYY-MM-DD&to=YYYY-MM-DD
// Returns the room's beds, each with a date-aware `free` flag. A bed is taken when
// an overlapping non-cancelled booking holds it (check_in < to AND check_out > from).
// Without from/to it falls back to the (legacy) beds.status flag.
export async function GET(req: NextRequest) {
  const roomId = req.nextUrl.searchParams.get('room_id')
  if (!roomId) return NextResponse.json({ error: 'room_id required' }, { status: 400 })
  const from = req.nextUrl.searchParams.get('from')
  const to = req.nextUrl.searchParams.get('to')
  const datesValid = !!(from && to && /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && to > from)

  const supabase = await createClient()
  const { data: beds, error } = await supabase
    .from('beds').select('*').eq('room_id', roomId).order('bed_code', { ascending: true })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  let taken = new Set<string>()
  if (datesValid) {
    const { data: occ } = await supabase.from('bookings')
      .select(`bed_id, ${HOLD_COLUMNS}`)
      .eq('room_id', roomId).neq('status', 'cancelled')
      .not('bed_id', 'is', null)
      .lt('check_in_date', to).gt('check_out_date', from)
    // A guest checked out ahead of their dates no longer holds the unit (lib/stay-hold).
    taken = new Set(((occ ?? []) as any[]).filter(o => holdsBetween(o, from, to)).map(o => o.bed_id as string))
  }

  const withFree = (beds ?? []).map(b => ({
    ...b,
    free: datesValid ? !taken.has(b.id) : b.status === 'available',
  }))
  return NextResponse.json({ beds: withFree })
}
