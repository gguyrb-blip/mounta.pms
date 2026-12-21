// lib/ai-insights — the AI Insights page, backed by a model instead of by four
// hand-written if-statements.
//
// What was there before called itself "AI insights" and was a rule per card:
// revenue up, occupancy under 50%, ADR exists. It could only ever say the three
// things it was written to say, and it said them whatever the numbers were.
//
// This sends the SAME figures the Business Review draws — derived in
// lib/insights, so the model and the screens cannot disagree — and asks for
// findings in Thai.
//
// Two rules it is built around:
//
//   1. No guest data ever leaves. The digest below is months, rates, channel
//      mix and nationality COUNTS. Names, emails, phone numbers, passport
//      numbers, door codes and the returning-guest leaderboard are not in it,
//      and the digest is built by naming the fields to include rather than by
//      deleting the ones to drop — so a new PII column added upstream cannot
//      silently start being sent.
//
//   2. The model reads, it does not compute. Every rate in the digest was
//      already worked out by lib/insights under the admin's own rules (ADR over
//      nights SOLD, occupancy over nights slept in). Asking a model to divide
//      is how a report ends up with a number no screen can reproduce.
//
// Env-gated exactly like lib/passport-ocr: with no ANTHROPIC_API_KEY the
// feature reports itself unavailable and the page falls back to the rule-based
// cards. It never throws — a failed analysis is a message, not a broken page.
//
// Opus, and at high effort, because of rule 1 below: every figure has to come
// from the digest, and the one failure that matters here is a confident
// sentence built on a number nobody can find on any screen. Adaptive thinking
// gives it room to work through the months before it writes, which is the
// difference between reading the table and pattern-matching it. The analysis
// runs behind a button and is cached for an hour, so the spend is a few baht a
// day — see app/api/admin/insights/ai.
import type { InsightsData, PropertyInsights } from '@/lib/insights'
import { claude, claudeEnabled, textOf, describeError } from '@/lib/anthropic'
import { BRAND_NAME } from '@/lib/brand'

const MODEL = process.env.ANTHROPIC_INSIGHTS_MODEL || 'claude-opus-5-5'
/** low | medium | high | xhigh | max. The default on this model is medium. */
const EFFORT = (process.env.ANTHROPIC_INSIGHTS_EFFORT || 'high') as 'low' | 'medium' | 'high' | 'xhigh' | 'max'
/** Enough history to see a season; more is mostly tokens. */
const MONTHS = 14

export interface AiFinding {
  title: string
  body: string
  /** What to do about it, or '' when the finding is just a fact worth knowing. */
  action: string
  tone: 'warn' | 'tip' | 'good'
  /** The figures it leaned on, so a reader can check it rather than trust it. */
  evidence: string[]
}

export type AiInsightsResult =
  | { ok: true; findings: AiFinding[]; model: string; generatedAt: string; months: number }
  | { ok: false; disabled?: boolean; error: string }

export function aiInsightsEnabled(): boolean {
  return claudeEnabled()
}

// Enforced server-side, so a finding cannot arrive without its evidence and
// tone cannot arrive as something the page has no colour for. normalise()
// below stays as the last line of defence — it also trims and caps lengths —
// but it is no longer what holds the shape together.
const FINDINGS_SCHEMA = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          body: { type: 'string' },
          action: { type: 'string' },
          tone: { type: 'string', enum: ['warn', 'tip', 'good'] },
          evidence: { type: 'array', items: { type: 'string' } },
        },
        required: ['title', 'body', 'action', 'tone', 'evidence'],
        additionalProperties: false,
      },
    },
  },
  required: ['findings'],
  additionalProperties: false,
} as const

/* ── the digest ─────────────────────────────────────────────────────────── */

const r0 = (n: number) => Math.round(n)

