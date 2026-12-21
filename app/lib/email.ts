// lib/email.ts — send transactional email via Resend REST API (no SDK dependency)
// Requires env: RESEND_API_KEY, EMAIL_FROM, optional NOTIFICATION_EMAIL
// No-op (logs) when RESEND_API_KEY is missing — never throws.

import {
  shell, logoFor, esc, TONE, FONT_STACK,
  RED, TEXT, MUTED, SOFT, LINE, ADMIN, type Tone,
} from '@/lib/email-brand'
import { sendPush, pushText, type PushMessage } from '@/lib/push'

const RESEND_URL = 'https://api.resend.com/emails'

export interface EmailAttachment { filename: string; content: string } // content = base64

interface SendArgs {
  to: string
  subject: string
  html: string
  text?: string
  replyTo?: string
  attachments?: EmailAttachment[]
  /**
   * Extra headers. Marketing mail needs List-Unsubscribe, which is what puts
   * the one-click unsubscribe control in Gmail's own chrome — and a bulk send
   * without it is far likelier to be marked as spam by somebody who could not
   * find the link.
   */
  headers?: Record<string, string>
  /** Marketing sends from its own subdomain where one is configured, so a
   *  complaint about a promotion cannot sink the booking confirmations. */
  from?: string
}

/**
 * Every guest email leaves through here, so this is where the rendered body is
 * handed back for the log to keep. Returning it rather than having each helper
 * remember to is what lets `booking_emails` archive what the guest actually
 * received without nine call sites having to be told about it.
 */
export async function sendEmail({ to, subject, html, text, replyTo, attachments, headers, from: fromOverride }: SendArgs) {
  const apiKey = process.env.RESEND_API_KEY
  const from = fromOverride || process.env.EMAIL_FROM
  if (!apiKey || !to) {
    console.warn('[email] skip — no RESEND_API_KEY or recipient')
    return { skipped: true as const, html, subject }
  }
  if (!from) {
    console.error('[email] skip — EMAIL_FROM is not set. Refusing to send from ' +
      'Resend\'s sandbox address: guests would receive booking confirmations and ' +
      'door codes from an address that is not ours. Set EMAIL_FROM in the ' +
      'environment (see .env.local.example).')
    return { skipped: true as const, html, subject }
  }
  try {
    const res = await fetch(RESEND_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from, to, subject, html,
        text: text ?? html.replace(/<[^>]+>/g, ' '),
        ...(replyTo ? { reply_to: replyTo } : {}),
        ...(attachments?.length ? { attachments } : {}),
        ...(headers ? { headers } : {}),
      }),
    })
    if (!res.ok) {
      const error = await res.text()
      console.error('[email] resend error', error)
      return { skipped: false, ok: false, html, subject, error: error.slice(0, 300) }
    }
    // Resend's id for the message. A marketing send keeps it so the delivery
    // and bounce webhooks can find their way back to the recipient row.
    const body = await res.json().catch(() => ({})) as { id?: string }
    return { skipped: false, ok: true, html, subject, id: body.id ?? null }
  } catch (e) {
    console.error('[email] send failed', e)
    return { skipped: false, ok: false, html, subject }
  }
}

// ── Hotel notification (to NOTIFICATION_EMAIL = sannascent.co@gmail.com) ──
/** A table to print under the rows — a list of things, not a list of facts. */
export interface NotifyTable {
  title?: string
  head: string[]
  rows: { cells: (string | number)[]; tone?: Tone }[]
  /** Per-column alignment; anything past the first column defaults to right. */
  align?: ('left' | 'right')[]
}

export interface NotifyOpts {
  /** Picks the property's own wordmark for the header. */
  property?: string | null
  /** The one number the reader is opening this email for. */
  banner?: { text: string; sub?: string; tone: Tone }
  table?: NotifyTable
  /**
   * A caution under the detail — what the reader should not assume.
   *
   * Its own tinted block rather than one more label/value row, because it is
   * not a fact about the booking, it is a warning about the facts above it. A
   * row saying "auto-created" sits in the same list as the price and reads with
   * the same weight as the price, which is the opposite of the point.
   */
  footnote?: { text: string; tone?: Tone }
  cta?: { label: string; url: string }
  attachments?: EmailAttachment[]
  /**
   * Also put it on the phones of staff who subscribed to this topic (lib/push).
   * Title defaults to the subject, body to the first few rows. Left out, the
   * notification stays email-only — laundry counts and parser hiccups are not
   * worth waking anyone for.
   */
  push?: Omit<PushMessage, 'title'> & { title?: string }
}

