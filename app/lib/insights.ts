// lib/insights — the numbers behind the Business Review and the Manager Report.
//
// Both screens ask the same questions of the same records, so they ask them
// here once. Every rule this file applies already existed somewhere in the
// codebase; none of them is invented for the dashboards:
//
//   what counts as a stay      lib/booking-status  (NOT_REVENUE, isRevenue)
//   what counts as a unit      lib/sellable-units  (a dorm sells per bed)
//   what counts as a cost      lib/expense-categories (isOperating)
//   what counts as receivable  the City Ledger rule in /api/admin/accounting
//
// TWO REVENUE BASES, DELIBERATELY
//
// A month has two honest revenue figures and they are not the same number:
//
//   per night   a stay's value spread over the nights slept, so a stay
//               crossing month end is split. This is the OPERATING view, and
//               the only basis on which occupancy, ADR and RevPAR mean
//               anything — the nights are in the month, so the money must be.
//   at checkout the whole stay recognised on the day the guest leaves, which
//               is what /admin/accounting and the financial statements use.
//
// Both are returned on every month. The Business Review reads the per-night
// figure, the Manager Report's P&L reads the check-out figure so it ties to
// the accounts, and each screen says which it is showing. Picking one silently
// would have made the same month read two different ways in one admin.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { NOT_REVENUE, isRevenue } from '@/lib/booking-status'
import { EXPENSE_LABEL, isOperating } from '@/lib/expense-categories'
import { sellableUnits } from '@/lib/sellable-units'
import { guestDisplayName } from '@/lib/guest-name'
import { isGivenAway, compValueOf, loadComps } from '@/lib/complimentary'
import { refundFees, feesIn } from '@/lib/refund-fee'

const num = (v: unknown) => Number(v) || 0
const r0 = (n: number) => Math.round(n)
const r1 = (n: number) => Math.round(n * 10) / 10
const ym = (d: string) => String(d).slice(0, 7)
const daysIn = (m: string) => { const [y, o] = m.split('-').map(Number); return new Date(y, o, 0).getDate() }
const dayDiff = (a: string, b: string) =>
  Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000)
/** Each night of a stay, as YYYY-MM-DD. Check-out night is not slept. */
function nightsOf(inD: string, outD: string): string[] {
  const out: string[] = []
  const n = Math.max(0, dayDiff(inD, outD))
  for (let i = 0; i < Math.min(n, 400); i++) {
    out.push(new Date(Date.parse(inD + 'T00:00:00Z') + i * 86400000).toISOString().slice(0, 10))
  }
  return out
}

/** PostgREST answers with at most 1000 rows whatever limit it is given. */
async function readAll(supabase: any, table: string, select: string, tune?: (q: any) => any) {
  const rows: any[] = []
  for (;;) {
    let q = supabase.from(table).select(select).range(rows.length, rows.length + 999)
    if (tune) q = tune(q)
    const { data, error } = await q
    if (error) throw new Error(`${table}: ${error.message}`)
    rows.push(...(data ?? []))
    if ((data ?? []).length < 1000 || rows.length > 100_000) return rows
  }
}

export interface MonthRow {
  m: string
  /** Revenue spread over the nights slept — the basis for occ/ADR/RevPAR. */
  rev: number
  /** Revenue recognised at check-out — the basis the accounts use. */
  revAccrual: number
  /** Nights slept in — occupancy's numerator. A no-show is not one of these. */
  nights: number
  /** Nights we were paid for — ADR's denominator. A no-show IS one of these. */
  soldNights: number
  /** Nights given away (barter, VIP, goodwill), and what they would have sold for. */
  compNights: number
  compValue: number
  bookings: number
  cap: number
  occ: number
  adr: number
  revpar: number
  /** Operating cost only; a refundable deposit is not here. */
  expense: number
  /**
   * What the channel and the gateway kept — commission (gross − net) plus the
   * fee on a refunded Beam payment.
   *
   * It is a real cost of the month's revenue and /admin/accounting has always
   * charged it. Leaving it out while showing revenue at its full selling price
   * reported a margin the business never earned: October read 56.7% against
   * the accounts' 50.4%.
   */
  channelCost: number
  /** Capital money out — refundable deposits. Cash, but not a cost. */
  deposit: number
  net: number
  margin: number
  future: boolean
  current: boolean
}

