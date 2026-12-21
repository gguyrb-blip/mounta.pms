// Reading a payout file and matching every line to a booking — the half that
// only ever reads.
//
// It lives apart from the route because the preview IS the product here: the
// desk decides from what this returns, and the decision has to be checkable
// against real statements without a login and without the risk of a write.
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
import type { createClient } from '@/lib/supabase/server'
import { payoutTotal, round2 } from '@/lib/payout-import'
import { refundedBack } from '@/lib/refund-fee'
import { bankedFromFolio } from '@/lib/folio-settlement'
import type { ParseResult, ParsedPayout, PayoutLine } from '@/lib/payout-import'

export type LineState =
  | 'ready'            // matched, nothing received yet
  | 'already'          // this booking has a payout already
  | 'unmatched'        // no booking answers to either reference
  | 'cancelled'        // matched, but the booking was cancelled — needs a human
  | 'partial'          // the file pays PART of the booking — a normal outcome
  | 'amount_differs'   // matched, but the file and the booking disagree
  | 'multiple'         // one line, several bookings — a person must choose

export interface Row {
  key: string
  state: LineState
  line: PayoutLine
  bookingId: string | null
  bookingRef: string | null
  /** Every booking the line could belong to, when there is more than one. */
  candidates?: { id: string; ref: string; status: string; total: number | null }[]
  bookingTotal: number | null
  bookingStatus: string | null
  /**
   * What to write as the booking's net, when that is not the line's own net.
   *
   * A line can settle a booking without being its whole price — a deposit was
   * taken at the desk and the gateway collected the rest. The bank received the
   * line's net, but the BOOKING earned its full price less the fee charged on
   * this line, and net drives the P&L as `gross − net`.
   */
  bookingNet?: number
  // Which branch earned this line. One Beam deposit pays for both houses at
  // once, and every cash-flow screen filters payouts by property — so a single
  // payout row carrying the lot would make one branch's money vanish from its
  // own books. The deposit is split along this on the way in.
  propertyId: string | null
  propertyName: string | null
  settledOn: string | null
  note: string | null
}

export const SOURCE: Record<string, string> = {
  beam: 'direct', booking_com: 'booking_com', trip_com: 'trip_com', airbnb: 'airbnb',
}

/** The channel's own name for the deposit, or the date standing in for one. */
const refOf = (provider: string, p: ParsedPayout) =>
  p.reference ?? (p.payoutDate ? `${provider.toUpperCase()}-${p.payoutDate}` : null)

/**
 * Divide one line's money across the bookings it covers, in proportion to what
 * each was sold for.
 *
 * The last share absorbs the rounding rather than each being rounded on its
 * own: three ways of ฿100 rounds to 33.33 three times and loses a satang, and a
 * payout that does not add up to its own lines is a payout nobody can reconcile.
 */
function shareOut(net: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0)
  // No prices to go on — an equal split is the only defensible answer.
  const w = sum > 0 ? weights : weights.map(() => 1)
  const total = sum > 0 ? sum : w.length
  const out = w.map(x => round2((net * x) / total))
  out[out.length - 1] = round2(net - out.slice(0, -1).reduce((s, v) => s + v, 0))
  return out
}

/**
 * What of a booking's price this line does NOT account for.
 *
 * A line smaller than the booking is usually a part payment — but not when the
 * rest of the money is already in the bank. SANN00100 was a ฿8,050 stay paid in
 * two pieces: ฿2,000 wired as a deposit in August, ฿6,050 through Beam in
 * October. Measured against the full price the Beam line read as a part
 * payment, so the booking stayed unpaid and ฿8,050 of banked money never
 * reached the month's cash revenue, though nothing was outstanding.
 *
 * Only money that has REACHED US counts here, which is why it reads the folio
 * rather than paid_amount. paid_amount says the guest has settled, and for an
 * OTA booking that is true the moment they pay the channel — using it would
 * have marked a booking fully banked off one instalment of a payout still
 * owed by the channel.
 */
function shortfallOn(bankedElsewhere: number, bookingTotal: number, lineGross: number): number {
  return round2(bookingTotal - lineGross - bankedElsewhere)
}

