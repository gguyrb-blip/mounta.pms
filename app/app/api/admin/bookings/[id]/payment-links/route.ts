// GET  /api/admin/bookings/[id]/payment-links — what links can still be paid.
// POST /api/admin/bookings/[id]/payment-links — disable the ones that shouldn't.
//
// Beam has no edit on a live link: a link raised for the wrong figure can only
// be killed and replaced. Minting the replacement now disables the old one on
// its own (see booking-link.supersedeOpenIntents), but that only helps links
// superseded from here on. Anything already loose in a guest's inbox — a link
// for the full price on a booking that has since paid a deposit — needs a way
// to be closed without pretending to raise another one.
//
// Read first, then act: GET says exactly what is live and for how much, so the
// person clicking can see they are closing the ฿8,150 link and not the ฿4,075
// one the guest is meant to pay.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { disablePaymentLink, getPaymentLink, linkIdFromUrl, beamEnabled } from '@/lib/payments/beam'
import { balanceOf } from '@/lib/payments/amount-due'
import { audit } from '@/lib/audit'

export const dynamic = 'force-dynamic'
interface Params { params: Promise<{ id: string }> }

interface IntentRow {
  id: string; provider_ref: string | null; checkout_url: string | null
  amount: number | null; status: string | null; created_at: string | null
}

async function openIntents(supabase: Awaited<ReturnType<typeof createClient>>, bookingId: string) {
  const { data } = await supabase.from('payment_intents')
    .select('id, provider_ref, checkout_url, amount, status, created_at')
    .eq('booking_id', bookingId).eq('provider', 'beam').eq('status', 'pending')
    .order('created_at', { ascending: false })
  return (data ?? []) as IntentRow[]
}

export async function GET(_req: NextRequest, { params }: Params) {
  const guard = await requirePermission('bookings'); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()

  const { data: b } = await supabase.from('bookings')
    .select('booking_ref, total_amount, paid_amount, payment_status').eq('id', id).maybeSingle()
  if (!b) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })

  const rows = await openIntents(supabase, id)
  const due = balanceOf(b)
  const links = await Promise.all(rows.map(async r => {
    const linkId = r.provider_ref ?? linkIdFromUrl(r.checkout_url)
    // What Beam thinks, not what we last wrote down — a link can have been paid
    // or expired since, and closing those is neither possible nor wanted.
    const live = linkId && beamEnabled() ? await getPaymentLink(linkId).catch(() => null) : null
    return {
      intentId: r.id, linkId, url: r.checkout_url,
      amount: Number(r.amount) || 0,
      createdAt: r.created_at,
      liveStatus: live?.ok ? live.data.status : null,
      /** The whole point: does this link ask for the wrong money? */
      wrongAmount: Math.abs((Number(r.amount) || 0) - due) > 0.01,
    }
  }))
  return NextResponse.json({ bookingRef: b.booking_ref, amountDue: due, links })
}

export async function POST(req: NextRequest, { params }: Params) {
  const guard = await requirePermission('bookings'); if (guard) return guard
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const supabase = await createClient()

  const { data: b } = await supabase.from('bookings')
    .select('booking_ref, total_amount, paid_amount, payment_status').eq('id', id).maybeSingle()
  if (!b) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })
  if (!beamEnabled()) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่า Beam' }, { status: 503 })

  const rows = await openIntents(supabase, id)
  const due = balanceOf(b)
  // Named ids, or — by default — every open link that asks for the wrong money.
  // The one link that matches the balance is left alone: it is the link the
  // guest was told to pay, and closing it silently would strand them.
  const wanted: string[] | null = Array.isArray(body.intentIds) ? body.intentIds.map(String) : null
  const targets = rows.filter(r => wanted
    ? wanted.includes(r.id)
    : Math.abs((Number(r.amount) || 0) - due) > 0.01)

  const results: { intentId: string; linkId: string | null; ok: boolean; error?: string }[] = []
  for (const r of targets) {
    const linkId = r.provider_ref ?? linkIdFromUrl(r.checkout_url)
    if (!linkId) { results.push({ intentId: r.id, linkId: null, ok: false, error: 'ไม่มีรหัสลิงก์' }); continue }
    const res = await disablePaymentLink(linkId).catch(() => null)
    if (res?.ok) {
      await supabase.from('payment_intents').update({ status: 'canceled' }).eq('id', r.id)
      results.push({ intentId: r.id, linkId, ok: true })
    } else {
      results.push({ intentId: r.id, linkId, ok: false, error: res?.error ?? 'disable failed' })
    }
  }

  const closed = results.filter(r => r.ok).length
  if (closed) {
    await audit('booking.payment_link_disabled', { type: 'booking', id },
      { booking_ref: b.booking_ref, amount_due: due, closed, links: results })
  }
  return NextResponse.json({ ok: true, amountDue: due, closed, results })
}
