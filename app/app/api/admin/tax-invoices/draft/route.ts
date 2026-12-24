// GET /api/admin/tax-invoices/draft?booking=<id> | ?ref=<booking ref>
// What a tax invoice for this booking would list: its folio charges grouped,
// less what earlier invoices already covered. Nothing is issued here.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { draftFromBooking } from '@/lib/tax-invoice'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const guard = await requirePermission('tax_invoices'); if (guard) return guard
  const supabase = await createClient()
  let id = req.nextUrl.searchParams.get('booking')
  const ref = req.nextUrl.searchParams.get('ref')?.trim().toUpperCase()
  if (!id && ref) {
    const { data } = await supabase.from('bookings').select('id').eq('booking_ref', ref).maybeSingle()
    id = data?.id ?? null
  }
  if (!id) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })
  const draft = await draftFromBooking(supabase, id)
  if (!draft) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })
  return NextResponse.json(draft)
}
