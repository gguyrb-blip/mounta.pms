// /r/[token] — the link in the email. Counts the click, then gets out of the
// way.
//
// WHY OUR OWN REDIRECT AND NOT RESEND'S CLICK TRACKING
//
// Resend can rewrite links and count clicks, and the number lands in Resend's
// dashboard where nothing else we have can reach it. The question worth
// answering is not "how many clicked" but "which of these people then bought
// a voucher, and for how much" — and that can only be joined up if the click
// is recorded in the same database as the orders. So the hop is ours.
//
// It redirects whatever happens. A tracking failure must never cost somebody
// the page they were trying to reach: the count is ours to lose, the visit is
// theirs.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://sannstay.com').replace(/\/+$/, '')

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  // The campaign page, with the token along for the ride so the voucher
  // purchase can be attributed to this recipient when it happens.
  const destination = `${SITE}/1111?e=${encodeURIComponent(token)}`

  try {
    const supabase = await createClient()
    const { data: r } = await supabase.from('email_recipients')
      .select('id, clicked_at, click_count').eq('token', token).maybeSingle()
    if (r) {
      await supabase.from('email_recipients').update({
        // First click keeps its timestamp; later ones only raise the count.
        // "When did they first act" is a different question from "how many
        // times did they come back", and overwriting loses the first.
        clicked_at: r.clicked_at ?? new Date().toISOString(),
        click_count: (r.click_count ?? 0) + 1,
      }).eq('id', r.id)
    }
  } catch (e) {
    console.error('[marketing] click not recorded', e)
  }

  return NextResponse.redirect(destination, 302)
}
