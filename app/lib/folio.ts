// lib/folio — shared folio balance = Σ charges − Σ settlements for a booking.
/* eslint-disable @typescript-eslint/no-explicit-any */
const num = (v: any) => Number(v) || 0
const round2 = (n: number) => Math.round(n * 100) / 100

export async function folioBalance(supabase: any, bookingId: string): Promise<number> {
  const { data } = await supabase.from('folio_transactions').select('kind, amount').eq('booking_id', bookingId)
  const rows = data ?? []
  const charges = rows.filter((t: any) => t.kind === 'charge').reduce((s: number, t: any) => s + num(t.amount), 0)
  const settlements = rows.filter((t: any) => t.kind === 'settlement').reduce((s: number, t: any) => s + num(t.amount), 0)
  return round2(charges - settlements)
}

/**
 * Has the room charge actually been posted for every night of this stay?
 *
 * The balance check above answers "has the bill been paid", and a bill nobody
 * wrote is paid in full: charges 0 − settlements 0 = 0, and the stay checks
 * out clean. Four real bookings went out that way, each missing exactly one
 * night because the night audit was never run for that date — SANN00275 billed
 * ฿344.41 of a ฿688.82 stay, SANN00311 billed nothing at all.
 *
 * So this asks the other question: does what is ON the folio add up to what the
 * booking says the stay costs? It names the nights rather than just the
 * shortfall, because the fix is to close those dates, and the person reading
 * this is standing at the desk with the guest waiting.
 *
 * An empty folio is NOT treated as an exemption. It is the worst version of the
 * fault, not an older gentler one — SANN00311 went out with nothing posted at
 * all. Bookings that predate the Cashier are already checked out, so the gate
 * never sees them again.
 *
 * WHICH NIGHT A CHARGE IS FOR
 *
 * Three ways, in order of how much they can be trusted:
 *
 *   1. `ref` = "room:<date>" — the night audit's own key. 200 of 210 real rows.
 *   2. a date inside the description — "ค่าห้อง คืน 2026-09-01", which is what a
 *      hand-posted charge carries.
 *   3. posted_date, last.
 *
 * Reading only 1 and 3 got this wrong on a real booking: a night posted by hand
 * today for a stay in August matched neither, and the stay was reported as
 * missing a night it had already been billed for.
 */
export async function folioCoverage(supabase: any, bookingId: string, opts?: { nights?: number }): Promise<{
  charges: number
  total: number
  shortfall: number
  missingNights: string[]
  /** Nothing on the folio at all — reported, but NOT an excuse. See below. */
  untouched: boolean
}> {
  const [{ data: b }, { data: tx }] = await Promise.all([
    supabase.from('bookings').select('total_amount, check_in_date, nights').eq('id', bookingId).maybeSingle(),
    supabase.from('folio_transactions').select('kind, type, amount, posted_date, ref, description').eq('booking_id', bookingId),
  ])
  const rows = tx ?? []
  const charges = round2(rows.filter((t: any) => t.kind === 'charge').reduce((s: number, t: any) => s + num(t.amount), 0))
  const total = round2(num(b?.total_amount))

  const posted = new Set<string>()
  for (const t of rows) {
    if (t.kind !== 'charge' || t.type !== 'room') continue
    const byRef = /^room:(\d{4}-\d{2}-\d{2})$/.exec(String(t.ref ?? ''))
    const byDesc = /(\d{4}-\d{2}-\d{2})/.exec(String(t.description ?? ''))
    const night = byRef?.[1] ?? byDesc?.[1] ?? (t.posted_date ? String(t.posted_date) : null)
    if (night) posted.add(night)
  }
  const missingNights: string[] = []
  // `opts.nights`: an early departure counts only the nights actually stayed.
  const nights = Math.max(1, num(opts?.nights ?? b?.nights) || 1)
  if (b?.check_in_date) {
    for (let i = 0; i < nights; i++) {
      const d = new Date(Date.parse(`${b.check_in_date}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10)
      if (!posted.has(d)) missingNights.push(d)
    }
  }
  return {
    charges, total,
    shortfall: round2(Math.max(0, total - charges)),
    missingNights,
    untouched: rows.length === 0,
  }
}
