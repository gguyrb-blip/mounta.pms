// /api/line/webhook — where LINE tells us what happened, and the only place a
// group id can ever come from.
//
// POST — LINE calls this. Signature-verified, always answers 200.
// GET  — staff only: the group ids seen so far, so the id can be copied into
//        LINE_LAUNDRY_GROUP_ID without digging through the activity log.
//        ?test=1 sends a test message to the configured group; &bot=2 sends it
//        with that spare bot only.
//
// WHY A WEBHOOK IS NEEDED AT ALL
//
// Sending a message to a LINE group needs that group's id, and a group id is
// not shown anywhere — not in the LINE app, not in OA Manager, not in the
// Developers Console. It exists only inside the events LINE sends here. So the
// sequence is: set this URL in the Developers Console, turn on "Use webhook",
// invite the bot to the group, and the id appears below.
//
// This route never replies to anyone in LINE. It listens, records, and stops.
// Adding an auto-reply later is a decision about what the business says to
// guests, not a detail of getting laundry notices working.
import { NextRequest, NextResponse } from 'next/server'
import { lineSignatureBot, lineEnabled, lineTokens, pushFlex, lineFlexFromNotice, lineTextFromNotice, vendorGroupId, vendorGroupEnv } from '@/lib/line'
import { logActivity } from '@/lib/auth'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { ADMIN } from '@/lib/email-brand'
import { LAUNDRY_VENDORS } from '@/lib/laundry-items'
import { BRAND_NAME } from '@/lib/brand'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */

interface LineSource { type?: string; groupId?: string; roomId?: string; userId?: string }
interface LineEvent { type?: string; source?: LineSource; message?: { type?: string; text?: string } }