/** Every booking any line could land on. */
function everyBookingId(mRef: Map<string, { id: string }>, mOta: Map<string, { id: string }[]>): string[] {
  return [...[...mRef.values()].map(b => b.id), ...[...mOta.values()].flat().map(b => b.id)]
}

/** One bank credit, divided along the branch that earned each line. */
function splitByProperty(rows: Row[]) {
  const m = new Map<string, { propertyId: string | null; name: string; count: number; amount: number }>()
  for (const r of rows) {
    const k = r.propertyId ?? ''
    const g = m.get(k) ?? { propertyId: r.propertyId, name: r.propertyName ?? 'ไม่ระบุสาขา', count: 0, amount: 0 }
    g.count++; g.amount = round2(g.amount + r.line.net)
    m.set(k, g)
  }
  return [...m.values()].sort((a, b) => b.amount - a.amount)
}

async function matchLines(
  supabase: Awaited<ReturnType<typeof createClient>>,
  provider: string, payouts: ParsedPayout[],
): Promise<Row[][]> {
  // Every reference in the file, looked up in two queries rather than two per
  // line — a Trip.com statement runs to sixty rows and climbing.
  const refs = new Set<string>(), otas = new Set<string>()
  for (const p of payouts) for (const l of p.lines) {
    if (l.bookingRef) refs.add(l.bookingRef)
    if (l.otaReservationNo) otas.add(l.otaReservationNo)
  }
  const cols = 'id, booking_ref, ota_reservation_number, total_amount, status, payout_id, property_id, payment_status, paid_amount, extra_fees'
  const [{ data: byRef }, { data: byOta }, { data: props }] = await Promise.all([
    refs.size ? supabase.from('bookings').select(cols).in('booking_ref', [...refs]) : { data: [] },
    otas.size ? supabase.from('bookings').select(cols).in('ota_reservation_number', [...otas]) : { data: [] },
    supabase.from('properties').select('id, name'),
  ])
  const propName = new Map<string, string>((props ?? []).map((p: { id: string; name: string }) => [p.id, p.name]))
  type B = { id: string; booking_ref: string; ota_reservation_number: string | null; total_amount: number | null; status: string; payout_id: string | null; property_id: string | null; payment_status?: string | null; paid_amount?: number | null; extra_fees?: unknown }
  const mRef = new Map<string, B>(((byRef ?? []) as B[]).map(b => [b.booking_ref, b]))
  // A reservation number can name SEVERAL bookings: a dorm party books once and
  // becomes one booking per bed. A plain Map kept the last one and dropped the
  // rest silently, so a two-bed reservation settled one bed and left the other
  // sitting in the ledger for ever. Every candidate is kept and the ambiguity
  // is handed to a person.
  const mOta = new Map<string, B[]>()
  for (const b of ((byOta ?? []) as B[])) {
    const k = b.ota_reservation_number ?? ''
    if (!mOta.has(k)) mOta.set(k, [])
    mOta.get(k)!.push(b)
  }

  // BEAM: ONE LINK CAN PAY FOR SEVERAL BOOKINGS
  //
  // Two friends taking two dorm beds pay once. The link is minted with the
  // FIRST booking's ref ("SANN00738-mvjnuxn7") and Beam echoes only that back,
  // so a ฿700 line landed on one ฿350 booking and read as a disagreement,
  // while its twin sat unpaid in the ledger for ever.
  //
  // The mapping is not a guess: payment_intents.booking_ids is the list our own
  // link was created for, keyed by the very reference in the file.
  const groupAmount = new Map<string, number>()
  if (provider === 'beam' && otas.size) {
    const { data: intents } = await supabase.from('payment_intents')
      .select('partner_txn_ref, booking_id, booking_ids, amount')
      .in('partner_txn_ref', [...otas])
    const groups = new Map<string, string[]>()
    for (const it of (intents ?? []) as { partner_txn_ref: string | null; booking_id: string | null; booking_ids: string[] | null; amount: number | string | null }[]) {
      const ids = (it.booking_ids?.length ? it.booking_ids : it.booking_id ? [it.booking_id] : [])
      // One booking already matches on its own ref — nothing to expand.
      if (!it.partner_txn_ref || ids.length < 2) continue
      groups.set(it.partner_txn_ref, ids)
      groupAmount.set(it.partner_txn_ref, Number(it.amount) || 0)
    }
    if (groups.size) {
      const { data: gb } = await supabase.from('bookings').select(cols)
        .in('id', [...new Set([...groups.values()].flat())])
      const byId = new Map(((gb ?? []) as B[]).map(b => [b.id, b]))
      for (const [ref, ids] of groups) {
        const list = ids.map(id => byId.get(id)).filter(Boolean) as B[]
        if (list.length > 1) mOta.set(ref, list)
      }
    }
  }

  // Money already in the bank against these bookings, from the folio — a
  // deposit at the desk, a transfer before arrival. One query for the file.
  const bankedBefore = new Map<string, number>()
  {
    const ids = [...new Set(everyBookingId(mRef, mOta))]
    if (ids.length) {
      const { data: setts } = await supabase.from('folio_transactions')
        .select('booking_id, type, amount').eq('kind', 'settlement').in('booking_id', ids)
      const byBooking = new Map<string, { type: string; amount: number }[]>()
      for (const t of (setts ?? []) as { booking_id: string; type: string; amount: number }[]) {
        const a = byBooking.get(t.booking_id) ?? []
        a.push(t); byBooking.set(t.booking_id, a)
      }
      for (const [id, rows2] of byBooking) bankedBefore.set(id, bankedFromFolio(rows2))
    }
  }
  const bankedOf = (id: string) => bankedBefore.get(id) ?? 0

  // When were the already-settled ones received? Shown so the desk can see the
  // file and the ledger agreeing rather than just being told "already".
  const settledIds = new Set<string>()
  const everyBooking = [...mRef.values(), ...[...mOta.values()].flat()]
  for (const b of everyBooking) if (b.payout_id) settledIds.add(b.payout_id)
  const { data: prev } = settledIds.size
    ? await supabase.from('payouts').select('id, payout_date, amount').in('id', [...settledIds])
    : { data: [] }
  const prevById = new Map((prev ?? []).map(p => [p.id, p]))

  // Parallel to `payouts`, so a group and its rows never drift apart.
  const out: Row[][] = []
  payouts.forEach((p, gi) => {
    const rows: Row[] = []

    // ── What rate is this file paying? ──────────────────────────────────
    //
    // Read off the file itself rather than assumed, so it needs no knowledge of
    // anyone's contract and follows it when it changes. Every line that lands
    // on exactly one booking gives a net-to-gross ratio; the median of those is
    // what this deposit is paying. In the Trip.com statement this was learnt
    // from, every single-bed line is ฿275.53 against a ฿344.41 booking — 0.800
    // every time.
    //
    // It exists to answer one question: does a line that covers SEVERAL
    // bookings cover ALL of them? ฿551.06 over ฿688.82 of bookings is 0.800 and
    // plainly does. Had one of the beds been cancelled and refunded, the same
    // ฿551.06 over three bookings would read 0.533 — nothing like the rate —
    // and the line goes back to a person instead of being split three ways.
    const rates: number[] = []
    for (const l of p.lines) {
      if (l.isRefund || l.net <= 0 || !l.otaReservationNo) continue
      const hits = mOta.get(l.otaReservationNo) ?? []
      const only = hits.length === 1 ? hits[0] : (hits.length === 0 && l.bookingRef ? mRef.get(l.bookingRef) : null)
      const t = only?.total_amount == null ? 0 : Number(only.total_amount)
      if (t > 0) rates.push(l.net / t)
    }
    rates.sort((a, b) => a - b)
    const rate = rates.length ? rates[Math.floor(rates.length / 2)] : null

    p.lines.forEach((line, i) => {
      // ONE KEY MATCHES: THE CHANNEL'S OWN RESERVATION NUMBER.
      //
      // Our bookings.ota_reservation_number against the file's Reservation no.
      // Nothing a person typed is a key here, because a typed number is a note
      // about a booking rather than an identifier of it: Trip.com's
      // "Confirmation no." is keyed into the extranet by an admin, and in the
      // file this was learnt from reservation 1433813599967581 claimed
      // SANN00123 — a cancelled DIRECT booking for a different guest in April
      // 2027, while the reservation number itself pointed correctly at
      // SANN00124. It is carried as statedRef and cross-checked below.
      //
      // bookingRef stays a key for exactly one case, and it is not a typed one:
      // Beam echoes back the reference OUR OWN payment link was minted with.
      const byOtaHits = line.otaReservationNo ? (mOta.get(line.otaReservationNo) ?? []) : []
      const byRef = line.bookingRef ? mRef.get(line.bookingRef) : null

      const b = byOtaHits.length === 1 ? byOtaHits[0]
        : (byOtaHits.length === 0 ? byRef ?? null : null)

      // The file's own claim about which booking this is, checked against the
      // booking its reservation number actually names. A mismatch is not ours
      // to fix — it lives in the channel's extranet — so it is reported on the
      // row so somebody can go and correct it there.
      const stated = line.statedRef ?? null
      const misstated = !!stated && !!b && b.booking_ref !== stated
      // Stable between the preview and the confirm — the browser sends these
      // back to say which lines to settle.
      const key = `${refOf(provider, p) ?? `g${gi}`}#${i}`
      if (byOtaHits.length > 1) {
        // One payment, several bookings — the ordinary shape of a dorm. A party
        // books once and becomes one booking per bed, so the money covers all
        // of them. Naming one in Confirmation no. does NOT make it the only
        // one: reservation 1622929705391528 says SANN00165, and its ฿551.06 is
        // 80% of SANN00165 AND SANN00166 together. Settling the named one would
        // have overstated it and stranded its twin in the ledger for ever.
        //
        // For a hostel this is the common case, not an edge, so it is settled
        // whole where the money says it covers the whole party — and only then.
        // Every booking it covers is banked, so the file and the ledger agree.
        // Saying "needs a decision" on a re-upload of a finished statement
        // teaches the desk to ignore the warning that matters.
        if (byOtaHits.every(x => x.payout_id)) {
          const p0 = prevById.get(byOtaHits[0].payout_id!)
          rows.push({
            key, state: 'already', line, bookingId: null, bookingRef: null,
            bookingTotal: null, bookingStatus: null,
            propertyId: byOtaHits[0].property_id,
            propertyName: byOtaHits[0].property_id ? (propName.get(byOtaHits[0].property_id) ?? null) : null,
            settledOn: p0 ? `${p0.payout_date} ฿${Number(p0.amount).toLocaleString()}` : null,
            candidates: byOtaHits.map(x => ({
              id: x.id, ref: x.booking_ref, status: x.status,
              total: x.total_amount == null ? null : Number(x.total_amount),
            })),
            note: `รับเงินเข้าบัญชีไปแล้วครบทั้ง ${byOtaHits.length} รายการ (${byOtaHits.map(x => x.booking_ref).join(', ')})`,
          })
          return
        }

        const totals = byOtaHits.map(x => (x.total_amount == null ? 0 : Number(x.total_amount)))
        const sumTotals = totals.reduce((s, t) => s + t, 0)
        const implied = sumTotals > 0 ? line.net / sumTotals : null
        const blocked = byOtaHits.find(x => x.payout_id) ?? byOtaHits.find(x => x.status === 'cancelled')
        // A Beam group needs no rate guess: the link states what it charged,
        // and our own fee varies per payment method anyway (PromptPay is free,
        // a card is 1.8–3.5%), so the median rate the OTA path learns says
        // nothing here. Charged == sum of the bookings == what the file paid
        // is proof the money covers all of them.
        const charged = line.otaReservationNo ? groupAmount.get(line.otaReservationNo) ?? null : null
        const exactGroup = charged != null && sumTotals > 0
          && Math.abs(charged - sumTotals) <= 0.01
          && line.gross != null && Math.abs(line.gross - charged) <= 0.01
        // Every test has to pass. Each one is a way the split could be wrong,
        // and being wrong here moves real money onto the wrong booking.
        const splittable = !line.isRefund && line.net > 0 && !blocked
          && (exactGroup || (rate != null && implied != null && Math.abs(implied - rate) <= 0.01))

        if (splittable) {
          const shares = shareOut(line.net, totals)
          byOtaHits.forEach((x, j) => {
            const prevP = x.payout_id ? prevById.get(x.payout_id) : null
            rows.push({
              // Its own key, so a person can still untick one of them.
              key: `${key}.${j}`,
              state: 'ready',
              line: { ...line, net: shares[j] },
              bookingId: x.id, bookingRef: x.booking_ref,
              bookingTotal: x.total_amount == null ? null : Number(x.total_amount),
              bookingStatus: x.status,
              propertyId: x.property_id,
              propertyName: x.property_id ? (propName.get(x.property_id) ?? null) : null,
              settledOn: prevP ? `${prevP.payout_date} ฿${Number(prevP.amount).toLocaleString()}` : null,
              note: `แบ่งจากเงินก้อนเดียว ฿${line.net.toFixed(2)} ของเลขอ้างอิง ${line.otaReservationNo} `
                + `ที่ครอบคลุม ${byOtaHits.length} รายการ (${byOtaHits.map(y => y.booking_ref).join(', ')})`
                + (x.status === 'no_show' ? ' · ผู้เข้าพักไม่มา — ช่องทางจ่ายตามเงื่อนไข' : ''),
            })
          })
          return
        }

        rows.push({
          key, state: 'multiple', line, bookingId: null, bookingRef: null,
          bookingTotal: null, bookingStatus: null, settledOn: null,
          propertyId: null, propertyName: null,
          candidates: byOtaHits.map(x => ({
            id: x.id, ref: x.booking_ref, status: x.status,
            total: x.total_amount == null ? null : Number(x.total_amount),
          })),
          note: `เลขจองของช่องทางนี้ผูกกับ ${byOtaHits.length} รายการ (${byOtaHits.map(x => x.booking_ref).join(', ')}) — `
            + (blocked
              ? `แบ่งเงินอัตโนมัติไม่ได้เพราะ ${blocked.booking_ref} ${blocked.payout_id ? 'รับเงินไปแล้ว' : 'ถูกยกเลิก'} — ตรวจแล้วรับเงินเองในตารางด้านล่าง`
              : implied != null && rate != null
                ? `ยอดไม่สอดคล้อง — เงินก้อนนี้เป็น ${(implied * 100).toFixed(1)}% ของราคารวม แต่รายการอื่นในไฟล์จ่าย ${(rate * 100).toFixed(1)}% `
                  + 'อาจไม่ได้ครอบคลุมทุกรายการ ตรวจแล้วรับเงินเองในตารางด้านล่าง'
                : 'เทียบยอดไม่ได้ ตรวจแล้วรับเงินเองในตารางด้านล่าง'),
        })
        return
      }
      if (!b) {
        rows.push({ key, state: 'unmatched', line, bookingId: null, bookingRef: null,
          bookingTotal: null, bookingStatus: null, settledOn: null,
          propertyId: null, propertyName: null,
          note: stated
            ? `ไม่พบการจองที่ผูกกับเลขจอง ${line.otaReservationNo} — ไฟล์ระบุ Confirmation no. ว่า ${stated} `
              + 'แต่ช่องนี้แอดมินกรอกเอง จึงไม่ใช้จับคู่ ตรวจว่าเลขจองของช่องทางตรงกับในระบบหรือไม่'
            : 'ไม่พบการจองที่ตรงกับเลขอ้างอิงนี้' })
        return
      }
      const prevPayout = b.payout_id ? prevById.get(b.payout_id) : null
      const base = {
        key, line, bookingId: b.id, bookingRef: b.booking_ref,
        // What the channel charged: a partial refund we paid back ourselves
        // lowered the booking's total, not the channel's line.
        bookingTotal: b.total_amount == null ? null : round2(Number(b.total_amount) + refundedBack(b.extra_fees)),
        bookingStatus: b.status,
        propertyId: b.property_id,
        propertyName: b.property_id ? (propName.get(b.property_id) ?? null) : null,
        settledOn: prevPayout ? `${prevPayout.payout_date} ฿${Number(prevPayout.amount).toLocaleString()}` : null,
      }
      // Appended to whatever the row says anyway — the match is sound (it came
      // from the channel's own number), but the extranet holds a wrong note
      // that will keep producing confusing files until someone fixes it there.
      const mis = misstated
        ? `⚠ Confirmation no. ในไฟล์เป็น ${stated} ซึ่งไม่ตรง — เลขจองของช่องทางชี้มาที่ ${b.booking_ref} · แก้ใน extranet ของ Trip.com ด้วย`
        : null
      const withMis = (n: string | null) => [n, mis].filter(Boolean).join(' · ') || null

      if (b.payout_id) {
        rows.push({ ...base, state: 'already', note: withMis('รับเงินเข้าบัญชีไปแล้ว') })
      } else if (b.status === 'cancelled' && b.payment_status === 'refunded' && Number(b.paid_amount) > 0) {
        // Cancelled AND refunded from our own account through the refund
        // button: the desk has already said what happened. The channel's money
        // is ours to bank — we paid the guest back ourselves — and the gap
        // between gross and this net is the fee the channel kept.
        rows.push({ ...base, state: 'ready',
          note: withMis('คืนเงินลูกค้าจากบัญชีบริษัทแล้ว — รับเงินช่องทางเข้าบัญชีตามปกติ ส่วนต่างเป็นค่าธรรมเนียม') })
      } else if (b.status === 'cancelled') {
        // A cancelled booking in a payout file is one of two different things —
        // a cancellation fee we are owed, or money about to be clawed back.
        // SANN00315 was paid, cancelled, then refunded by hand through the
        // company bank, and nothing in the system knew. Only a person can tell
        // those apart, so this one stops here.
        rows.push({ ...base, state: 'cancelled',
          note: withMis('การจองถูกยกเลิก แต่ช่องทางจ่ายเงินมาแล้ว — ตรวจว่าคืนเงินหรือยัง') })
      } else if (!line.isRefund && base.bookingTotal != null && line.gross != null
                 && line.gross < base.bookingTotal - 0.01
                 && shortfallOn(bankedOf(b.id), base.bookingTotal, line.gross) > 0.01) {
        // The file pays LESS than the booking is worth. That is not a
        // disagreement, it is a part payment, and it is ordinary: SANN00451
        // paid one night through the link and handed over the other two at the
        // desk. Refusing it left the money the channel really did send sitting
        // in the City Ledger with nothing to clear it.
        //
        // It settles for what the file says and no more. The booking is NOT
        // marked paid and its net is NOT written — net drives the fee line in
        // P&L as `gross − net`, so writing 374.65 against a ฿1,080 booking
        // would report a ฿705 payment fee on a ฿5.35 one.
        const rest = round2(base.bookingTotal - line.gross)
        rows.push({ ...base, state: 'partial',
          note: withMis(`จ่ายบางส่วน — ไฟล์ ฿${line.gross.toFixed(2)} จากยอดเต็ม ฿${base.bookingTotal.toFixed(2)} · เหลือค้าง ฿${rest.toFixed(2)} ที่ต้องรับทางอื่น`) })
      } else if (!line.isRefund && base.bookingTotal != null && line.gross != null
                 && line.gross > base.bookingTotal + 0.01) {
        // More than the booking is worth: that is a real disagreement, and
        // nothing here should guess which figure is the right one.
        //
        // LESS than the booking is worth no longer lands here. It is either a
        // part payment (the branch above, which checks what is still owed) or a
        // booking already part-settled by a deposit — and that one is finished,
        // so it falls through to 'ready' below.
        rows.push({ ...base, state: 'amount_differs',
          note: withMis(`ไฟล์บอกยอดขาย ฿${line.gross.toFixed(2)} แต่ในระบบ ฿${base.bookingTotal.toFixed(2)}`) })
      } else {
        // Settled by this line, but the line is not the whole price — a deposit
        // paid the rest. The booking's net is its own price less the fee this
        // line was charged; the line's net is what the bank received.
        const partPaid = base.bookingTotal != null && line.gross != null
          && line.gross < base.bookingTotal - 0.01
        const bookingNet = partPaid && line.gross != null && base.bookingTotal != null
          ? round2(base.bookingTotal - (line.gross - line.net))
          : undefined

        // A no-show the channel is paying for is an ordinary outcome, not a
        // problem: the room was held, nobody came, and the terms kept the
        // money. The file IS the evidence — a channel reclaiming it would not
        // have put the line in its own payout. So it settles like any other,
        // and says what it is on the row rather than needing to be looked up.
        rows.push({
          ...base, state: 'ready', bookingNet,
          note: withMis(
            b.status === 'no_show' ? 'ผู้เข้าพักไม่มา — ช่องทางจ่ายตามเงื่อนไข เก็บเงินได้ตามปกติ'
            : partPaid && base.bookingTotal != null && line.gross != null
              ? `ปิดยอดครบแล้ว — ไฟล์ ฿${line.gross.toFixed(2)} + ที่รับไว้ก่อนหน้า ฿${round2(base.bookingTotal - line.gross).toFixed(2)} = ยอดเต็ม ฿${base.bookingTotal.toFixed(2)}`
            : null),
        })
      }
    })
    out.push(rows)
  })
  return out
}
/** The preview the desk decides from. Reads only. */
export async function buildPreview(
  supabase: Awaited<ReturnType<typeof createClient>>,
  parsed: ParseResult,
) {
  const matched = await matchLines(supabase, parsed.provider, parsed.payouts)

  // The channel's own deposit ids that we have already banked.
  const refs = parsed.payouts.map(p => refOf(parsed.provider, p)).filter(Boolean) as string[]
  const { data: seen } = refs.length
    ? await supabase.from('payouts').select('reference, payout_date, amount').in('reference', refs)
    : { data: [] }
  const seenRef = new Map((seen ?? []).map(p => [p.reference, p]))

  return parsed.payouts.map((p, i) => {
    const reference = refOf(parsed.provider, p)
    const rows = matched[i] ?? []
    const dup = reference ? seenRef.get(reference) : null
    return {
      // Same string the row keys are built from, so the browser can send a
      // date back for exactly this deposit.
      key: reference ?? `g${i}`,
      reference,
      payoutDate: p.payoutDate,
      statedTotal: p.statedTotal,
      fileTotal: payoutTotal(p),
      readyTotal: round2(rows.filter(r => r.state === 'ready').reduce((s, r) => s + r.line.net, 0)),
      alreadySeen: dup ? `${dup.payout_date} ฿${Number(dup.amount).toLocaleString()}` : null,
      // What the desk will see land in each branch's books — shown before
      // confirming, because one bank credit becoming two entries is surprising
      // unless it was said in advance.
      byProperty: splitByProperty(rows.filter(r => r.state === 'ready')),
      rows,
    }
  })
}

