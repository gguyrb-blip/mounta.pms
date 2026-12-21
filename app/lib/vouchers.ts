// lib/vouchers — what a voucher is worth, when it may be used, and what it
// costs us to be holding one.
//
// Everything here is pure except the two helpers at the bottom that read the
// database, so the rules can be tested, and so the same rule is applied by the
// landing page, the redeem page, the API and the admin screen rather than each
// of them having its own slightly different idea of what "Monday to Thursday"
// means.
/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * The 11.11 Super Sale as it shipped — now the FALLBACK, not the source.
 *
 * Migration 090 moves these into a `campaigns` row so the owner can change a
 * price or a date without a deployment. This object stays for two reasons:
 * a database that has not run 090 keeps working unchanged, and the shape here
 * is still the single definition of what a campaign IS.
 *
 * Read it through loadCampaign(), never directly, unless you genuinely want
 * the shipped defaults rather than what the owner has since set.
 */
export const CAMPAIGN = {
  key: '11.11',
  name: '11.11 Super Sale',
  /** properties.slug — the dorm is at Thung Sao, not Hat Yai. */
  propertySlug: 'thungsao',
  /** The rate the voucher stands in for. */
  faceValue: 350,
  price: 299,
  /**
   * Stays may BEGIN on these ISO weekdays. 1 = Monday … 7 = Sunday.
   *
   * Sunday was shut out with Friday and Saturday until the nights were
   * actually counted. Thung Sao over 120 nights: Mon 25%, Tue 28%, Wed 24%,
   * Thu 21%, Fri 51%, Sat 56% — and Sunday 32%, which is a weekday wearing a
   * weekend's name. It costs nothing to include and was excluded on a guess.
   */
  stayDows: [7, 1, 2, 3, 4],
  /**
   * Nights that may be bought at a price — none, for this campaign.
   *
   * Friday and Saturday were briefly sellable for ฿30 on top. The owner took
   * it back out on 9 Nov 2026, before any outside buyer had been sold one:
   * the campaign is simpler to explain, to staff and to advertise as
   * Sunday-to-Thursday flat, and those two nights sell at 51% and 56% without
   * help. A voucher guest in a Friday bed is a bed somebody else would have
   * paid full price for, and ฿30 did not close that gap.
   *
   * The machinery stays. It is a rule carried on each voucher row rather than
   * a branch in the code, so the next campaign can switch it back on by
   * selling a voucher with different numbers in it — nothing here needs
   * editing for that, which is the whole reason it is data.
   */
  surchargeDows: [] as number[],
  surcharge: 0,
  /** Inclusive: a stay may begin on this date. */
  expiresOn: '2027-03-31',
  /**
   * The seven days the voucher is on sale, inclusive at both ends.
   *
   * Before salesOpenAt the page shows the offer and says when it starts
   * rather than hiding it: a campaign nobody knew about sells nothing on its
   * first morning. After salesCloseAt it stops taking money. Both are checked
   * on the server too — a date in the browser is a suggestion.
   */
  // Moving salesOpenAt earlier opens the sale to the public immediately: the
  // page is live and linked from the home page, so there is no quiet window
  // for testing. The confirmation email can be checked without that — issue a
  // voucher and use Resend from Admin → Vouchers, which sends the identical
  // message for nothing.
  //
  // That is not theoretical. It was brought forward to the 9th for one
  // afternoon so the owner could walk buy → pay → redeem with real money, and
  // the sale was genuinely open to anyone who visited while it was. Two real
  // vouchers were sold in that window. It paid for itself: the walk-through
  // found that a redeemed voucher wrote no folio at all, that Beam carried no
  // reference anybody could reconcile against, and that Beam had been sending
  // every buyer to a 404 since the campaign shipped.
  salesOpenAt: '2026-11-10',
  salesCloseAt: '2026-11-16',
  /** Guard rail on one order, not a stock limit — the campaign is unlimited,
   *  but a quantity box that accepts 9999 is a way to lose ฿2.9m by typo. */
  maxPerOrder: 10,
} as const

export type CampaignConfig = {
  key: string
  name: string
  propertySlug: string
  faceValue: number
  price: number
  stayDows: number[]
  surchargeDows: number[]
  surcharge: number
  expiresOn: string
  salesOpenAt: string
  salesCloseAt: string
  maxPerOrder: number
  /** The owner's master switch. false = closed now, whatever the dates say. */
  enabled: boolean
}

