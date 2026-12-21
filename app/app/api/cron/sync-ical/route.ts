// Pull every property's OTA calendars, unattended.
//
// GET — for a scheduler. Vercel Cron on the Hobby plan only fires once a day,
// which is far too slow for availability, so this endpoint is also safe to call
// from any external pinger (cron-job.org, GitHub Actions, Supabase pg_cron) at
// whatever interval you like. Set CRON_SECRET and send it as
// `Authorization: Bearer <CRON_SECRET>`; without the header the request is
// rejected, so the URL alone is not enough to trigger it.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { runSync } from '@/app/api/admin/sync-ical/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (secret) {
    const auth = req.headers.get('authorization')
    // Vercel Cron sends the header itself; ?key= is here for pingers that
    // cannot set headers.
    const key = req.nextUrl.searchParams.get('key')
    if (auth !== `Bearer ${secret}` && key !== secret) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
  }

  const supabase = await createClient()
  const { data: props } = await supabase.from('properties').select('id, name').eq('active', true)

  const summary: { property: string; synced: number; errors: string[] }[] = []
  for (const p of props ?? []) {
    // One bad feed must not stop the rest of the properties.
    try {
      const out = await runSync(p.id)
      // "nothing configured" is the normal state for a property with no OTAs.
      if (out.error && out.status === 400) continue
      summary.push({
        property: p.name,
        synced: out.results.length,
        errors: out.results.flatMap(r => r.errors.map(e => `${r.source}${r.room ? `/${r.room}` : ''}: ${e}`)),
      })
    } catch (e) {
      summary.push({ property: p.name, synced: 0, errors: [e instanceof Error ? e.message : String(e)] })
    }
  }

  return NextResponse.json({ ok: true, ran_at: new Date().toISOString(), properties: summary })
}
