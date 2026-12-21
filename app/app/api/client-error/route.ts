// Where a crash in a guest's browser goes to be seen.
//
// global-error.tsx is the screen a guest gets when a render throws, and until
// now that was the end of it: the error happened on their phone, the page said
// sorry, and nothing anywhere recorded what it was. Guests were hitting it
// often enough to ask about, and the honest answer was that we could not look.
//
// Three places, each answering a different question:
//
//   the server log  · what exactly broke, with the stack. Always written.
//   client_errors   · how OFTEN, which is the question that started this —
//                     "ก่อนหน้านี้ไม่ค่อยเจอ error เลย" could be neither
//                     confirmed nor denied, because nothing counted. The
//                     admin bell reads this table.
//   nothing by email. The bell is where staff look, and being told the same
//                     thing twice is how people learn to ignore one of them.
//
// This endpoint CANNOT require a session — it is reached by somebody whose page
// just died — so everything is truncated and capped before it is written, and
// the table it writes to has RLS on with no policy, reachable only through the
// service role this route holds. See migration 079.
//
// Everything here is best-effort and silent. A failure to report an error must
// never become a second error on a screen that is already apologising.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'

/** Refuse anything larger before parsing it. A stack is a few KB at most. */
const MAX_BODY = 16_000
const cut = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

/**
 * A stay-pass token in a URL is the pass: anyone holding it can read that
 * guest's codes. It must not travel into a log line or an email, so the path is
 * rebuilt from its shape rather than trusted. A booking ref may stay — it is
 * what staff would search for anyway, and it opens nothing on its own.
 */
function safePath(raw: string): string {
  let path = cut(raw, 500)
  try {
    const u = new URL(path, 'https://app.sannstay.com')
    const ref = u.searchParams.get('ref')
    path = u.pathname + (ref ? `?ref=${cut(ref, 24)}` : '')
  } catch { /* not a URL — fall through and scrub what we have */ }
  return path
    .replace(/\/(stay\/pass|checkin-form|pass)\/[^/?#]+/g, '/$1/[token]')
    .replace(/(token=)[^&]+/gi, '$1[redacted]')
}

/**
 * One row per distinct problem per two minutes.
 *
 * React re-renders a failed tree once, so a single crash arrives twice within
 * milliseconds; a guest tapping "Try again" adds more. None of that is new
 * information, and all of it would inflate the count the bell exists to show.
 *
 * In memory, so it is per server instance and resets on a cold start — the weak
 * part, and the reason the log line is written unconditionally. It flattens a
 * burst, not a slow drip.
 */
const lastSaved = new Map<string, number>()
const DEDUPE_MS = 2 * 60_000

function shouldSave(signature: string): boolean {
  const now = Date.now()
  for (const [k, t] of lastSaved) if (now - t > DEDUPE_MS) lastSaved.delete(k)
  if (lastSaved.size > 200) return false           // something is very wrong; stop writing
  const seen = lastSaved.get(signature)
  if (seen && now - seen < DEDUPE_MS) return false
  lastSaved.set(signature, now)
  return true
}

export async function POST(req: NextRequest) {
  try {
    const raw = await req.text()
    if (raw.length > MAX_BODY) return NextResponse.json({ ok: true })

    const body = JSON.parse(raw) as Record<string, unknown>
    const report = {
      ref: cut(body.ref, 16),
      digest: cut(body.digest, 64) || null,
      message: cut(body.message, 400) || '(no message)',
      stack: cut(body.stack, 1500) || null,
      path: safePath(cut(body.url, 500)),
      ua: cut(body.ua, 300),
      // The page reloaded itself through a stale chunk and the guest never read
      // the apology. Still counted — it is the same fault — but the bell has to
      // be able to tell the two apart, or a deploy artefact reads as a crisis.
      recovered: body.recovered === true,
      at: new Date().toISOString(),
    }

    // Always, and first: a log line survives whatever the database does.
    console.error('[client-error]', JSON.stringify(report))

    // Grouped on page + message, never the ref — the ref is unique per
    // occurrence and would defeat the grouping it is meant to collapse into.
    const signature = `${report.path}::${report.message}`
    if (shouldSave(signature)) {
      const supabase = await createClient()
      const { error } = await supabase.from('client_errors').insert({
        ref: report.ref,
        signature,
        message: report.message,
        path: report.path,
        digest: report.digest,
        stack: report.stack,
        user_agent: report.ua,
        auto_recovered: report.recovered,
      })
      // The table arrives with 079 and its auto_recovered column with 080, so
      // name neither: whichever is missing, the answer is the same and the
      // message should still be true after the next one. The log line above is
      // already written, so this is a missing count, not a missing report.
      if (error) console.error('[client-error] not saved — is the newest migration run?', error.message)
    }
  } catch {
    // A malformed report is still a report we cannot act on; swallowing it
    // keeps the error page from showing a second failure.
  }
  // Always 200: the browser is not waiting on this and must not retry.
  return NextResponse.json({ ok: true })
}
