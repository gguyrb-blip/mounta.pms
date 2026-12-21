// lib/project-expenses/categorize — ask Claude which category each row of the
// pre-company register belongs to. Server-only.
//
// The model sees only what a bookkeeper would: shop name, what the bot wrote
// about the purchase, the line items from tab 04 and the amount. Not who paid,
// not the bank account. It answers from the fixed list in ./categories, or
// "unsure" — and "unsure" or low confidence is what puts a row in front of an
// admin. Guessing would be worse than asking: a wrong category is believed,
// an "unsure" tag gets looked at.
//
// Like every AI feature in this app it never throws and is off without
// ANTHROPIC_API_KEY (see lib/anthropic).
import type Anthropic from '@anthropic-ai/sdk'
import { claude, describeError } from '@/lib/anthropic'
import { CATEGORIES, CATEGORY_KEYS } from './categories'
import type { Expense } from './rules'

/** Classification, not judgement: the default model at low effort is plenty,
 *  and every row is reviewed by a person if the model is not sure. */
export const CATEGORY_MODEL = process.env.ANTHROPIC_CATEGORY_MODEL || 'claude-opus-5-5'
const EFFORT = (process.env.ANTHROPIC_CATEGORY_EFFORT || 'low') as 'low' | 'medium' | 'high'

/** Rows per request. Small enough that one bad answer costs little to redo. */
export const BATCH = 25

/** The text the model reads. When it changes, the row is read again. */
export function inputSig(r: Expense, items: string[]): string {
  return [r.vendor, r.description, r.notes.replace(/^AI Extracted \(\d+%\)( via LINE)?\s*\|?\s*/, ''), items.join('; ')].join(' | ')
}

const SYSTEM = `คุณเป็นผู้ช่วยนักบัญชีของบริษัท ซานน์ แอสเซนต์ จำกัด ซึ่งกำลังปรับปรุงตึกเช่า 2 แห่งในหาดใหญ่ให้เป็นที่พัก (SANN Stay Hatyai และโฮสเทล SANN Stay Thungsao) รายการทั้งหมดเป็นค่าใช้จ่ายก่อนเปิดบริษัทที่กรรมการจ่ายเงินส่วนตัวไปก่อน

งานของคุณ: จัดแต่ละรายการเข้า "หมวด" หนึ่งหมวดจากรายการนี้เท่านั้น
${CATEGORIES.map(c => `- ${c.key}: ${c.label} — ${c.hint}`).join('\n')}

กติกา
- ข้อมูลมาจากบอทที่อ่านสลิป/บิลด้วย AI จึงอาจสะกดผิด ชื่อร้านอาจเป็นชื่อผู้โอน และคำอธิบายอาจเป็นแค่ "การโอนเงิน" ให้ดูทุกช่องประกอบกัน โดยเฉพาะ "หมายเหตุ" ที่คนพิมพ์เอง (เช่น "ค่าสี", "ค่าช่างผนัง") ซึ่งเชื่อถือได้มากกว่าชื่อเอกสาร
- ถ้าบิลเดียวมีของหลายหมวด ให้เลือกหมวดที่เป็นยอดเงินส่วนใหญ่
- จ่ายให้บุคคลธรรมดาเป็นงวด ๆ (งวด 1, งวดสุดท้าย) โดยไม่มีรายการสินค้า มักเป็นค่าแรงช่าง (labor)
- ถ้าข้อมูลไม่พอจะบอกได้จริง ให้ตอบ category = "unsure" อย่าเดา — แอดมินจะมารีวิวรายการที่ unsure
- confidence: high = ชัดเจนจากข้อมูล, medium = น่าจะใช่แต่มีทางอื่น, low = เดาจากเบาะแสน้อย
- reason: ภาษาไทยสั้น ๆ ไม่เกิน 1 ประโยค บอกว่าดูจากอะไร
- ตอบทุก id ที่ได้รับ ครบทุกตัว`

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['results'],
  properties: {
    results: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'category', 'confidence', 'reason'],
        properties: {
          id: { type: 'string' },
          category: { type: 'string', enum: [...CATEGORY_KEYS, 'unsure'] },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
          reason: { type: 'string' },
        },
      },
    },
  },
} as const

export interface AiCategory { id: string; category: string; confidence: 'high' | 'medium' | 'low'; reason: string }

export type CategorizeResult =
  | { ok: true; results: AiCategory[]; model: string }
  | { ok: false; error: string; disabled?: boolean }

export async function categorize(rows: { r: Expense; items: string[] }[]): Promise<CategorizeResult> {
  const client = claude()
  if (!client) return { ok: false, disabled: true, error: 'ยังไม่ได้ตั้ง ANTHROPIC_API_KEY' }
  if (!rows.length) return { ok: true, results: [], model: CATEGORY_MODEL }

  const input = rows.map(({ r, items }) => ({
    id: r.id,
    ร้าน: r.vendor,
    เอกสาร: r.description,
    หมายเหตุ: r.notes.replace(/^AI Extracted \(\d+%\)( via LINE)?\s*\|?\s*/, '').slice(0, 200),
    รายการสินค้า: items.slice(0, 8),
    ยอด: r.paid,
    โครงการ: r.project,
  }))

  try {
    const message = await client.beta.messages.create({
      model: CATEGORY_MODEL,
      // Thinking counts against this too; the answer itself is ~60 tokens a row.
      max_tokens: 16000,
      system: SYSTEM,
      thinking: { type: 'adaptive' },
      output_config: { effort: EFFORT, format: { type: 'json_schema', schema: SCHEMA as unknown as Record<string, unknown> } },
      // If a safety classifier declines, the API re-runs the request on a
      // fallback model inside the same call instead of returning nothing.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages: [{ role: 'user', content: JSON.stringify(input) }],
    }, { timeout: 55_000 })

    if (message.stop_reason === 'refusal') return { ok: false, error: 'โมเดลปฏิเสธคำขอนี้' }
    if (message.stop_reason === 'max_tokens') return { ok: false, error: 'คำตอบยาวเกิน ลองใหม่' }
    const text = message.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map(b => b.text).join('')
    if (!text) return { ok: false, error: 'Claude ไม่ได้ส่งผลลัพธ์กลับมา' }

    const parsed = JSON.parse(text) as { results?: unknown }
    const want = new Set(rows.map(x => x.r.id))
    // Trust nothing the model shaped: an unknown id or category is dropped,
    // and the row stays unread so the next run asks again.
    const results = (Array.isArray(parsed.results) ? parsed.results : [])
      .filter((x): x is AiCategory =>
        !!x && typeof x === 'object' &&
        want.has((x as AiCategory).id) &&
        [...CATEGORY_KEYS, 'unsure'].includes((x as AiCategory).category) &&
        ['high', 'medium', 'low'].includes((x as AiCategory).confidence))
      .map(x => ({ ...x, reason: String(x.reason ?? '').slice(0, 200) }))
    return { ok: true, results, model: message.model || CATEGORY_MODEL }
  } catch (e) {
    return { ok: false, error: describeError(e) }
  }
}