export type PreviewGroup = Awaited<ReturnType<typeof buildPreview>>[number]

/** One payout record to insert, and the bookings it clears. */
export interface PlannedPayout {
  propertyId: string | null
  propertyName: string | null
  amount: number
  /**
   * bookingId → the net to record against it, which booking that is, and
   * whether the file only covers PART of what the booking is worth.
   */
  bookings: Map<string, { ref: string; net: number; partial: boolean; gross: number; bookingNet?: number }>
}

/**
 * Turn the lines a person ticked into the writes to make. Pure, so the two
 * things that are easy to get wrong here can be checked without a database:
 *
 *   · One deposit covering both houses becomes one payout EACH, because every
 *     cash-flow screen filters payouts by property and a single combined row
 *     would erase one branch's money from its own books.
 *   · A shortened stay arrives as two lines against ONE booking — the full
 *     charge and a negative refund. Writing them one at a time books the gross
 *     as revenue and drops the refund, so a booking's lines are summed first
 *     and written once.
 */
export function planWrites(take: Row[]): PlannedPayout[] {
  const branches = new Map<string, Row[]>()
  for (const r of take) {
    const k = r.propertyId ?? ''
    if (!branches.has(k)) branches.set(k, [])
    branches.get(k)!.push(r)
  }
  return [...branches.entries()].map(([pid, rows]) => {
    const bookings = new Map<string, { ref: string; net: number; partial: boolean; gross: number; bookingNet?: number }>()
    for (const r of rows) {
      const at = bookings.get(r.bookingId!)
      bookings.set(r.bookingId!, {
        ref: r.bookingRef ?? r.bookingId!,
        net: round2((at?.net ?? 0) + r.line.net),
        // Set only where the line settles a booking it does not wholly pay for.
        bookingNet: r.bookingNet ?? at?.bookingNet,
        // A part payment joins the payout — the money did arrive — but must not
        // mark the booking paid or write its net. One partial line in a booking
        // makes the whole booking partial: the rest is still owed either way.
        partial: (at?.partial ?? false) || r.state === 'partial',
        gross: round2((at?.gross ?? 0) + (r.line.gross ?? r.line.net)),
      })
    }
    return {
      propertyId: pid || null,
      propertyName: rows[0].propertyName,
      amount: round2(rows.reduce((s, r) => s + r.line.net, 0)),
      bookings,
    }
  })
}
