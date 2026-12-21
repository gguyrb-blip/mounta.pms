// GET /api/push/key — the public half of the server's VAPID key, which a
// browser needs before it can subscribe. Public by design: it identifies this
// server to the push service and can only be used to receive, never to send.
import { NextResponse } from 'next/server'
import { vapidKeys } from '@/lib/push'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const { publicKey } = await vapidKeys()
    return NextResponse.json({ publicKey })
  } catch {
    return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูลสำหรับการแจ้งเตือน (migration 081)' }, { status: 503 })
  }
}
