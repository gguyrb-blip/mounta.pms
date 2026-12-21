// lib/email-guest — the two emails a guest receives, in the language they were
// reading when they booked.
//
// Register is deliberately formal in both: Thai uses ท่าน / เรียน / ขอบพระคุณ
// rather than the conversational voice used in the app, because this is
// correspondence from a company, not a chat message.
//
// Only ONE of these carries access codes. The booking confirmation goes out as
// soon as payment lands — often weeks ahead — and an email sitting in an inbox
// for a month is the wrong place to keep a door code. The codes travel in the
// check-in email, sent when they are actually issued.
import { sendEmail, type EmailAttachment } from '@/lib/email'
import { toHtml as richHtml, toPlain as richPlain } from './rich-text'
import { BRAND_NAME, HOTEL_PHONE, HOTEL_WA_LINK, SITE_HOST } from '@/lib/brand'
import {
  RED, TEXT, MUTED, LINE, CREAM, PAGE, SOFT, SITE,
  FONT_STACK, FONT_CSS, logoFor, esc,
} from '@/lib/email-brand'

/** What an email is rendered in. */
export type GuestLang = 'th' | 'en'
/** What a caller may ask for — 'zh' is normalised to English until stage 3. */
export type GuestLangIn = GuestLang | 'zh'

// Palette, typeface and wordmarks come from lib/email-brand, which the staff
// notifications share. Two copies of the same red is how one of them ends up
// a shade off after somebody adjusts the other.
// (moved to @/lib/email-brand — see the import above)

const WHATSAPP_DISPLAY = HOTEL_PHONE
const WHATSAPP_LINK = HOTEL_WA_LINK

const fmtDate = (d: string | null | undefined, lang: GuestLang) => {
  if (!d) return '—'
  const dt = new Date(d + 'T00:00:00')
  return lang === 'th'
    ? dt.toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    : dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}
const thb = (n?: number | null) =>
  n != null ? '฿' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 }) : '—'

function shell(lang: GuestLang, heading: string, body: string, footer: string, logoUrl: string) {
  const th = lang === 'th'
  // A table wrapper, not a div: it is the one layout primitive every mail
  // client still renders the same way, and it lets the card sit on its own
  // paper instead of on whatever background the inbox happens to use.
  return `<style>${FONT_CSS}</style>
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${PAGE};padding:28px 12px;font-family:${FONT_STACK};">
    <tr><td align="center">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="560" style="width:100%;max-width:560px;background:#fff;border-radius:20px;overflow:hidden;box-shadow:0 2px 8px rgba(42,31,24,0.06);">

        <tr><td style="background:${CREAM};padding:34px 30px 26px;text-align:center;">
          <img src="${logoUrl}" alt="${BRAND_NAME}" height="56" style="display:block;margin:0 auto;height:56px;width:auto;" />
          <div style="font-size:10.5px;letter-spacing:4.5px;color:${SOFT};margin-top:10px;font-weight:700;">HAT YAI · THAILAND</div>
        </td></tr>
        <tr><td style="height:3px;background:${RED};font-size:0;line-height:0;">&nbsp;</td></tr>

        <tr><td style="padding:32px 30px 30px;color:${TEXT};">
          <h1 style="font-family:${FONT_STACK};font-weight:800;color:${RED};font-size:24px;line-height:1.35;margin:0 0 16px;">${heading}</h1>
          ${body}
        </td></tr>

        <tr><td style="background:${CREAM};padding:26px 30px 30px;text-align:center;border-top:1px solid ${LINE};">
          <p style="font-size:14px;color:${MUTED};margin:0 0 16px;line-height:1.7;">${footer}</p>
          <a href="${WHATSAPP_LINK}" style="display:inline-block;background:${RED};color:#fff;text-decoration:none;font-weight:700;font-size:15px;padding:14px 30px;border-radius:999px;font-family:${FONT_STACK};">
            ${th ? 'ติดต่อเราทาง WhatsApp' : 'Chat with us on WhatsApp'}
          </a>
          <p style="font-size:13px;color:${SOFT};margin:12px 0 0;">${WHATSAPP_DISPLAY}</p>
          <p style="font-size:12.5px;color:${SOFT};margin:22px 0 0;line-height:1.8;">
            ${th ? 'ด้วยความเคารพ' : 'With warm regards'}<br/>
            <strong style="color:${RED};">${th ? `ทีมงาน ${BRAND_NAME}` : `The ${BRAND_NAME} Team`}</strong><br/>
            <a href="${SITE}" style="color:${SOFT};text-decoration:none;">${SITE_HOST}</a>
          </p>
        </td></tr>

      </table>
    </td></tr>
  </table>`
}

const row = (label: string, value: string, first = false, strong = false) =>
  `<tr>
     <td style="padding:12px 0;color:${SOFT};font-size:14px;${first ? '' : `border-top:1px solid ${LINE};`}">${label}</td>
     <td style="padding:12px 0;text-align:right;color:${TEXT};font-weight:${strong ? 800 : 700};font-size:${strong ? '18px' : '15px'};${first ? '' : `border-top:1px solid ${LINE};`}">${value}</td>
   </tr>`

