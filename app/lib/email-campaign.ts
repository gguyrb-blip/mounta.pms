// lib/email-campaign — the marketing email, as opposed to every other email
// this system sends.
//
// Everything else here is transactional: somebody did a thing and the message
// is the receipt. This one is unasked for, which changes what it owes the
// reader. It carries a working unsubscribe, it states why it arrived, and it
// asks for one thing.
//
// WHAT IT IS NOT
//
// It is not a personal letter. An earlier draft opened "สวัสดีคุณ Hanif,
// ขอบคุณที่เคยมาพักกับเรา" — warm, and a pretence, because the same sentence
// goes to a hundred and ninety-two people at once. The reason they are on the
// list belongs in the footer, where it reads as a disclosure rather than a
// costume.
//
// WHY IT IS THE /1111 PAGE
//
// It is that page's hero rebuilt in table HTML: the same eyebrow, the same
// 11.11, the same struck-through price, saving badge and sale-window pill.
// Partly so the mail and the page it opens are plainly the same offer — but
// mostly because all of it is LIVE TEXT. Gmail and Outlook hide images until
// the reader asks, and a promotion whose price lives inside a JPEG is a blank
// card to half a list. The photographs are the only images here, and the
// message reads completely with every one of them blocked.
import { shell, logoFor, esc, RED, TEXT, MUTED, LINE, SOFT, FONT_STACK, SITE } from '@/lib/email-brand'
import { BRAND_NAME, SITE_HOST } from '@/lib/brand'

export interface CampaignEmailData {
  price: number
  faceValue: number
  /** 'YYYY-MM-DD' */
  closesOn: string
  opensOn: string
  expiresOn: string
  /** Today in Bangkok, so the pill can say exactly what the page says. */
  today: string
  /** The campaign page, already carrying this recipient's tracking token. */
  buyUrl: string
  /** One-click opt-out, already carrying their token. */
  unsubscribeUrl: string
  propertyName?: string
  /**
   * Room photographs, absolute public URLs. Decoration only — they are the
   * one thing in this message a mail client is free to refuse.
   */
  photos?: string[]
}

const TH_MONTHS = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']
const EN_MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
const thDay = (d: string) => { const [, m, day] = d.split('-').map(Number); return `${day} ${TH_MONTHS[m - 1]}` }
const enDay = (d: string) => { const [, m, day] = d.split('-').map(Number); return `${day} ${EN_MONTHS[m - 1]}` }
const thFull = (d: string) => { const [y, m, day] = d.split('-').map(Number); return `${day} ${TH_MONTHS[m - 1]} ${String(y + 543).slice(2)}` }
const enFull = (d: string) => { const [y, m, day] = d.split('-').map(Number); return `${day} ${EN_MONTHS[m - 1]} ${y}` }
const baht = (n: number) => '฿' + n.toLocaleString('en-US')
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000)

/** Thai line, English underneath — the pattern the page, the stay pass and
 *  the pop-up all use, because most dorm guests here do not read Thai. */
const spec = (icon: string, th: string, en: string, last = false) => `
  <tr><td style="padding:11px 0;${last ? '' : `border-bottom:1px solid ${LINE};`}">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
      <td width="26" valign="top" style="font-size:15px;line-height:1.5;">${icon}</td>
      <td style="font-size:14.5px;line-height:1.5;color:${TEXT};font-weight:600;">
        ${esc(th)}
        <div style="font-size:12.5px;font-weight:400;color:${MUTED};margin-top:1px;">${esc(en)}</div>
      </td>
    </tr></table>
  </td></tr>`