/**
 * What a booking nobody typed is worth before somebody has looked at it.
 *
 * Every automatic booking path — a parsed email, a scraped PDF, an iCal feed —
 * produces a row that LOOKS exactly like one the desk keyed by hand, and the
 * notification announcing it looked the same too. `what` names the source, and
 * `check` the fields that source is most likely to have got wrong, so the
 * reader knows where to look rather than being told to check everything.
 */
export const autoCreatedNote = (what: string, check: string) =>
  `สร้างอัตโนมัติจาก${what} — ระบบอ่านข้อมูลเอง กรุณาตรวจสอบ${check} กับต้นทางอีกครั้ง แล้วแก้ในระบบได้เลยหากไม่ตรง`

/**
 * The staff notification email.
 *
 * Same card, typeface and palette as the guest mail, from lib/email-brand — it
 * was an unstyled two-column table before, which read as a machine's output
 * rather than as something from the hotel, and made a 24-line laundry count an
 * unreadable run-on sentence.
 *
 * Three layers, each optional, in the order the reader needs them: the number
 * that decides whether to act (banner), the facts behind it (rows), then the
 * detail that proves it (table). A notification with none of the extras still
 * renders as before, which is what the ten existing call sites pass.
 */
export async function sendHotelNotification(
  subject: string,
  lines: Record<string, unknown>,
  opts: NotifyOpts = {},
) {
  // Before the email check: a phone notification must not depend on the inbox
  // being configured. sendPush never throws.
  if (opts.push) {
    const body = opts.push.body ?? Object.values(lines)
      .filter(v => v !== null && v !== undefined && v !== '' && v !== '—')
      .slice(0, 4).map(String).join(' · ')
    await sendPush({ ...opts.push, title: pushText(opts.push.title ?? subject, 80), body: pushText(body) })
  }
  const to = process.env.NOTIFICATION_EMAIL
  if (!to) { console.warn('[email] no NOTIFICATION_EMAIL set'); return { skipped: true as const } }

  const rows = Object.entries(lines)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v], i) => `<tr>
      <td style="padding:11px 14px 11px 0;color:${SOFT};font-size:13.5px;vertical-align:top;white-space:nowrap;${i ? `border-top:1px solid ${LINE};` : ''}">${esc(k)}</td>
      <td style="padding:11px 0;color:${TEXT};font-size:14px;font-weight:700;text-align:right;${i ? `border-top:1px solid ${LINE};` : ''}">${esc(v)}</td>
    </tr>`).join('')

  const banner = opts.banner ? (() => {
    const t = TONE[opts.banner!.tone]
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 22px;">
      <tr><td style="background:${t.bg};border:1px solid ${t.bd};border-radius:14px;padding:18px 20px;text-align:center;">
        <div style="font-size:23px;font-weight:800;color:${t.fg};line-height:1.3;">${esc(opts.banner!.text)}</div>
        ${opts.banner!.sub ? `<div style="font-size:13px;color:${MUTED};margin-top:5px;">${esc(opts.banner!.sub)}</div>` : ''}
      </td></tr>
    </table>`
  })() : ''

  const table = opts.table ? (() => {
    const t = opts.table!
    const al = (i: number) => t.align?.[i] ?? (i === 0 ? 'left' : 'right')
    const head = t.head.map((h, i) =>
      `<th style="padding:0 0 8px;text-align:${al(i)};font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:${SOFT};font-weight:700;border-bottom:1px solid ${LINE};">${esc(h)}</th>`).join('')
    const body = t.rows.map(r => {
      const fg = r.tone && r.tone !== 'plain' ? TONE[r.tone].fg : TEXT
      return `<tr>${r.cells.map((c, i) =>
        `<td style="padding:9px 0;text-align:${al(i)};font-size:13.5px;color:${i === 0 ? MUTED : fg};font-weight:${i === 0 ? 400 : 700};border-bottom:1px solid ${LINE};">${esc(c)}</td>`).join('')}</tr>`
    }).join('')
    return `${t.title ? `<div style="font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:${SOFT};font-weight:700;margin:26px 0 10px;">${esc(t.title)}</div>` : '<div style="height:22px;"></div>'}
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;">
        <thead><tr>${head}</tr></thead><tbody>${body}</tbody>
      </table>`
  })() : ''

  const footnote = opts.footnote ? (() => {
    const t = TONE[opts.footnote!.tone ?? 'warn']
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:22px 0 0;">
      <tr><td style="background:${t.bg};border:1px solid ${t.bd};border-radius:12px;padding:13px 16px;">
        <div style="font-size:12.5px;line-height:1.75;color:${t.fg};">${esc(opts.footnote!.text)}</div>
      </td></tr>
    </table>`
  })() : ''

  const cta = opts.cta
    ? `<a href="${esc(opts.cta.url)}" style="display:inline-block;background:${RED};color:#fff;text-decoration:none;font-weight:700;font-size:14.5px;padding:13px 28px;border-radius:999px;font-family:${FONT_STACK};margin-bottom:14px;">${esc(opts.cta.label)}</a><br/>`
    : ''

  const html = shell({
    heading: esc(subject),
    eyebrow: 'HOSTEL OS',
    logoUrl: logoFor(opts.property),
    body: `${banner}<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;">${rows}</table>${table}${footnote}`,
    footer: `${cta}<p style="font-size:12.5px;color:${SOFT};margin:0;line-height:1.7;">
      SANN Hostel OS<br/>
      <a href="${ADMIN}/admin" style="color:${SOFT};text-decoration:none;">app.sannstay.com/admin</a>
    </p>`,
  })

  return sendEmail({ to, subject, html, attachments: opts.attachments })
}