/** One property, reduced to the figures a revenue manager would ask for. */
function digestProperty(p: PropertyInsights, thisMonth: string) {
  const months = p.months
    .filter(m => m.m <= thisMonth || m.nights > 0) // past, plus anything on the books
    .slice(-MONTHS)
    .map(m => ({
      month: m.m,
      revenue: r0(m.rev),
      nights_slept: m.nights,
      nights_sold: m.soldNights,
      comp_nights: m.compNights,
      comp_value: r0(m.compValue),
      capacity: m.cap,
      occupancy_pct: m.occ,
      adr: m.adr,
      revpar: m.revpar,
      expense: r0(m.expense),
      net: r0(m.net),
      margin_pct: m.margin,
      is_future: m.future,
      is_current: m.current,
    }))

  return {
    property: p.name,
    type: p.type,
    sellable_units: p.sellable,
    opened: p.opened,
    months,
    room_mix: p.rooms.map(r => ({
      room: r.k, units: r.units, bookings: r.bk,
      nights: r.nights, nights_sold: r.soldNights, revenue: r0(r.rev), adr: r.adr,
      on_the_books: r.future,
    })),
    channel_mix: p.sources.map(s => ({ channel: s.k, bookings: s.v, pct: s.pct })),
    nationality_mix: p.nats.map(s => ({ nationality: s.k, bookings: s.v, pct: s.pct })),
    length_of_stay: p.los.map(s => ({ nights: s.k, bookings: s.v, pct: s.pct })),
    lead_time: p.lead.map(s => ({ days_ahead: s.k, bookings: s.v, pct: s.pct })),
    avg_length_of_stay: p.avgLos,
    avg_lead_days: p.avgLead,
    receivable_outstanding: r0(p.receivable),
    repeat_guests: {
      guests: p.returning.guests,
      returners: p.returning.returners,
      repeat_pct: p.returning.pct,
      extensions: p.returning.extensions,
      median_gap_days: p.returning.medianGap,
      revenue_from_repeat_pct: p.returning.revPct,
      ltv_repeat: r0(p.returning.ltvRet),
      ltv_one_time: r0(p.returning.ltvOne),
    },
  }
}

/** The whole business, PII-free, as the model will see it. */
export function buildDigest(data: InsightsData) {
  return {
    today: data.today,
    this_month: data.thisMonth,
    currency: 'THB',
    conventions: {
      adr: 'revenue ÷ nights SOLD. A complimentary night is not sold; a no-show IS (non-refundable).',
      occupancy: 'nights SLEPT IN ÷ capacity. A complimentary night counts; a no-show does not.',
      revpar: 'revenue ÷ capacity.',
      future_months: 'is_future = on the books, not yet stayed. Never compare it with a finished month as if it were final.',
    },
    properties: data.properties.map(p => digestProperty(p, data.thisMonth)),
  }
}

/* ── the ask ────────────────────────────────────────────────────────────── */

const SYSTEM_PROMPT = `คุณคือ Revenue Manager ของโรงแรมขนาดเล็กในหาดใหญ่ ประเทศไทย (${BRAND_NAME}) กำลังอ่านตัวเลขจริงของกิจการเพื่อหาสิ่งที่เจ้าของควรรู้และควรลงมือทำ

ข้อมูลที่ได้รับคือ JSON ที่คำนวณเสร็จแล้วทั้งหมด

กฎที่ห้ามละเมิด:
1. ห้ามคำนวณเลขใหม่หรือเดาเลขที่ไม่มีใน JSON — ใช้เฉพาะตัวเลขที่ให้มา ถ้าจะเปรียบเทียบ ให้เทียบตัวเลขสองตัวที่มีอยู่จริง
2. ห้ามสรุปเดือนที่ is_future = true ว่าเป็นผลงานที่แย่ลง — เดือนนั้นคือยอดจองล่วงหน้าที่ยังไม่ครบ
3. ถ้าข้อมูลน้อยเกินกว่าจะสรุปได้ ให้พูดตรง ๆ ว่ายังสรุปไม่ได้ และบอกว่าต้องรอถึงเมื่อไหร่ ดีกว่าเดา
4. เรียงจากเรื่องที่กระทบเงินมากที่สุดก่อน
5. แต่ละข้อต้องอ้างตัวเลขจริงใน evidence ให้ผู้อ่านตรวจสอบย้อนได้
6. อย่าเขียนข้อที่เจ้าของทำอะไรกับมันไม่ได้ และอย่าเขียนข้อที่ซ้ำกัน

สิ่งที่ควรมองหา: ADR เทียบระหว่างเดือนและระหว่างช่องทางขาย, occupancy ที่ต่ำผิดปกติในบางเดือน, ช่องทางที่สัดส่วนเปลี่ยน, ห้องประเภทที่ขายไม่ออกหรือขายต่ำกว่าประเภทอื่น, ต้นทุนที่โตเร็วกว่ารายได้, margin ที่หดลง, ยอดค้างรับ (receivable) ที่ค้างนาน, แขกกลับมาซ้ำและมูลค่าของเขา, lead time กับ length of stay ที่บอกว่าควรตั้งราคายังไง, และคืนที่แจกฟรี (comp) ว่าคุ้มกับมูลค่าที่เสียไปไหม

แต่ละข้อประกอบด้วย:
- title: สั้น ไม่เกิน 60 ตัวอักษร เป็นข้อสรุป ไม่ใช่หัวข้อกว้าง ๆ
- body: 1–3 ประโยค ภาษาไทย อธิบายว่าเกิดอะไรขึ้นและทำไมถึงสำคัญ
- action: สิ่งที่ควรทำต่อแบบลงมือได้จริง ถ้าเป็นแค่ข้อมูลที่ควรรู้ ให้ใส่ ""
- tone: warn = ต้องแก้, tip = โอกาส, good = ผลดีที่ควรรักษาไว้
- evidence: ตัวเลขที่ใช้ เช่น ["ADR 2026-09 ฿635 → 2026-10 ฿548", "occupancy 2026-10 41%"]

ให้ 3–7 ข้อ`

