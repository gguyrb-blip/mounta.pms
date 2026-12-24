// lib/tax-invoice.ts — tax invoices (ใบกำกับภาษี) and credit notes (ใบลดหนี้).
//
// Server-only. The database does the numbering and refuses edits (migration
// 20261224000000_tax_invoices.sql); this file decides what goes on a document:
// who the seller is, how VAT is split out, and what a booking's invoice should
// say by default.
//
// Off until the company's tax ID is set (Settings › บริษัท, or COMPANY_TAX_ID). Only a VAT-registered company may issue a
// tax invoice, and a non-registered one that does owes the VAT printed on it.
import {
  COMPANY_ADDRESS_TH, COMPANY_BRANCH, COMPANY_NAME_EN, COMPANY_NAME_TH, COMPANY_TAX_ID,
  PRICES_INCLUDE_VAT, VAT_RATE,
} from '@/lib/brand'
import { guestDisplayName } from '@/lib/guest-name'

export interface TaxLine { description: string; qty: number; unit_price: number; amount: number }
export interface Seller { name: string; name_en: string; address: string; tax_id: string; branch: string }

export interface TaxDocument {
  id: string
  kind: 'invoice' | 'credit_note'
  doc_no: string
  issue_date: string
  issued_at: string
  property_id: string | null
  booking_id: string | null
  booking_ref: string | null
  seller: Seller
  buyer_name: string
  buyer_address: string | null
  buyer_tax_id: string | null
  buyer_branch: string | null
  lines: TaxLine[]
  prices_include_vat: boolean
  vat_rate: number
  subtotal: number
  vat_amount: number
  total: number
  ref_doc_id: string | null
  reason: string | null
  issued_by: string | null
}

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** Why tax invoices are off, or null when they may be issued. */
export function taxInvoiceBlocker(seller: Seller): string | null {
  if (!seller.tax_id) return 'ยังไม่ได้ตั้งเลขประจำตัวผู้เสียภาษีของบริษัท (ตั้งค่า › บริษัท) · ออกใบกำกับภาษีได้เฉพาะบริษัทที่จดทะเบียนภาษีมูลค่าเพิ่ม'
  if (!/^\d{13}$/.test(seller.tax_id)) return 'เลขประจำตัวผู้เสียภาษีของบริษัทต้องเป็นตัวเลข 13 หลัก (ตั้งค่า › บริษัท)'
  if (!seller.name.trim()) return 'ยังไม่ได้ตั้งชื่อบริษัท (ตั้งค่า › บริษัท)'
  if (!seller.address.trim()) return 'ยังไม่ได้ตั้งที่อยู่บริษัท (ตั้งค่า › บริษัท) · ใบกำกับภาษีต้องมีที่อยู่ผู้ขาย'
  return null
}

/** The seller from environment variables alone: the fallback for any field
 *  Settings › บริษัท leaves empty, and all of it before that table exists. */
export function envSeller(): Seller {
  return { name: COMPANY_NAME_TH, name_en: COMPANY_NAME_EN, address: COMPANY_ADDRESS_TH, tax_id: COMPANY_TAX_ID, branch: COMPANY_BRANCH }
}

/** The seller to print on a new document: Settings › บริษัท over the env vars. */
export async function loadSeller(supabase: any): Promise<Seller> {
  const env = envSeller()
  const { data } = await supabase.from('company_settings').select('name_th, name_en, address_th, tax_id, branch').eq('id', 1).maybeSingle()
  if (!data) return env // no row yet, or the migration has not run
  const pick = (v: string | null | undefined, fb: string) => (v && v.trim() ? v.trim() : fb)
  return {
    name: pick(data.name_th, env.name), name_en: pick(data.name_en, env.name_en),
    address: pick(data.address_th, env.address), tax_id: pick(data.tax_id, env.tax_id).replace(/\D/g, ''),
    branch: pick(data.branch, env.branch),
  }
}

export const taxConfig = (seller: Seller) => ({
  enabled: !taxInvoiceBlocker(seller), blocker: taxInvoiceBlocker(seller),
  seller, vat_rate: VAT_RATE, prices_include_vat: PRICES_INCLUDE_VAT,
})

/** 13 digits, and the last one is the Revenue Department's check digit. */
export function validTaxId(id: string): boolean {
  if (!/^\d{13}$/.test(id)) return false
  let sum = 0
  for (let i = 0; i < 12; i++) sum += Number(id[i]) * (13 - i)
  return (11 - (sum % 11)) % 10 === Number(id[12])
}

/**
 * Split VAT out of the lines. With prices including VAT the total is what the
 * guest paid and the value before VAT is worked back from it; otherwise VAT is
 * added on top. Rounded once, on the total, so the three figures always add up.
 */
export function vatTotals(lines: TaxLine[], rate = VAT_RATE, inclusive = PRICES_INCLUDE_VAT) {
  const gross = r2(lines.reduce((s, l) => s + (Number(l.amount) || 0), 0))
  if (inclusive) {
    const subtotal = r2(gross * 100 / (100 + rate))
    return { subtotal, vat_amount: r2(gross - subtotal), total: gross }
  }
  const vat = r2(gross * rate / 100)
  return { subtotal: gross, vat_amount: vat, total: r2(gross + vat) }
}

/** Clean what the form sent: trimmed text, numbers, amount = qty × unit price. */
export function cleanLines(raw: unknown): TaxLine[] {
  if (!Array.isArray(raw)) return []
  return raw.map((l: any) => {
    const qty = Number(l?.qty) || 0
    const unit = r2(Number(l?.unit_price) || 0)
    return { description: String(l?.description ?? '').trim().slice(0, 300), qty, unit_price: unit, amount: r2(qty * unit) }
  }).filter(l => l.description && l.qty > 0 && l.amount > 0)
}