export interface Bucket { k: string; v: number; pct: number }

export interface PropertyInsights {
  id: string
  name: string
  type: string
  sellable: number
  opened: string | null
  months: MonthRow[]
  expenses: { d: string; cat: string; catKey: string; amt: number; vendor: string; by: string; note: string }[]
  rooms: { k: string; units: number; bk: number; nights: number; soldNights: number; rev: number; adr: number; future: boolean }[]
  sources: Bucket[]
  nats: Bucket[]
  los: Bucket[]
  lead: Bucket[]
  avgLos: number
  avgLead: number
  payouts: Bucket[]
  receivable: number
  returning: ReturningInsights
}

export interface ReturningInsights {
  guests: number
  returners: number
  pct: number
  returnStays: number
  extensions: number
  extGuests: number
  medianGap: number
  gapBuckets: { k: string; v: number }[]
  retRev: number
  totRev: number
  revPct: number
  ltvRet: number
  ltvOne: number
  byChannel: { k: string; g: number; r: number; pct: number }[]
  byNat: { k: string; g: number; r: number; pct: number }[]
  flow: { k: string; v: number }[]
  months: { m: string; n: number; r: number }[]
  top: { name: string; nat: string; visits: number; rows: number; ext: number; spend: number; first: string; last: string; srcs: string[] }[]
}

export interface InsightsData {
  today: string
  thisMonth: string
  properties: PropertyInsights[]
  directors: { k: string; owed: number }[]
  generatedAt: string
}

const SRC: Record<string, string> = {
  trip_com: 'Trip.com', booking_com: 'Booking.com', airbnb: 'Airbnb',
  direct: 'Direct', walk_in: 'Walk-in', agoda: 'Agoda', expedia: 'Expedia',
}
const srcName = (s: unknown) => SRC[String(s ?? '')] ?? (s ? String(s) : '—')

/** Nationality is stored as an ISO code on some records and a country name on
 *  others. Neither is wrong; they just cannot be counted together. */
const NAT_ALIAS: Record<string, string> = {
  MALAYSIAN: 'MYS', MALAYSIA: 'MYS', THAI: 'THA', THAILAND: 'THA',
  CHINESE: 'CHN', CHINA: 'CHN', SINGAPOREAN: 'SGP', SINGAPORE: 'SGP',
  AMERICAN: 'USA', JAPANESE: 'JPN', BRITISH: 'GBR',
}
const natCode = (n: unknown) => {
  const s = String(n ?? '').trim().toUpperCase()
  if (!s) return '—'
  return NAT_ALIAS[s] ?? (s.length === 3 ? s : s.slice(0, 12))
}

const bucketise = (counts: Map<string, number>, order?: string[]): Bucket[] => {
  const t = [...counts.values()].reduce((a, b) => a + b, 0)
  const out = [...counts].map(([k, v]) => ({ k, v, pct: t ? r1(v / t * 100) : 0 }))
  return order
    ? out.sort((a, b) => order.indexOf(a.k) - order.indexOf(b.k))
    : out.sort((a, b) => b.v - a.v)
}

const LOS_ORDER = ['1 night', '2 nights', '3 nights', '4–6 nights', '7+ nights']
const losBucket = (n: number) => n <= 1 ? LOS_ORDER[0] : n === 2 ? LOS_ORDER[1]
  : n === 3 ? LOS_ORDER[2] : n <= 6 ? LOS_ORDER[3] : LOS_ORDER[4]
const LEAD_ORDER = ['Same day', '1–3 days', '4–7 days', '8–15 days', '16–30 days', '31+ days']
const leadBucket = (d: number) => d <= 0 ? LEAD_ORDER[0] : d <= 3 ? LEAD_ORDER[1]
  : d <= 7 ? LEAD_ORDER[2] : d <= 15 ? LEAD_ORDER[3] : d <= 30 ? LEAD_ORDER[4] : LEAD_ORDER[5]