// ── 1 · Booking email · three states, one template ──────────────────────
// Unpaid: the reservation is held, the email carries a Pay button and says when
// the hold lapses. Paid: it is confirmed, and the button becomes Check in
// online. Identical for both properties — only the name differs.
//
// DEPOSIT
//
// A direct booking is often taken on half up front, and the email had no word
// for that: paid was a boolean, so a guest who had wired 50% was told "awaiting
// payment" beside the full price, as though we had received nothing. It reads
// as though their transfer went missing, and the desk gets the phone call.
//
// So a part-paid booking says so and does the subtraction: total, what we have
// received, and the balance left. The money is stated, never implied — a guest
// should not have to work out what they still owe from two numbers.
export interface BookingEmailParams {
  to: string
  lang?: GuestLangIn | null
  guestName: string
  bookingRef: string
  propertyName?: string | null
  /** What was booked, from lib/room-type — "Double Room", "Male Dormitory Room · 2 เตียง". */
  roomType?: string | null
  checkIn?: string | null
  checkOut?: string | null
  nights?: number | null
  guests?: number | null
  totalAmount?: number | null
  paidAmount?: number | null
  checkInTime?: string | null
  checkOutTime?: string | null
  checkInUrl?: string | null
  /** Unpaid only: finish paying here. */
  payUrl?: string | null
  /** Unpaid only: the reservation is released after this. */
  holdUntil?: string | null
  paid?: boolean
  /** The reservation confirmation PDF (lib/confirmation-pdf), when staff send it. */
  attachments?: EmailAttachment[]
}

