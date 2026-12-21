// lib/push.ts — notifications on staff phones (Web Push), server-only.
//
// A phone that said yes on the setup screen (components/push-setup.tsx) has a
// row in push_subscriptions with the topics it wants. sendPush() finds the rows
// for a topic and hands each one to the browser's push service, which wakes
// public/sw.js on that phone to draw the notification — app open or not.
//
// iPhone needs iOS 16.4+ AND the SANN icon opened from the home screen; that
// is the platform's rule, not ours. Android takes it straight from Chrome.
//
// Never throws. A notification is a courtesy on top of the email that already
// went out, so a push service being down must not fail the booking that
// triggered it. Rows the push service calls gone (404/410: the app was
// deleted, the permission revoked) are removed on the spot.
//
// Keys: the VAPID pair is made on first use and kept in push_keys, so there is
// nothing to generate or paste into env. VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY,
// if set, win — for anyone who prefers keys in env.
import webpush from 'web-push'
import { createClient } from '@/lib/supabase/server'
import { BRAND_NAME, SUPPORT_EMAIL } from '@/lib/brand'

/* eslint-disable @typescript-eslint/no-explicit-any */

export const PUSH_TOPICS = ['booking', 'checkin', 'cleaning', 'housekeeping', 'checkout', 'urgent'] as const
/** 'chat' is not a choice on the setup screen: a guest writing to the desk
 *  reaches every staff phone that has notifications on (owner's rule). */
export type PushTopic = typeof PUSH_TOPICS[number] | 'chat'
/** What a housekeeper may subscribe to — the work, not the money. */
export const HK_TOPICS: PushTopic[] = ['cleaning', 'checkout']

export interface PushMessage {
  topic: PushTopic
  title: string
  body?: string
  /** Where tapping it goes, for staff. Housekeepers always land on /clean/today. */
  url?: string
  /** Only staff/housekeepers who cover this property (or every property) get it. */
  propertyId?: string | null
  /** Same tag replaces the earlier notification instead of stacking another. */
  tag?: string
}

let keys: { publicKey: string; privateKey: string } | null = null

export async function vapidKeys() {
  if (keys) return keys
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return (keys = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY })
  }
  const supabase = await createClient()
  const read = async () => (await supabase.from('push_keys').select('public_key, private_key').eq('id', 1).maybeSingle()).data
  let row = await read()
  if (!row) {
    const k = webpush.generateVAPIDKeys()
    // Two requests racing here both try to insert; the primary key keeps one,
    // and both then read back the same winner.
    await supabase.from('push_keys').insert({ id: 1, public_key: k.publicKey, private_key: k.privateKey })
    row = await read()
  }
  if (!row) throw new Error('push_keys unavailable — has migration 081 been run?')
  return (keys = { publicKey: row.public_key, privateKey: row.private_key })
}

const covers = (ids: string[] | null | undefined, propertyId?: string | null) =>
  !propertyId || !ids || ids.length === 0 || ids.includes(propertyId)

export async function sendPush(msg: PushMessage): Promise<{ sent: number; removed: number }> {
  try {
    const k = await vapidKeys()
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || `mailto:${SUPPORT_EMAIL}`, k.publicKey, k.privateKey)
    const supabase = await createClient()
    const base = supabase.from('push_subscriptions')
      .select('id, endpoint, p256dh, auth, staff_id, housekeeper_id')
    const { data: subs } = msg.topic === 'chat'
      ? await base.not('staff_id', 'is', null)
      : await base.contains('topics', [msg.topic])
    if (!subs?.length) return { sent: 0, removed: 0 }

    // Who is still allowed to hear it: active, and covering this property.
    const staffIds = [...new Set(subs.map((s: any) => s.staff_id).filter(Boolean))]
    const hkIds = [...new Set(subs.map((s: any) => s.housekeeper_id).filter(Boolean))]
    const [staffRows, hkRows] = await Promise.all([
      staffIds.length ? supabase.from('staff').select('id, active, role, property_ids').in('id', staffIds) : { data: [] },
      hkIds.length ? supabase.from('housekeepers').select('id, active, property_ids').in('id', hkIds) : { data: [] },
    ]) as any[]
    const staff = new Map<string, any>((staffRows.data ?? []).map((r: any) => [r.id, r]))
    const hks = new Map<string, any>((hkRows.data ?? []).map((r: any) => [r.id, r]))

    let sent = 0, removed = 0
    await Promise.all(subs.map(async (s: any) => {
      const owner = s.staff_id ? staff.get(s.staff_id) : hks.get(s.housekeeper_id)
      if (!owner?.active) return
      if (s.housekeeper_id && !HK_TOPICS.includes(msg.topic)) return
      if (!(s.staff_id && owner.role === 'owner') && !covers(owner.property_ids, msg.propertyId)) return
      const payload = JSON.stringify({
        title: msg.title,
        body: msg.body ?? '',
        url: s.housekeeper_id ? '/clean/today' : (msg.url ?? '/admin'),
        tag: msg.tag,
      })
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 6, urgency: 'high' })
        sent++
        await supabase.from('push_subscriptions').update({ last_sent_at: new Date().toISOString() }).eq('id', s.id)
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) {
          await supabase.from('push_subscriptions').delete().eq('id', s.id)
          removed++
        } else {
          console.error('[push] send failed', e?.statusCode ?? '', e?.body ?? e?.message ?? e)
        }
      }
    }))
    return { sent, removed }
  } catch (e) {
    console.error('[push] skipped', e)
    return { sent: 0, removed: 0 }
  }
}