export function campaignEmail(d: CampaignEmailData): { subject: string; html: string; text: string } {
  const save = d.faceValue - d.price
  const pct = Math.round((save / d.faceValue) * 100)
  const property = d.propertyName ?? `${BRAND_NAME}`
  const notStarted = d.today < d.opensOn
  const photos = (d.photos ?? []).slice(0, 3)

  // The page's own pill, saying the page's own thing: before it opens, when;
  // while it runs, how long is left.
  const pill = notStarted
    ? { th: `เปิดขาย ${thDay(d.opensOn)} · อีก ${Math.max(0, daysBetween(d.today, d.opensOn))} วัน`,
        en: `Opens ${enDay(d.opensOn)} · seven days only` }
    : { th: `เหลืออีก ${Math.max(0, daysBetween(d.today, d.closesOn)) + 1} วัน · ขายถึง ${thDay(d.closesOn)}`,
        en: `On sale until ${enDay(d.closesOn)} only` }

  // Three across, as on the page. They stay three across on a phone rather
  // than stacking: at 560px each is 176px, at 360px each is 110px — small,
  // but a row of three rooms reads as a place, and three stacked photographs
  // read as a scroll somebody abandons.
  const photoRow = photos.length ? `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:26px 0 2px;">
      <tr>${photos.map((p, i) => `
        <td width="33.33%" valign="top" style="padding:${i === 1 ? '0 6px' : '0'};">
          <img src="${esc(p)}" width="176" alt="ห้องดอร์มชาย ${esc(property)}"
            style="display:block;width:100%;height:auto;border:0;border-radius:10px;" />
        </td>`).join('')}
      </tr>
    </table>` : ''

  const body = `
    <div style="text-align:center;">
      <div style="font-size:10.5px;letter-spacing:3.2px;font-weight:700;color:${RED};">
        THUNGSAO HOSTEL · ทุ่งเสา หาดใหญ่
      </div>

      <!-- The dot has been lost twice now by being pale on a light ground —
           once on the site's pop-up, once on the banner. It stays mid-tone. -->
      <div style="font-family:Georgia,'Times New Roman',serif;font-size:62px;line-height:1;color:${RED};margin:14px 0 2px;">
        11<span style="color:#dd9a74;">.</span>11
      </div>

      <div style="font-family:Georgia,'Times New Roman',serif;font-size:30px;line-height:1.25;color:${TEXT};">
        เตียงดอร์ม <span style="color:${RED};font-style:italic;">ราคาพิเศษ</span>
      </div>
      <div style="font-size:14px;color:${MUTED};margin-top:5px;">A dorm bed at a one-week price</div>

      <div style="width:36px;height:2px;background:${RED};opacity:0.4;margin:18px auto;font-size:0;line-height:0;">&nbsp;</div>

      <div style="font-size:15px;color:${MUTED};font-style:italic;">ซื้อวันนี้ เลือกวันเข้าพักทีหลัง</div>
      <div style="font-size:13px;color:${MUTED};margin-top:2px;">Buy now, choose your dates later</div>

      <!-- Text, never an image. This is the single line the whole message
           exists to deliver. -->
      <div style="margin:18px 0 0;">
        <span style="font-size:20px;color:${MUTED};text-decoration:line-through;">${baht(d.faceValue)}</span>
        <span style="font-family:Georgia,'Times New Roman',serif;font-size:52px;color:${TEXT};margin-left:10px;">${baht(d.price)}</span>
        <span style="font-size:16px;color:${MUTED};">/คืน</span>
      </div>

      <div style="margin-top:12px;">
        <span style="display:inline-block;background:#DCEBFA;color:#0958AE;font-size:12.5px;font-weight:700;
          padding:6px 14px;border-radius:999px;">
          ประหยัด ${baht(save)} ต่อเตียง · ${pct}% · save ${baht(save)} a bed
        </span>
      </div>

      <div style="margin-top:14px;">
        <span style="display:inline-block;border:1px solid ${LINE};background:#fff;border-radius:999px;padding:9px 18px;">
          <span style="font-size:13px;font-weight:700;color:${RED};">${esc(pill.th)}</span>
          <span style="display:block;font-size:12px;color:${MUTED};margin-top:2px;">${esc(pill.en)}</span>
        </span>
      </div>
    </div>

    ${photoRow}

    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"
      style="margin:24px 0 0;background:#fff;border:1px solid ${LINE};border-radius:14px;">
      <tr><td style="padding:4px 18px 10px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
          <tr><td style="padding:14px 0 2px;font-size:11px;font-weight:700;letter-spacing:1.4px;color:${MUTED};">
            1 VOUCHER = 1 เตียง 1 คืน · ONE BED, ONE NIGHT
          </td></tr>
          ${spec('🛏', 'เตียงในห้องดอร์มชาย 10 เตียง', 'A bed in the 10-bed male dormitory')}
          ${spec('📅', 'เข้าพักได้คืนวันอาทิตย์–พฤหัสบดี', 'Sunday to Thursday nights only')}
          ${spec('⏳', `ใช้ได้ถึง ${thFull(d.expiresOn)}`, `Valid until ${enFull(d.expiresOn)}`)}
          ${spec('📍', 'ทุ่งเสา หาดใหญ่ · ใกล้สถานีขนส่ง', 'Thung Sao, Hat Yai — near the bus terminal', true)}
        </table>
      </td></tr>
    </table>

    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:26px 0 6px;">
      <tr><td align="center">
        <a href="${esc(d.buyUrl)}"
          style="display:inline-block;background:${RED};color:#fff;text-decoration:none;
            font-family:${FONT_STACK};font-size:17px;font-weight:700;padding:16px 40px;border-radius:14px;">
          ซื้อเลย — ${baht(d.price)}
        </a>
        <div style="margin-top:9px;font-size:12px;color:${MUTED};">
          Buy now · ชำระผ่าน QR PromptPay เท่านั้น · no fee
        </div>
      </td></tr>
    </table>

    <div style="margin-top:20px;padding-top:16px;border-top:1px solid ${LINE};font-size:12px;line-height:1.6;color:${MUTED};">
      ห้องดอร์มรับเฉพาะผู้เข้าพักชาย · คืนวันศุกร์และเสาร์ใช้ Voucher นี้ไม่ได้ · ไม่สามารถคืนเงินได้
      <div style="margin-top:3px;">
        Male guests only · not valid on Friday or Saturday nights · non-refundable
      </div>
    </div>`

  const footer = `
    <div style="font-size:12px;line-height:1.7;color:${MUTED};">
      คุณได้รับอีเมลนี้เพราะเคยเข้าพักกับ ${esc(property)}
      <div>You are receiving this because you have stayed with us.</div>
      <div style="margin-top:10px;">
        <a href="${esc(d.unsubscribeUrl)}" style="color:${RED};font-weight:600;">
          ยกเลิกรับข่าวสาร · Unsubscribe
        </a>
      </div>
      <div style="margin-top:10px;">
        <a href="${SITE}" style="color:${SOFT};text-decoration:none;">${SITE_HOST}</a>
      </div>
    </div>`

  const html = shell({
    // The eyebrow under the wordmark already says 11.11 SUPER SALE, and the
    // body opens with the mark itself. A heading here would be a third title
    // stacked on the first two.
    heading: '',
    body,
    footer,
    logoUrl: logoFor(property),
    eyebrow: '11.11 SUPER SALE',
  })

  // Not a formality: some clients show it, spam filters read it, and a message
  // with no text alternative scores worse for the lack.
  const text = [
    `11.11 SUPER SALE — ${property}`,
    '',
    `เตียงดอร์ม ${baht(d.price)}/คืน (ปกติ ${baht(d.faceValue)}) · ประหยัด ${baht(save)} · ${pct}%`,
    `1 Voucher = 1 เตียง 1 คืน · ห้องดอร์มชาย 10 เตียง`,
    `เข้าพักได้คืนวันอาทิตย์–พฤหัสบดี`,
    `ซื้อวันนี้ เลือกวันเข้าพักทีหลังได้ถึง ${thFull(d.expiresOn)}`,
    pill.th,
    '',
    `ซื้อเลย: ${d.buyUrl}`,
    '',
    `A bed in the 10-bed male dormitory at ${property}, ${baht(d.price)} a night instead of`,
    `${baht(d.faceValue)}. Buy now and choose your dates any time up to ${enFull(d.expiresOn)}.`,
    `Sunday to Thursday nights. ${pill.en}. Male guests only. Non-refundable.`,
    '',
    `คุณได้รับอีเมลนี้เพราะเคยเข้าพักกับเรา · You are receiving this because you have stayed with us.`,
    `ยกเลิกรับข่าวสาร / Unsubscribe: ${d.unsubscribeUrl}`,
  ].join('\n')

  return {
    // Concrete and short. No capitals, no exclamation marks, nothing a filter
    // reads as shouting — and the price in the line, because that is the only
    // part anybody decides on from the inbox list.
    subject: `เตียงดอร์ม ${baht(d.price)}/คืน · 11.11 Super Sale · ${property}`,
    html,
    text,
  }
}
