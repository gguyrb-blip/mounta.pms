// POST /api/admin/payouts/import — read a channel's payout file and clear the
// City Ledger against it.
//
// Two passes over the same request. Without `confirm` nothing is written: the
// file is parsed, every line matched to a booking, and each one labelled with
// what would happen to it. With `confirm`, only the lines the caller lists are
// settled. A preview that writes is a preview nobody trusts.
//
// WHY A FILE BEATS TYPING
//
// Settling by hand asks a person to pick the bookings that make up a bank
// credit and type the total. The channel already knows both, exactly, and says
// so in its own export — including the per-booking net, which the manual path
// could only approximate by splitting the total in proportion to the gross.
// Here the fee is read rather than inferred.
//
// WHAT MAKES A DUPLICATE
//
// Three guards, outermost first:
//
//   1. The payout's own reference. Booking.com prints a Payout ID and it is
//      already in payouts.reference, so re-uploading the same statement is
//      caught before a line is read. Beam has none, so the settlement date
//      names it. Trip.com has neither.
//   2. booking.payout_id — the fact that settles it for every channel, however
//      the file is shaped. Trip.com exports the whole period every time, so
//      this is what makes uploading it again harmless.
//   3. The existing settle endpoint's own 409, which still runs underneath.
//
// A line whose booking is already settled is reported, never re-settled, and
// never silently dropped: the desk should see that the file and the ledger
// agree, not wonder whether a row went missing.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { parsePayoutFile, round2, UnreadableFile } from '@/lib/payout-import'
import { buildPreview, planWrites, SOURCE } from '@/lib/payout-import/match'
import { refundedBack } from '@/lib/refund-fee'
import { audit } from '@/lib/audit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(req: NextRequest) {
  const guard = await requirePermission('accounting'); if (guard) return guard
  const supabase = await createClient()
  const form = await req.formData()
  const file = form.get('file')
  if (!file || !(file instanceof File)) {
    return NextResponse.json({ error: 'ไม่พบไฟล์' }, { status: 400 })
  }
  if (file.size > 15 * 1024 * 1024) {
    return NextResponse.json({ error: 'ไฟล์ใหญ่เกิน 15 MB' }, { status: 400 })
  }

  let parsed
  try {
    parsed = parsePayoutFile(Buffer.from(await file.arrayBuffer()), file.name)
  } catch (e) {
    const msg = e instanceof UnreadableFile ? e.message : 'อ่านไฟล์ไม่สำเร็จ'
    return NextResponse.json({ error: msg }, { status: 400 })
  }

  const groups = await buildPreview(supabase, parsed)

  // ── Preview ──
  if (form.get('confirm') !== '1') {
    return NextResponse.json({
      ok: true, provider: parsed.provider, warnings: parsed.warnings,
      needsDate: groups.some(g => !g.payoutDate),
      groups,
    })
  }

  // ── Confirm ──
  const dateOverride = String(form.get('payout_date') ?? '')
  // A DATE PER DEPOSIT, TYPED BY THE PERSON HOLDING THE STATEMENT.
  //
  // No channel's file reliably states the day the bank credited it. Airbnb
  // prints the day it released the money and an "arriving by" that is a
  // worst case; Booking.com's payout date ran five days ahead of the credit
  // on 010648387186; Trip.com prints nothing at all. Reading any of them as
  // the bank date puts cash in the wrong month, and it already did.
  //
  // So the file's date is a suggestion the desk can overwrite, and what it
  // types wins. Nobody else is in a position to know.
  let perGroup: Record<string, string> = {}
  try { perGroup = JSON.parse(String(form.get('payout_dates') ?? '{}')) } catch { perGroup = {} }
  const keys = new Set(String(form.get('keys') ?? '').split(',').filter(Boolean))
  const results: { reference: string | null; property: string | null; settled: number; amount: number; error?: string }[] = []

  for (const g of groups) {
    const take = g.rows.filter(r => (r.state === 'ready' || r.state === 'partial') && (!keys.size || keys.has(r.key)))
    if (!take.length) continue
    const date = perGroup[g.key] || g.payoutDate || dateOverride
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      results.push({ reference: g.reference, property: null, settled: 0, amount: 0, error: 'ไม่มีวันที่เงินเข้าบัญชี' })
      continue
    }

    for (const plan of planWrites(take)) {
      const { data: payout, error } = await supabase.from('payouts').insert({
        property_id: plan.propertyId,
        source: SOURCE[parsed.provider] ?? parsed.provider,
        payout_date: date,
        amount: plan.amount,
        reference: g.reference,
        note: `นำเข้าจากไฟล์ ${file.name}`,
      }).select('id').single()
      if (error || !payout) {
        results.push({ reference: g.reference, property: plan.propertyName, settled: 0, amount: 0, error: error?.message ?? 'insert failed' })
        continue
      }

      // EVERY ONE OF THESE IS CHECKED.
      //
      // It used to fire and forget. One update to SANN00222 did not take — no
      // constraint, no trigger, nothing reproducible — and because the error
      // was never read, the payout was still written for the full ฿34,199.38
      // while only 59 of the 60 bookings carried it. ฿275.53 of bank credit
      // belonged to no booking, and nothing anywhere said so; it surfaced only
      // because the owner re-uploaded the file and wondered why a settled
      // statement was still offering him money.
      //
      // A payout must never claim more than it actually cleared, so a failure
      // now corrects the payout down to what was really attached and says which
      // bookings were left behind. They stay in the City Ledger and the next
      // upload offers them again, which is exactly what should have happened.
      const now = new Date().toISOString()
      const failed: string[] = []
      let banked = 0

      // Sixty sequential round trips was most of this function's time budget;
      // a run cut short mid-loop is the other way the books come apart.
      const entries = [...plan.bookings]
      for (let i = 0; i < entries.length; i += 10) {
        const done = await Promise.all(entries.slice(i, i + 10).map(async ([bookingId, { ref, net, partial, bookingNet }]) => {
          // net_amount comes from the file, per booking. The manual path can
          // only split one bank figure across a batch in proportion to the
          // gross; the channel states each line's own net, so the commission
          // stops being a guess and the P&L gets the real number.
          // A part payment joins the payout, because the money really did
          // arrive, but it must not claim the booking is settled: the rest is
          // still owed. And its net is NOT written — net drives the P&L fee
          // line as `gross − net`, so 374.65 against a ฿1,080 booking would
          // report a ฿705 payment fee on a ฿5.35 one.
          const patch: Record<string, unknown> = partial
            ? { settled_at: now, payout_id: payout.id }
            : { payment_status: 'paid', settled_at: now, payout_id: payout.id }
          // bookingNet when the line settles a booking it does not wholly pay
          // for: the bank received `net`, but the booking earned its own price
          // less this line's fee. Writing the line's net would report the
          // deposit as a payment fee.
          if (!partial && net > 0) patch.net_amount = bookingNet ?? net
          // A booking refunded from our own account stays refunded; the payout
          // is only the channel's money arriving late.
          const { data: cur } = await supabase.from('bookings').select('payment_status, extra_fees').eq('id', bookingId).maybeSingle()
          if ((cur as { payment_status?: string } | null)?.payment_status === 'refunded') delete patch.payment_status
          // A partial refund came out of our own account, so the channel's net
          // is net of it too — see refundedBack.
          const back = refundedBack((cur as { extra_fees?: unknown } | null)?.extra_fees)
          if (back > 0 && typeof patch.net_amount === 'number') patch.net_amount = Math.round(((patch.net_amount as number) - back) * 100) / 100
          const { error: uErr, count } = await supabase.from('bookings')
            .update(patch, { count: 'exact' }).eq('id', bookingId)
          // count 0 is its own failure: no error, and no row changed either.
          return { ref, net, problem: uErr?.message ?? (count === 0 ? 'ไม่พบแถวที่จะอัปเดต' : null) }
        }))
        for (const d of done) {
          if (d.problem) failed.push(`${d.ref} (${d.problem})`)
          else banked = round2(banked + d.net)
        }
      }

      if (failed.length) {
        await supabase.from('payouts').update({
          amount: banked,
          note: `นำเข้าจากไฟล์ ${file.name} · บันทึกไม่สำเร็จ ${failed.length} รายการ: ${failed.join(', ')}`,
        }).eq('id', payout.id)
      }

      results.push({
        reference: g.reference, property: plan.propertyName,
        settled: plan.bookings.size - failed.length,
        amount: failed.length ? banked : plan.amount,
        ...(failed.length ? { error: `บันทึกไม่สำเร็จ ${failed.length} รายการ — ยังค้างใน City Ledger: ${failed.join(', ')}` } : {}),
      })
    }
  }

  // Lines the channel has charged for but not yet deposited. They are not a
  // payout and never touch the City Ledger — only the net is written, and only
  // onto a booking that has none, so a settled payout's figure always wins.
  // Without this the fee on everything paid in the last day or three stays
  // invisible in P&L until the money lands and the file is uploaded again.
  let netFilled = 0
  for (const n of parsed.netOnly ?? []) {
    if (!(n.net > 0)) continue
    const { data: b } = await supabase.from('bookings')
      .select('id, net_amount').eq('booking_ref', n.bookingRef).maybeSingle()
    if (!b || (b as any).net_amount != null) continue
    const { error } = await supabase.from('bookings')
      .update({ net_amount: n.net }).eq('id', (b as any).id)
    if (!error) netFilled++
  }

  const settled = results.reduce((s, r) => s + r.settled, 0)
  await audit('payout.import', { type: 'payout', id: parsed.provider },
    { file: file.name, provider: parsed.provider, settled, groups: results, net_filled: netFilled })

  return NextResponse.json({ ok: true, provider: parsed.provider, settled, results, net_filled: netFilled })
}
