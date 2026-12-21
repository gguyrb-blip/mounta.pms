// POST /api/public/pay-link — hosted Beam checkout for a website booking.
// Body: { booking_refs: string[] } (as returned by /api/public/booking)
//
// Takes refs rather than ids: the booking engine never sees internal ids, and a
// reservation number is safe to hand back to the browser.
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { corsJson, preflight } from '@/lib/cors'
import { createBookingPaymentLink } from '@/lib/payments/booking-link'
import { beamEnabled, checkCredentials, offeredMethods } from '@/lib/payments/beam'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export function OPTIONS(req: NextRequest) { return preflight(req) }

export async function GET(req: NextRequest) {
  if (req.nextUrl.searchParams.get('diag')) return corsJson(req, await checkCredentials())
  return corsJson(req, { enabled: beamEnabled(), methods: offeredMethods() })
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const refs: string[] = Array.isArray(body.booking_refs)
    ? body.booking_refs.map(String).filter(Boolean)
    : body.booking_ref ? [String(body.booking_ref)] : []
  if (!refs.length) return corsJson(req, { error: 'booking_refs required' }, 400)

  const supabase = await createClient()
  const { data: rows } = await supabase.from('bookings')
    .select('id, booking_ref').in('booking_ref', refs)
  if (!rows?.length) return corsJson(req, { error: 'ไม่พบการจอง' }, 404)

  // Keep the caller's order so the first ref stays the primary booking.
  const ids = refs.map(r => rows.find(b => b.booking_ref === r)?.id).filter(Boolean) as string[]

  // Back to the booking engine, which polls for the result on arrival.
  const site = (process.env.NEXT_PUBLIC_SITE_URL || 'https://sannstay.com').replace(/\/+$/, '')
  const r = await createBookingPaymentLink(supabase, ids, {
    purpose: 'booking',
    redirectUrl: `${site}/book?paid=${encodeURIComponent(refs[0])}`,
  })
  if (!r.ok) {
    console.error('[public/pay-link]', r.error)
    return corsJson(req, { error: 'เปิดหน้าชำระเงินไม่สำเร็จ กรุณาลองใหม่', detail: r.error }, 502)
  }
  return corsJson(req, { url: r.url ?? null, amountDue: r.amountDue ?? 0, alreadyPaid: !!r.alreadyPaid })
}
