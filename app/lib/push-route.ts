// lib/push-route.ts — the one handler behind /api/admin/push and /api/clean/push.
//
// Same verbs for both, only the owner differs: a staff login or a housekeeper's
// PIN session. The device is named by its push endpoint, which only that
// browser knows.
//
//   GET    ?endpoint=…              → { subscribed, topics, allowed }
//   POST   { subscription, topics } → save / update this device
//   POST   { endpoint, test: true } → send this device a test notification
//   DELETE { endpoint }             → stop notifying this device
import { NextRequest, NextResponse } from 'next/server'
import { PUSH_TOPICS, HK_TOPICS, allowedTopics, findSubscription, removeSubscription, saveSubscription, sendTest, type PushOwner } from '@/lib/push'

export async function pushGet(req: NextRequest, owner: PushOwner) {
  const endpoint = req.nextUrl.searchParams.get('endpoint') ?? ''
  const row = endpoint ? await findSubscription(owner, endpoint).catch(() => null) : null
  return NextResponse.json({
    subscribed: !!row,
    topics: row?.topics ?? null,
    allowed: 'staffId' in owner ? PUSH_TOPICS : HK_TOPICS,
  })
}

export async function pushPost(req: NextRequest, owner: PushOwner) {
  const body = await req.json().catch(() => ({}))
  try {
    if (body?.test) {
      const ok = await sendTest(owner, String(body.endpoint ?? ''))
      return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'เครื่องนี้ยังไม่ได้เปิดการแจ้งเตือน' }, { status: 404 })
    }
    await saveSubscription(owner, body?.subscription, body?.topics, req.headers.get('user-agent'))
    return NextResponse.json({ ok: true, topics: allowedTopics(owner, body?.topics) })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    const missing = /push_subscriptions|push_keys|migration/.test(msg)
    return NextResponse.json({ error: missing ? 'ยังไม่ได้ตั้งค่าฐานข้อมูลสำหรับการแจ้งเตือน (migration 081)' : `บันทึกไม่สำเร็จ: ${msg}` }, { status: missing ? 503 : 400 })
  }
}

export async function pushDelete(req: NextRequest, owner: PushOwner) {
  const body = await req.json().catch(() => ({}))
  await removeSubscription(owner, String(body?.endpoint ?? '')).catch(() => null)
  return NextResponse.json({ ok: true })
}
