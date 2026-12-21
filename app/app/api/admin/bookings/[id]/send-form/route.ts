import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { APP_URL } from '@/lib/app-url'
import { randomBytes } from 'crypto'

interface Params { params: Promise<{ id: string }> }

// POST — generate (or regenerate) check-in form token and return shareable URL
export async function POST(_req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()

  // Build a token that starts with the booking ref (so the link is identifiable by
  // booking number, e.g. SANN00044-…) plus a random hex suffix that keeps it
  // unguessable — guests can't reach another booking's form by guessing SANN numbers.
  // Hex only (no -/_) so the ref prefix stays cleanly separable by eye.
  const { data: b } = await supabase.from('bookings').select('booking_ref').eq('id', id).maybeSingle()
  const rand = randomBytes(12).toString('hex')
  const token = b?.booking_ref ? `${b.booking_ref}-${rand}` : rand

  const { data, error } = await supabase
    .from('bookings')
    .update({
      checkin_form_token: token,
      checkin_form_sent_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('checkin_form_token, booking_ref')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({
    token: data.checkin_form_token,
    url: `${APP_URL}/checkin-form/${data.checkin_form_token}`,
    booking_ref: data.booking_ref,
  })
}