export async function POST(req: NextRequest) {
  // The raw body, byte for byte — the signature is over exactly these bytes, so
  // parsing first and re-serialising would compute a different digest.
  const raw = await req.text()

  if (!lineEnabled()) {
    // Nothing configured. Still 200: LINE disables a webhook that keeps failing,
    // and a half-configured deployment should not cost the account its webhook.
    return NextResponse.json({ ok: true, ignored: 'LINE not configured' })
  }
  const bot = lineSignatureBot(raw, req.headers.get('x-line-signature'))
  if (!bot) {
    // Recorded, because this is the one failure with no other symptom: LINE is
    // reaching us and being turned away, the group list stays empty, and the
    // advice on the status page would otherwise be "invite the bot" — which is
    // not the problem. Almost always a missing or mismatched CHANNEL_SECRET.
    await logActivity(null, 'line.webhook.rejected', { type: 'line' }, {
      reason: process.env.LINE_CHANNEL_SECRET ? 'signature mismatch' : 'LINE_CHANNEL_SECRET not set',
      had_header: !!req.headers.get('x-line-signature'),
    }).catch(() => null)
    return NextResponse.json({ error: 'bad signature' }, { status: 401 })
  }

  let events: LineEvent[] = []
  try { events = (JSON.parse(raw)?.events ?? []) as LineEvent[] } catch { /* keep 200 */ }

  for (const ev of events) {
    const src = ev.source ?? {}
    const id = src.groupId || src.roomId || null
    if (!id) continue   // a one-to-one chat has no group to post into

    // Recorded in the activity log rather than a new table: this is a handful of
    // rows in the life of the account, and the log is already the place staff
    // look for "what happened and when".
    await logActivity(null, 'line.group.seen', { type: 'line_group', id }, {
      group_id: id,
      // Which bot is in this group now — the one to swap out when its quota runs out.
      bot,
      kind: src.type ?? null,
      event: ev.type ?? null,
      // Useful once, when someone is working out which group is which.
      sample_text: ev.type === 'message' && ev.message?.type === 'text'
        ? String(ev.message.text ?? '').slice(0, 80)
        : null,
    })
  }

  // A channel has exactly ONE webhook URL, and this one may already belong to
  // another program. Rather than make that a choice between the two, pass every
  // event on to it unchanged: the same bytes and the same signature header, so
  // its own verification still passes and it cannot tell the difference.
  //
  // Set LINE_WEBHOOK_FORWARD_URL to the address that was configured before.
  // Awaited, so a slow downstream shows up as a slow webhook rather than as
  // events that quietly never arrive — but never fatal, because our 200 is what
  // stops LINE from disabling the webhook for both of us.
  const forward = process.env.LINE_WEBHOOK_FORWARD_URL
  let forwarded: string | null = null
  if (forward) {
    try {
      const res = await fetch(forward, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-line-signature': req.headers.get('x-line-signature') ?? '',
        },
        body: raw,
        signal: AbortSignal.timeout(8000),
      })
      forwarded = String(res.status)
      if (!res.ok) {
        await logActivity(null, 'line.forward.failed', { type: 'line' },
          { url: forward, status: res.status }).catch(() => null)
      }
    } catch (e) {
      forwarded = 'error'
      await logActivity(null, 'line.forward.failed', { type: 'line' },
        { url: forward, error: e instanceof Error ? e.message : 'forward failed' }).catch(() => null)
    }
  }

  return NextResponse.json({ ok: true, events: events.length, forwarded })
}

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const supabase = await createClient()

  // ?test=1 — prove the whole chain works without inventing a laundry batch.
  //
  // The alternative was recording a real dispatch and deleting it afterwards,
  // which means the first end-to-end test of this feature is a row of made-up
  // linen in the book that pays for the laundry.
  if (new URL(req.url).searchParams.get('test') === '1') {
    // Which group to prove. Defaults to our own — a test message is for us, and
    // a laundry does not need one in their chat to know we exist.
    //   ?test=1                  → the internal group
    //   ?test=1&vendor=everyday  → that laundry's group
    const wantVendor = new URL(req.url).searchParams.get('vendor')
    // &bot=2 — send with that bot only, to prove a spare is in the group.
    const wantBot = Number(new URL(req.url).searchParams.get('bot')) || undefined
    const to = wantVendor
      ? vendorGroupId(wantVendor)
      : (process.env.LINE_LAUNDRY_INTERNAL_GROUP_ID || process.env.LINE_LAUNDRY_GROUP_ID || null)
    // Sent as the real card, so the test proves the thing that will actually
    // arrive — a test that takes a different path proves the wrong path works.
    const shape = {
      property: null,
      banner: { text: 'เชื่อมต่อสำเร็จ', sub: 'รายการส่งผ้า/รับผ้าจะเข้ามาทางนี้', tone: 'good' as const },
      table: null,
      url: `${ADMIN}/admin/housekeeping/laundry`,
    }
    const lines = { 'สถานะ': 'พร้อมใช้งาน', 'ทดสอบเมื่อ': new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }) }
    const res = await pushFlex(
      to,
      'ทดสอบการแจ้งเตือน · เชื่อมต่อสำเร็จ',
      lineFlexFromNotice('🧺 ทดสอบการแจ้งเตือน', lines, shape),
      lineTextFromNotice('🧺 ทดสอบการแจ้งเตือน', lines, shape),
      wantBot,
    )
    return NextResponse.json({
      test: res.ok ? 'ส่งแล้ว — ไปดูในกลุ่ม LINE' : 'ส่งไม่สำเร็จ',
      sent_as: res.ok ? res.as : undefined,
      bot: res.ok ? res.bot : wantBot,
      bots_configured: lineTokens().length,
      target: wantVendor ? `กลุ่มของ ${wantVendor}` : 'กลุ่มภายใน',
      to,
      // Named here so a test that lands nowhere says which variable is empty.
      env: wantVendor ? vendorGroupEnv(wantVendor) : 'LINE_LAUNDRY_INTERNAL_GROUP_ID',
      ...(res.ok ? {} : { error: res.error, skip: 'skip' in res ? res.skip : undefined }),
      note: 'ข้อความทดสอบนับ 1 ครั้งในโควตารายเดือนของ LINE',
    }, { status: res.ok ? 200 : 502 })
  }
  const { data } = await supabase.from('staff_activity_log')
    .select('target_id, meta, created_at')
    .eq('action', 'line.group.seen')
    .order('created_at', { ascending: false })
    .limit(50)

  // Newest first, one row per group — the same group chatting all day is one
  // answer to "which id do I paste", not fifty.
  const seen = new Map<string, { group_id: string; kind: string | null; last_seen: string; bot?: number; event?: string | null; sample_text?: string | null }>()
  for (const r of data ?? []) {
    const id = String(r.target_id ?? (r.meta as any)?.group_id ?? '')
    if (!id || seen.has(id)) continue
    seen.set(id, {
      group_id: id,
      kind: (r.meta as any)?.kind ?? null,
      last_seen: r.created_at,
      bot: (r.meta as any)?.bot ?? 1,
      event: (r.meta as any)?.event ?? null,
      sample_text: (r.meta as any)?.sample_text ?? null,
    })
  }

  // Has LINE actually tried to reach us, and been turned away? That single fact
  // separates "the webhook is not set up yet" from "it is set up and the secret
  // is wrong" — two situations with identical symptoms and opposite fixes.
  const { data: rejects } = await supabase.from('staff_activity_log')
    .select('meta, created_at')
    .eq('action', 'line.webhook.rejected')
    .order('created_at', { ascending: false })
    .limit(1)
  const lastReject = rejects?.[0] ?? null

  // Group ids we have seen that no variable is using yet. That list IS the
  // answer to "which one do I paste next".
  const configured = new Set([process.env.LINE_LAUNDRY_GROUP_ID, process.env.LINE_LAUNDRY_INTERNAL_GROUP_ID].filter(Boolean))
  const unset = [...seen.keys()].filter(id => !configured.has(id))

  const hasSecret = !!process.env.LINE_CHANNEL_SECRET
  return NextResponse.json({
    line: lineEnabled() ? 'on' : 'off — LINE_CHANNEL_ACCESS_TOKEN not set',
    bots: lineTokens().length,
    // Without this the webhook rejects everything LINE sends and the group list
    // stays empty forever, looking exactly like a webhook nobody configured.
    channel_secret: hasSecret ? 'set' : 'NOT SET — every webhook from LINE will be rejected',
    // One row per laundry we currently send to, because a vendor without a
    // group is sent nothing — and silence is the one symptom that looks exactly
    // like a quiet week.
    vendor_groups: LAUNDRY_VENDORS.map(v => ({
      vendor: v.key, name: v.th,
      env: vendorGroupEnv(v.key),
      group_id: vendorGroupId(v.key),
      ok: !!vendorGroupId(v.key),
    })),
    internal_group_id: process.env.LINE_LAUNDRY_INTERNAL_GROUP_ID || null,
    legacy_group_id: process.env.LINE_LAUNDRY_GROUP_ID || null,
    // Says plainly whether the program that had this webhook first is still
    // being fed, so "did I break the other thing?" has an answer here.
    forwarding_to: process.env.LINE_WEBHOOK_FORWARD_URL || null,
    groups: [...seen.values()],
    last_rejected: lastReject
      ? { at: lastReject.created_at, reason: (lastReject.meta as any)?.reason }
      : null,
    hint: !hasSecret
      ? 'ยังไม่ได้ตั้ง LINE_CHANNEL_SECRET — LINE จะยิงมาเท่าไหร่ก็ถูกปฏิเสธหมด ใส่ค่าจาก Developers Console → Basic settings ก่อน'
      : lastReject && seen.size === 0
      ? `LINE ยิงเข้ามาแล้วแต่ลายเซ็นไม่ผ่าน — LINE_CHANNEL_SECRET น่าจะเป็นของ channel อื่น ตรวจว่าเป็นของ ${BRAND_NAME} Laundry จริง`
      : seen.size === 0
      ? 'ยังไม่เคยเห็นกลุ่มเลย — ตั้ง Webhook URL ใน LINE Developers Console เปิด "Use webhook" แล้วเชิญบอทเข้ากลุ่ม หรือพิมพ์อะไรสักอย่างในกลุ่ม'
      : LAUNDRY_VENDORS.some(v => !vendorGroupId(v.key))
      ? `ยังไม่มีกลุ่มของ: ${LAUNDRY_VENDORS.filter(v => !vendorGroupId(v.key)).map(v => `${v.th} (${vendorGroupEnv(v.key)})`).join(' · ')}`
      : process.env.LINE_LAUNDRY_INTERNAL_OFF !== '1' && !process.env.LINE_LAUNDRY_INTERNAL_GROUP_ID && unset.length
      ? `กลุ่มโรงซักตั้งแล้ว · เหลือกลุ่มภายใน — คัดลอก ${unset[0]} ไปใส่ LINE_LAUNDRY_INTERNAL_GROUP_ID แล้ว redeploy`
      : 'ตั้งค่าครบแล้ว',
  })
}