/** The shipped constant, in the shape the loader returns. */
export const campaignFallback = (): CampaignConfig => ({
  key: CAMPAIGN.key,
  name: CAMPAIGN.name,
  propertySlug: CAMPAIGN.propertySlug,
  faceValue: CAMPAIGN.faceValue,
  price: CAMPAIGN.price,
  stayDows: [...CAMPAIGN.stayDows],
  surchargeDows: [...CAMPAIGN.surchargeDows],
  surcharge: CAMPAIGN.surcharge,
  expiresOn: CAMPAIGN.expiresOn,
  salesOpenAt: CAMPAIGN.salesOpenAt,
  salesCloseAt: CAMPAIGN.salesCloseAt,
  maxPerOrder: CAMPAIGN.maxPerOrder,
  enabled: true,
})

// A few seconds of memory, because the public endpoint behind the home-page
// strip and pop-up is now hit by every visitor. Short enough that the owner
// pressing "close the sale" sees it take effect while they are still looking
// at the screen; long enough that a burst of traffic is one query, not a
// hundred. Serverless instances are recycled often, so this is a courtesy to
// the database rather than a cache anybody should depend on.
const TTL_MS = 10_000
let cached: { at: number; value: CampaignConfig } | null = null

/** Forget the cached row — called right after the admin screen saves. */
export function forgetCampaign() { cached = null }

/**
 * The campaign as it stands NOW: the owner's row if migration 090 has run,
 * otherwise the constant above.
 *
 * Never throws. A database that is unreachable, or that predates 090, returns
 * the shipped campaign rather than taking the sale down — the worst outcome
 * here is selling yesterday's terms for a few seconds, and the worst outcome
 * of throwing is a dead buy button.
 */
// `key: string`, not the inferred literal: CAMPAIGN is `as const`, so letting
// the default narrow the parameter to '11.11' would make the next campaign
// unreadable through the loader that exists to read campaigns.
export async function loadCampaign(supabase: any, key: string = CAMPAIGN.key): Promise<CampaignConfig> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value
  const fallback = campaignFallback()
  try {
    const { data, error } = await supabase.from('campaigns').select('*').eq('key', key).maybeSingle()
    if (error || !data) return fallback
    const value: CampaignConfig = {
      key: data.key ?? fallback.key,
      name: data.name ?? fallback.name,
      propertySlug: data.property_slug ?? fallback.propertySlug,
      faceValue: Number(data.face_value) || fallback.faceValue,
      price: Number(data.price) || fallback.price,
      stayDows: Array.isArray(data.stay_dows) ? data.stay_dows.map(Number) : fallback.stayDows,
      surchargeDows: Array.isArray(data.surcharge_dows) ? data.surcharge_dows.map(Number) : [],
      surcharge: Number(data.surcharge_amount) || 0,
      expiresOn: String(data.expires_on ?? fallback.expiresOn).slice(0, 10),
      salesOpenAt: String(data.sales_open_at ?? fallback.salesOpenAt).slice(0, 10),
      salesCloseAt: String(data.sales_close_at ?? fallback.salesCloseAt).slice(0, 10),
      maxPerOrder: Number(data.max_per_order) || fallback.maxPerOrder,
      enabled: data.enabled !== false,
    }
    cached = { at: Date.now(), value }
    return value
  } catch {
    return fallback
  }
}

export type VoucherStatus = 'pending' | 'active' | 'redeemed' | 'expired' | 'cancelled'

export interface Voucher {
  id: string
  code: string
  campaign: string
  property_id: string
  room_id: string | null
  nights: number
  beds: number
  face_value: number | string
  price_paid: number | string
  buyer_name: string
  buyer_email: string
  buyer_phone: string | null
  order_ref: string
  payment_intent_id: string | null
  status: VoucherStatus
  paid_at: string | null
  expires_on: string
  stay_dows: number[]
  /** ISO weekdays allowed only with the surcharge. Disjoint from stay_dows. */
  surcharge_dows: number[]
  surcharge_amount: number | string
  redeemed_at: string | null
  booking_id: string | null
  note: string | null
  created_at: string
}

// ── codes ────────────────────────────────────────────────────────────

/**
 * No O, 0, I, 1 or L.
 *
 * These are read off a phone screen and typed in by someone standing at a bus
 * terminal with a bag in one hand. Every pair above is a pair somebody will
 * get wrong, and a wrong code at that moment looks exactly like a voucher that
 * does not work.
 */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

function randomChars(n: number): string {
  const bytes = new Uint8Array(n)
  globalThis.crypto.getRandomValues(bytes)
  // Rejection-free and close enough to uniform for a code whose job is to be
  // unguessable among a few hundred, not to carry a key.
  return Array.from(bytes, b => ALPHABET[b % ALPHABET.length]).join('')
}

/** `SV-7K2M-9QX4` — the shape the email, the input box and the admin all use. */
export function newVoucherCode(): string {
  const s = randomChars(8)
  return `SV-${s.slice(0, 4)}-${s.slice(4)}`
}

