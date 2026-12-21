// /api/admin/marketing/[id] — one campaign: its numbers, its people, and the
// button that sends the next batch.
//
// GET  → the dashboard, and the recipient list behind it
// POST → send up to DAILY_CAP of the ones still queued
//
// SENDING IS A BATCH, NOT A JOB
//
// Nothing here runs in the background. The button sends a hundred and stops,
// and tomorrow somebody presses it again. That is partly Resend's free plan
// (100 a day) but mostly that a background sender which fails half-way leaves
// nobody to tell: a batch that returns a number to a human looking at the
// screen cannot fail silently.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff, logActivity } from '@/lib/auth'
import { DAILY_CAP, RECENT_DAYS } from '@/lib/marketing'
import { campaignEmail } from '@/lib/email-campaign'
import { loadCampaign, bkkDate } from '@/lib/vouchers'
import { sendEmail } from '@/lib/email'

/* eslint-disable @typescript-eslint/no-explicit-any */

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://sannstay.com').replace(/\/+$/, '')
const ADMIN = (process.env.NEXT_PUBLIC_ADMIN_URL || 'https://app.sannstay.com').replace(/\/+$/, '')

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requirePermission('bookings'); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()

  const { data: campaign } = await supabase.from('email_campaigns').select('*').eq('id', id).maybeSingle()
  if (!campaign) return NextResponse.json({ error: 'ไม่พบแคมเปญนี้' }, { status: 404 })

  const { data: recipients } = await supabase.from('email_recipients')
    .select('id, email, name, status, sent_at, opened_at, clicked_at, click_count, converted_at, order_ref, error')
    .eq('campaign_id', id).order('sent_at', { ascending: false, nullsFirst: false }).limit(500)

  const r = recipients ?? []

  // An order placed is not money received. Somebody who presses "ซื้อเลย",
  // reaches the PromptPay QR and closes the tab has an order_ref and a
  // converted_at, and counting them as a sale would make the campaign look
  // better than the bank statement. So the vouchers themselves are consulted:
  // `pending` means the QR was never paid, and only a voucher that left
  // pending is revenue.
  const refs = [...new Set(r.map(x => x.order_ref).filter(Boolean) as string[])]
  const { data: vouchers } = refs.length
    ? await supabase.from('vouchers').select('order_ref, status, price_paid').in('order_ref', refs)
    : { data: [] as any[] }

  const paidByRef = new Map<string, { count: number; baht: number }>()
  for (const v of vouchers ?? []) {
    // 'expired' stays IN: that voucher was paid for and never used, which is
    // the most profitable outcome there is, not a lost sale. Only 'pending'
    // (QR never paid) and 'cancelled' (refunded) are excluded.
    if (v.status === 'pending' || v.status === 'cancelled') continue
    const t = paidByRef.get(v.order_ref) ?? { count: 0, baht: 0 }
    t.count++; t.baht += Number(v.price_paid ?? 0)
    paidByRef.set(v.order_ref, t)
  }

  const paidRows = r.filter(x => x.order_ref && paidByRef.has(x.order_ref))
  const stats = {
    total: r.length,
    queued: r.filter(x => x.status === 'queued').length,
    sent: r.filter(x => x.sent_at).length,
    delivered: r.filter(x => x.status === 'delivered').length,
    bounced: r.filter(x => x.status === 'bounced' || x.status === 'complained').length,
    failed: r.filter(x => x.status === 'failed').length,
    skipped: r.filter(x => x.status === 'skipped').length,
    opened: r.filter(x => x.opened_at).length,
    clicked: r.filter(x => x.clicked_at).length,
    clicks: r.reduce((s, x) => s + (x.click_count ?? 0), 0),
    // Orders placed, orders paid, and what the paid ones were worth.
    ordered: r.filter(x => x.converted_at).length,
    paid: paidRows.length,
    revenue: paidRows.reduce((s, x) => s + (paidByRef.get(x.order_ref!)?.baht ?? 0), 0),
    vouchers: paidRows.reduce((s, x) => s + (paidByRef.get(x.order_ref!)?.count ?? 0), 0),
  }

  // What the next press would actually do, worked out HERE so the screen can
  // say it before anybody commits. Both numbers were learned the hard way on
  // 10 Nov 2026: a day's allowance spent by two presses that each thought they
  // were the only one, and 11 people mailed twice because two segments overlap.
  const dayStart = `${bkkDate()}T00:00:00+07:00`
  const { count: sentToday } = await supabase.from('email_recipients')
    .select('id', { count: 'exact', head: true })
    .not('sent_at', 'is', null).gte('sent_at', dayStart)

  const since = new Date(Date.now() - RECENT_DAYS * 86400_000).toISOString()
  const { data: recent } = await supabase.from('email_recipients')
    .select('email').not('sent_at', 'is', null).gte('sent_at', since).neq('campaign_id', id)
  const mailedRecently = new Set((recent ?? []).map((x: any) => String(x.email).toLowerCase()))
  const wouldDuplicate = r.filter(x =>
    x.status === 'queued' && mailedRecently.has(String(x.email).toLowerCase())).length

  return NextResponse.json({
    campaign,
    recipients: r.map(x => ({
      ...x,
      paid: !!(x.order_ref && paidByRef.has(x.order_ref)),
      duplicate: x.status === 'queued' && mailedRecently.has(String(x.email).toLowerCase()),
    })),
    stats: { ...stats, wouldDuplicate },
    dailyCap: DAILY_CAP,
    sentToday: sentToday ?? 0,
    roomLeftToday: Math.max(0, DAILY_CAP - (sentToday ?? 0)),
    recentDays: RECENT_DAYS,
  })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requirePermission('bookings'); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()

  const body = await req.json().catch(() => ({})) as any
  const asked = Math.floor(Number(body?.limit) || 0)

  const { data: campaign } = await supabase.from('email_campaigns').select('*').eq('id', id).maybeSingle()
  if (!campaign) return NextResponse.json({ error: 'ไม่พบแคมเปญนี้' }, { status: 404 })
  if (campaign.status === 'cancelled') return NextResponse.json({ error: 'แคมเปญนี้ถูกยกเลิกแล้ว' }, { status: 409 })

  // HOW MANY THIS PRESS MAY SEND
  //
  // The cap is a DAY's allowance, not a press's. It was per-press at first and
  // that was wrong in the only way that matters: on 10 Nov 2026 the repeat
  // segment went out (41) and the dorm segment was started four hours later
  // (60), and because each press counted alone, 101 messages left in a day
  // whose allowance is 100 — the allowance that also carries booking
  // confirmations, door codes and voucher codes.
  //
  // So what has already gone out TODAY, across every campaign, is counted
  // first and subtracted. Bangkok midnight, because that is the day the owner
  // is living in.
  const dayStart = `${bkkDate()}T00:00:00+07:00`
  const { count: sentToday } = await supabase.from('email_recipients')
    .select('id', { count: 'exact', head: true })
    .not('sent_at', 'is', null).gte('sent_at', dayStart)

  const roomToday = Math.max(0, DAILY_CAP - (sentToday ?? 0))
  if (roomToday <= 0) {
    return NextResponse.json({
      error: `วันนี้ส่งไปแล้ว ${sentToday} ฉบับ ครบโควตา ${DAILY_CAP} ฉบับ/วัน แล้ว`
        + ' — กดส่งต่อได้พรุ่งนี้ (โควตานี้ใช้ร่วมกับอีเมลยืนยันการจองและรหัสประตู)',
      sentToday, dailyCap: DAILY_CAP,
    }, { status: 429 })
  }
  const batch = Math.min(asked >= 1 ? asked : roomToday, roomToday)

  // Opt-outs are re-checked HERE, not only when the list was built. Somebody
  // who unsubscribed from yesterday's batch must not receive today's.
  const { data: optouts } = await supabase.from('email_optouts').select('email')
  const blocked = new Set((optouts ?? []).map((o: any) => String(o.email).toLowerCase()))

  // NOBODY GETS THE SAME PROMOTION TWICE
  //
  // audienceFor() de-duplicates by address inside one audience, which is not
  // the same thing as not mailing somebody twice: the segments OVERLAP. 39 of
  // the 193 people in `dorm` were also in `repeat`, and 11 of them received
  // the identical email a second time before this guard existed.
  //
  // The window is 7 days rather than "ever", so a December campaign is not
  // silently suppressed for everybody who was mailed in November. The current
  // campaign is excluded, because a send spread over several days is the same
  // campaign reaching the rest of its own list.
  const since = new Date(Date.now() - RECENT_DAYS * 86400_000).toISOString()
  const { data: recent } = await supabase.from('email_recipients')
    .select('email').not('sent_at', 'is', null).gte('sent_at', since).neq('campaign_id', id)
  const mailedRecently = new Set((recent ?? []).map((r: any) => String(r.email).toLowerCase()))

  const { data: queued } = await supabase.from('email_recipients')
    .select('id, email, name, token').eq('campaign_id', id).eq('status', 'queued')
    .order('created_at').limit(batch)

  if (!queued?.length) {
    await supabase.from('email_campaigns')
      .update({ status: 'sent', finished_at: new Date().toISOString() }).eq('id', id)
    return NextResponse.json({ ok: true, sent: 0, remaining: 0, done: true })
  }

  // The campaign's own terms and the property's real name and photos, read
  // once for the whole batch rather than per recipient: a hundred messages
  // must not be a hundred identical queries.
  const C = await loadCampaign(supabase)
  const { data: prop } = await supabase.from('properties')
    .select('id, name').eq('slug', C.propertySlug).maybeSingle()
  const { data: rooms } = prop
    ? await supabase.from('rooms').select('photos').eq('property_id', prop.id).limit(10)
    : { data: [] as any[] }
  const photos = ((rooms ?? []).flatMap((r: any) => r.photos ?? []) as string[]).slice(0, 3)

  if (campaign.status === 'draft') {
    await supabase.from('email_campaigns')
      .update({ status: 'sending', started_at: new Date().toISOString() }).eq('id', id)
  }

  let sent = 0, skipped = 0, duplicate = 0, failed = 0
  for (const r of queued) {
    const mail0 = String(r.email).toLowerCase()
    if (blocked.has(mail0)) {
      await supabase.from('email_recipients')
        .update({ status: 'skipped', error: 'unsubscribed' }).eq('id', r.id)
      skipped++
      continue
    }
    if (mailedRecently.has(mail0)) {
      await supabase.from('email_recipients')
        .update({ status: 'skipped', error: `already mailed within ${RECENT_DAYS} days` }).eq('id', r.id)
      duplicate++
      continue
    }

    const mail = campaignEmail({
      price: C.price, faceValue: C.faceValue,
      opensOn: C.salesOpenAt, closesOn: C.salesCloseAt, expiresOn: C.expiresOn,
      today: bkkDate(),
      // Through our own redirect, so a click is counted before the visitor
      // reaches the page. Resend's click tracking would also work, but it
      // only tells the Resend dashboard — this tells the booking.
      buyUrl: `${ADMIN}/r/${r.token}`,
      unsubscribeUrl: `${ADMIN}/u/${r.token}`,
      propertyName: prop?.name ?? undefined,
      photos,
    })

    const res = await sendEmail({
      to: r.email, subject: campaign.subject || mail.subject,
      html: mail.html, text: mail.text,
      // Required of bulk mail, and honoured by Gmail's own one-click control.
      headers: {
        'List-Unsubscribe': `<${ADMIN}/u/${r.token}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    }).catch((e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : 'send failed' } as any))

    if ((res as any)?.ok) {
      await supabase.from('email_recipients').update({
        status: 'sent', sent_at: new Date().toISOString(),
        provider_id: (res as any).id ?? null, error: null,
      }).eq('id', r.id)
      sent++
    } else {
      await supabase.from('email_recipients').update({
        status: 'failed', error: (res as any)?.error ?? 'ส่งไม่สำเร็จ',
      }).eq('id', r.id)
      failed++
    }
  }

  const { count: remaining } = await supabase.from('email_recipients')
    .select('id', { count: 'exact', head: true }).eq('campaign_id', id).eq('status', 'queued')

  if (!remaining) {
    await supabase.from('email_campaigns')
      .update({ status: 'sent', finished_at: new Date().toISOString() }).eq('id', id)
  }

  const staff = await getCurrentStaff().catch(() => null)
  await logActivity(staff, 'marketing.batch.sent', { type: 'property', id: 'all' },
    { campaign: campaign.name, batch, sent, skipped, duplicate, failed, remaining: remaining ?? 0 })

  return NextResponse.json({
    ok: true, batch, sent, skipped, duplicate, failed,
    remaining: remaining ?? 0, done: !remaining,
    sentToday: (sentToday ?? 0) + sent,
    dailyCap: DAILY_CAP,
    roomLeftToday: Math.max(0, DAILY_CAP - ((sentToday ?? 0) + sent)),
  })
}
