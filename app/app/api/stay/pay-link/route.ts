// POST /api/stay/pay-link — hosted Beam checkout for a /stay guest.
// Body: { bookingIds: string[] } → { url } to send the guest to.
import { NextRequest, NextResponse } from 'next/server'
import { amountDue } from '@/lib/payments/amount-due'
import { createClient } from '@/lib/supabase/server'
import { createBookingPaymentLink } from '@/lib/payments/booking-link'
import { beamEnabled, checkCredentials, offeredMethods } from '@/lib/payments/beam'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// GET ?bookingIds=a,b → is the gateway usable, and how much is owed. The screen
// asks before showing anything, so a stay that an OTA already paid skips
// straight past payment instead of demanding money twice.

export async function GET(req: NextRequest) {
  // ?diag=1        — are the credentials accepted?
  // ?diag=1&ref=…   — also try to build the real link for that reservation and
  //                   report exactly what Beam said. One URL, definitive answer,
  //                   no log digging. Creating an unpaid link charges nobody.
  if (req.nextUrl.searchParams.get('diag')) {
    const creds = await checkCredentials()
    const ref = req.nextUrl.searchParams.get('ref')
    if (!ref) return NextResponse.json(creds)

    const supabase = await createClient()
    const { data: bk } = await supabase.from('bookings')
      .select('id, booking_ref, total_amount, payment_status, status')
      .eq('booking_ref', ref).maybeSingle()
    if (!bk) return NextResponse.json({ ...creds, booking: 'not found', ref })

    const link = await createBookingPaymentLink(supabase, [bk.id], { purpose: 'checkin' })
    return NextResponse.json({
      ...creds,
      booking: { ref: bk.booking_ref, status: bk.status, payment_status: bk.payment_status, total: bk.total_amount },
      link,
    })
  }

  const ids = (req.nextUrl.searchParams.get('bookingIds') ?? '')
    .split(',').map(s => s.trim()).filter(Boolean)
  if (!ids.length) return NextResponse.json({ enabled: beamEnabled(), methods: offeredMethods() })

  const supabase = await createClient()
  const { data } = await supabase.from('bookings')
    .select('total_amount, paid_amount, payment_status').in('id', ids)
  const due = amountDue(data)

  return NextResponse.json({
    enabled: beamEnabled(),
    // Only advertise what this account can actually take — promising a card and
    // then not offering one on the checkout page is worse than staying quiet.
    methods: offeredMethods(),
    amountDue: due,
    // How many of the asked-for bookings were actually there. A failed or
    // empty lookup also comes out as amountDue 0, and "nothing owed" must not
    // be read as "paid" by anything that issues door codes on it.
    found: (data ?? []).length,
  })
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const ids: string[] = Array.isArray(body.bookingIds) ? body.bookingIds.map(String) : []
  const lang = body.lang != null && body.lang !== 'th' ? 'en' : 'th'
  const m = (th: string, en: string) => (lang === 'en' ? en : th)
  if (!ids.length) return NextResponse.json({ error: 'bookingIds required' }, { status: 400 })

  const supabase = await createClient()
  const r = await createBookingPaymentLink(supabase, ids, { purpose: 'checkin' })
  if (!r.ok) {
    console.error('[stay/pay-link]', r.error)
    return NextResponse.json({
      error: m('เปิดหน้าชำระเงินไม่สำเร็จ กรุณาติดต่อเจ้าหน้าที่',
               "Couldn't open the payment page — please contact our staff"),
      // Not shown to the guest; this is what makes the cause visible without
      // digging through logs. Beam's message never contains our credentials.
      detail: r.error,
    }, { status: 502 })
  }
  return NextResponse.json({ url: r.url ?? null, amountDue: r.amountDue ?? 0, alreadyPaid: !!r.alreadyPaid })
}
