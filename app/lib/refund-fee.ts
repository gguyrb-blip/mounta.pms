// lib/refund-fee — what a refund still cost us.
//
// A guest who paid through Beam and was refunded from the company account
// gets every baht back, but Beam keeps its fee: SANN00697 paid ฿350, was sent
// ฿350, and Beam's transfer three days later was ฿344.65. The ฿5.35 is a real
// cost, and it hides in a booking the accounts otherwise skip — a cancelled
// stay is not revenue, so the usual `gross − net` fee line never sees it.
//
// So it is read separately: cancelled, refunded, and settled by a payout that
// recorded what actually arrived. paid − net is then exactly what the gateway
// kept. A refund paid by bank transfer for a booking that was paid by bank
// transfer has no net and no fee; a Beam void has nothing paid and nothing net.
/* eslint-disable @typescript-eslint/no-explicit-any */

export interface RefundFee { id: string; booking_ref: string; check_out_date: string; paid: number; net: number; fee: number }

export async function refundFees(supabase: any, propertyId?: string | null): Promise<RefundFee[]> {
  let q = supabase.from('bookings')
    .select('id, booking_ref, check_out_date, paid_amount, net_amount')
    .eq('status', 'cancelled').eq('payment_status', 'refunded')
    .not('payout_id', 'is', null).not('net_amount', 'is', null)
  if (propertyId) q = q.eq('property_id', propertyId)
  const { data } = await q
  return ((data ?? []) as any[])
    .map(b => {
      const paid = Number(b.paid_amount) || 0, net = Number(b.net_amount) || 0
      return { id: String(b.id), booking_ref: String(b.booking_ref), check_out_date: String(b.check_out_date), paid, net, fee: Math.round(Math.max(0, paid - net) * 100) / 100 }
    })
    .filter(r => r.fee > 0)
}

/** Sum of fees whose stay ended inside [from, to]. */
export const feesIn = (rows: RefundFee[], from: string, to: string) =>
  rows.filter(r => r.check_out_date >= from && r.check_out_date <= to).reduce((s, r) => s + r.fee, 0)

/**
 * What a partial refund handed back, from the booking's own fee lines.
 *
 * A partial refund lowers the booking's total by a negative `refund` line, so
 * the total is what we KEEP. The channel, though, collected and pays out on the
 * original price. Anything comparing a payout to this booking has to add the
 * refund back to see the price the channel charged, and anything writing net
 * from that payout has to take it off again — otherwise gross − net would read
 * the refund as a negative fee and the real fee would vanish.
 */
export function refundedBack(extraFees: unknown): number {
  const fees = Array.isArray(extraFees) ? extraFees : []
  const r = fees.reduce((s: number, f: any) => s + (f?.type === 'refund' ? -(Number(f.amount) || 0) : 0), 0)
  return Math.round(Math.max(0, r) * 100) / 100
}