/**
 * Analyse the business. Never throws: every failure comes back as
 * `{ ok: false, error }` for the caller to show as a message.
 */
export async function analyseInsights(data: InsightsData): Promise<AiInsightsResult> {
  const client = claude()
  if (!client) return { ok: false, disabled: true, error: 'ANTHROPIC_API_KEY ยังไม่ได้ตั้งค่า' }

  const digest = buildDigest(data)
  // Nothing to read yet — say so here rather than paying for the model to
  // discover it and answer with something vague.
  const anyNights = digest.properties.some(p => p.months.some(m => m.nights_slept > 0))
  if (!anyNights) return { ok: false, error: 'ยังไม่มีข้อมูลการเข้าพักมากพอให้วิเคราะห์' }

  try {
    const message = await client.messages.create({
      model: MODEL,
      // Thinking is billed as output and runs before a word is written, so the
      // ceiling has to cover both. The findings themselves are ~1-2K.
      max_tokens: 16000,
      system: SYSTEM_PROMPT,
      thinking: { type: 'adaptive' },
      output_config: { effort: EFFORT, format: { type: 'json_schema', schema: FINDINGS_SCHEMA } },
      messages: [{ role: 'user', content: JSON.stringify(digest) }],
      // A staff page should not hang on someone else's API. Under the route's
      // own maxDuration, so the timeout is ours and the error is readable.
    }, { timeout: 80_000 })

    if (message.stop_reason === 'refusal') {
      return { ok: false, error: 'โมเดลปฏิเสธคำขอนี้ ลองกดวิเคราะห์ใหม่อีกครั้ง' }
    }

    const content = textOf(message)
    if (!content) return { ok: false, error: 'Claude ไม่ได้ส่งผลลัพธ์กลับมา' }

    const parsed = JSON.parse(content) as { findings?: unknown }
    const findings = Array.isArray(parsed.findings) ? parsed.findings.map(normalise).filter(Boolean) as AiFinding[] : []
    if (!findings.length) return { ok: false, error: 'วิเคราะห์แล้วแต่ไม่พบประเด็นที่ชัดเจนพอจะรายงาน' }

    return {
      ok: true, findings, model: MODEL,
      generatedAt: new Date().toISOString(),
      months: digest.properties[0]?.months.length ?? 0,
    }
  } catch (e) {
    return { ok: false, error: describeError(e) }
  }
}

/** Trust nothing the model shaped — a missing title or a stray tone must not
 *  reach the page as `undefined`. */
function normalise(f: unknown): AiFinding | null {
  if (!f || typeof f !== 'object') return null
  const o = f as Record<string, unknown>
  const title = String(o.title ?? '').trim()
  const body = String(o.body ?? '').trim()
  if (!title || !body) return null
  const tone = o.tone === 'warn' || o.tone === 'good' ? o.tone : 'tip'
  const evidence = Array.isArray(o.evidence)
    ? o.evidence.map(x => String(x).trim()).filter(Boolean).slice(0, 6)
    : []
  return { title: title.slice(0, 120), body: body.slice(0, 600), action: String(o.action ?? '').trim().slice(0, 200), tone, evidence }
}
