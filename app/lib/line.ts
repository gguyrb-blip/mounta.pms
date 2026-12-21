// lib/line.ts — LINE Messaging API push, through the SANN Bot Official Account.
//
// A LINE Official Account and a LINE bot are the same thing: the OA already has
// a Messaging API channel, so nothing new has to be created — only the token
// taken out of the Developers Console.
//
// Env-gated, like lib/ttlock.ts: every function below is a quiet no-op until the
// token is set, so this file changes nothing about a deployment that has not
// configured LINE.
//
// Required env (server-only):
//   LINE_CHANNEL_ACCESS_TOKEN   Developers Console → Messaging API → long-lived token
//   LINE_CHANNEL_SECRET         Developers Console → Basic settings (verifies webhooks)
//   LINE_CHANNEL_ACCESS_TOKEN_2 … _5  optional spare bots, used in order when the
//                               ones before them are out of monthly quota or not
//                               in the group. A group holds ONE Official Account,
//                               so a spare is swapped in by hand when one runs out.
//   LINE_CHANNEL_SECRET_2 … _5  the spares' secrets, so their webhooks are accepted
//   LINE_LAUNDRY_GROUP_<VENDOR> the group shared with that laundry, e.g.
//                               LINE_LAUNDRY_GROUP_JJ_LAUNDRY
//   LINE_LAUNDRY_GROUP_ID       legacy single-vendor group; used only while no
//                               per-vendor variable is set anywhere
//   LINE_LAUNDRY_INTERNAL_GROUP_ID  optional — our own group, gets the full notice
//   LINE_WEBHOOK_FORWARD_URL    optional — a channel allows one webhook URL, so
//                               if another program already had it, put its
//                               address here and events reach both.
//
// A group id cannot be read anywhere in the LINE app or in OA Manager. It only
// ever arrives in a webhook event, which is why the webhook route exists at all.
import crypto from 'crypto'
import { propertyThByName } from './property-th'

const API = 'https://api.line.me/v2/bot'

export function lineEnabled(): boolean {
  return !!process.env.LINE_CHANNEL_ACCESS_TOKEN
}

/**
 * Where laundry notices go. Null = configured for nothing, so send nothing.
 *
 * Two groups, because they hold different people. The vendor group is shared
 * with the laundry, so it gets the facts both sides are counting; the internal
 * one is ours and gets everything. Either may be unset — a property with only
 * one group configured simply sends to that one.
 */
export function laundryGroupId(): string | null {
  return process.env.LINE_LAUNDRY_GROUP_ID || null
}

/** Env name a vendor's group lives under: jj_laundry → LINE_LAUNDRY_GROUP_JJ_LAUNDRY */
export const vendorGroupEnv = (vendorKey: string) =>
  `LINE_LAUNDRY_GROUP_${String(vendorKey).toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`

/**
 * The group shared with ONE laundry.
 *
 * A single group worked while there was a single laundry. Changing suppliers
 * makes that dangerous rather than merely limiting: every batch would land in
 * the outgoing laundry's chat, including the ones belonging to their
 * replacement — telling each what the other is handling.
 *
 * So the group is looked up per vendor. LINE_LAUNDRY_GROUP_ID still answers for
 * everyone while no per-vendor variable exists anywhere, which is today's
 * deployment; once one is set, every vendor needs its own and a vendor without
 * one is sent nothing rather than sent to a stranger. The status page lists who
 * is missing.
 */
export function vendorGroupId(vendorKey: string | null | undefined): string | null {
  const own = vendorKey ? process.env[vendorGroupEnv(vendorKey)] : null
  if (own) return own
  const anyPerVendor = Object.keys(process.env).some(
    k => k.startsWith('LINE_LAUNDRY_GROUP_') && k !== 'LINE_LAUNDRY_GROUP_ID'
      && k !== 'LINE_LAUNDRY_INTERNAL_GROUP_ID' && !!process.env[k],
  )
  return anyPerVendor ? null : (process.env.LINE_LAUNDRY_GROUP_ID || null)
}
/**
 * Our own LINE group — gets the full notice. Set LINE_LAUNDRY_INTERNAL_OFF=1 to
 * send to the laundry's group only (it spends the same free quota, a message
 * per member).
 */
