// lib/payment-source — how a booking was actually paid, for the admin screens.
//
// "paid" alone doesn't tell staff whether the guest tapped a Beam link, handed
// over cash at the desk, or transferred to the bank. That answer lives in two
// places — payment_intents for the gateway, folio_transactions for anything the
// Cashier recorded — so this joins them into one list the UI can just render.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { linkIdFromUrl } from '@/lib/payments/beam'

export interface PaymentSource {
  via: 'beam' | 'cash' | 'bank_transfer' | 'city_ledger' | 'other'
  label: string
  amount: number
  at: string | null
  ref?: string | null
  note?: string | null
}

const SETTLE_LABEL: Record<string, string> = {
  beam: 'Beam Checkout (รอรับโอน)',
  cash: 'เงินสด (Cash)',
  bank_transfer: 'โอนเข้าบัญชี (Bank transfer)',
  city_ledger: 'City Ledger',
  other: 'อื่น ๆ (Other)',
}

/** Every recorded payment for one booking, newest first. */
export async function paymentSources(supabase: any, bookingId: string): Promise<PaymentSource[]> {
  const out: PaymentSource[] = []

  // Gateway. A group check-in pays several bookings on one link, so the intent
  // may reference this booking through booking_ids rather than booking_id.
  const { data: intents } = await supabase.from('payment_intents')
    .select('provider, status, amount, paid_amount, paid_at, provider_ref, checkout_url')
    .or(`booking_id.eq.${bookingId},booking_ids.cs.{${bookingId}}`)
    .eq('status', 'paid')
  for (const i of intents ?? []) {
    out.push({
      via: 'beam',
      label: i.provider === 'beam' ? 'Beam Checkout' : String(i.provider ?? 'gateway'),
      amount: Number(i.paid_amount ?? i.amount) || 0,
      at: i.paid_at ?? null,
      // Older intents stored no id; the checkout URL still ends with it.
      ref: i.provider_ref ?? linkIdFromUrl(i.checkout_url),
    })
  }

  // Anything the Cashier settled.
  const { data: setts } = await supabase.from('folio_transactions')
    .select('type, amount, posted_date, note, created_at')
    .eq('booking_id', bookingId).eq('kind', 'settlement')
  for (const s of setts ?? []) {
    out.push({
      via: (s.type ?? 'other') as PaymentSource['via'],
      label: SETTLE_LABEL[s.type] ?? String(s.type ?? 'other'),
      amount: Number(s.amount) || 0,
      at: s.created_at ?? (s.posted_date ? `${s.posted_date}T00:00:00Z` : null),
      note: s.note ?? null,
    })
  }

  // A gateway payment that has been posted to the folio is ONE payment recorded
  // twice — once by the gateway, once as the settlement line. Keep the folio row
  // (that is the accounting record) and fold the gateway's reference into it,
  // rather than showing the same ฿350 on two lines that look like ฿700.
  const gateway = out.filter(x => x.via === 'beam' && x.ref)
  const posted = out.filter(x => x.via === 'beam' && !x.ref)
  if (gateway.length && posted.length) {
    for (const g of gateway) {
      const twin = posted.find(p2 => Math.abs(p2.amount - g.amount) < 0.01)
      if (!twin) continue
      twin.ref = g.ref
      twin.at = twin.at ?? g.at
      out.splice(out.indexOf(g), 1)
    }
  }

  out.sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))
  return out
}

/** Which bookings in a list were paid through the gateway (one query). */
export async function beamPaidBookingIds(supabase: any, bookingIds: string[]): Promise<Set<string>> {
  if (!bookingIds.length) return new Set()
  const { data } = await supabase.from('payment_intents')
    .select('booking_id, booking_ids').eq('status', 'paid').eq('provider', 'beam')
  const hit = new Set<string>()
  const want = new Set(bookingIds)
  for (const r of data ?? []) {
    for (const id of [r.booking_id, ...(r.booking_ids ?? [])]) {
      if (id && want.has(id)) hit.add(id)
    }
  }
  return hit
}