export async function buildInsights(supabase: any, todayStr?: string): Promise<InsightsData> {
  const today = todayStr ?? new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
  const thisMonth = ym(today)

  // Empty until migration 081 is run — see lib/complimentary.
  const comps = await loadComps(supabase)
  // Beam's fee on a payment we refunded ourselves — a cost with no expense row.
  const refunds = await refundFees(supabase).catch(() => [])

  const [props, bookings, expenses, payouts, cash, guests, rooms, beds] = await Promise.all([
    readAll(supabase, 'properties', 'id, name, slug, property_type'),
    readAll(supabase, 'bookings',
      'id, booking_ref, guest_id, property_id, room_id, bed_id, booking_source, status, payment_status, ' +
      'check_in_date, check_out_date, nights, num_guests, total_amount, net_amount, paid_amount, payout_id, created_at',
      q => q.not('status', 'in', NOT_REVENUE)),
    readAll(supabase, 'expenses', 'property_id, date, category, amount, vendor, note, paid_by'),
    readAll(supabase, 'payouts', 'property_id, payout_date, amount, source'),
    readAll(supabase, 'cash_entries', 'direction, amount, director'),
    readAll(supabase, 'guests', 'id, full_name, nationality'),
    readAll(supabase, 'rooms', 'id, property_id, room_number, type'),
    readAll(supabase, 'beds', 'id, room_id'),
  ])

  const G = new Map(guests.map((g: any) => [g.id, g]))
  const ROOM = new Map(rooms.map((r: any) => [r.id, r]))
  const BED_ROOM = new Map(beds.map((b: any) => [b.id, b.room_id]))
  const sellable = new Map<string, number>()
  for (const p of props) sellable.set(p.id, await sellableUnits(supabase, p.id))

  const stays = bookings.filter(isRevenue)

  // City Ledger, exactly as /api/admin/accounting defines it: money already
  // taken that has not reached the bank. payout_id is the fact that settles
  // it — payment_status is recomputed from the folio and flips back.
  const receivableOf = (pid: string) => stays
    .filter((b: any) => b.property_id === pid
      && b.payment_status === 'paid_online' && !b.payout_id
      && (b.check_in_date <= today || b.status === 'open_date'))
    .reduce((a: number, b: any) => a + Math.max(0, b.net_amount != null ? num(b.net_amount) : num(b.total_amount)), 0)

  const out: PropertyInsights[] = []
  for (const p of props) {
    const mine = stays.filter((b: any) => b.property_id === p.id)
    const myExp = expenses.filter((e: any) => e.property_id === p.id)
    const myIds = new Set(mine.map((b: any) => b.id))
    const seats = sellable.get(p.id) ?? 0

    // Months. Per-night revenue first, then the check-out basis beside it.
    const M = new Map<string, MonthRow>()
    const touch = (m: string): MonthRow => {
      let r = M.get(m)
      if (!r) M.set(m, r = { m, rev: 0, revAccrual: 0, nights: 0, soldNights: 0, compNights: 0, compValue: 0, bookings: 0, cap: 0, occ: 0,
        adr: 0, revpar: 0, expense: 0, channelCost: 0, deposit: 0, net: 0, margin: 0, future: m > thisMonth, current: m === thisMonth })
      return r
    }
    for (const b of mine) {
      const ns = nightsOf(b.check_in_date, b.check_out_date)
      const per = ns.length ? num(b.total_amount) / ns.length : 0
      // Sold and slept-in are different sets of nights, and each figure needs
      // its own: a giveaway was slept in but not sold, a no-show was sold but
      // not slept in. Counting them as one set mis-states ADR and occupancy in
      // opposite directions.
      const sold = !isGivenAway(b, comps)
      const slept = b.status !== 'no_show'
      const compPer = ns.length ? compValueOf(b, comps) / ns.length : 0
      // The channel's cut rides with the revenue it was taken from, night for
      // night — the same split, so the margin on a stay crossing month end is
      // right on both sides of the boundary.
      const comm = Math.max(0, num(b.total_amount) - (b.net_amount != null ? num(b.net_amount) : num(b.total_amount)))
      const commPer = ns.length ? comm / ns.length : 0
      for (const d of ns) {
        const r = touch(ym(d))
        r.rev += per
        r.channelCost += commPer
        if (slept) r.nights++
        if (sold) r.soldNights++
        else { r.compNights++; r.compValue += compPer }
      }
      touch(ym(b.check_in_date)).bookings++
      touch(ym(b.check_out_date)).revAccrual += num(b.total_amount)
    }
    for (const e of myExp) {
      const r = touch(ym(e.date))
      if (isOperating(e.category)) r.expense += num(e.amount)
      else r.deposit += num(e.amount)
    }
    // A refunded Beam payment still cost Beam's fee — see lib/refund-fee. Booked
    // to the month the stay ended, which is how /admin/accounting books it.
    for (const f of refunds.filter((x: any) => myIds.has(x.id))) {
      touch(ym(f.check_out_date)).channelCost += f.fee
    }
    const months = [...M.values()].sort((a, b) => a.m < b.m ? -1 : 1)
    // A property is charged capacity only from the month it opened — the one
    // with its first stay or its first bill. Charging Thungsao's twelve beds
    // for months before the lease began reported a failure to sell rooms that
    // did not exist.
    const opened = months.find(m => m.nights > 0 || m.expense > 0 || m.deposit > 0)?.m ?? null
    for (const r of months) {
      r.cap = opened && r.m >= opened ? seats * daysIn(r.m) : 0
      r.occ = r.cap ? r1(r.nights / r.cap * 100) : 0
      r.adr = r.soldNights ? r0(r.rev / r.soldNights) : 0
      r.revpar = r.cap ? r0(r.rev / r.cap) : 0
      r.rev = r0(r.rev); r.revAccrual = r0(r.revAccrual)
      r.expense = r0(r.expense); r.channelCost = r0(r.channelCost)
      r.deposit = r0(r.deposit); r.compValue = r0(r.compValue)
      r.net = r.rev - r.expense - r.channelCost
      r.margin = r.rev ? r1(r.net / r.rev * 100) : 0
    }

    // Room mix. A dorm sells beds, but ten beds are one product to sell, so
    // they are counted together — "Bed 104 outsold Bed 107" is not a finding.
    const roomKey = (b: any) => {
      const rm = ROOM.get(b.room_id) ?? ROOM.get(BED_ROOM.get(b.bed_id) ?? '')
      if (b.bed_id) return { k: 'Dorm bed', u: b.bed_id as string }
      if (!rm) return { k: 'Unassigned', u: 'none' }
      // room_number is the saleable name the channels show ("Family Room with
      // Private Bathroom", "WHOLE"), not a numeral.
      const label = String(rm.room_number ?? rm.type ?? 'Room')
      return { k: label === 'WHOLE' ? 'Whole house' : label, u: rm.id as string }
    }
    const RM = new Map<string, { k: string; units: Set<string>; bk: number; nights: number; soldNights: number; rev: number; future: boolean }>()
    for (const b of mine) {
      const { k, u } = roomKey(b)
      const future = b.check_in_date > today
      const id = k + (future ? '|f' : '|s')
      let o = RM.get(id)
      if (!o) RM.set(id, o = { k, units: new Set(), bk: 0, nights: 0, soldNights: 0, rev: 0, future })
      const n = num(b.nights) || nightsOf(b.check_in_date, b.check_out_date).length
      o.units.add(u); o.bk++; o.nights += n
      if (!isGivenAway(b, comps)) o.soldNights += n
      o.rev += num(b.total_amount)
    }

    // Demand mix, over stays that have begun — a forward booking has not told
    // us anything about who actually came.
    const begun = mine.filter((b: any) => b.check_in_date <= today)
    const cnt = (rows: any[], f: (b: any) => string) => {
      const m = new Map<string, number>()
      for (const b of rows) m.set(f(b), (m.get(f(b)) ?? 0) + 1)
      return m
    }
    const leadDays = (b: any) => b.created_at
      ? Math.max(0, dayDiff(String(b.created_at).slice(0, 10), b.check_in_date)) : 0

    const pay = new Map<string, number>()
    for (const po of payouts.filter((x: any) => x.property_id === p.id)) {
      const k = srcName(po.source)
      pay.set(k, (pay.get(k) ?? 0) + num(po.amount))
    }

    out.push({
      id: p.id, name: p.name, type: p.property_type ?? 'house', sellable: seats, opened, months,
      expenses: myExp
        .sort((a: any, b: any) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0)
        .map((e: any) => ({ d: e.date, cat: EXPENSE_LABEL[e.category] ?? e.category, catKey: e.category,
          amt: num(e.amount), vendor: e.vendor ?? '', by: e.paid_by ?? 'bank', note: e.note ?? '' })),
      rooms: [...RM.values()].map(o => ({ k: o.k, units: o.units.size, bk: o.bk, nights: o.nights,
        soldNights: o.soldNights,
        rev: r0(o.rev), adr: o.soldNights ? r0(o.rev / o.soldNights) : 0, future: o.future }))
        .sort((a, b) => b.rev - a.rev),
      sources: bucketise(cnt(begun, b => srcName(b.booking_source))),
      nats: bucketise(cnt(begun, b => natCode(G.get(b.guest_id)?.nationality))),
      los: bucketise(cnt(begun, b => losBucket(num(b.nights))), LOS_ORDER),
      lead: bucketise(cnt(begun, b => leadBucket(leadDays(b))), LEAD_ORDER),
      avgLos: begun.length ? r1(begun.reduce((a: number, b: any) => a + num(b.nights), 0) / begun.length) : 0,
      avgLead: begun.length ? r1(begun.reduce((a: number, b: any) => a + leadDays(b), 0) / begun.length) : 0,
      payouts: bucketise(pay),
      receivable: r0(receivableOf(p.id)),
      returning: returningFor(mine, G, today),
    })
  }

  // What the directors have put in and not yet taken back.
  const owed = new Map<string, number>()
  for (const e of expenses) {
    const by = String(e.paid_by ?? 'bank')
    if (by && by !== 'bank') owed.set(by, (owed.get(by) ?? 0) + num(e.amount))
  }
  for (const c of cash) {
    if (c.director && c.direction === 'out') {
      owed.set(String(c.director), (owed.get(String(c.director)) ?? 0) - num(c.amount))
    }
  }

  return {
    today, thisMonth,
    properties: out.sort((a, b) => (a.opened ?? '9999') < (b.opened ?? '9999') ? -1 : 1),
    directors: [...owed].filter(([, v]) => Math.round(v) !== 0)
      .map(([k, v]) => ({ k, owed: r0(v) })).sort((a, b) => b.owed - a.owed),
    generatedAt: new Date().toISOString(),
  }
}

