import { NextRequest, NextResponse } from 'next/server'
import { syncBedStatus } from '@/lib/bed-status'
import { createClient } from '@/lib/supabase/server'

export async function POST(req: NextRequest) {
  const { bookingId, signatureData } = await req.json()
  if (!bookingId) return NextResponse.json({ error: 'bookingId required' }, { status: 400 })

  const supabase = await createClient()

  // Find available locker
  const { data: property } = await supabase
    .from('bookings')
    .select('property_id')
    .eq('id', bookingId)
    .single()

  const { data: locker } = await supabase
    .from('lockers')
    .select('*')
    .eq('property_id', property?.property_id)
    .eq('status', 'available')
    .order('locker_number', { ascending: true })
    .limit(1)
    .single()

  if (!locker) return NextResponse.json({ error: 'No lockers available' }, { status: 503 })

  // Generate 4-digit code
  const code = String(Math.floor(1000 + Math.random() * 9000))
  const validUntil = new Date()
  validUntil.setDate(validUntil.getDate() + 7)

  // Assign locker
  const { data: updatedLocker, error: lockerErr } = await supabase
    .from('lockers')
    .update({
      status: 'assigned',
      booking_id: bookingId,
      current_code: code,
      code_valid_until: validUntil.toISOString(),
    })
    .eq('id', locker.id)
    .select()
    .single()

  if (lockerErr) return NextResponse.json({ error: lockerErr.message }, { status: 500 })

  // Update booking status
  await supabase
    .from('bookings')
    .update({
      status: 'checked_in',
      actual_check_in_at: new Date().toISOString(),
      rules_accepted_at: new Date().toISOString(),
      digital_signature: signatureData ?? null,
    })
    .eq('id', bookingId)

  // Mark bed as occupied
  const { data: booking } = await supabase
    .from('bookings')
    .select('bed_id')
    .eq('id', bookingId)
    .single()

  if (booking?.bed_id) {
    await syncBedStatus(supabase, booking.bed_id)
  }

  return NextResponse.json({ locker: updatedLocker })
}