/** A notification is a line or two on a lock screen: strip what reads as noise. */
export function pushText(s: string, max = 140): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > max ? t.slice(0, max - 1) + '…' : t
}

// ── Subscriptions, for the setup screen's API routes ──────────────────────

/** A guest's phone is owned by their booking; it only ever hears chat replies. */
export type PushOwner = { staffId: string } | { housekeeperId: string } | { bookingId: string }
interface BrowserSubscription { endpoint: string; keys?: { p256dh?: string; auth?: string } }

// booking_id is only named for a guest row, so staff and housekeeper saves keep
// working on a database where migration 082 has not been run yet.
const ownerCols = (o: PushOwner) =>
  'staffId' in o ? { staff_id: o.staffId, housekeeper_id: null }
  : 'housekeeperId' in o ? { staff_id: null, housekeeper_id: o.housekeeperId }
  : { staff_id: null, housekeeper_id: null, booking_id: o.bookingId }

const ownerKey = (o: PushOwner): [string, string] =>
  'staffId' in o ? ['staff_id', o.staffId]
  : 'housekeeperId' in o ? ['housekeeper_id', o.housekeeperId]
  : ['booking_id', o.bookingId]

/** Keeps only topics this owner may have; a housekeeper never hears about money. */
export function allowedTopics(o: PushOwner, topics: unknown): PushTopic[] {
  if ('bookingId' in o) return ['chat']
  const all = 'staffId' in o ? [...PUSH_TOPICS] : HK_TOPICS
  const asked = Array.isArray(topics) ? topics.map(String) : all
  return all.filter(t => asked.includes(t))
}

export async function saveSubscription(o: PushOwner, sub: BrowserSubscription, topics: unknown, userAgent: string | null) {
  if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error('subscription incomplete')
  if (!/^https:\/\//.test(sub.endpoint)) throw new Error('bad endpoint')
  const supabase = await createClient()
  const { error } = await supabase.from('push_subscriptions').upsert({
    endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth,
    ...ownerCols(o), topics: allowedTopics(o, topics), user_agent: userAgent?.slice(0, 300) ?? null,
  }, { onConflict: 'endpoint' })
  if (error) throw new Error(error.message)
}

/** This device's row, only if it belongs to this owner. */
export async function findSubscription(o: PushOwner, endpoint: string) {
  const supabase = await createClient()
  const [col, id] = ownerKey(o)
  const { data } = await supabase.from('push_subscriptions').select('id, endpoint, p256dh, auth, topics')
    .eq('endpoint', endpoint).eq(col, id).maybeSingle()
  return data as { id: string; endpoint: string; p256dh: string; auth: string; topics: string[] } | null
}

export async function removeSubscription(o: PushOwner, endpoint: string) {
  const row = await findSubscription(o, endpoint)
  if (!row) return
  const supabase = await createClient()
  await supabase.from('push_subscriptions').delete().eq('id', row.id)
}

/** One notification to one device — the setup screen's "send a test". */
export async function sendTest(o: PushOwner, endpoint: string): Promise<boolean> {
  const row = await findSubscription(o, endpoint)
  if (!row) return false
  const k = await vapidKeys()
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || `mailto:${SUPPORT_EMAIL}`, k.publicKey, k.privateKey)
  await webpush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
    JSON.stringify({ title: `${BRAND_NAME} · ทดสอบการแจ้งเตือน`, body: 'เครื่องนี้รับการแจ้งเตือนได้แล้ว', url: 'staffId' in o ? '/admin' : '/clean/today', tag: 'test' }),
    { TTL: 300, urgency: 'high' })
  return true
}

/**
 * A staff reply, to the phones of the guest it was written to. Only rows owned
 * by the booking itself — never a staff row, even one that once opened the
 * same pass to test it.
 */
export async function sendGuestPush(bookingId: string, msg: { title: string; body: string; url: string; tag?: string }): Promise<number> {
  try {
    const k = await vapidKeys()
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || `mailto:${SUPPORT_EMAIL}`, k.publicKey, k.privateKey)
    const supabase = await createClient()
    const { data: subs } = await supabase.from('push_subscriptions')
      .select('id, endpoint, p256dh, auth').eq('booking_id', bookingId).is('staff_id', null).is('housekeeper_id', null)
    let sent = 0
    await Promise.all((subs ?? []).map(async (s: any) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(msg), { TTL: 60 * 60 * 12, urgency: 'high' })
        sent++
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) await supabase.from('push_subscriptions').delete().eq('id', s.id)
        else console.error('[push] guest send failed', e?.statusCode ?? '', e?.body ?? e?.message ?? e)
      }
    }))
    return sent
  } catch (e) {
    console.error('[push] guest skipped', e)
    return 0
  }
}