export function laundryInternalGroupId(): string | null {
  if (process.env.LINE_LAUNDRY_INTERNAL_OFF === '1') return null
  return process.env.LINE_LAUNDRY_INTERNAL_GROUP_ID || null
}

/**
 * Is this webhook really from LINE?
 *
 * The webhook URL is public and unauthenticated by necessity — LINE calls it —
 * so the signature is the only thing separating a real event from anyone who
 * has guessed the address. Compared in constant time: a fast rejection leaks
 * how much of a forged signature was right.
 */
export function verifyLineSignature(rawBody: string, signature: string | null): boolean {
  return lineSignatureBot(rawBody, signature) > 0
}

/**
 * WHICH of our bots sent this webhook: 1 for LINE_CHANNEL_SECRET, 2 for
 * LINE_CHANNEL_SECRET_2 … — 0 when none of them signed it.
 *
 * Several bots share the one webhook URL because a LINE group holds only one
 * Official Account: when the first runs out of monthly quota it is taken out of
 * the laundry's group and a spare invited in its place, and the spare's own
 * events have to be accepted here to show which group it has joined.
 */
export function lineSignatureBot(rawBody: string, signature: string | null): number {
  if (!signature) return 0
  const secrets = [process.env.LINE_CHANNEL_SECRET]
  for (let i = 2; i <= 5; i++) secrets.push(process.env[`LINE_CHANNEL_SECRET_${i}`])
  const b = Buffer.from(signature)
  for (let i = 0; i < secrets.length; i++) {
    const secret = secrets[i]
    if (!secret) continue
    const a = Buffer.from(crypto.createHmac('sha256', secret).update(rawBody).digest('base64'))
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return i + 1
  }
  return 0
}

export type PushResult =
  | { ok: true; as?: 'text' | 'flex'; bot?: number }
  | { ok: false; error: string; skip?: boolean; quota?: boolean }

/** A LINE message object — text or flex. Shape is LINE's, not ours. */
type LineMessage = Record<string, unknown>

/**
 * Every bot we may send with, in order: LINE_CHANNEL_ACCESS_TOKEN, then the
 * spares LINE_CHANNEL_ACCESS_TOKEN_2, _3 … up to _5.
 *
 * WHY SPARES. The free plan allows 300 messages a month, and LINE counts one per
 * person who receives it: one notice into a seven-person group is seven. A
 * month of laundry used the lot by the 12th. A spare bot — another free Official
 * Account, invited into the same groups — carries on when the first is refused,
 * so a laundry batch is never a notice nobody got.
 */
export function lineTokens(): string[] {
  const t = [process.env.LINE_CHANNEL_ACCESS_TOKEN]
  for (let i = 2; i <= 5; i++) t.push(process.env[`LINE_CHANNEL_ACCESS_TOKEN_${i}`])
  return t.filter((x): x is string => !!x)
}

// Bots LINE has already refused for quota this month, so the next notice goes
// straight to one that still has messages instead of asking again. Per
// instance and forgotten on a cold start, which only costs one refused call.
const spent = new Map<number, string>()
const thisMonth = () => new Date().toISOString().slice(0, 7)

