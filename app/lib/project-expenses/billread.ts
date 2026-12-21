// lib/project-expenses/billread — Claude reads the bill itself and says whether
// the shop name in the register is the one on the bill. Server-only.
//
// The register's Vendor column was typed by the LINE bot from its own reading
// of the bill, and it gets things wrong in two different ways: it misspells
// the right shop ("ซียาร์ซี ไทยวัสดุ" for ซีอาร์ซี ไทวัสดุ), and on a transfer
// slip it writes the payer — one of the directors — where the payee belongs.
// The first is a typo to fix; the second hides who was paid. So the answer is
// a verdict, not just a name: match / spelling / different / unreadable, with
// how sure, and the name the sheet should carry.
//
// Anything short of a confident "match" goes to an admin. Nothing here writes
// the sheet; the admin applies the suggestion with one click on /project.
//
// Like every AI feature in this app it never throws and is off without
// ANTHROPIC_API_KEY (see lib/anthropic).
import type Anthropic from '@anthropic-ai/sdk'
import { claude, describeError } from '@/lib/anthropic'
import type { Expense } from './rules'

export const BILLREAD_MODEL = process.env.ANTHROPIC_BILLREAD_MODEL || 'claude-opus-5-5'
/** The cheap second opinion an admin can ask for from /project ("ให้ Haiku อ่านซ้ำ"). */
export const BILLREAD_HAIKU_MODEL = process.env.ANTHROPIC_BILLREAD_HAIKU_MODEL || 'claude-haiku-5-5'
export type ReaderChoice = 'default' | 'haiku'
export const isHaiku = (model: string | null | undefined) => /haiku/i.test(model ?? '')
// Reading Thai shop names off a phone photo is closer to judgement than to
// transcription — "same shop, misspelled" versus "a different shop" — so a
// notch above the default.
const EFFORT = (process.env.ANTHROPIC_BILLREAD_EFFORT || 'medium') as 'low' | 'medium' | 'high'

/** Claude's image limit is 5 MB of raw bytes per image. */
const MAX_IMAGE_BYTES = 4_800_000

export type Verdict = 'match' | 'spelling' | 'different' | 'unreadable'

export interface BillRead {
  kind: 'tax_invoice' | 'receipt' | 'transfer_slip' | 'order_screenshot' | 'other'
  vendor_on_bill: string | null
  vendor_tax_id: string | null
  document_no: string | null
  document_date: string | null
  total: number | null
  /** Pre-VAT amount and VAT as printed; null when the bill shows no VAT split. */
  taxable: number | null
  vat: number | null
  verdict: Verdict
  suggested_vendor: string | null
  confidence: 'high' | 'medium' | 'low'
  reason: string
}

const SYSTEM = `คุณเป็นผู้ช่วยนักบัญชีของ บริษัท ซานน์ แอสเซนต์ จำกัด (ผู้ซื้อ) ตรวจว่า "ชื่อผู้ขาย/ผู้รับเงิน" ที่บันทึกในทะเบียนค่าใช้จ่าย ตรงกับบิลจริงหรือไม่
ผู้จ่ายเงินของบริษัทคือกรรมการ 3 คน: นายภูวเนตร จันทร์อินทร์, นางสาวชัญญฎา เจริญธนสิน, นายณพัฒน์ภณ มุขเข็ม — ชื่อเหล่านี้ไม่ใช่ผู้ขาย

วิธีอ่าน
- ใบกำกับภาษี/ใบเสร็จ: ผู้ขาย = ชื่อร้าน/บริษัทที่ออกเอกสาร (หัวกระดาษ) ไม่ใช่ชื่อผู้ซื้อ
- สลิปโอนเงิน: ผู้ขาย = ผู้รับเงิน (ช่อง "ไปยัง"/"ถึง"/"To") ไม่ใช่ผู้โอน
- หน้าจอคำสั่งซื้อออนไลน์ (Shopee/Lazada): ผู้ขาย = ชื่อร้านค้า
- document_date ให้เป็น ค.ศ. YYYY-MM-DD (ถ้าบิลเป็น พ.ศ. ให้ลบ 543)
- total = ยอดรวมที่ต้องชำระ/ที่โอนจริง เป็นตัวเลข
- taxable = ยอดก่อนภาษีมูลค่าเพิ่ม, vat = ภาษีมูลค่าเพิ่ม 7% — ใส่เฉพาะเมื่อบิลพิมพ์แยกไว้ชัด (ใบกำกับภาษี) ถ้าบิลไม่แสดง VAT ให้เป็น null ห้ามคำนวณเอง
- ส่วนลดไม่ใช่ VAT: อ่านจากบรรทัดที่เขียนว่า VAT/ภาษีมูลค่าเพิ่ม เท่านั้น

การตัดสิน verdict (เทียบกับชื่อในทะเบียนที่ให้มา)
- match: ร้านเดียวกัน ต่างกันแค่คำนำหน้า/ท้าย (บจก., บริษัท…จำกัด, (มหาชน), สาขา, สำนักงานใหญ่) ตัวพิมพ์ เว้นวรรค หรือเป็นชื่อย่อ/ชื่อแบรนด์ของบริษัทเดียวกัน (เช่น HomePro = โฮม โปรดักส์ เซ็นเตอร์, ไทวัสดุ = ซีอาร์ซี ไทวัสดุ, Lotus's = ซีพี แอ็กซ์ตร้า)
- spelling: ร้านเดียวกัน แต่ชื่อในทะเบียนสะกดผิด/ตกหล่น
- different: เป็นคนละร้าน/คนละคน หรือทะเบียนใส่ชื่อกรรมการ (ผู้โอน) แทนผู้รับเงิน
- unreadable: อ่านชื่อจากบิลไม่ได้ (เบลอ ถูกตัด ไม่มีชื่อ ไม่ใช่บิล)
- suggested_vendor: ชื่อที่ควรใส่ในทะเบียน ตามที่พิมพ์ในบิล (เต็ม ถูกต้อง) — ใส่เมื่อ spelling/different, ถ้า match ใส่ null
- confidence: high = อ่านชัดและมั่นใจ, medium = อ่านได้แต่มีจุดสงสัย, low = เดา
- reason: ภาษาไทยสั้น ๆ ไม่เกิน 20 คำ บอกเฉพาะเรื่องชื่อร้าน (เรื่องอื่น เช่น งวด/ยอด ไม่ต้องใส่)
ถ้าไม่แน่ใจ อย่าเดา ให้ confidence = low — แอดมินจะเป็นคนตรวจ`