// ── Booking confirmation (English only · SANN brand · sent on confirmed booking) ──
const WHATSAPP_NUMBER = '66656346834'           // +66 65 634 6834
const WHATSAPP_DISPLAY = '+66 65 634 6834'
const WHATSAPP_LINK = `https://wa.me/${WHATSAPP_NUMBER}`
// Real brand wordmark (transparent PNG), hosted on the marketing site.
const LOGO_URL = process.env.LOGO_URL || 'https://sannstay.com/images/logo.png'

/**
 * Kept for the callers that already exist (admin confirm, /api/stay/pay). The
 * copy now lives in lib/email-guest, which writes in the guest's own language;
 * this signature stays so nothing had to change at the call sites.
 */
export async function sendBookingConfirmed(params: {
  to: string
  guestName: string
  bookingRef: string
  checkIn?: string | null
  checkOut?: string | null
  guests?: number | null
  totalAmount?: number | null
  checkInTime?: string | null
  checkOutTime?: string | null
  propertyName?: string | null
  checkInUrl?: string | null
  lang?: 'th' | 'en' | null
}) {
  const { sendBookingConfirmedEmail } = await import('@/lib/email-guest')
  return sendBookingConfirmedEmail(params)
}

// ── Booking cancellation (English only · SANN brand · sent when a booking is
//    cancelled). reason: 'CXL' = cancelled by the hotel (apologetic + refund note),
//    'CXU' = cancelled at the guest's/user's request. ──
export async function sendBookingCancelled(params: {
  to: string
  guestName: string
  bookingRef: string
  /** lib/room-type — so the guest can tell which of their bookings this was. */
  roomType?: string | null
  checkIn?: string | null
  checkOut?: string | null
  reason?: string | null
}) {
  const replyTo = process.env.NOTIFICATION_EMAIL // hotel Gmail
  const fmtEN = (d?: string | null) =>
    d ? new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '—'

  const RED = '#c53112', TEXT = '#2a1f18', MUTED = '#6b4f3a', LINE = '#ecdfcf', CREAM = '#faf6ee'
  const byHotel = params.reason === 'CXL' // CXL = cancelled by hotel; CXU = by guest

  const intro = byHotel
    ? `Dear ${params.guestName}, we&rsquo;re very sorry to let you know that we&rsquo;ve had to cancel your booking below. We sincerely apologise for the inconvenience. Any payment you&rsquo;ve made will be refunded in full, and we&rsquo;d be glad to help you find new dates.`
    : `Dear ${params.guestName}, as requested, your booking below has now been cancelled. We&rsquo;re sorry we won&rsquo;t be hosting you this time — and we&rsquo;d love to welcome you on a future trip to Hat Yai.`

  const subject = `Booking cancelled · ${params.bookingRef} · SANN Stay Hatyai`
  const html = `
  <div style="font-family:Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:${TEXT};background:#fff;">
    <div style="background:${CREAM};padding:30px 28px 24px;border-radius:18px 18px 0 0;text-align:center;border:1px solid ${LINE};border-bottom:none;">
      <img src="${LOGO_URL}" alt="SANN STAY" height="44" style="display:block;margin:0 auto;height:44px;width:auto;" />
      <div style="font-size:11px;letter-spacing:4px;color:${MUTED};margin-top:8px;">HAT YAI · THAILAND</div>
    </div>
    <div style="border:1px solid ${LINE};border-top:none;border-radius:0 0 18px 18px;padding:30px 28px;">
      <h1 style="font-family:Georgia,'Times New Roman',serif;font-weight:normal;color:${RED};font-size:23px;margin:0 0 6px;">Your booking has been cancelled</h1>
      <p style="font-size:15px;line-height:1.6;margin:0 0 20px;">${intro}</p>

      <table style="width:100%;border-collapse:collapse;font-size:15px;">
        <tr><td style="padding:9px 0;color:${MUTED};">Booking reference</td><td style="padding:9px 0;text-align:right;font-weight:700;font-family:monospace;color:${RED};">${params.bookingRef}</td></tr>
        ${params.roomType ? `<tr><td style="padding:9px 0;color:${MUTED};border-top:1px solid ${LINE};">Room type</td><td style="padding:9px 0;text-align:right;font-weight:600;border-top:1px solid ${LINE};">${esc(params.roomType)}</td></tr>` : ''}
        <tr><td style="padding:9px 0;color:${MUTED};border-top:1px solid ${LINE};">Check-in</td><td style="padding:9px 0;text-align:right;font-weight:600;border-top:1px solid ${LINE};">${fmtEN(params.checkIn)}</td></tr>
        <tr><td style="padding:9px 0;color:${MUTED};border-top:1px solid ${LINE};">Check-out</td><td style="padding:9px 0;text-align:right;font-weight:600;border-top:1px solid ${LINE};">${fmtEN(params.checkOut)}</td></tr>
        <tr><td style="padding:9px 0;color:${MUTED};border-top:1px solid ${LINE};">Status</td><td style="padding:9px 0;text-align:right;font-weight:700;border-top:1px solid ${LINE};">Cancelled</td></tr>
      </table>

      <div style="text-align:center;margin-top:28px;padding-top:22px;border-top:1px solid ${LINE};">
        <p style="font-size:14px;color:${MUTED};margin:0 0 14px;">Have a question, or want to rebook? We&rsquo;re one message away.</p>
        <a href="${WHATSAPP_LINK}" style="display:inline-block;background:${RED};color:#fff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 26px;border-radius:999px;">💬 Chat with us on WhatsApp</a>
        <p style="font-size:13px;color:${MUTED};margin:12px 0 0;">or save our number: <a href="${WHATSAPP_LINK}" style="color:${RED};text-decoration:none;font-weight:600;">${WHATSAPP_DISPLAY}</a></p>
      </div>

      <p style="font-size:13px;color:${MUTED};text-align:center;margin-top:24px;">With warmth,<br/><strong style="color:${RED};">The SANN Stay Team</strong> · sannstay.com</p>
    </div>
  </div>`

  const introText = byHotel
    ? `we're very sorry to let you know that we've had to cancel your booking. We sincerely apologise for the inconvenience. Any payment you've made will be refunded in full, and we'd be glad to help you find new dates.`
    : `as requested, your booking has now been cancelled. We're sorry we won't be hosting you this time, and we'd love to welcome you on a future trip.`
  const text = `Dear ${params.guestName},

${introText}

Booking reference: ${params.bookingRef}
${params.roomType ? `Room type: ${params.roomType}\n` : ''}Check-in:  ${fmtEN(params.checkIn)}
Check-out: ${fmtEN(params.checkOut)}
Status: Cancelled

Have a question, or want to rebook? Chat with us on WhatsApp: ${WHATSAPP_DISPLAY}
${WHATSAPP_LINK}

With warmth,
The SANN Stay Team · sannstay.com`

  return sendEmail({ to: params.to, subject, html, text, replyTo })
}
