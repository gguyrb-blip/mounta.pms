// lib/project-expenses/script — talk to the "SANN Bill Proxy" Apps Script
// (docs/project-bill-proxy.gs). Server-only.
//
// That script runs as the Google account that owns the sheet and the bot's
// Drive, which is why both reading bills and writing rows go through it: the
// app has no Google credentials of its own, and should not need any.

// Trimmed: a value pasted into Vercel with a trailing newline or space is the
// commonest way for this to fail, and it fails looking like a network error.
export const scriptUrl = () => (process.env.PROJECT_BILL_URL ?? '').trim().replace(/^["']|["']$/g, '')
export const scriptToken = () => (process.env.PROJECT_BILL_TOKEN ?? '').trim().replace(/^["']|["']$/g, '').replace(/^PROJECT_BILL_TOKEN\s*=\s*/, '')
export const scriptEnabled = () => !!(scriptUrl() && scriptToken())

export type ScriptReply = { ok?: boolean; error?: string; conflict?: boolean } & Record<string, unknown>

/** POST to the script. Never throws: a failure comes back as { ok:false, error }. */
export async function callScript(body: Record<string, unknown>, timeoutMs = 50_000): Promise<ScriptReply & { status: number }> {
  const url = scriptUrl()
  if (!scriptEnabled()) return { ok: false, status: 503, error: 'ยังไม่ได้ตั้ง PROJECT_BILL_URL / PROJECT_BILL_TOKEN' }
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url))
    return { ok: false, status: 502, error: 'PROJECT_BILL_URL ต้องเป็นลิงก์ Web app ที่ลงท้ายด้วย /exec' }
  let res: Response
  try {
    // Apps Script answers a POST with a redirect to the result; fetch follows it.
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      // The token rides in the body, never in a URL that could end up in a log.
      body: JSON.stringify({ ...body, token: scriptToken() }),
      redirect: 'follow',
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (e) {
    return { ok: false, status: 504, error: (e as Error).name === 'TimeoutError' ? 'สคริปต์ตอบช้าเกินไป ลองใหม่อีกครั้ง' : `ติดต่อสคริปต์ไม่ได้ (${(e as Error).message.slice(0, 120)})` }
  }
  const text = await res.text()
  try {
    const j = JSON.parse(text) as ScriptReply
    if (j.error === 'unauthorized') return { ok: false, status: 502, error: 'PROJECT_BILL_TOKEN ไม่ตรงกับสคริปต์' }
    return { ...j, status: j.ok ? 200 : 422 }
  } catch {
    const title = text.match(/<title>([^<]*)/i)?.[1]?.trim()
    return { ok: false, status: 502, error: `สคริปต์ตอบกลับเป็นหน้าเว็บ (HTTP ${res.status}${title ? ` · ${title}` : ''}) — ตรวจการ Deploy` }
  }
}
