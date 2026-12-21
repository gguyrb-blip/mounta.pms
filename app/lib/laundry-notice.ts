// lib/laundry-notice — what a laundry batch says, for whoever is reading it.
//
// Lives here rather than in the route because three callers need the same
// words: the dispatch, the return, and the resend that lets someone see a card
// again without inventing a batch of imaginary linen.
//
// TWO AUDIENCES
//
// The LINE group is shared with the laundry itself, which changes what belongs
// in the message. Three lines were written for our own staff and read badly to
// a supplier:
//
//   ต้องทำ: ให้ HK Manager ตรวจสอบและยืนยันยอด
//       Tells the laundry that the shortfall we just reported is one we have
//       not checked yet — handing them the answer to our own claim.
//   บิลจากโรงซัก: — ไม่ได้แนบ
//       A note about whether WE filed their receipt. Reads as a complaint about
//       them when it is a housekeeper who has not taken the photo.
//   the button to the admin app
//       A login screen for anyone outside the company.
//
// So the vendor gets the shared facts — dates, names, counts, what is missing —
// and nothing about how we keep our own books. The email is unchanged and still
// carries everything.
import { LAUNDRY_ALL_ITEMS, totalsOf, shortLines, vendorLabel } from '@/lib/laundry-items'
import { ADMIN, type Tone } from '@/lib/email-brand'

/* eslint-disable @typescript-eslint/no-explicit-any */

export type Audience = 'internal' | 'vendor'

export interface Notice {
  subject: string
  lines: Record<string, unknown>
  opts: {
    property?: string | null
    banner?: { text: string; sub?: string; tone: Tone }
    table?: { title: string; head: string[]; rows: { cells: (string | number)[]; tone?: Tone }[] }
    cta?: { label: string; url: string }
  }
}

const LAUNDRY_URL = `${ADMIN}/admin/housekeeping/laundry`

/**
 * The count itself, as a table — one line of linen per row, in the order the
 * laundry's own form prints them.
 *
 * On a return it shows both columns, so a line that does not balance is visible
 * without arithmetic, and that row is coloured rather than merely listed.
 */
export function itemTable(items: Record<string, any>, mode: 'sent' | 'returned') {
  const rows = LAUNDRY_ALL_ITEMS
    .filter(i => (Number(items?.[i.key]?.sent) || 0) > 0 || (Number(items?.[i.key]?.returned) || 0) > 0)
    .map(i => {
      const sent = Number(items?.[i.key]?.sent) || 0
      const back = Number(items?.[i.key]?.returned) || 0
      if (mode === 'sent') return { cells: [i.th, sent] as (string | number)[] }
      const diff = sent - back
      const tone: Tone = diff === 0 ? 'good' : diff > 0 ? 'bad' : 'warn'
      return {
        cells: [i.th, sent, back, diff === 0 ? '✓' : diff > 0 ? `ขาด ${diff}` : `เกิน ${-diff}`] as (string | number)[],
        tone,
      }
    })
  if (!rows.length) return undefined
  return mode === 'sent'
    ? { title: 'รายการผ้าที่ส่ง', head: ['ชนิดผ้า', 'จำนวน'], rows }
    : { title: 'รายการผ้า', head: ['ชนิดผ้า', 'ส่ง', 'กลับ', ''], rows }
}

/** A batch that has just left. */
export function sentNotice(batch: any, propName: string, who: Audience = 'internal'): Notice {
  const items = batch.items ?? {}
  const totals = totalsOf(items)
  return {
    subject: `ส่งผ้าซัก · ${vendorLabel(batch.vendor)}`,
    lines: {
      'สาขา': propName,
      'โรงซัก': vendorLabel(batch.vendor),
      'วันที่ส่ง': batch.sent_date,
      'ผู้ส่ง': batch.sent_by,
      'หมายเหตุ': batch.note ?? null,
    },
    opts: {
      property: propName,
      banner: { text: `ส่งผ้า ${totals.sent} ชิ้น`, sub: 'รอผ้ากลับจากโรงซัก', tone: 'plain' },
      table: itemTable(items, 'sent'),
      ...(who === 'internal' ? { cta: { label: 'เปิดหน้า Laundry', url: LAUNDRY_URL } } : {}),
    },
  }
}

/** A batch that has come back, balanced or not. */
export function returnedNotice(
  batch: any, propName: string, who: Audience = 'internal',
  extra: { billDropped?: boolean } = {},
): Notice {
  const items = batch.items ?? {}
  const totals = totalsOf(items)
  const off = shortLines(items)

  // Only when it does not balance: a row reading "ขาด 0" on every message
  // trains the reader to skip the line that matters.
  const shortText = off.length
    ? off.map((l: any) => `${l.th} ${l.short > 0 ? `ขาด ${l.short}` : `เกิน ${-l.short}`}`).join(' · ')
    : null

  // The count that does not balance is the whole reason this log exists, so it
  // goes in the subject — the reader should know from the notification bar
  // whether this one needs opening.
  const subject = totals.short > 0 ? `รับผ้าคืน · ขาด ${totals.short} ชิ้น`
    : off.length ? 'รับผ้าคืน · จำนวนไม่ตรง'
    : 'รับผ้าคืนครบ'

  const shared: Record<string, unknown> = {
    'สาขา': propName,
    'โรงซัก': vendorLabel(batch.vendor),
    'วันที่ส่ง': `${batch.sent_date} · ${batch.sent_by}`,
    'วันที่รับคืน': `${batch.returned_date} · ${batch.received_by}`,
    'รายการที่ไม่ตรง': shortText,
  }

  return {
    subject,
    lines: who === 'vendor' ? shared : {
      ...shared,
      // Said either way to us. A missing slip is the thing to chase while the
      // van is still findable, and it only reads as missing if we say so.
      'บิลจากโรงซัก': extra.billDropped ? '⚠️ แนบมาแล้วแต่เก็บไม่ได้ — ยังไม่ได้รัน migration 067'
        : batch.bill_photo_url ? '📎 แนบรูปแล้ว — เปิดดูในหน้า Laundry' : '— ไม่ได้แนบ',
      'ต้องทำ': off.length ? 'ให้ HK Manager ตรวจสอบและยืนยันยอด' : null,
    },
    opts: {
      property: propName,
      banner: totals.short > 0
        ? { text: `ผ้าขาด ${totals.short} ชิ้น`, sub: `ส่งไป ${totals.sent} · ได้คืน ${totals.returned}`, tone: 'bad' }
        : off.length
          ? { text: 'จำนวนไม่ตรง', sub: `ส่งไป ${totals.sent} · ได้คืน ${totals.returned}`, tone: 'warn' }
          : { text: 'ผ้าครบทุกชิ้น', sub: `ส่งไป ${totals.sent} · ได้คืน ${totals.returned}`, tone: 'good' },
      table: itemTable(items, 'returned'),
      ...(who === 'internal' ? { cta: { label: 'เปิดหน้า Laundry', url: LAUNDRY_URL } } : {}),
    },
  }
}

/** The notice a batch deserves right now, whichever stage it is at. */
export function noticeFor(batch: any, propName: string, who: Audience): Notice {
  return batch.status === 'sent'
    ? sentNotice(batch, propName, who)
    : returnedNotice(batch, propName, who)
}
