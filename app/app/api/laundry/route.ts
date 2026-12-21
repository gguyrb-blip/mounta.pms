// /api/laundry — the laundry book, open to whoever is holding the bags.
//
// GET  ?property=<slug>   → that property's recent batches (and the properties list)
// POST                    → record a dispatch
// PATCH                   → record the return of one dispatch
//
// Deliberately unauthenticated: housekeepers fill this in on their own phones
// next to the laundry bags, and a password is one more thing to lose on a wet
// morning. What that costs is bounded — the endpoint reads and writes nothing
// but item counts, two names and two signatures, and never touches a booking
// or a guest. The worst a stranger can do is write a nonsense laundry row.
//
// So the input is treated as hostile even though the caller is trusted: every
// count is clamped, every string is capped, only known item keys survive, and
// a signature has to look like a PNG data URL of a plausible size.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  LAUNDRY_ITEMS, LAUNDRY_ALL_ITEMS, LAUNDRY_ITEM_KEYS, LAUNDRY_VENDOR_KEYS,
  totalsOf, shortLines, vendorLabel,
} from '@/lib/laundry-items'
import { sendHotelNotification, type NotifyOpts } from '@/lib/email'
import { vendorGroupId, laundryInternalGroupId, lineTextFromNotice, lineFlexFromNotice, pushNoticeTo } from '@/lib/line'
import { logActivity } from '@/lib/auth'
import { noticeFor } from '@/lib/laundry-notice'
import { ADMIN_HOST, BRAND_NAME } from '@/lib/brand'

/* eslint-disable @typescript-eslint/no-explicit-any */

export const dynamic = 'force-dynamic'

const bkkToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())

const isDate = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)

/** Names are handwritten into a phone; 80 characters is a generous ceiling. */
const cleanName = (v: unknown) => String(v ?? '').trim().slice(0, 80)

/**
 * A drawn signature, or nothing.
 *
 * Capped at 400KB because the canvas is small and a real signature lands
 * around 10–30KB — anything far larger is not a signature, and the column is
 * not a file store.
 */
const cleanSignature = (v: unknown): string | null => {
  const s = String(v ?? '')
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s)) return null
  if (s.length > 400_000) return null
  return s
}

/**
 * Only known keys, only whole non-negative counts.
 *
 * `field` is 'sent' or 'returned': a dispatch writes one side, the return
 * writes the other, and neither may invent an item the printed form does not
 * have.
 */
function cleanItems(raw: any, field: 'sent' | 'returned', base?: any) {
  const out: Record<string, { sent: number; returned: number }> = {}
  for (const k of LAUNDRY_ITEM_KEYS) {
    const prev = base?.[k] ?? {}
    const n = Math.max(0, Math.min(9999, Math.floor(Number(raw?.[k]) || 0)))
    const sent = field === 'sent' ? n : (Number(prev.sent) || 0)
    const returned = field === 'returned' ? n : (Number(prev.returned) || 0)
    if (sent || returned) out[k] = { sent, returned }
  }
  return out
}

/**
 * Tell everyone who needs to know, and never let telling them break the record.
 *
 * The housekeeper is standing next to the bags with the van waiting. If the mail
 * server is slow or a LINE group is misconfigured, the count still has to be
 * saved — a batch refused because a notification failed is the one batch nobody
 * will go back and enter.
 *
 * Three destinations, two versions. Email and our own LINE group get the whole
 * notice; the group shared with the laundry gets the facts both sides are
 * counting and nothing about how we keep our books — see lib/laundry-notice.
 */
async function announce(batch: any, propName: string, extra: { billDropped?: boolean } = {}) {
  const mine = noticeFor(batch, propName, 'internal')
  const theirs = noticeFor(batch, propName, 'vendor')

  await sendHotelNotification(mine.subject, mine.lines, mine.opts as NotifyOpts).catch(() => null)

  const shape = (n: typeof mine) => ({
    property: n.opts.property, banner: n.opts.banner, table: n.opts.table, url: n.opts.cta?.url ?? null,
  })
  const pack = (n: typeof mine, to: string | null, label: string, required = false) => {
    const text = lineTextFromNotice(n.subject, n.lines, shape(n))
    return {
      to, text, label, required,
      // The notification bar gets one line, so it gets the summary — the subject
      // and the one number, which is the whole decision most of the time.
      altText: text.split('\n').slice(0, 2).join(' · '),
      bubble: lineFlexFromNotice(n.subject, n.lines, shape(n)),
    }
  }

  const res = await pushNoticeTo([
    pack(mine, laundryInternalGroupId(), 'กลุ่มภายใน'),
    // Required: this batch belongs to a laundry, and that laundry has to hear
    // about it. No group configured is a misconfiguration, not a preference.
    pack(theirs, vendorGroupId(batch.vendor), vendorLabel(batch.vendor), true),
  ]).catch(e => ({ sent: 0, failures: [{ label: 'push', error: e instanceof Error ? e.message : 'push failed', quota: undefined }] }))

  // Recorded only when a configured group refused us: "the group stopped getting
  // messages" is otherwise indistinguishable from "nobody sent any laundry".
  for (const f of res.failures) {
    await logActivity(null, 'line.push.failed', { type: 'laundry' },
      { subject: mine.subject, group: f.label, vendor: batch.vendor, error: f.error, quota: f.quota }).catch(() => null)
  }
  if (res.failures.some(f => f.quota)) await quotaAlert(await createClient()).catch(() => null)
  return res
}