/** `SV-ORD-20261104-4821` — one per purchase, however many vouchers it holds. */
export function newOrderRef(now = new Date()): string {
  const d = bkkDate(now).replace(/-/g, '')
  return `SV-ORD-${d}-${randomChars(4)}`
}

/**
 * What the user typed, as a code — or null.
 *
 * Accepts it lower case, without the dashes, with spaces, pasted out of an
 * email with a stray full stop on the end. The code is the only thing standing
 * between a paying customer and their bed; being strict about punctuation
 * would be strictness aimed at the wrong person.
 */
export function normalizeCode(raw: string | null | undefined): string | null {
  const s = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (s.length !== 10 || !s.startsWith('SV')) return null
  const body = s.slice(2)
  if (![...body].every(c => ALPHABET.includes(c))) return null
  return `SV-${body.slice(0, 4)}-${body.slice(4)}`
}

// ── dates ────────────────────────────────────────────────────────────

/** Today in Bangkok, as YYYY-MM-DD. The hostel is not in UTC. */
export function bkkDate(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(d)
}

/** ISO weekday (1 = Monday … 7 = Sunday) of a YYYY-MM-DD, read as a plain
 *  calendar date rather than an instant — no timezone may shift it. */
export function isoDow(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return dow === 0 ? 7 : dow
}

/** The night after `date`, i.e. the check-out of a one-night stay. */
export function nextDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
}

// ── the rules ────────────────────────────────────────────────────────

export type StayRefusal =
  /** Allowed. `surcharge` is 0 on an included night, ฿30 on Friday/Saturday. */
  | { ok: true; surcharge: number }
  | { ok: false; code: 'past'; th: string }
  | { ok: false; code: 'dow'; th: string }
  | { ok: false; code: 'expired'; th: string }

const DOW_TH = ['', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์']

/**
 * The list of allowed days, written the way a person says it.
 *
 * A run has to be allowed to wrap, because the useful ones do. ISO numbers
 * Sunday 7 and Monday 1, so Sunday-to-Thursday sorts to [1,2,3,4,7] and reads
 * as five separate days to anything checking n === prev + 1 — which is how
 * this campaign's refusal message came out as
 * "จันทร์ · อังคาร · พุธ · พฤหัสบดี · อาทิตย์" instead of "อาทิตย์–พฤหัสบดี".
 *
 * So the week is walked from each possible start to see whether the set is one
 * unbroken run from there, and the first start that works names the range.
 */
export function dowLabel(dows: number[]): string {
  const d = [...new Set(dows)].sort((a, b) => a - b)
  if (d.length === 0) return ''
  if (d.length === 1) return DOW_TH[d[0]]
  if (d.length === 7) return 'ทุกวัน'

  const has = new Set(d)
  const next = (n: number) => (n % 7) + 1
  for (const start of d) {
    // A run cannot start where the day before it is also in the set.
    const before = start === 1 ? 7 : start - 1
    if (has.has(before)) continue
    let n = start, seen = 1
    while (has.has(next(n))) { n = next(n); seen++ }
    if (seen === d.length) return `${DOW_TH[start]}–${DOW_TH[n]}`
  }
  return d.map(n => DOW_TH[n]).join(' · ')
}

/**
 * May a stay begin on this date?
 *
 * One function, used by the calendar that greys out days, by the API that
 * refuses a redemption, and by the admin screen. A rule enforced in two places
 * is a rule that will eventually be enforced in one and a half.
 */
export function canStayOn(
  date: string,
  v: Pick<Voucher, 'expires_on' | 'stay_dows' | 'surcharge_dows' | 'surcharge_amount'>,
  today = bkkDate(),
): StayRefusal {
  // Tonight counts. It was refused (date <= today) from the first version,
  // with no reason written down and nothing in the sale terms saying a night
  // must be booked a day ahead — so a guest standing in Hat Yai with a voucher
  // and a free bed in front of them was told to come back tomorrow. A
  // same-day stay is checked in online from the done screen (the redeem
  // route returns the link), because the pre-arrival email that normally
  // carries it goes out the day BEFORE arrival and will never be sent.
  if (date < today) {
    return { ok: false, code: 'past', th: 'วันที่นี้ผ่านไปแล้ว เลือกได้ตั้งแต่วันนี้เป็นต้นไป' }
  }
  if (date > v.expires_on) {
    return { ok: false, code: 'expired', th: `Voucher ใช้ได้ถึง ${thDate(v.expires_on)} เท่านั้น` }
  }
  const dow = isoDow(date)
  if (v.stay_dows.includes(dow)) return { ok: true, surcharge: 0 }
  // Vouchers sold before migration 088 have no surcharge days; for them a day
  // outside stay_dows is simply refused, exactly as before.
  const extra = Number(v.surcharge_amount) || 0
  if (extra > 0 && (v.surcharge_dows ?? []).includes(dow)) {
    return { ok: true, surcharge: extra }
  }
  return { ok: false, code: 'dow', th: `เข้าพักได้เฉพาะคืนวัน${dowLabel(v.stay_dows)}` }
}

/** ฿0 or the surcharge, for a date already known to be allowed. */
export function surchargeFor(
  date: string,
  v: Pick<Voucher, 'expires_on' | 'stay_dows' | 'surcharge_dows' | 'surcharge_amount'>,
): number {
  const r = canStayOn(date, v)
  return r.ok ? r.surcharge : 0
}

/** How long a redemption may hold a voucher before the claim is treated as
 *  abandoned. Matches the window the redeem route re-claims after. */
export const CLAIM_TTL_MS = 5 * 60_000

/** Why this voucher cannot be redeemed at all, in Thai — or null if it can. */
export function redeemBlocker(v: Voucher, today = bkkDate(), now = Date.now()): string | null {
  if (v.status === 'pending')   return 'ยังไม่ได้รับชำระเงินสำหรับ Voucher ใบนี้'
  if (v.status === 'redeemed')  return 'Voucher ใบนี้ถูกใช้ไปแล้ว'
  if (v.status === 'cancelled') return 'Voucher ใบนี้ถูกยกเลิกแล้ว'
  if (v.status === 'expired' || v.expires_on < today) {
    return `Voucher ใบนี้หมดอายุแล้ว (ใช้ได้ถึง ${thDate(v.expires_on)})`
  }
  // Still 'active' but claimed: somebody is partway through redeeming it in
  // another tab. Only inside the TTL — past that the claim is abandoned and
  // the route will retake it, so the page must not keep refusing.
  if (v.redeemed_at && now - Date.parse(v.redeemed_at) < CLAIM_TTL_MS) {
    return 'Voucher ใบนี้กำลังถูกใช้อยู่ในอีกหน้าต่างหนึ่ง กรุณารอสักครู่'
  }
  return null
}

/** 2027-03-31 → "31 มี.ค. 70". Buddhist year, because the reader is Thai. */
export function thDate(date: string): string {
  const M = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']
  const [y, m, d] = date.split('-').map(Number)
  return `${d} ${M[m - 1]} ${String(y + 543).slice(-2)}`
}

export const thb = (n: number) =>
  '฿' + Number(n).toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })

// ── the liability ────────────────────────────────────────────────────

export interface VoucherTotals {
  sold: number
  redeemed: number
  active: number
  expired: number
  cancelled: number
  /** Cash taken, all time. */
  grossSold: number
  /** DEFERRED REVENUE: paid for, not yet slept in. Money we are holding
   *  against a night we still owe — not income, however much it looks like it
   *  in the bank. */
  liability: number
}

export function totalsOf(rows: Pick<Voucher, 'status' | 'price_paid'>[]): VoucherTotals {
  const t: VoucherTotals = {
    sold: 0, redeemed: 0, active: 0, expired: 0, cancelled: 0,
    grossSold: 0, liability: 0,
  }
  for (const r of rows) {
    const baht = Number(r.price_paid) || 0
    if (r.status === 'pending') continue     // never paid; not a sale
    t.sold += 1
    t.grossSold += baht
    if (r.status === 'redeemed')  t.redeemed += 1
    if (r.status === 'cancelled') { t.cancelled += 1; t.sold -= 1; t.grossSold -= baht }
    if (r.status === 'expired')   t.expired += 1
    if (r.status === 'active')  { t.active += 1; t.liability += baht }
  }
  t.grossSold = Math.round(t.grossSold * 100) / 100
  t.liability = Math.round(t.liability * 100) / 100
  return t
}

// ── database helpers ─────────────────────────────────────────────────

/**
 * A code that no row holds yet.
 *
 * 31^8 is ~850 billion, so a collision is not the thing to worry about; a
 * bug that issues the same code twice is, and that one is cheap to rule out.
 */
export async function uniqueCode(supabase: any, tries = 5): Promise<string> {
  for (let i = 0; i < tries; i++) {
    const code = newVoucherCode()
    const { data } = await supabase.from('vouchers').select('id').eq('code', code).maybeSingle()
    if (!data) return code
  }
  throw new Error('could not allocate a unique voucher code')
}

/** One voucher by code, or null. Used by the redeem page and its API. */
export async function voucherByCode(supabase: any, raw: string): Promise<Voucher | null> {
  const code = normalizeCode(raw)
  if (!code) return null
  const { data } = await supabase.from('vouchers').select('*').eq('code', code).maybeSingle()
  return (data as Voucher) ?? null
}