/**
 * Returning guests.
 *
 * A return is a check-in at least one day after that guest's previous
 * check-out. The loose reading — any second booking row for the same guest —
 * doubles the rate, because a one-night guest who extends writes a second row,
 * and a party booking two beds writes two rows with the same dates. Those are
 * the same trip. Extensions are counted and reported on their own, since a
 * guest who stays longer is telling you something real; it is just not loyalty.
 */
function returningFor(mine: any[], G: Map<string, any>, today: string): ReturningInsights {
  const byG = new Map<string, any[]>()
  for (const b of mine) {
    if (!b.guest_id) continue
    if (!byG.has(b.guest_id)) byG.set(b.guest_id, [])
    byG.get(b.guest_id)!.push(b)
  }
  for (const v of byG.values()) {
    v.sort((a, b) => a.check_in_date < b.check_in_date ? -1
      : a.check_in_date > b.check_in_date ? 1 : (a.check_out_date < b.check_out_date ? -1 : 1))
  }

  type Rec = { id: string; rows: any[]; first: any; returns: number; ext: number; gaps: number[]; retStays: any[]; retRev: number; spend: number }
  const I: Rec[] = []
  for (const [id, rows] of byG) {
    const rec: Rec = { id, rows, first: rows[0], returns: 0, ext: 0, gaps: [], retStays: [], retRev: 0,
      spend: rows.reduce((a, b) => a + num(b.total_amount), 0) }
    for (let i = 1; i < rows.length; i++) {
      const prev = rows[i - 1], cur = rows[i]
      const gap = dayDiff(prev.check_out_date, cur.check_in_date)
      if (cur.check_in_date < prev.check_out_date || gap <= 0) rec.ext++
      else { rec.returns++; rec.gaps.push(gap); rec.retStays.push(cur); rec.retRev += num(cur.total_amount) }
    }
    I.push(rec)
  }

  const guestsN = I.length
  const ret = I.filter(x => x.returns > 0)
  const one = I.filter(x => x.returns === 0)
  const gaps = I.flatMap(x => x.gaps).sort((a, b) => a - b)
  const totRev = I.reduce((a, x) => a + x.spend, 0)
  const retRev = I.reduce((a, x) => a + x.retRev, 0)

  const rate = (g: number, r: number) => g ? r1(r / g * 100) : 0
  const group = (f: (x: Rec) => string, min = 1) => {
    const m = new Map<string, { g: number; r: number }>()
    for (const x of I) {
      const k = f(x)
      const o = m.get(k) ?? { g: 0, r: 0 }
      o.g++; if (x.returns) o.r++
      m.set(k, o)
    }
    return [...m].filter(([, o]) => o.g >= min)
      .map(([k, o]) => ({ k, g: o.g, r: o.r, pct: rate(o.g, o.r) }))
      .sort((a, b) => b.g - a.g)
  }

  const flow = new Map<string, number>()
  for (const x of ret) for (const s of x.retStays) {
    const k = `${srcName(x.first.booking_source)} → ${srcName(s.booking_source)}`
    flow.set(k, (flow.get(k) ?? 0) + 1)
  }

  const mm = new Map<string, { n: number; r: number }>()
  const bump = (m: string, k: 'n' | 'r') => {
    const o = mm.get(m) ?? { n: 0, r: 0 }; o[k]++; mm.set(m, o)
  }
  for (const x of I) {
    bump(ym(x.first.check_in_date), 'n')
    for (const s of x.retStays) bump(ym(s.check_in_date), 'r')
  }

  const GAPS = ['1–7 days', '8–30 days', '31–90 days', '91+ days']
  const gb = new Map(GAPS.map(k => [k, 0]))
  for (const g of gaps) {
    const k = g <= 7 ? GAPS[0] : g <= 30 ? GAPS[1] : g <= 90 ? GAPS[2] : GAPS[3]
    gb.set(k, (gb.get(k) ?? 0) + 1)
  }

  return {
    guests: guestsN, returners: ret.length, pct: rate(guestsN, ret.length),
    returnStays: I.reduce((a, x) => a + x.returns, 0),
    extensions: I.reduce((a, x) => a + x.ext, 0),
    extGuests: I.filter(x => x.ext > 0).length,
    medianGap: gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0,
    gapBuckets: GAPS.map(k => ({ k, v: gb.get(k) ?? 0 })),
    retRev: r0(retRev), totRev: r0(totRev), revPct: totRev ? r1(retRev / totRev * 100) : 0,
    ltvRet: ret.length ? r0(ret.reduce((a, x) => a + x.spend, 0) / ret.length) : 0,
    ltvOne: one.length ? r0(one.reduce((a, x) => a + x.spend, 0) / one.length) : 0,
    byChannel: group(x => srcName(x.first.booking_source)),
    byNat: group(x => natCode(G.get(x.id)?.nationality), 5),
    flow: [...flow].map(([k, v]) => ({ k, v })).sort((a, b) => b.v - a.v),
    months: [...mm].map(([m, o]) => ({ m, ...o })).sort((a, b) => a.m < b.m ? -1 : 1),
    top: ret.sort((a, b) => b.returns - a.returns || b.spend - a.spend).slice(0, 15).map(x => ({
      name: G.get(x.id)?.full_name ?? guestDisplayName(x.first) ?? '—',
      nat: natCode(G.get(x.id)?.nationality),
      visits: x.returns + 1, rows: x.rows.length, ext: x.ext, spend: r0(x.spend),
      first: x.first.check_in_date, last: x.rows[x.rows.length - 1].check_in_date,
      srcs: [...new Set(x.rows.map((r: any) => srcName(r.booking_source)))] as string[],
    })),
  }
}