async function pushWith(token: string, to: string, message: LineMessage): Promise<{ ok: true } | { ok: false; status: number; detail: string }> {
  try {
    const res = await fetch(`${API}/message/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ to, messages: [message] }),
    })
    if (res.ok) return { ok: true }
    return { ok: false, status: res.status, detail: (await res.text().catch(() => '')).slice(0, 300) }
  } catch (e) {
    return { ok: false, status: 0, detail: e instanceof Error ? e.message : 'push failed' }
  }
}

/**
 * Send to a user, group or room, with the first bot that can.
 *
 * Moves to the next bot when one is out of quota (429), and also when a spare
 * is refused for the group itself (400/403 — not invited yet, or a group id it
 * cannot see): a half-set-up spare must not be the reason a notice is lost.
 * `bot` (1-based) pins one bot, for the webhook's test of each.
 *
 * `skip: true` means "not applicable" — LINE is off, or nowhere was configured
 * to send to. A quota failure is flagged separately: it fixes itself next month
 * and needs a person to decide about bots or the plan, not about the code.
 */
async function push(to: string | null, message: LineMessage, bot?: number): Promise<PushResult> {
  const tokens = lineTokens()
  if (!tokens.length) return { ok: false, error: 'LINE ยังไม่ได้ตั้งค่า (env)', skip: true }
  if (!to) return { ok: false, error: 'ยังไม่ได้ตั้งค่ากลุ่มปลายทาง', skip: true }
  const order = bot ? [bot - 1].filter(i => i >= 0 && i < tokens.length) : tokens.map((_, i) => i)
  if (!order.length) return { ok: false, error: `ไม่มี Bot ตัวที่ ${bot}` }
  const month = thisMonth()
  // Spent bots last rather than never: a new month, or a plan upgrade, should
  // not need a redeploy to be noticed.
  const tries = bot ? order : [...order.filter(i => spent.get(i) !== month), ...order.filter(i => spent.get(i) === month)]
  const errors: string[] = []
  let allQuota = true
  for (const i of tries) {
    const r = await pushWith(tokens[i], to, message)
    if (r.ok) return { ok: true, bot: i + 1 }
    if (r.status === 429) { spent.set(i, month); errors.push(`Bot ${i + 1}: โควตาเต็ม`); continue }
    allQuota = false
    errors.push(`Bot ${i + 1}: LINE ${r.status} ${r.detail}`.trim())
    // A bad message is bad for every bot; only a recipient problem is worth
    // trying again with the next one.
    if (r.status !== 400 && r.status !== 403 && r.status !== 0) break
  }
  return allQuota
    ? { ok: false, quota: true, error: `โควตาข้อความ LINE เต็มแล้วทุก Bot (429) · ${errors.join(' · ')}` }
    : { ok: false, error: errors.join(' · ') }
}

export async function pushText(to: string | null, text: string, bot?: number): Promise<PushResult> {
  // LINE rejects a text message over 5000 characters outright. Losing the tail
  // of a long laundry list beats losing the whole notice.
  const body = text.length > 4900 ? text.slice(0, 4900) + '\n…' : text
  const r = await push(to, { type: 'text', text: body }, bot)
  return r.ok ? { ok: true, as: 'text', bot: r.bot } : r
}

/**
 * Send the card, and fall back to the plain text if LINE will not take it.
 *
 * A Flex bubble is a nested JSON document that LINE validates strictly — one
 * malformed field and the whole push is refused. The notice itself is the point,
 * not its presentation, so a rejected card retries as the text version rather
 * than becoming a laundry batch nobody was told about.
 */
export async function pushFlex(
  to: string | null, altText: string, bubble: unknown, fallbackText: string, bot?: number,
): Promise<PushResult> {
  const r = await push(to, {
    type: 'flex',
    // What the notification bar and the chat list show. A phone gives it one
    // line, so it carries the summary rather than the word "Flex Message".
    altText: altText.slice(0, 380),
    contents: bubble,
  }, bot)
  if (r.ok) return { ok: true, as: 'flex', bot: r.bot }
  // Quota is not a formatting problem — retrying as text spends another message
  // to be refused again.
  if ('quota' in r && r.quota) return r
  if ('skip' in r && r.skip) return r
  const plain = await pushText(to, fallbackText, bot)
  return plain.ok
    ? { ok: true, as: 'text', bot: plain.bot }
    : { ok: false, error: `flex: ${r.error} · text: ${plain.error}` }
}

/**
 * The branch, as the people reading this say it out loud.
 *
 * The stored names are the trading names the OTAs list — "SANN Stay Hatyai -
 * 4BR House" — which belong on a booking confirmation, not in a message to a
 * laundry driver. lib/property-th already holds the Thai names for exactly this
 * reason, so the card uses those rather than inventing a second set.
 *
 * Used by both the card and its plain-text fallback: the two must never name
 * the same building differently.
 */
const branchName = (p: string) => propertyThByName(p)

/**
 * The same facts the notification email carries, as plain text.
 *
 * Built from the email's own arguments rather than from a second copy of the
 * data, so the two can never drift into saying different things about the same
 * batch of laundry.
 */
export function lineTextFromNotice(
  subject: string,
  lines: Record<string, unknown>,
  opts: {
    property?: string | null
    banner?: { text: string; sub?: string } | null
    table?: { title?: string; head?: unknown[]; rows?: { cells: unknown[] }[] } | null
    url?: string | null
  } = {},
): string {
  const out: string[] = []
  out.push(opts.property ? `${subject} · ${branchName(opts.property)}` : subject)
  if (opts.banner) out.push(opts.banner.sub ? `${opts.banner.text} — ${opts.banner.sub}` : opts.banner.text)

  // Empty values are dropped for the same reason the email drops them: a row
  // reading "ขาด 0" on every message trains the reader to skip the line that
  // matters.
  const detail = Object.entries(lines)
    .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
    // The property is already in the first line. Email has room to repeat it in
    // the detail block; a phone notification does not, and every line that says
    // nothing new pushes the one that matters further down.
    .filter(([, v]) => !opts.property || String(v) !== opts.property)
    .map(([k, v]) => `${k}: ${v}`)
  if (detail.length) out.push('', ...detail)

  const rows = opts.table?.rows ?? []
  if (rows.length) {
    out.push('', opts.table?.title ?? '')
    for (const r of rows) out.push(r.cells.map(c => String(c ?? '')).join('  '))
  }
  if (opts.url) out.push('', opts.url)
  return out.filter(l => l !== undefined).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

// ── Flex card ────────────────────────────────────────────────────────────
//
// The same notice as a designed bubble instead of a wall of text. Built from
// the email's own palette so a manager moving between the two is looking at one
// thing, not two.
//
// Deliberately NOT a rendered image. An image cannot be copied from, searched
// for, or read out at a sensible size on a small phone, and it would need a
// renderer and somewhere public to host the PNG. The figures here stay
// selectable — which matters, because the person reading this is usually
// checking them against the laundry's paper slip.

import { TONE, RED, TEXT, MUTED, LINE as LINE_RULE, CREAM, type Tone } from './email-brand'
import { BRAND_NAME } from '@/lib/brand'

type Row = { label: string; value: string }

/**
 * The strip across the top of the card.
 *
 * Just the brand. It said "SANN · HOSTEL OS", which named the system that sent
 * the card rather than anything the laundry group would recognise — and the
 * account posting it already shows its own name directly above the bubble, so
 * anything longer only says the same thing twice.
 */
const CARD_HEADER = `${BRAND_NAME}`

const txt = (text: string, o: Record<string, unknown> = {}) => ({ type: 'text', text, wrap: true, ...o })

/** label on the left, value on the right — the shape the email already uses. */
const kv = (r: Row) => ({
  type: 'box', layout: 'horizontal', margin: 'md',
  contents: [
    txt(r.label, { size: 'sm', color: MUTED, flex: 4 }),
    txt(r.value, { size: 'sm', color: TEXT, weight: 'bold', align: 'end', flex: 6 }),
  ],
})

export function lineFlexFromNotice(
  subject: string,
  lines: Record<string, unknown>,
  opts: {
    property?: string | null
    banner?: { text: string; sub?: string; tone?: Tone } | null
    table?: { title?: string; rows?: { cells: unknown[] }[] } | null
    url?: string | null
    header?: string
  } = {},
): unknown {
  const tone = TONE[opts.banner?.tone ?? 'plain'] ?? TONE.plain
  const body: unknown[] = []

  body.push(txt(subject, { size: 'lg', weight: 'bold', color: RED }))

  // Which branch this linen belongs to.
  //
  // The text version puts it in the first line and then drops the duplicate
  // "สาขา" row. The card kept the same filter and never grew the replacement,
  // so it named the laundry and the dates and no building at all — to a vendor
  // collecting from two of them.
  if (opts.property) {
    body.push(txt(branchName(opts.property), { size: 'sm', color: MUTED, margin: 'xs' }))
  }

  // The one number the reader opened this for, in its own tinted box.
  if (opts.banner) {
    body.push({
      type: 'box', layout: 'vertical', margin: 'lg', paddingAll: '14px',
      backgroundColor: tone.bg, cornerRadius: '10px',
      borderWidth: '1px', borderColor: tone.bd,
      contents: [
        txt(opts.banner.text, { size: 'xl', weight: 'bold', color: tone.fg, align: 'center' }),
        ...(opts.banner.sub ? [txt(opts.banner.sub, { size: 'xs', color: MUTED, align: 'center', margin: 'sm' })] : []),
      ],
    })
  }

  // Same rule as the text and the email: a row with nothing in it is a row that
  // teaches the reader to skip rows.
  const detail = Object.entries(lines)
    .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
    .filter(([, v]) => !opts.property || String(v) !== opts.property)
    .map(([label, v]) => kv({ label, value: String(v) }))
  if (detail.length) {
    body.push({ type: 'box', layout: 'vertical', margin: 'lg', contents: detail })
  }

  const rows = opts.table?.rows ?? []
  if (rows.length) {
    body.push({ type: 'separator', margin: 'xl', color: LINE_RULE })
    if (opts.table?.title) body.push(txt(opts.table.title, { size: 'xs', color: MUTED, margin: 'lg' }))
    body.push({
      type: 'box', layout: 'vertical', margin: 'md',
      // First cell is the linen; the rest are counts and the verdict, which
      // belong together on the right the way they do on the slip.
      contents: rows.slice(0, 40).map(r => {
        const [name, ...rest] = r.cells.map(c => String(c ?? ''))
        const verdict = rest[rest.length - 1] ?? ''
        const off = /ขาด|เกิน/.test(verdict)
        return {
          type: 'box', layout: 'horizontal', margin: 'sm',
          contents: [
            txt(name, { size: 'sm', color: TEXT, flex: 5 }),
            txt(rest.join('  '), {
              size: 'sm', align: 'end', flex: 5,
              color: off ? TONE.bad.fg : MUTED,
              weight: off ? 'bold' : 'regular',
            }),
          ],
        }
      }),
    })
  }

  return {
    type: 'bubble',
    header: {
      type: 'box', layout: 'vertical', paddingAll: '14px', backgroundColor: CREAM,
      contents: [txt(opts.header ?? CARD_HEADER, { size: 'xxs', color: MUTED, align: 'center', weight: 'bold' })],
    },
    body: { type: 'box', layout: 'vertical', paddingAll: '18px', contents: body },
    ...(opts.url ? {
      footer: {
        type: 'box', layout: 'vertical', paddingAll: '12px',
        contents: [{
          type: 'button', style: 'primary', color: RED, height: 'sm',
          action: { type: 'uri', label: 'เปิดหน้า Laundry', uri: opts.url },
        }],
      },
    } : {}),
  }
}

/**
 * Send one notice to every group configured for it.
 *
 * Each group is pushed independently: the vendor's copy failing must not stop
 * ours, and a group that is not configured is skipped rather than reported as a
 * failure. Returns what happened per group so the caller can log only what
 * actually went wrong.
 */
export async function pushNoticeTo(
  targets: { to: string | null; label: string; required?: boolean; altText: string; bubble: unknown; text: string }[],
): Promise<{ sent: number; failures: { label: string; error: string; quota?: boolean }[] }> {
  const failures: { label: string; error: string; quota?: boolean }[] = []
  let sent = 0
  for (const t of targets) {
    if (!t.to) {
      // A group nobody configured is a no-op — unless somebody was supposed to
      // be told. The laundry's own group is not optional: skipping it quietly
      // is how a batch reached our internal chat and nowhere else, with the
      // only symptom being a supplier who never mentioned it.
      if (t.required) {
        failures.push({ label: t.label, error: `ยังไม่ได้ตั้งกลุ่มของ ${t.label} — ไม่ได้ส่งอะไรออกไป` })
      }
      continue
    }
    const r = await pushFlex(t.to, t.altText, t.bubble, t.text)
    if (r.ok) sent++
    else if (!('skip' in r && r.skip)) {
      failures.push({ label: t.label, error: r.error, quota: 'quota' in r ? r.quota : undefined })
    }
  }
  return { sent, failures }
}
