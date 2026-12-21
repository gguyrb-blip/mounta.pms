// GET /api/admin/bookings/[id]/emails/[emailId] — read back one guest email.
//
// The booking page lists what was sent; this returns what it said. A guest
// telling the desk that the door code never arrived, or arrived wrong, is
// asking a question a status of 'sent' cannot answer.
//
// Scoped to the booking in the URL, so an email id lifted from somewhere else
// cannot be read through this route: the row has to belong to the booking the
// caller already has permission to open.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

interface Params { params: Promise<{ id: string; emailId: string }> }

export async function GET(_req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id, emailId } = await params

  const supabase = await createClient()
  const { data, error } = await supabase.from('booking_emails')
    .select('id, kind, subject, to_email, status, error, sent_by, created_at, html')
    .eq('id', emailId).eq('booking_id', id).maybeSingle()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'ไม่พบอีเมลฉบับนี้' }, { status: 404 })

  return NextResponse.json({ email: data })
}
