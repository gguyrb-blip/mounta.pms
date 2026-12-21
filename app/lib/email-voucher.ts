// lib/email-voucher — the receipt for a voucher, and the only copy of the code.
//
// This email is not a nicety. It is the voucher: the codes exist on our side
// and in this message, and nowhere else the buyer can reach without it. So it
// is written as correspondence — เรียน / ท่าน / ขอแสดงความนับถือ, the same
// register lib/email-guest uses for a booking confirmation — and it repeats
// the redeem link as plain text under the button, because a button that a mail
// client declines to render would otherwise strand a paying customer.
//
// It also states, in the terms, the two things that generate every support
// message a voucher promotion gets: which nights it may be used on, and that
// availability is checked at the moment of booking rather than reserved now.
import { sendEmail } from '@/lib/email'
import {
  RED, TEXT, MUTED, LINE, CREAM, SOFT, SITE, ADMIN,
  FONT_STACK, shell, esc,
} from '@/lib/email-brand'
import { CAMPAIGN, dowLabel, thDate, thb, type Voucher } from '@/lib/vouchers'
import { SITE_HOST } from '@/lib/brand'

/**
 * The wordmark, at 34px rather than the shell's 56px.
 *
 * shell() hard-codes its own <img>; passing a logoUrl and then wanting a
 * different height means rendering the header here instead. Kept to one place:
 * if every SANN email should be 34px, change shell() and delete this.
 */
const LOGO_H = 34

export interface VoucherEmailParams {
  to: string
  buyerName: string
  /** Every voucher in the order, in the order they were issued. */
  vouchers: Pick<Voucher, 'code' | 'nights' | 'beds' | 'price_paid'>[]
  orderRef: string
  /** What was actually charged, as one sum. */
  totalPaid: number
  faceValue: number
  propertyName: string
  expiresOn: string
  stayDows: number[]
  paidAt?: Date
  /** Where the code is redeemed. One per voucher; the first is linked. */
  redeemUrlFor: (code: string) => string
  checkInTime?: string | null
  checkOutTime?: string | null
  /** Shown as the hostel's own contact line. */
  phone?: string | null
}

const box = (inner: string) => `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"
    style="background:${CREAM};border:1px solid ${LINE};border-radius:14px;margin:0 0 10px;">
    <tr><td style="padding:16px 18px;text-align:center;">${inner}</td></tr>
  </table>`