export async function sendBookingConfirmedEmail(params: BookingEmailParams) {
  const lang: GuestLang = params.lang === 'th' || params.lang == null ? 'th' : 'en'
  const th = lang === 'th'
  const property = params.propertyName ?? `${BRAND_NAME}`
  const ciT = (params.checkInTime ?? '15:00').slice(0, 5)
  const coT = (params.checkOutTime ?? '12:00').slice(0, 5)

  const paid = params.paid !== false
  // A deposit is only a deposit while it is short of the total. Anything at or
  // over the total is settled however the flag was passed, and zero is simply
  // unpaid — so neither can reach the deposit wording below.
  const total = params.totalAmount ?? null
  const received = Number(params.paidAmount) || 0
  const partial = !paid && total != null && received > 0 && received < total
  const balance = partial ? Math.round((total - received) * 100) / 100 : null
  const holdTime = params.holdUntil
    ? new Date(params.holdUntil).toLocaleString(th ? 'th-TH' : 'en-GB',
        { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : null

  const T = th ? {
    subject: paid
      ? `ยืนยันการจองและการชำระเงิน · ${params.bookingRef} · ${property}`
      : partial
      ? `ยืนยันการจอง · ยอดคงเหลือ ${thb(balance)} · ${params.bookingRef} · ${property}`
      : `รอการชำระเงิน · ${params.bookingRef} · ${property}`,
    heading: paid ? 'ยืนยันการจองเรียบร้อยแล้ว'
      : partial ? 'ยืนยันการจองแล้ว · รับชำระมัดจำเรียบร้อย'
      : 'สำรองห้องพักไว้แล้ว รอการชำระเงิน',
    intro: paid
      ? `เรียน คุณ${params.guestName}<br/>ขอบพระคุณที่เลือกใช้บริการ ${property} ทางเราได้รับชำระเงินครบถ้วน และยืนยันการจองของท่านเรียบร้อยแล้ว รายละเอียดมีดังนี้`
      : partial
      ? `เรียน คุณ${params.guestName}<br/>ขอบพระคุณที่เลือกใช้บริการ ${property} ทางเราได้รับชำระเงินมัดจำ ${thb(received)} เรียบร้อยแล้ว และยืนยันการจองของท่านแล้ว คงเหลือยอดที่ต้องชำระอีก <strong>${thb(balance)}</strong> ซึ่งท่านสามารถชำระล่วงหน้า หรือชำระในวันเช็คอินก็ได้`
      : `เรียน คุณ${params.guestName}<br/>ขอบพระคุณที่เลือกใช้บริการ ${property} ทางเราได้สำรองห้องพักไว้ให้ท่านแล้ว และจะยืนยันการจองทันทีที่ได้รับชำระเงิน${holdTime ? ` กรุณาชำระเงินภายใน ${holdTime} น. มิฉะนั้นห้องพักจะถูกปล่อยคืนโดยอัตโนมัติ` : ''}`,
    ref: 'หมายเลขการจอง', roomType: 'ประเภทห้อง', ci: 'วันเช็คอิน', co: 'วันเช็คเอาต์',
    guests: 'จำนวนผู้เข้าพัก', total: 'ยอดรวม', nightsUnit: 'คืน', guestUnit: 'ท่าน',
    depositPaid: 'ชำระมัดจำแล้ว', balanceDue: 'ยอดคงเหลือที่ต้องชำระ',
    payStatus: 'สถานะการชำระเงิน',
    payStatusValue: paid ? 'ชำระครบถ้วนแล้ว' : partial ? 'ชำระมัดจำแล้ว' : 'รอการชำระเงิน',
    times: `เช็คอินตั้งแต่ ${ciT} น. · เช็คเอาต์ก่อน ${coT} น.`,
    noCode: 'รหัสเข้าห้องพักจะออกให้ในวันเช็คอิน จึงไม่ได้แนบมากับอีเมลฉบับนี้',
    btn: paid ? 'เช็คอินออนไลน์' : partial ? `ชำระยอดคงเหลือ ${thb(balance)}` : 'ชำระเงินให้เสร็จสิ้น',
    btnNote: paid
      ? 'ท่านสามารถเช็คอินออนไลน์ล่วงหน้าได้ และจะได้รับรหัสเข้าพักในวันเข้าพัก'
      : partial
      ? 'การจองของท่านได้รับการยืนยันแล้ว ยอดคงเหลือชำระล่วงหน้าหรือชำระในวันเช็คอินก็ได้'
      : 'เมื่อชำระเงินเรียบร้อย ระบบจะส่งอีเมลยืนยันการจองให้ท่านทันที',
    footer: 'หากมีข้อสงสัยประการใด กรุณาติดต่อทีมงานได้ตลอดเวลา',
  } : {
    subject: paid
      ? `Booking confirmed · paid in full · ${params.bookingRef} · ${property}`
      : partial
      ? `Booking confirmed · ${thb(balance)} balance due · ${params.bookingRef} · ${property}`
      : `Payment required · ${params.bookingRef} · ${property}`,
    heading: paid ? 'Your booking is confirmed'
      : partial ? 'Your booking is confirmed — deposit received'
      : 'Your room is held — payment pending',
    intro: paid
      ? `Dear ${params.guestName},<br/>Thank you for choosing ${property}. We have received your payment in full and your reservation is confirmed. Here are your details:`
      : partial
      ? `Dear ${params.guestName},<br/>Thank you for choosing ${property}. We have received your deposit of ${thb(received)} and your reservation is confirmed. A balance of <strong>${thb(balance)}</strong> remains, which you may settle in advance or on arrival.`
      : `Dear ${params.guestName},<br/>Thank you for choosing ${property}. We are holding your room and will confirm the reservation as soon as payment is received.${holdTime ? ` Please complete payment by ${holdTime}, after which the room is released automatically.` : ''}`,
    ref: 'Booking reference', roomType: 'Room type', ci: 'Check-in', co: 'Check-out',
    guests: 'Guests', total: 'Total', nightsUnit: 'nights', guestUnit: 'guests',
    depositPaid: 'Deposit received', balanceDue: 'Balance due',
    payStatus: 'Payment status',
    payStatusValue: paid ? 'Paid in full' : partial ? 'Deposit received' : 'Awaiting payment',
    times: `Check-in from ${ciT} · check-out by ${coT}`,
    noCode: 'Your door code is issued on the day of arrival and is not included in this email.',
    btn: paid ? 'Check in online' : partial ? `Pay the ${thb(balance)} balance` : 'Complete payment',
    btnNote: paid
      ? 'You may complete check-in ahead of time; your access codes appear on arrival day.'
      : partial
      ? 'Your booking is already confirmed — the balance can be paid now or on arrival.'
      : 'As soon as your payment clears we will email your booking confirmation.',
    footer: 'If there is anything at all we can help with, please do let us know.',
  }

  const nights = params.nights ?? (params.checkIn && params.checkOut
    ? Math.max(0, Math.round((+new Date(params.checkOut) - +new Date(params.checkIn)) / 86_400_000)) : 0)

  const actionUrl = paid ? params.checkInUrl : params.payUrl
  const button = actionUrl ? `
    <div style="text-align:center;margin:26px 0 2px;">
      <a href="${actionUrl}" style="display:inline-block;background:${RED};color:#fff;text-decoration:none;font-weight:700;font-size:16px;padding:15px 38px;border-radius:999px;font-family:${FONT_STACK};">${T.btn}</a>
      <p style="font-size:12.5px;color:${SOFT};margin:12px 0 0;line-height:1.7;">${T.btnNote}</p>
    </div>` : ''

  const pillBg = paid ? '#e6f4ea' : partial ? '#eef3fb' : '#fdf1e7'
  const pillFg = paid ? '#1c6b3a' : partial ? '#1f4e8c' : '#a35207'
  const paidPill = `<span style="display:inline-block;background:${pillBg};color:${pillFg};border-radius:999px;padding:5px 14px;font-size:13px;font-weight:700;">${T.payStatusValue}</span>`

  const body = `
    <p style="font-size:15px;line-height:1.8;margin:0 0 24px;color:${TEXT};">${T.intro}</p>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;border:1px solid ${LINE};border-radius:14px;">
      <tr><td style="padding:4px 18px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
          ${row(T.ref, `<span style="font-family:'SFMono-Regular',Menlo,monospace;color:${RED};letter-spacing:0.5px;">${params.bookingRef}</span>`, true, true)}
          ${params.roomType ? row(T.roomType, esc(params.roomType)) : ''}
          ${row(T.ci, fmtDate(params.checkIn, lang))}
          ${row(T.co, `${fmtDate(params.checkOut, lang)}${nights ? ` · ${nights} ${T.nightsUnit}` : ''}`)}
          ${params.guests != null ? row(T.guests, `${params.guests} ${T.guestUnit}`) : ''}
          ${total != null ? row(T.total, thb(total), false, !partial) : ''}
          ${partial ? row(T.depositPaid, `<span style="color:#1c6b3a;">− ${thb(received)}</span>`) : ''}
          ${partial ? row(T.balanceDue, `<span style="color:${RED};">${thb(balance)}</span>`, false, true) : ''}
          ${row(T.payStatus, paidPill)}
        </table>
      </td></tr>
    </table>
    <div style="background:${CREAM};border-left:3px solid ${RED};border-radius:0 12px 12px 0;padding:16px 18px;font-size:14px;line-height:1.75;margin:22px 0 0;color:${TEXT};">
      <strong>${T.times}</strong><br/><span style="color:${MUTED};">${T.noCode}</span>
    </div>
    ${button}`

  const text = th
    ? `เรียน คุณ${params.guestName}\n\n${paid ? `ขอบพระคุณที่เลือกใช้บริการ ${property} ทางเราได้รับการชำระเงินและยืนยันการจองของท่านเรียบร้อยแล้ว` : partial ? `ขอบพระคุณที่เลือกใช้บริการ ${property} ทางเราได้รับชำระเงินมัดจำและยืนยันการจองของท่านแล้ว คงเหลือยอดที่ต้องชำระอีก ${thb(balance)}` : `ขอบพระคุณที่เลือกใช้บริการ ${property} ทางเราได้สำรองห้องพักไว้ให้ท่านแล้ว และจะยืนยันการจองทันทีที่ได้รับชำระเงิน`}\n\nหมายเลขการจอง: ${params.bookingRef}\n${params.roomType ? `ประเภทห้อง: ${params.roomType}\n` : ''}วันเช็คอิน: ${fmtDate(params.checkIn, lang)} (ตั้งแต่ ${ciT} น.)\nวันเช็คเอาต์: ${fmtDate(params.checkOut, lang)} (ก่อน ${coT} น.)\n${total != null ? `ยอดรวม: ${thb(total)}\n` : ''}${partial ? `ชำระมัดจำแล้ว: ${thb(received)}\nยอดคงเหลือที่ต้องชำระ: ${thb(balance)}\n` : ''}สถานะการชำระเงิน: ${T.payStatusValue}\n\n${T.noCode}\n${actionUrl ? `\n${T.btn}: ${actionUrl}\n` : ''}\nติดต่อทีมงาน: ${WHATSAPP_DISPLAY} ${WHATSAPP_LINK}\n\nด้วยความเคารพ\nทีมงาน ${BRAND_NAME} · ${SITE_HOST}`
    : `Dear ${params.guestName},\n\n${paid ? `Thank you for choosing ${property}. We have received your payment and your reservation is confirmed.` : partial ? `Thank you for choosing ${property}. We have received your deposit and your reservation is confirmed. A balance of ${thb(balance)} remains.` : `Thank you for choosing ${property}. We are holding your room and will confirm the reservation as soon as payment is received.`}\n\nBooking reference: ${params.bookingRef}\n${params.roomType ? `Room type: ${params.roomType}\n` : ''}Check-in: ${fmtDate(params.checkIn, lang)} (from ${ciT})\nCheck-out: ${fmtDate(params.checkOut, lang)} (by ${coT})\n${total != null ? `Total: ${thb(total)}\n` : ''}${partial ? `Deposit received: ${thb(received)}\nBalance due: ${thb(balance)}\n` : ''}Payment status: ${T.payStatusValue}\n\n${T.noCode}\n${actionUrl ? `\n${T.btn}: ${actionUrl}\n` : ''}\nContact us: ${WHATSAPP_DISPLAY} ${WHATSAPP_LINK}\n\nWith warm regards,\nThe ${BRAND_NAME} Team · ${SITE_HOST}`

  const attached = params.attachments?.length
    ? `<p style="margin:18px 0 0;font-size:13px;color:${MUTED};">${th ? 'แนบใบยืนยันการจอง (PDF) มากับอีเมลฉบับนี้แล้ว' : 'Your reservation confirmation is attached as a PDF.'}</p>`
    : ''
  return sendEmail({
    to: params.to, subject: T.subject,
    html: shell(lang, T.heading, body + attached, T.footer, logoFor(params.propertyName)), text,
    replyTo: process.env.NOTIFICATION_EMAIL,
    attachments: params.attachments,
  })
}

// ── 1b · The day before arrival ─────────────────────────────────────────
//
// Sent the day before check-in, to a guest who has paid and is about to travel.
// It asks for the twenty minutes of paperwork that would otherwise happen in
// the doorway with luggage on the floor: ID photo, names of everyone staying,
// the house rules. A guest who does it tonight walks in tomorrow and collects a
// code.
//
// ENGLISH ONLY, by decision. Most arrivals here are Malaysian or Singaporean
// and the booking's own `lang` is whatever the OTA guessed — a Thai email to a
// guest who reads none of it is worse than an English one to a guest who reads
// some. The door codes and the stay pass are localised; this is not.
//
// The map is a link, not an address: a guest holding a suitcase should not have
// to retype a street into an app. It is per property (the two buildings are
// 30 km apart) and simply absent when the property has none.
export async function sendPreArrivalEmail(params: {
  to: string
  guestName: string
  bookingRef: string
  propertyName?: string | null
  checkIn?: string | null
  checkOut?: string | null
  nights?: number | null
  guests?: number | null
  unitLabel?: string | null
  /** lib/room-type — what was booked, even before a bed is fixed. */
  roomType?: string | null
  checkInTime?: string | null
  checkOutTime?: string | null
  /** The form that collects IDs and the signature before arrival. */
  formUrl: string
  mapsUrl?: string | null
  /** Still owed, if anything — stated so nobody is surprised at the desk. */
  balanceDue?: number | null
}) {
  const lang: GuestLang = 'en'
  const property = params.propertyName ?? `${BRAND_NAME}`
  const ciT = (params.checkInTime ?? '15:00').slice(0, 5)
  const coT = (params.checkOutTime ?? '12:00').slice(0, 5)
  const balance = Number(params.balanceDue) || 0

  const heading = 'You arrive tomorrow — check in online tonight'
  // No statutes here. The guest is being asked to do something, and the reason
  // that persuades is what it buys them tomorrow — not which Act obliges us.
  // The legal notice lives on the form itself, where the data is actually given.
  const intro = `Dear ${params.guestName},<br/>We look forward to welcoming you to ${property} tomorrow. `
    + 'We recommend checking in online tonight — it takes about two minutes from your phone. '
    + 'Then on arrival you simply take your key from the key box and let yourself in with your door code.'

  const rows = `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;border:1px solid ${LINE};border-radius:14px;">
      <tr><td style="padding:4px 18px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
          ${row('Booking reference', `<span style="font-family:'SFMono-Regular',Menlo,monospace;color:${RED};letter-spacing:0.5px;">${params.bookingRef}</span>`, true, true)}
          ${params.roomType ? row('Room type', esc(params.roomType)) : ''}
          ${row('Check-in', `${fmtDate(params.checkIn, lang)} · from ${ciT}`)}
          ${row('Check-out', `${fmtDate(params.checkOut, lang)} · by ${coT}`)}
          ${params.unitLabel ? row('Your room', esc(params.unitLabel)) : ''}
          ${params.guests != null ? row('Guests', `${params.guests} guest${params.guests > 1 ? 's' : ''}`) : ''}
          ${balance > 0 ? row('Balance due on arrival', `<span style="color:${RED};">${thb(balance)}</span>`, false, true) : ''}
        </table>
      </td></tr>
    </table>`

  const button = `
    <div style="text-align:center;margin:26px 0 2px;">
      <a href="${params.formUrl}" style="display:inline-block;background:${RED};color:#fff;text-decoration:none;font-weight:700;font-size:16px;padding:15px 38px;border-radius:999px;font-family:${FONT_STACK};">Check in online now</a>
      <p style="font-size:12.5px;color:${SOFT};margin:12px 0 0;line-height:1.7;">Takes about two minutes. You will need a photo of the passport or ID card of everyone staying.</p>
    </div>`

  const whyBox = `
    <div style="background:${CREAM};border-left:3px solid ${RED};border-radius:0 12px 12px 0;padding:16px 18px;font-size:13.5px;line-height:1.8;margin:22px 0 0;color:${TEXT};">
      <strong>When you arrive</strong><br/>
      <span style="color:${MUTED};">
        1. Take your key from your key box — the number and its code are on your Stay Pass.<br/>
        2. Enter your door code on the keypad at the main door.<br/>
        Your door code and key box number are sent to you as soon as check-in is complete.
        No one needs to meet you, at any hour.
      </span>
    </div>`

  const mapBox = params.mapsUrl ? `
    <div style="border:1px solid ${LINE};border-radius:14px;padding:16px 18px;margin:18px 0 0;text-align:center;">
      <div style="font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:${SOFT};">Getting here</div>
      <div style="margin-top:12px;"><a href="${params.mapsUrl}" style="display:inline-block;border:1px solid ${RED};color:${RED};text-decoration:none;font-weight:600;font-size:14px;padding:10px 20px;border-radius:999px;font-family:${FONT_STACK};">📍 Open in Google Maps</a></div>
    </div>` : ''

  const body = `
    <p style="font-size:15px;line-height:1.8;margin:0 0 24px;color:${TEXT};">${intro}</p>
    ${rows}
    ${button}
    ${whyBox}
    ${mapBox}`

  const text = [
    `Dear ${params.guestName},`,
    '',
    `We look forward to welcoming you to ${property} tomorrow. We recommend checking in online tonight — it takes about two minutes, and on arrival you simply take your key from the key box and let yourself in with your door code.`,
    '',
    `Check in online: ${params.formUrl}`,
    '',
    `Booking reference: ${params.bookingRef}`,
    params.roomType ? `Room type: ${params.roomType}` : '',
    `Check-in: ${fmtDate(params.checkIn, lang)} (from ${ciT})`,
    `Check-out: ${fmtDate(params.checkOut, lang)} (by ${coT})`,
    params.unitLabel ? `Room: ${params.unitLabel}` : '',
    balance > 0 ? `Balance due on arrival: ${thb(balance)}` : '',
    '',
    'You will need a photo of the passport or ID card of everyone staying.',
    '',
    'When you arrive: 1) take your key from your key box — the number and its code are on your Stay Pass; 2) enter your door code on the keypad at the main door. Your door code and key box number are sent to you as soon as check-in is complete — no one needs to meet you, at any hour.',
    '',
    params.mapsUrl ? `Map: ${params.mapsUrl}` : '',
    '',
    `Contact us: ${WHATSAPP_DISPLAY} ${WHATSAPP_LINK}`,
    '',
    'With warm regards,',
    `The ${BRAND_NAME} Team · ${SITE_HOST}`,
  ].filter(l => l !== '').join('\n')

  return sendEmail({
    to: params.to,
    subject: `Check in online before you arrive · ${params.bookingRef} · ${property}`,
    html: shell(lang, heading, body, 'See you tomorrow — message us any time if you are running late or need anything.', logoFor(params.propertyName)),
    text,
    replyTo: process.env.NOTIFICATION_EMAIL,
  })
}

// ── 2 · Check-in complete (carries the codes) ───────────────────────────
export async function sendCheckinCompleteEmail(params: {
  to: string
  lang?: GuestLangIn | null
  guestName: string
  bookingRef: string
  propertyName?: string | null
  unitLabel?: string | null
  /** lib/room-type. Shown even when the bed itself is left to the stay pass. */
  roomType?: string | null
  doorCode?: string | null
  keyBoxes?: { number: string; code: string | null }[]
  checkOut?: string | null
  checkOutTime?: string | null
  /** When the passcode starts working — the property's own check-in time. */
  checkInTime?: string | null
  wifiName?: string | null
  wifiPassword?: string | null
  /** The lock refused an automatic code — this one is being activated by hand. */
  pinProvisional?: boolean
  /** Durable stay pass — always-current codes, key box, Wi-Fi and house rules. */
  passUrl?: string | null
  items?: string[]
  /**
   * Leave the bed / room and its key box out, and send the guest to the stay
   * pass for them instead. Thungsao: a bed can be moved after this email has
   * gone, and the email cannot be taken back — the pass always shows the bed
   * they are in now. Ignored without a passUrl, so a guest is never left with
   * neither.
   */
  unitInPass?: boolean
  /** StayInfo.boxStep — the item that names the box, dropped with the unit. */
  boxStep?: string
}) {
  const lang: GuestLang = params.lang === 'th' || params.lang == null ? 'th' : 'en'
  const th = lang === 'th'
  const property = params.propertyName ?? `${BRAND_NAME}`
  const coT = (params.checkOutTime ?? '12:00').slice(0, 5)
  const ciT = (params.checkInTime ?? '15:00').slice(0, 5)
  const hideUnit = !!params.unitInPass && !!params.passUrl
  const unitLabel = hideUnit ? null : params.unitLabel
  const keyBoxes = hideUnit ? [] : (params.keyBoxes ?? [])
  const items = hideUnit
    ? (params.items ?? []).filter(i => i !== params.boxStep)
    : (params.items ?? [])

  const T = th ? {
    subject: `เช็คอินสำเร็จ · ${params.bookingRef} · ${property}`,
    heading: 'เช็คอินเรียบร้อยแล้ว',
    intro: `เรียน คุณ${params.guestName}<br/>ยินดีต้อนรับสู่ ${property} ทางเราได้บันทึกการเช็คอินของท่านเรียบร้อยแล้ว กรุณาเก็บอีเมลฉบับนี้ไว้ เนื่องจากมีรหัสสำหรับเข้าที่พัก`,
    ref: 'หมายเลขการจอง', roomType: 'ประเภทห้อง', unit: 'ห้องพัก', co: 'เช็คเอาต์', wifi: 'Wi-Fi',
    door: 'รหัสประตู', box: 'กล่องกุญแจ', boxCode: 'รหัสกล่องกุญแจ',
    // Says the bell out loud, unlike the pass and the check-in form. Those two
    // animate the keypad, so the # key being drawn as a bell is visible and
    // naming it as well only lengthens the line. An email has no drawing, and
    // a guest reading this is looking at a keypad with no key marked #.
    doorHint: 'วางฝ่ามือแตะที่แป้นตัวเลขให้ไฟติดก่อน จากนั้นกดรหัสด้านบน แล้วปิดท้ายด้วยปุ่ม # ที่มุมขวาล่าง ซึ่งเป็นรูปกระดิ่ง · พอไฟขึ้นสีเขียว ให้ดึงคันโยกลงเปิดประตูได้เลย',
    doorFrom: `รหัสประตูหลักของท่านจะใช้ได้ตั้งแต่เวลา ${ciT} น. เป็นต้นไป ตามเวลาเช็คอินของที่พัก`,
    doorProvisional: 'รหัสนี้อยู่ระหว่างการเปิดใช้งานโดยทีมงาน หากกดแล้วยังเข้าไม่ได้ กรุณาทักหาเราทาง WhatsApp ทีมงานจะเปิดให้ทันที',
    keep: 'กรุณาเก็บรหัสเป็นความลับ และล็อกประตูทุกครั้งที่ออกจากที่พัก',
    boxReturn: 'เมื่อเช็คเอาต์ กรุณานำกุญแจและคีย์การ์ดกลับไปใส่ในกล่องกุญแจเดิมของท่านด้วยครับ',
    passBtn: 'เปิดบัตรเข้าพัก · รหัสและกฎการเข้าพัก',
    passHint: 'ลิงก์นี้ใช้ได้ตลอดการเข้าพัก และอัปเดตข้อมูลให้อัตโนมัติ',
    unitBtn: '🛏 ดูเลขเตียง / ห้อง และกล่องกุญแจของท่าน',
    unitHint: 'เลขเตียงหรือห้องอาจมีการปรับเปลี่ยน กรุณาเปิดดูจากลิงก์นี้ทุกครั้ง ข้อมูลในลิงก์เป็นข้อมูลล่าสุดเสมอ',
    footer: 'หากต้องการความช่วยเหลือระหว่างเข้าพัก กรุณาติดต่อทีมงานได้ตลอดเวลา',
    by: 'ก่อน', at: 'น.',
  } : {
    subject: `Checked in · ${params.bookingRef} · ${property}`,
    heading: 'You are checked in',
    intro: `Dear ${params.guestName},<br/>Welcome to ${property}. Your check-in is complete. Please keep this email — it contains the codes you need to enter.`,
    ref: 'Booking reference', roomType: 'Room type', unit: 'Your room', co: 'Check-out', wifi: 'Wi-Fi',
    door: 'Door code', box: 'Key box', boxCode: 'Key box code',
    doorHint: 'Place your palm on the keypad until the numbers light up, enter the code above, then press the # key in the bottom-right corner — it is the one drawn as a bell. When the light turns green, push the handle down.',
    doorFrom: `Your main door code starts working from ${ciT}, the property's check-in time.`,
    doorProvisional: 'Our team is activating this code right now. If it does not open yet, message us on WhatsApp and we will enable it immediately.',
    keep: 'Please keep these codes private, and lock up whenever you head out.',
    boxReturn: 'When you check out, please return the key and keycard to the same key box you took them from.',
    passBtn: 'Open your stay pass · codes & house rules',
    passHint: 'This link works for your whole stay and always shows the latest details.',
    unitBtn: '🛏 See your bed / room and key box',
    unitHint: 'Your bed or room may be changed — please always check it here. This link always shows the latest.',
    footer: 'If you need anything during your stay, we are one message away.',
    by: 'by', at: '',
  }

  // The one thing a guest hunts for at the door at midnight, so it gets the
  // most contrast on the page and the digits get room to breathe.
  const codeBlock = (label: string, value: string, hint?: string) => `
    <div style="background:${CREAM};border:1px solid ${LINE};border-radius:16px;padding:18px 18px 16px;margin:0 0 12px;text-align:center;">
      <div style="font-size:11px;letter-spacing:2.5px;text-transform:uppercase;color:${SOFT};font-weight:700;">${label}</div>
      <div style="font-family:'SFMono-Regular',Menlo,monospace;font-size:34px;font-weight:700;color:${RED};letter-spacing:4px;margin-top:8px;line-height:1.2;">${value}</div>
      ${hint ? `<div style="font-size:12.5px;color:${MUTED};line-height:1.7;margin-top:10px;">${hint}</div>` : ''}
    </div>`

  const codes = [
    // The keypad needs a trailing # before it accepts anything, and it stays
    // dark until a palm wakes it — both are shown with the code itself.
    params.doorCode
      ? codeBlock(T.door, `${params.doorCode}#`,
          params.pinProvisional
            ? `${T.doorFrom}<br/>${T.doorHint}<br/><b>${T.doorProvisional}</b>`
            : `${T.doorFrom}<br/>${T.doorHint}`)
      : '',
    ...keyBoxes.filter(b => b.code)
      .map(b => codeBlock(`${T.box} ${b.number} · ${T.boxCode}`, b.code as string)),
    // Only when there IS a box to put something back into.
    keyBoxes.some(b => b.code)
      ? `<p style="font-size:13px;line-height:1.7;color:${MUTED};background:${CREAM};border-radius:12px;padding:12px 14px;margin:0 0 12px;text-align:center;">🔑 ${T.boxReturn}</p>`
      : '',
  ].join('')

  const body = `
    <p style="font-size:15px;line-height:1.75;margin:0 0 20px;">${T.intro}</p>
    <table style="width:100%;border-collapse:collapse;font-size:15px;margin-bottom:20px;">
      ${row(T.ref, `<span style="font-family:monospace;color:${RED};">${params.bookingRef}</span>`, true, true)}
      ${params.roomType ? row(T.roomType, esc(params.roomType)) : ''}
      ${unitLabel ? row(T.unit, unitLabel) : ''}
      ${params.checkOut ? row(T.co, `${fmtDate(params.checkOut, lang)} ${T.by} ${coT} ${T.at}`.trim()) : ''}
      ${params.wifiName ? row(T.wifi, `${params.wifiName}${params.wifiPassword ? ` · ${params.wifiPassword}` : ''}`) : ''}
    </table>
    ${hideUnit ? `
      <div style="text-align:center;background:${CREAM};border:1px solid ${LINE};border-radius:16px;padding:18px 16px;margin:0 0 12px;">
        <a href="${params.passUrl}" style="display:inline-block;background:${RED};color:#fff;text-decoration:none;font-weight:700;font-size:16px;padding:14px 26px;border-radius:999px;">${T.unitBtn}</a>
        <div style="font-size:12.5px;color:${MUTED};line-height:1.7;margin-top:10px;">${T.unitHint}</div>
      </div>` : ''}
    ${codes}
    ${codes ? `<p style="font-size:12.5px;color:${MUTED};text-align:center;margin:2px 0 18px;">${T.keep}</p>` : ''}
    ${items.length ? `<ul style="font-size:13.5px;line-height:1.8;color:${MUTED};padding-left:18px;margin:6px 0 0;">${items.map(i => `<li>${richHtml(i)}</li>`).join('')}</ul>` : ''}
    ${params.passUrl ? `
      <div style="text-align:center;margin:22px 0 0;">
        <a href="${params.passUrl}" style="display:inline-block;background:${RED};color:#fff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 26px;border-radius:999px;">${T.passBtn}</a>
        <div style="font-size:12px;color:${MUTED};margin-top:8px;">${T.passHint}</div>
      </div>` : ''}`

  const codesText = [
    hideUnit ? `${T.unitBtn}: ${params.passUrl}\n${T.unitHint}\n` : '',
    params.doorCode ? `${T.door}: ${params.doorCode}#\n${T.doorFrom}\n${T.doorHint}${params.pinProvisional ? `\n${T.doorProvisional}` : ''}` : '',
    ...keyBoxes.filter(b => b.code).map(b => `${T.box} ${b.number} · ${T.boxCode}: ${b.code}`),
    keyBoxes.some(b => b.code) ? T.boxReturn : '',
    params.passUrl ? `\n${T.passBtn}: ${params.passUrl}` : '',
  ].filter(Boolean).join('\n')

  const text = th
    ? `เรียน คุณ${params.guestName}\n\nยินดีต้อนรับสู่ ${property} ทางเราได้บันทึกการเช็คอินของท่านเรียบร้อยแล้ว\n\nหมายเลขการจอง: ${params.bookingRef}\n${params.roomType ? `ประเภทห้อง: ${params.roomType}\n` : ''}${unitLabel ? `ห้องพัก: ${unitLabel}\n` : ''}${params.checkOut ? `เช็คเอาต์: ${fmtDate(params.checkOut, lang)} ก่อน ${coT} น.\n` : ''}${params.wifiName ? `Wi-Fi: ${params.wifiName}${params.wifiPassword ? ` / ${params.wifiPassword}` : ''}\n` : ''}\n${codesText}\n\n${T.keep}\n${items.map(i => '• ' + richPlain(i)).join('\n')}\n\nติดต่อทีมงาน: ${WHATSAPP_DISPLAY} ${WHATSAPP_LINK}\n\nด้วยความเคารพ\nทีมงาน ${BRAND_NAME} · ${SITE_HOST}`
    : `Dear ${params.guestName},\n\nWelcome to ${property}. Your check-in is complete.\n\nBooking reference: ${params.bookingRef}\n${params.roomType ? `Room type: ${params.roomType}\n` : ''}${unitLabel ? `Room: ${unitLabel}\n` : ''}${params.checkOut ? `Check-out: ${fmtDate(params.checkOut, lang)} by ${coT}\n` : ''}${params.wifiName ? `Wi-Fi: ${params.wifiName}${params.wifiPassword ? ` / ${params.wifiPassword}` : ''}\n` : ''}\n${codesText}\n\n${T.keep}\n${items.map(i => '• ' + richPlain(i)).join('\n')}\n\nContact us: ${WHATSAPP_DISPLAY} ${WHATSAPP_LINK}\n\nWith warm regards,\nThe ${BRAND_NAME} Team · ${SITE_HOST}`

  return sendEmail({
    to: params.to, subject: T.subject,
    html: shell(lang, T.heading, body, T.footer, logoFor(params.propertyName)), text,
    replyTo: process.env.NOTIFICATION_EMAIL,
  })
}

// ── 4 · After the stay ──────────────────────────────────────────────────
// The thank-you, with one ask: a Google review, on the property's own listing.
// Words come from lib/post-stay so the chat line, the pass and this agree.
export async function sendPostStayEmail(params: {
  to: string; lang: GuestLang; guestName: string; propertyName: string; bookingRef: string; reviewUrl: string | null
}) {
  const { postStayText } = await import('@/lib/post-stay')
  const lang = params.lang
  const t = postStayText(lang, params.guestName, params.propertyName, params.reviewUrl)
  const stars = `<div style="font-size:26px;letter-spacing:6px;color:#E0A100;margin:4px 0 14px;">★★★★★</div>`
  const button = params.reviewUrl
    ? `<div style="text-align:center;margin:22px 0 6px;">
         ${stars}
         <a href="${esc(params.reviewUrl)}" style="display:inline-block;background:${RED};color:#fff;text-decoration:none;font-weight:700;font-size:16px;padding:15px 34px;border-radius:999px;font-family:${FONT_STACK};">${t.button}</a>
       </div>`
    : ''
  const body = `
    <p style="font-size:15px;line-height:1.8;margin:0 0 14px;">${esc(t.greeting)}</p>
    <p style="font-size:15px;line-height:1.8;margin:0 0 14px;">${esc(t.thanks)}</p>
    ${t.ask ? `<p style="font-size:15px;line-height:1.8;margin:0;">${esc(t.ask)}</p>` : ''}
    ${button}
    <p style="font-size:15px;line-height:1.8;margin:18px 0 0;">${esc(t.close)}</p>`
  const text = [t.greeting, '', t.thanks, ...(t.ask ? ['', t.ask, '', `${t.button}: ${params.reviewUrl}`] : []), '', t.close, t.sign].join('\n')
  const subject = lang === 'th'
    ? `ขอบคุณที่เข้าพักกับ ${params.propertyName} · ${params.bookingRef}`
    : `Thank you for staying at ${params.propertyName} · ${params.bookingRef}`
  return sendEmail({
    to: params.to, subject,
    html: shell(lang, esc(t.title), body, lang === 'th' ? 'มีอะไรให้เราช่วย ติดต่อทีมงานได้ตลอดเวลา' : 'If there is anything we can help with, we are a message away.', logoFor(params.propertyName)),
    text, replyTo: process.env.NOTIFICATION_EMAIL,
  })
}

// ── 5 · The folio ───────────────────────────────────────────────────────
// A short cover note for the folio PDF (lib/folio-pdf), which does the talking.
export async function sendFolioEmail(params: {
  to: string; lang: GuestLang; guestName: string; propertyName: string; bookingRef: string
  balance: number; attachments: EmailAttachment[]
}) {
  const th = params.lang === 'th'
  const owed = params.balance > 0.005
  const amount = '฿' + params.balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const body = `
    <p style="font-size:15px;line-height:1.8;margin:0 0 14px;">${th ? `เรียน คุณ${esc(params.guestName)}` : `Dear ${esc(params.guestName)},`}</p>
    <p style="font-size:15px;line-height:1.8;margin:0 0 14px;">${th
      ? `ทางเราได้แนบใบแจ้งยอด (Folio) ของการจอง ${esc(params.bookingRef)} มากับอีเมลฉบับนี้ ซึ่งแสดงรายการค่าใช้จ่ายและการชำระเงินทั้งหมดระหว่างการเข้าพักของท่าน`
      : `Please find attached the folio for booking ${esc(params.bookingRef)}, listing every charge and payment during your stay.`}</p>
    <p style="font-size:15px;line-height:1.8;margin:0;"><strong>${th
      ? (owed ? `ยอดค้างชำระ ${amount}` : 'ชำระครบแล้ว ไม่มียอดค้างชำระ')
      : (owed ? `Balance due: ${amount}` : 'Paid in full. Nothing is outstanding.')}</strong></p>`
  return sendEmail({
    to: params.to,
    subject: th ? `ใบแจ้งยอด (Folio) · ${params.bookingRef} · ${params.propertyName}` : `Your folio · ${params.bookingRef} · ${params.propertyName}`,
    html: shell(params.lang, th ? 'ใบแจ้งยอด (Folio)' : 'Your folio', body, th ? 'มีคำถามเรื่องยอดเงิน ติดต่อทีมงานได้เลย' : 'Questions about your bill? Just reply or message us.', logoFor(params.propertyName)),
    replyTo: process.env.NOTIFICATION_EMAIL,
    attachments: params.attachments,
  })
}