/**
 * The LINE bot in the laundry's group has used its month. A group holds only
 * one Official Account, so the fix is by hand: take that bot out and invite the
 * next spare. Said once a month, by email and to the phones, with the steps.
 */
async function quotaAlert(supabase: any) {
  const month = new Date().toISOString().slice(0, 7)
  const { data } = await supabase.from('staff_activity_log').select('id')
    .eq('action', 'line.quota.alert').gte('created_at', `${month}-01`).limit(1)
  if ((data ?? []).length) return
  await logActivity(null, 'line.quota.alert', { type: 'line' }, { month })
  await sendHotelNotification('🧺 LINE แจ้งผ้า: โควตาของ Bot ในกลุ่มโรงซักหมดแล้ว', {
    'เกิดอะไรขึ้น': 'Bot ที่อยู่ในกลุ่มโรงซักใช้ข้อความฟรีของเดือนนี้ครบแล้ว รายการส่ง/รับผ้าจะไม่เข้า LINE จนกว่าจะสลับ Bot',
    'ต้องทำ': `1) เตะ Bot ตัวที่อยู่ในกลุ่มออก  2) เชิญ Bot ตัวถัดไป (${BRAND_NAME} Laundry 2 / 3) เข้ากลุ่ม  3) กดส่งแจ้งซ้ำจากหน้าซักรีด`,
    'ตรวจว่าตัวไหนอยู่ในกลุ่ม': `${ADMIN_HOST}/api/line/webhook`,
  }, {
    push: { topic: 'urgent', title: 'LINE แจ้งผ้า: โควตา Bot หมด', body: `สลับ Bot ในกลุ่มโรงซัก (${BRAND_NAME} Laundry 2 / 3)`, url: '/admin/housekeeping/laundry' },
  })
}

// ── GET ────────────────────────────────────────────────────────────────
export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const slug = req.nextUrl.searchParams.get('property')

  const { data: props } = await supabase.from('properties')
    .select('id, name, slug').eq('active', true).order('name')
  const properties = (props ?? []) as any[]

  if (!slug) return NextResponse.json({ properties })

  const prop = properties.find(p => p.slug === slug)
  if (!prop) return NextResponse.json({ error: 'ไม่พบสาขานี้' }, { status: 404 })

  const { data: batches } = await supabase.from('laundry_batches')
    .select('*').eq('property_id', prop.id)
    .order('sent_date', { ascending: false }).order('created_at', { ascending: false })
    .limit(60)

  return NextResponse.json({
    properties,
    property: prop,
    today: bkkToday(),
    // Signatures are images and there can be sixty of them; the list only
    // needs to know one exists. The detail view fetches the row it opens.
    batches: (batches ?? []).map((b: any) => ({
      ...b,
      sent_signature: undefined,
      received_signature: undefined,
      has_sent_signature: !!b.sent_signature,
      has_received_signature: !!b.received_signature,
      totals: totalsOf(b.items),
    })),
  })
}

// ── POST — record a dispatch ───────────────────────────────────────────
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as any
  const supabase = await createClient()

  const slug = String(body?.property ?? '')
  const { data: prop } = await supabase.from('properties')
    .select('id, name').eq('slug', slug).eq('active', true).maybeSingle()
  if (!prop) return NextResponse.json({ error: 'ไม่พบสาขานี้' }, { status: 404 })

  const vendor = String(body?.vendor ?? '')
  if (!LAUNDRY_VENDOR_KEYS.includes(vendor)) {
    return NextResponse.json({ error: 'กรุณาเลือกโรงซัก' }, { status: 400 })
  }

  const sent_by = cleanName(body?.sent_by)
  if (!sent_by) return NextResponse.json({ error: 'กรุณาใส่ชื่อผู้ส่ง' }, { status: 400 })

  const sent_signature = cleanSignature(body?.sent_signature)
  if (!sent_signature) return NextResponse.json({ error: 'กรุณาเซ็นชื่อผู้ส่ง' }, { status: 400 })

  const sent_date = isDate(body?.sent_date) ? body.sent_date : bkkToday()
  const items = cleanItems(body?.items, 'sent')

  // A batch of nothing is a mis-tap, and it would sit in the list forever
  // waiting for a return that has nothing to count.
  if (!Object.keys(items).length) {
    return NextResponse.json({ error: 'กรุณาใส่จำนวนผ้าอย่างน้อย 1 รายการ' }, { status: 400 })
  }

  const note = String(body?.note ?? '').trim().slice(0, 500) || null

  const { data, error } = await supabase.from('laundry_batches').insert({
    property_id: prop.id, vendor, sent_date, sent_by, sent_signature,
    items, status: 'sent', note,
  }).select('id').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const totals = totalsOf(items)
  // Sent only after the row is safely written: a notice about a batch that was
  // not recorded would send someone looking for a list that does not exist.
  await announce(
    { vendor, sent_date, sent_by, note, items, status: 'sent' },
    (prop as any).name,
  )

  // On the record as well as in the chat. The bell reads staff_activity_log,
  // and linen leaving the building is a movement the office should see without
  // being in the LINE group.
  await logActivity(null, 'laundry.sent', { type: 'laundry', id: data.id }, {
    property_id: prop.id, property: (prop as any).name,
    vendor, sent_date, sent_by, pieces: totals.sent,
  }).catch(() => null)

  return NextResponse.json({ ok: true, id: data.id, totals })
}

