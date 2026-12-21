// /api/stay/sasani — the booking chat on /stay, and on sannstay.com.
//
//   GET  ?property=<slug>  → { enabled }      whether to show her at all
//        property=site     → the website: every property switched on, in one
//                            conversation (the house and the hostel), and
//                            { places: [{ slug, name, type }] } — which ones
//   POST { property?, lang, mode?: 'ask', messages: [{ role, content }] }
//        mode 'ask' = questions only, no booking: the guided check-in chat
//        → { ok: true, events: [{ type: 'text' | 'card', … }] }
//        | { ok: false, code: 'off' | 'busy' | 'slow_down' | 'refused' | 'error' }
//
// Public, because guests are not logged in. So every message is counted against
// the property's daily limit before a model is called, and each address gets a
// handful of messages a minute. See lib/sasani for what she can and cannot do.
//
// Called cross-origin by sannstay.com, so every answer carries the CORS headers
// lib/cors gives /api/public/* — the same allow-list, nothing wider.
import { NextRequest, NextResponse } from 'next/server'
import { corsHeaders, preflight } from '@/lib/cors'
import { createClient } from '@/lib/supabase/server'
import { claudeEnabled } from '@/lib/anthropic'
import { loadSasani, loadSasaniSite, runSasani, type ChatTurn, type SasaniProperty } from '@/lib/sasani'
import { countSasani } from '@/lib/sasani-stats'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** /stay is one property's page; which one is configuration, not code. */
const DEFAULT_SLUG = process.env.STAY_PROPERTY_SLUG || 'thungsao'
const MAX_TURNS = 16
const MAX_CHARS = 1000

// Per address, per server instance: 12 messages in 10 minutes. A person typing
// never gets near it; a loop does at once.
const recent = new Map<string, number[]>()
function slowDown(ip: string): boolean {
  const now = Date.now(), win = 10 * 60 * 1000
  const hits = (recent.get(ip) ?? []).filter(t => now - t < win)
  hits.push(now); recent.set(ip, hits)
  if (recent.size > 5000) recent.clear()
  return hits.length > 12
}
const ipOf = (req: NextRequest) =>
  (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown'

const json = (req: NextRequest, body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: corsHeaders(req) })

/**
 * Whether she can answer, and for which places. One property on /stay (a
 * hostel — the house has no walk-in page); on the website, every property whose
 * switch is on. `home` is the one the conversation's messages are counted
 * against: the hostel when it is on, since the website's chat is the hostel's
 * Sasani speaking for the house too.
 */
async function available(slug: string): Promise<{ supabase: any; on: boolean; home: SasaniProperty | null; props: SasaniProperty[] }> {
  const supabase = await createClient()
  if (slug === 'site') {
    const site = await loadSasaniSite(supabase)
    const props = site.ok ? site.properties.filter(p => p.enabled && p.dailyLimit > 0) : []
    return { supabase, on: props.length > 0 && claudeEnabled(), home: props[0] ?? null, props }
  }
  const s = await loadSasani(supabase, slug)
  const ok = s.ok && s.property.enabled && s.property.type === 'hostel' && claudeEnabled() && s.property.dailyLimit > 0
  return { supabase, on: ok, home: s.ok ? s.property : null, props: s.ok ? [s.property] : [] }
}

export function OPTIONS(req: NextRequest) {
  return preflight(req)
}

export async function GET(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get('property') || DEFAULT_SLUG
  const { on, props } = await available(slug)
  // The website opens her chat with a card for each place she can book: only
  // the ones switched on, so a guest is never offered a place she cannot book.
  return json(req, {
    enabled: on,
    ...(slug === 'site' && on ? { places: props.map(p => ({ slug: p.slug, name: p.name, type: p.type })) } : {}),
  })
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  if (!body || !Array.isArray(body.messages)) return json(req, { ok: false, code: 'error' }, 400)

  const lang: 'th' | 'en' | 'zh' = body.lang === 'th' || body.lang === 'zh' ? body.lang : 'en'
  // What the browser says was said. Trimmed and shaped here, because it is
  // input like any other: only two roles, plain text, bounded in length.
  const turns: ChatTurn[] = (body.messages as unknown[])
    .map((m): ChatTurn | null => {
      const r = (m as { role?: unknown })?.role, c = (m as { content?: unknown })?.content
      if ((r !== 'user' && r !== 'assistant') || typeof c !== 'string' || !c.trim()) return null
      return { role: r, content: c.trim().slice(0, MAX_CHARS) }
    })
    .filter((m): m is ChatTurn => !!m)
    .slice(-MAX_TURNS)
  while (turns.length && turns[0].role !== 'user') turns.shift()
  if (!turns.length || turns[turns.length - 1].role !== 'user') {
    return json(req, { ok: false, code: 'error' }, 400)
  }

  const ip = ipOf(req)
  if (slowDown(ip)) return json(req, { ok: false, code: 'slow_down' }, 429)

  const slug = typeof body.property === 'string' && body.property ? body.property : DEFAULT_SLUG
  const { supabase, on, home, props } = await available(slug)
  if (!on || !home) return json(req, { ok: false, code: 'off' })

  // Counted BEFORE the model is called: the limit is on what is spent.
  const { data: used, error: bumpErr } = await supabase.rpc('sasani_bump', { p_property: home.id })
  if (bumpErr) return json(req, { ok: false, code: 'off' })
  if (Number(used) > home.dailyLimit) return json(req, { ok: false, code: 'busy' })
  // The daily funnel keeps every day; the counter above keeps only today.
  await countSasani(supabase, home.id, slug === 'site' ? 'message_site' : 'message_stay')

  const result = await runSasani({
    supabase, property: home, properties: props, history: turns, origin: req.nextUrl.origin, lang, ip,
    allowBooking: body.mode !== 'ask', site: slug === 'site',
  })
  if (!result.ok) {
    if (result.code === 'error') console.error('[sasani]', result.message)
    return json(req, { ok: false, code: result.code })
  }
  return json(req, { ok: true, events: result.events })
}
