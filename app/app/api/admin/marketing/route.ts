// /api/admin/marketing — the campaign list, and creating one.
//
// GET  → every send with its numbers, plus what each segment would reach today
// POST → build a campaign: resolve the audience ONCE and freeze it
//
// Creating does not send. The audience is written down, the screen shows who
// is in it, and sending is a separate button pressed afterwards — because the
// moment a marketing email leaves there is no recalling it, and a one-click
// "create and send" is how somebody mails the wrong list at six in the
// morning.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff, logActivity } from '@/lib/auth'
import { audienceFor, segmentCounts, SEGMENTS, DAILY_CAP, type SegmentKey } from '@/lib/marketing'
import { campaignEmail } from '@/lib/email-campaign'
import { loadCampaign, bkkDate } from '@/lib/vouchers'
import { sendEmail } from '@/lib/email'

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://sannstay.com').replace(/\/+$/, '')
const ADMIN = (process.env.NEXT_PUBLIC_ADMIN_URL || 'https://app.sannstay.com').replace(/\/+$/, '')

/* eslint-disable @typescript-eslint/no-explicit-any */

export async function GET() {
  const guard = await requirePermission('bookings'); if (guard) return guard
  const supabase = await createClient()

  const { data: campaigns, error } = await supabase.from('email_campaigns')
    .select('*').order('created_at', { ascending: false }).limit(50)
  if (error) {
    const missing = /email_campaigns/.test(error.message)
    return NextResponse.json(
      { error: missing ? 'ยังไม่ได้รัน migration 091' : error.message },
      { status: missing ? 503 : 500 })
  }

  const ids = (campaigns ?? []).map((c: any) => c.id)
  const { data: rows } = ids.length
    ? await supabase.from('email_recipients')
        .select('campaign_id, status, sent_at, opened_at, clicked_at, converted_at').in('campaign_id', ids)
    : { data: [] as any[] }

  const tally = new Map<string, any>()
  for (const r of rows ?? []) {
    const t = tally.get(r.campaign_id) ?? { total: 0, queued: 0, sent: 0, delivered: 0, bounced: 0, opened: 0, clicked: 0, converted: 0 }
    t.total++
    if (r.status === 'queued') t.queued++
    if (['sent', 'delivered', 'opened', 'clicked'].includes(r.status) || r.sent_at) t.sent++
    if (r.status === 'delivered') t.delivered++
    if (r.status === 'bounced' || r.status === 'complained') t.bounced++
    if (r.opened_at) t.opened++
    if (r.clicked_at) t.clicked++
    if (r.converted_at) t.converted++
    tally.set(r.campaign_id, t)
  }

  const { data: optouts } = await supabase.from('email_optouts').select('email')

  return NextResponse.json({
    campaigns: (campaigns ?? []).map((c: any) => ({ ...c, stats: tally.get(c.id) ?? null })),
    segments: Object.values(SEGMENTS),
    counts: await segmentCounts(supabase),
    dailyCap: DAILY_CAP,
    optoutCount: (optouts ?? []).length,
  })
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission('bookings'); if (guard) return guard
  const body = await req.json().catch(() => ({}))
  const segment = String(body.segment ?? '') as SegmentKey
  const name = String(body.name ?? '').trim()
  const subject = String(body.subject ?? '').trim()

  // ── one copy, to a chosen address, before anybody else gets it ──────
  //
  // A preview in a browser is not the email. Gmail strips the <style> block,
  // Outlook on Windows renders tables through Word, and both block images
  // until the reader asks for them — so the only honest check of a marketing
  // email is one delivered to a real inbox and opened there.
  //
  // It writes NOTHING: no campaign, no recipient row, no token. The buy link
  // goes straight to the landing page, so a test click cannot appear in a
  // later campaign's numbers.
  if (body.test) {
    const to = String(body.email ?? '').trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) {
      return NextResponse.json({ error: 'อีเมลสำหรับทดสอบไม่ถูกต้อง' }, { status: 400 })
    }

    const supabase = await createClient()
    const C = await loadCampaign(supabase)
    const { data: prop } = await supabase.from('properties')
      .select('id, name').eq('slug', C.propertySlug).maybeSingle()
    const { data: rooms } = prop
      ? await supabase.from('rooms').select('photos').eq('property_id', prop.id).limit(10)
      : { data: [] as any[] }
    const photos = ((rooms ?? []).flatMap((r: any) => r.photos ?? []) as string[]).slice(0, 3)

    const mail = campaignEmail({
      price: C.price, faceValue: C.faceValue,
      opensOn: C.salesOpenAt, closesOn: C.salesCloseAt, expiresOn: C.expiresOn,
      today: bkkDate(),
      buyUrl: `${SITE}/1111`,
      unsubscribeUrl: `${ADMIN}/u/test`,
      propertyName: prop?.name ?? undefined,
      photos,
    })

    const res = await sendEmail({
      // The subject is sent UNMARKED, exactly as recipients will get it:
      // judging whether it survives a phone's inbox list is most of the
      // reason for sending a test at all.
      to, subject: subject || mail.subject,
      html: mail.html, text: mail.text,
    }).catch((e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : 'send failed' } as any))

    if (!(res as any)?.ok) {
      return NextResponse.json(
        { error: (res as any)?.skipped ? 'ระบบอีเมลยังไม่ได้ตั้งค่า (RESEND_API_KEY)' : ((res as any)?.error ?? 'ส่งไม่สำเร็จ') },
        { status: 502 })
    }
    return NextResponse.json({ ok: true, test: true, to, subject: subject || mail.subject })
  }

  if (!(segment in SEGMENTS)) return NextResponse.json({ error: 'กลุ่มไม่ถูกต้อง' }, { status: 400 })
  if (!name || !subject) return NextResponse.json({ error: 'ต้องมีชื่อแคมเปญและหัวข้ออีเมล' }, { status: 400 })

  const supabase = await createClient()
  const audience = await audienceFor(supabase, segment)
  if (!audience.length) {
    return NextResponse.json({ error: 'กลุ่มนี้ไม่มีผู้รับเลย' }, { status: 400 })
  }

  const { data: campaign, error } = await supabase.from('email_campaigns')
    .insert({ name, subject, segment, status: 'draft', created_by: (await getCurrentStaff().catch(() => null))?.email ?? null })
    .select().single()
  if (error) {
    const missing = /email_campaigns/.test(error.message)
    return NextResponse.json(
      { error: missing ? 'ยังไม่ได้รัน migration 091' : error.message },
      { status: missing ? 503 : 500 })
  }

  // Frozen here, on purpose. See the note at the top of migration 091.
  const { error: rErr } = await supabase.from('email_recipients').insert(
    audience.map(a => ({
      campaign_id: campaign.id, guest_id: a.guestId, email: a.email, name: a.name,
    })))
  if (rErr) {
    await supabase.from('email_campaigns').delete().eq('id', campaign.id)
    return NextResponse.json({ error: rErr.message }, { status: 500 })
  }

  const staff = await getCurrentStaff().catch(() => null)
  await logActivity(staff, 'marketing.campaign.created', { type: 'property', id: 'all' },
    { campaign: name, segment, recipients: audience.length })

  return NextResponse.json({ ok: true, campaign, recipients: audience.length })
}