const NS = { anyOf: [{ type: 'string' }, { type: 'null' }] } as const
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'vendor_on_bill', 'vendor_tax_id', 'document_no', 'document_date', 'total', 'taxable', 'vat', 'verdict', 'suggested_vendor', 'confidence', 'reason'],
  properties: {
    kind: { type: 'string', enum: ['tax_invoice', 'receipt', 'transfer_slip', 'order_screenshot', 'other'] },
    vendor_on_bill: NS,
    vendor_tax_id: NS,
    document_no: NS,
    document_date: NS,
    total: { anyOf: [{ type: 'number' }, { type: 'null' }] },
    taxable: { anyOf: [{ type: 'number' }, { type: 'null' }] },
    vat: { anyOf: [{ type: 'number' }, { type: 'null' }] },
    verdict: { type: 'string', enum: ['match', 'spelling', 'different', 'unreadable'] },
    suggested_vendor: NS,
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    reason: { type: 'string' },
  },
} as const

export type ReadResult = { ok: true; read: BillRead; model: string } | { ok: false; error: string; disabled?: boolean }

const money = (n: unknown) => typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 100) / 100 : null

type Media = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'

export async function readBill(r: Expense, bytes: Buffer, mime: string, reader: ReaderChoice = 'default'): Promise<ReadResult> {
  const client = claude()
  if (!client) return { ok: false, disabled: true, error: 'ยังไม่ได้ตั้ง ANTHROPIC_API_KEY' }

  const m = mime.toLowerCase().split(';')[0].trim()
  let bill: Anthropic.Beta.BetaContentBlockParam
  if (m === 'application/pdf') {
    bill = { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: bytes.toString('base64') } }
  } else if (/^image\/(jpe?g|png|gif|webp)$/.test(m)) {
    if (bytes.length > MAX_IMAGE_BYTES) return { ok: false, error: 'รูปบิลใหญ่เกิน 5 MB' }
    bill = { type: 'image', source: { type: 'base64', media_type: (m === 'image/jpg' ? 'image/jpeg' : m) as Media, data: bytes.toString('base64') } }
  } else {
    return { ok: false, error: `ไฟล์ชนิด ${m || 'ไม่ทราบ'} อ่านไม่ได้` }
  }

  const ask = `ชื่อผู้ขายในทะเบียน: "${r.vendor || '(ว่าง)'}"\nรายละเอียดในทะเบียน: ${r.description || '-'}\nยอดในทะเบียน: ${r.paid}\nตรวจกับบิลที่แนบ`

  const model = reader === 'haiku' ? BILLREAD_HAIKU_MODEL : BILLREAD_MODEL
  // Server-side fallbacks exist for the Opus line, not for Haiku: on Haiku a
  // refusal just comes back as stop_reason "refusal" and is reported below.
  const fallback = isHaiku(model) ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
  try {
    const message = await client.beta.messages.create({
      model,
      max_tokens: 8000,
      system: SYSTEM,
      thinking: { type: 'adaptive' },
      output_config: { effort: EFFORT, format: { type: 'json_schema', schema: SCHEMA as unknown as Record<string, unknown> } },
      // A safety classifier declining is rare on a receipt, but if it happens
      // the request re-runs on a fallback model instead of coming back empty.
      ...fallback,
      messages: [{ role: 'user', content: [bill, { type: 'text', text: ask }] }],
    }, { timeout: 45_000 })

    if (message.stop_reason === 'refusal') return { ok: false, error: 'โมเดลปฏิเสธบิลนี้' }
    const text = message.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map(b => b.text).join('')
    if (!text) return { ok: false, error: 'Claude ไม่ได้ส่งผลลัพธ์กลับมา' }
    const j = JSON.parse(text) as BillRead
    // Trust nothing the model shaped beyond the schema it was held to.
    const read: BillRead = {
      kind: j.kind,
      vendor_on_bill: j.vendor_on_bill?.trim().slice(0, 200) || null,
      vendor_tax_id: j.vendor_tax_id?.replace(/[^\d]/g, '').slice(0, 13) || null,
      document_no: j.document_no?.trim().slice(0, 80) || null,
      document_date: /^\d{4}-\d{2}-\d{2}$/.test(j.document_date ?? '') ? j.document_date : null,
      total: money(j.total),
      taxable: money(j.taxable),
      vat: money(j.vat),
      verdict: j.verdict,
      suggested_vendor: j.verdict === 'match' ? null : (j.suggested_vendor?.trim().slice(0, 200) || null),
      confidence: j.confidence,
      reason: String(j.reason ?? '').slice(0, 160),
    }
    return { ok: true, read, model: message.model || model }
  } catch (e) {
    return { ok: false, error: describeError(e) }
  }
}