// ── PATCH — count the bundle back in ───────────────────────────────────
export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null) as any
  const supabase = await createClient()

  const id = String(body?.id ?? '')
  const { data: batch } = await supabase.from('laundry_batches')
    .select('id, status, items, vendor, sent_date, sent_by, property_id')
    .eq('id', id).maybeSingle()
  if (!batch) return NextResponse.json({ error: 'ไม่พบรายการนี้' }, { status: 404 })
  if ((batch as any).status === 'returned') {
    return NextResponse.json({ error: 'รายการนี้รับผ้าคืนไปแล้ว' }, { status: 409 })
  }

  const received_by = cleanName(body?.received_by)
  if (!received_by) return NextResponse.json({ error: 'กรุณาใส่ชื่อผู้รับ/นับ' }, { status: 400 })

  const received_signature = cleanSignature(body?.received_signature)
  if (!received_signature) return NextResponse.json({ error: 'กรุณาเซ็นชื่อผู้รับ' }, { status: 400 })

  // Only a path this batch's own upload could have produced. The column is read
  // back by a staff-only endpoint that signs whatever it is given, so an
  // arbitrary string here would be a way to point that endpoint at somebody
  // else's receipt.
  const rawBill = String(body?.bill_photo_url ?? '')
  const bill_photo_url = rawBill.startsWith(`laundry/${id}/`) ? rawBill.slice(0, 300) : null

  const returned_date = isDate(body?.returned_date) ? body.returned_date : bkkToday()
  // Merged onto what was sent, never replacing it: the sent counts are the
  // thing the return is being measured against.
  const items = cleanItems(body?.items, 'returned', (batch as any).items)

  const core = {
    status: 'returned', returned_date, received_by, received_signature,
    returned_at: new Date().toISOString(), items,
  }
  let { error } = await supabase.from('laundry_batches').update({
    ...core,
    // Never blank an attached bill because this call arrived without one.
    ...(bill_photo_url ? { bill_photo_url } : {}),
  }).eq('id', id).eq('status', 'sent')   // two phones, one bundle

  // The column is added by migration 067, and code reaches production before a
  // migration is run by hand. Losing a housekeeper's count — signed, standing
  // next to the van — because a photo has nowhere to go would be the wrong
  // trade every time: save the count, drop the attachment, say so in the mail.
  let billDropped = false
  if (error && /bill_photo_url/.test(error.message)) {
    billDropped = !!bill_photo_url
    ;({ error } = await supabase.from('laundry_batches')
      .update(core).eq('id', id).eq('status', 'sent'))
  }
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const totals = totalsOf(items)
  const off = shortLines(items)
  const { data: prop } = await supabase.from('properties')
    .select('name').eq('id', (batch as any).property_id).maybeSingle()
  const propName = (prop as any)?.name ?? '—'

  // The count that does not balance is the whole reason this log exists, so it
  // goes in the SUBJECT — the manager should know from the notification bar
  // whether this one needs opening, without reading the mail. A batch that came
  // back level is worth saying too: silence there would be indistinguishable
  // from a housekeeper who never counted it in.
  const shortText = off.length
    ? off.map(l => `${l.th} ${l.short > 0 ? `ขาด ${l.short}` : `เกิน ${-l.short}`}`).join(' · ')
    : null
  await announce(
    { ...(batch as any), ...core, bill_photo_url: bill_photo_url ?? (batch as any).bill_photo_url },
    propName,
    { billDropped },
  )

  // A count that did not balance is the part worth surfacing, so it travels
  // with the log line the same way it travels in the subject of the mail.
  await logActivity(null, 'laundry.returned', { type: 'laundry', id }, {
    property_id: (batch as any).property_id, property: propName,
    vendor: (batch as any).vendor, returned_date, received_by,
    pieces: totals.returned, short: shortText,
  }).catch(() => null)

  return NextResponse.json({ ok: true, totals })
}