export async function sendVoucherPurchasedEmail(p: VoucherEmailParams) {
  const n = p.vouchers.length
  const paidAt = p.paidAt ?? new Date()
  const when = paidAt.toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
  const days = dowLabel(p.stayDows)
  const firstUrl = p.redeemUrlFor(p.vouchers[0].code)

  const codes = p.vouchers.map((v, i) => box(`
    <div style="font-size:9.5px;letter-spacing:2.6px;color:${SOFT};font-weight:700;">
      VOUCHER ${i + 1} / ${n}</div>
    <div style="font-family:ui-monospace,'SFMono-Regular',Menlo,monospace;font-size:25px;
      font-weight:700;letter-spacing:2.5px;color:${RED};margin:7px 0 4px;">${esc(v.code)}</div>
    <div style="font-size:12.5px;color:${MUTED};">
      ${v.beds} เตียง ${v.nights} คืน · ห้องดอร์มชาย</div>`)).join('')

  const saving = p.faceValue * n - p.totalPaid
  const row = (l: string, r: string, extra = '') =>
    `<tr><td style="padding:5px 0;${extra}">${l}</td>
         <td align="right" style="padding:5px 0;${extra}">${r}</td></tr>`

  const body = `
    <p style="margin:0 0 16px;">เรียน คุณ${esc(p.buyerName)}</p>

    <p style="margin:0 0 16px;">${esc(p.propertyName)} ขอขอบพระคุณที่ท่านเลือกซื้อ
      Voucher ในแคมเปญ ${esc(CAMPAIGN.name)} ทางเราได้รับชำระเงินของท่านเรียบร้อยแล้ว
      และขอยืนยันรายการสั่งซื้อตามรายละเอียดด้านล่างนี้</p>

    <p style="margin:0 0 16px;">กรุณาเก็บอีเมลฉบับนี้ไว้เป็นหลักฐาน
      และใช้รหัส Voucher ด้านล่างในการจองวันเข้าพัก</p>

    ${codes}

    <a href="${esc(firstUrl)}" style="display:block;background:${RED};color:#fff;
      text-decoration:none;text-align:center;font-weight:700;font-size:16px;
      padding:15px;border-radius:12px;margin:20px 0 0;">เลือกวันเข้าพัก &rarr;</a>
    <p style="font-size:11.5px;color:${SOFT};text-align:center;margin:10px 0 0;line-height:1.6;">
      หากปุ่มใช้งานไม่ได้ กรุณาเปิดลิงก์นี้<br>
      <span style="color:${RED};word-break:break-all;">${esc(firstUrl)}</span></p>
    ${n > 1 ? `<p style="font-size:11.5px;color:${SOFT};text-align:center;margin:8px 0 0;">
      Voucher ใบอื่นใช้วิธีเดียวกัน โดยกรอกรหัสของใบนั้นที่
      <span style="color:${RED};">${esc(SITE)}/1111</span></p>` : ''}

    <div style="height:1px;background:${LINE};margin:24px 0 20px;"></div>

    <div style="font-size:10.5px;letter-spacing:2.2px;text-transform:uppercase;
      color:${SOFT};font-weight:700;margin-bottom:10px;">สรุปรายการสั่งซื้อ</div>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"
      style="font-size:14px;">
      ${row(`Voucher เตียงดอร์ม × ${n}`, esc(thb(p.totalPaid)))}
      ${row(`ราคาปกติ ${esc(thb(p.faceValue))} × ${n}`,
            `<span style="color:${SOFT};text-decoration:line-through;">${esc(thb(p.faceValue * n))}</span>`)}
      ${saving > 0 ? row(
        `<span style="color:${RED};font-weight:600;">ส่วนลด ${esc(CAMPAIGN.key)}</span>`,
        `<span style="color:${RED};font-weight:600;">&minus;${esc(thb(saving))}</span>`) : ''}
      ${row('ชำระแล้ว · QR PromptPay', esc(thb(p.totalPaid)),
            `border-top:1px solid ${LINE};padding-top:11px;font-weight:700;font-size:15.5px;`)}
    </table>
    <p style="font-size:11.5px;color:${SOFT};margin:8px 0 0;">
      เลขอ้างอิง ${esc(p.orderRef)} · ${esc(when)}</p>

    <div style="height:1px;background:${LINE};margin:24px 0 20px;"></div>

    <div style="font-size:10.5px;letter-spacing:2.2px;text-transform:uppercase;
      color:${SOFT};font-weight:700;margin-bottom:10px;">เงื่อนไขการใช้</div>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"
      style="font-size:13.5px;color:${TEXT};">
      ${[
        `1 Voucher ใช้ได้กับ <b>1 เตียง 1 คืน</b>`,
        `เข้าพักได้เฉพาะคืน<b>วัน${esc(days)}</b>`,
        `ใช้ได้ถึง <b>${esc(thDate(p.expiresOn))}</b> หลังจากนั้นถือว่าหมดอายุ`,
        `การจองขึ้นกับห้องว่าง ณ วันที่จอง — Voucher ไม่ได้สำรองเตียงไว้ล่วงหน้า`,
        `ห้องดอร์มรับเฉพาะผู้เข้าพักชาย`,
        `ไม่สามารถคืนเงิน เปลี่ยนเป็นเงินสด หรือใช้ร่วมกับโปรโมชั่นอื่นได้`,
        `ท่านสามารถโอนสิทธิ์ให้ผู้อื่นได้ โดยส่งรหัสและลิงก์นี้ให้ผู้รับ`,
      ].map(t => `<tr><td style="padding:5px 0 5px 16px;position:relative;line-height:1.55;">
          <span style="color:${RED};position:absolute;left:2px;">&bull;</span>${t}</td></tr>`).join('')}
    </table>

    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"
      style="margin-top:20px;"><tr><td
      style="background:${CREAM};border-left:3px solid ${RED};padding:13px 15px;
      font-size:13px;color:${MUTED};line-height:1.6;border-radius:0 10px 10px 0;">
      <b style="color:${TEXT};">เช็คอิน ${esc(p.checkInTime ?? '15:00')} ·
        เช็คเอาท์ ${esc(p.checkOutTime ?? '11:00')}</b><br>
      รหัสประตูและวิธีเข้าที่พักจะจัดส่งให้ท่านอีกครั้งก่อนวันเข้าพัก
    </td></tr></table>

    <p style="margin:22px 0 0;">หากมีข้อสงสัยประการใด กรุณาติดต่อกลับทางอีเมลฉบับนี้${
      p.phone ? ` หรือโทร ${esc(p.phone)}` : ''} ทางเรายินดีให้บริการ</p>
    <p style="margin:18px 0 0;">ขอแสดงความนับถือ<br>
      <b>${esc(p.propertyName)}</b></p>`

  const footer = `
    <div style="font-weight:700;color:${TEXT};font-size:13px;margin-bottom:3px;">
      ${esc(p.propertyName)}</div>
    <div style="font-size:12px;color:${MUTED};line-height:1.6;">
      ทุ่งเสา หาดใหญ่ สงขลา · ใกล้สถานีขนส่งหาดใหญ่</div>
    <div style="font-size:12px;color:${MUTED};margin-top:7px;">
      <a href="${esc(SITE)}" style="color:${RED};text-decoration:none;">${SITE_HOST}</a>${
        p.phone ? ` · ${esc(p.phone)}` : ''}</div>`

  // shell() renders its logo at 56px, which reads as the loudest thing in the
  // message. Rendered here at 34px instead; everything else is shell's.
  const html = shell({
    heading: 'ยืนยันการสั่งซื้อ Voucher',
    body, footer,
    logoUrl: `${SITE}/images/logo.png`,
    eyebrow: CAMPAIGN.name.toUpperCase(),
  }).replace('height="56"', `height="${LOGO_H}"`)
    .replace('height:56px', `height:${LOGO_H}px`)

  const text = [
    `เรียน คุณ${p.buyerName}`, '',
    `${p.propertyName} ได้รับชำระเงินสำหรับ Voucher ${CAMPAIGN.name} ของท่านเรียบร้อยแล้ว`, '',
    'รหัส Voucher ของท่าน:',
    ...p.vouchers.map((v, i) => `  ${i + 1}/${n}  ${v.code}`), '',
    `เลือกวันเข้าพัก: ${firstUrl}`, '',
    `เงื่อนไข: 1 เตียง 1 คืน · เข้าพักได้เฉพาะคืนวัน${days} · ใช้ได้ถึง ${thDate(p.expiresOn)}`,
    `การจองขึ้นกับห้องว่าง ณ วันที่จอง`, '',
    `เลขอ้างอิง ${p.orderRef} · ชำระแล้ว ${thb(p.totalPaid)}`, '',
    'ขอแสดงความนับถือ', p.propertyName,
  ].join('\n')

  return sendEmail({
    to: p.to,
    subject: `ยืนยันการสั่งซื้อ Voucher ${CAMPAIGN.key} · ${n} ใบ · ${p.propertyName}`,
    html, text,
  })
}

/** Where a code is redeemed. One place, so the email and the page agree. */
export const redeemUrl = (code: string) => `${ADMIN}/voucher/${encodeURIComponent(code)}`
