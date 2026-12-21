// /api/stay/sasani/event — the /stay page reporting one step of Sasani's
// funnel: the chat opened, a check-in or walk-in started (in the chat or the
// form). Completions are counted by /api/stay/pay, not here.
//
// POST { event }  →  204, always. A counter is never worth an error on a
// guest's screen; an unknown event is simply not counted.
//
// Public on purpose, like the page that calls it. What a stranger could do with
// it is add one to a counter; the page sends each event at most once per tab.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { countSasani, isPageEvent } from '@/lib/sasani-stats'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// /stay is this property's page (the same default as /api/stay/sasani).
const SLUG = process.env.STAY_PROPERTY_SLUG || 'thungsao'

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as { event?: unknown }
  if (isPageEvent(body.event)) {
    const supabase = await createClient()
    const { data: p } = await supabase.from('properties').select('id').eq('slug', SLUG).maybeSingle()
    await countSasani(supabase, p?.id, body.event)
  }
  return new NextResponse(null, { status: 204 })
}
