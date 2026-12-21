// lib/anthropic — the one Claude client, and the env gate both AI features sit
// behind.
//
// Two features call a model: the passport reader on the check-in form, and the
// business analysis on Admin → AI Insights. They were written against OpenAI
// and never went live — the key was never set — so they move to Claude before
// first use rather than after.
//
// Both keep the shape they had: env-gated, and they NEVER throw. Without
// ANTHROPIC_API_KEY the feature reports itself unavailable and the screen it
// belongs to works exactly as before; a guest types the fields in by hand and
// the insights page falls back to its rule-based cards.
import Anthropic from '@anthropic-ai/sdk'

/** Set in Vercel. One key serves both features. */
export function claudeEnabled(): boolean {
  return !!process.env.ANTHROPIC_API_KEY
}

let cached: Anthropic | null = null

/**
 * The shared client, or null when no key is set.
 *
 * maxRetries is 1, not the SDK's 2: these calls sit in front of a guest at a
 * check-in screen, and the wall clock is timeout × (retries + 1). One retry
 * covers a blip; three attempts just make the spinner outlast the guest's
 * patience.
 */
export function claude(): Anthropic | null {
  if (!claudeEnabled()) return null
  if (!cached) cached = new Anthropic({ maxRetries: 1 })
  return cached
}

/** The text Claude wrote, with thinking and any other block type left out. */
export function textOf(message: Anthropic.Message): string {
  return message.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map(b => b.text)
    .join('')
    .trim()
}

/**
 * A failure, said in a way that can be shown to staff — and never carrying the
 * key. Typed classes rather than string matching, most specific first, so a
 * rate limit and a bad request do not read the same.
 */
export function describeError(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return 'ANTHROPIC_API_KEY ไม่ถูกต้องหรือหมดอายุ'
  if (e instanceof Anthropic.RateLimitError) return 'เรียกถี่เกินไป รอสักครู่แล้วลองใหม่'
  if (e instanceof Anthropic.APIConnectionTimeoutError) return 'Claude ใช้เวลานานเกินไป ลองใหม่อีกครั้ง'
  if (e instanceof Anthropic.APIConnectionError) return 'ต่อ Claude ไม่ได้ ลองใหม่อีกครั้ง'
  if (e instanceof Anthropic.APIError) return `Claude ตอบกลับ ${e.status}: ${redact(e.message)}`
  return redact(e instanceof Error ? e.message : String(e))
}

/** A key must never reach a browser, a log line or an audit row. */
const redact = (s: string) =>
  s.slice(0, 300).replace(/sk-ant-[A-Za-z0-9_-]+/g, 'sk-ant-***')

/**
 * What a `media_type` may be.
 *
 * The OpenAI call took a data: URL and never looked at the type; Claude
 * validates it and rejects the rest, and the check-in form offers HEIC — which
 * iPhones send as image/heic and which would have failed the whole request.
 * Anything unrecognised is sent as JPEG, which is what a phone camera upload
 * almost always is, rather than failing before the model has seen it.
 */
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp'])

export function imageMediaType(mime: string | null | undefined): 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' {
  const m = String(mime ?? '').toLowerCase().split(';')[0].trim()
  if (m === 'image/jpg') return 'image/jpeg'
  return IMAGE_TYPES.has(m) ? (m as 'image/png') : 'image/jpeg'
}
