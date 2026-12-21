// POST   /api/stay/push { token, subscription } — this guest's phone wants chat replies
// DELETE /api/stay/push { token, endpoint }     — and no longer does
//
// The pass token is the authority, as everywhere on the pass. A guest phone
// only ever hears replies in its own booking's chat (lib/push.ts sendGuestPush).
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { bookingForToken, chatClosedReason } from '@/lib/guest-chat'
import { removeSubscription, saveSubscription } from '@/lib/push'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function owner(token: unknown) {
  const supabase = await createClient()
  const b = await bookingForToken(supabase, String(token ?? '').trim())
  return b && chatClosedReason(b) !== 'ended' ? { bookingId: b.id as string } : null
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const o = await owner(body?.token)
  if (!o) return NextResponse.json({ error: 'not found' }, { status: 404 })
  try {
    await saveSubscription(o, body?.subscription, ['chat'], req.headers.get('user-agent'))
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 })
  }
}

export async function DELETE(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const o = await owner(body?.token)
  if (o) await removeSubscription(o, String(body?.endpoint ?? '')).catch(() => null)
  return NextResponse.json({ ok: true })
}