const CHARGE_TH: Record<string, string> = {
  room: 'ค่าห้องพัก', early_checkin: 'ค่าเช็คอินก่อนเวลา', late_checkout: 'ค่าเช็คเอาต์ล่าช้า', extra_bed: 'ค่าเตียงเสริม',
  extra_person: 'ค่าผู้เข้าพักเพิ่ม', cleaning: 'ค่าทำความสะอาด', reserved_parking: 'ค่าที่จอดรถ', minibar: 'ค่ามินิบาร์',
  laundry: 'ค่าซักรีด', damage: 'ค่าเสียหาย', misc: 'ค่าบริการอื่น',
}

const thDay = (d: string) => new Date(d + 'T00:00:00+07:00')
  .toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Bangkok' })

/**
 * A booking's charges, grouped the way a tax invoice lists them: room nights
 * as one line, each extra as its own. Less whatever earlier invoices for this
 * booking already covered (net of their credit notes), so issuing twice does
 * not bill the same night twice.
 */
export async function draftFromBooking(supabase: any, bookingId: string) {
  const [{ data: b }, { data: tx }, { data: prior }] = await Promise.all([
    supabase.from('bookings')
      .select('id, booking_ref, property_id, check_in_date, check_out_date, ota_guest_name, guests(full_name), rooms(room_number), beds(bed_code)')
      .eq('id', bookingId).maybeSingle(),
    supabase.from('folio_transactions').select('kind, type, amount, ref').eq('booking_id', bookingId),
    supabase.from('tax_documents').select('id, kind, total, ref_doc_id, doc_no').eq('booking_id', bookingId),
  ])
  if (!b) return null
  const charges = (tx ?? []).filter((t: any) => t.kind === 'charge')
  const paid = r2((tx ?? []).filter((t: any) => t.kind === 'settlement').reduce((s: number, t: any) => s + Number(t.amount), 0))
  const nights = charges.filter((t: any) => t.type === 'room')
  const lines: TaxLine[] = []
  if (nights.length) {
    const sum = r2(nights.reduce((s: number, t: any) => s + Number(t.amount), 0))
    const n = nights.length
    const unit = [b.rooms?.room_number && `ห้อง ${b.rooms.room_number}`, b.beds?.bed_code && `เตียง ${b.beds.bed_code}`].filter(Boolean).join(' ')
    lines.push({
      description: `${CHARGE_TH.room}${unit ? ` ${unit}` : ''} ${thDay(b.check_in_date)} – ${thDay(b.check_out_date)}`,
      qty: n, unit_price: r2(sum / n), amount: sum,
    })
  }
  const others = new Map<string, number>()
  for (const t of charges) if (t.type !== 'room') others.set(t.type, r2((others.get(t.type) ?? 0) + Number(t.amount)))
  for (const [type, amt] of others) lines.push({ description: CHARGE_TH[type] ?? type, qty: 1, unit_price: amt, amount: amt })
  // A night split unevenly would leave unit × qty a satang off the sum: keep the sum.
  for (const l of lines) if (Math.abs(l.unit_price * l.qty - l.amount) > 0.004) { l.description += ` (${l.qty} คืน)`; l.qty = 1; l.unit_price = l.amount }

  const invoiced = r2((prior ?? []).filter((d: any) => d.kind === 'invoice').reduce((s: number, d: any) => s + Number(d.total), 0)
    - (prior ?? []).filter((d: any) => d.kind === 'credit_note').reduce((s: number, d: any) => s + Number(d.total), 0))
  return {
    booking: { id: b.id, ref: b.booking_ref, property_id: b.property_id, guest: guestDisplayName(b, '') },
    lines, charged: r2(lines.reduce((s, l) => s + l.amount, 0)), paid, invoiced,
    prior: (prior ?? []).map((d: any) => ({ id: d.id, kind: d.kind, doc_no: d.doc_no, total: Number(d.total) })),
  }
}

// ── Amount in Thai words: 1,234.50 → หนึ่งพันสองร้อยสามสิบสี่บาทห้าสิบสตางค์ ──
const DIGIT = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า']
const PLACE = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน']
function thaiInt(n: number, afterMillion = false): string {
  if (n === 0) return ''
  if (n >= 1_000_000) {
    const hi = Math.floor(n / 1_000_000), lo = n % 1_000_000
    return thaiInt(hi) + 'ล้าน' + (lo ? thaiInt(lo, true) : '')
  }
  const s = String(n)
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const d = Number(s[i]), pos = s.length - i - 1
    if (d === 0) continue
    if (pos === 1 && d === 1) out += 'สิบ'
    else if (pos === 1 && d === 2) out += 'ยี่สิบ'
    else if (pos === 0 && d === 1 && (s.length > 1 || afterMillion)) out += 'เอ็ด'
    else out += DIGIT[d] + PLACE[pos]
  }
  return out
}
export function bahtText(amount: number): string {
  const satang = Math.round(Math.abs(amount) * 100)
  const b = Math.floor(satang / 100), st = satang % 100
  if (b === 0 && st === 0) return 'ศูนย์บาทถ้วน'
  return (b ? thaiInt(b) + 'บาท' : '') + (st ? thaiInt(st) + 'สตางค์' : 'ถ้วน')
}

export const toDoc = (row: any): TaxDocument => ({
  ...row,
  vat_rate: Number(row.vat_rate), subtotal: Number(row.subtotal), vat_amount: Number(row.vat_amount), total: Number(row.total),
  lines: (row.lines ?? []).map((l: any) => ({ ...l, qty: Number(l.qty), unit_price: Number(l.unit_price), amount: Number(l.amount) })),
})
