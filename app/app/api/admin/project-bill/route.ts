// /api/admin/project-bill — the bill image or PDF behind one row of the
// pre-company register, for the previews on /project.
//
// GET ?id=R111&kind=thumb|full
//
// The bill lives in the LINE bot's Google Drive; the register only knows its
// file name. A small Apps Script running as that Google account
// (docs/project-bill-proxy.gs) finds the file and hands back its bytes. This
// route asks for files by ROW ID only and looks the name up in the register
// itself — so a signed-in user cannot use it to pull any other file out of
// that Drive by guessing a name.
//
// Off until PROJECT_BILL_URL and PROJECT_BILL_TOKEN are set; the page then
// shows the old "เปิดบิล" Drive link instead of previews.
import { NextRequest, NextResponse } from 'next/server'
import sharp from 'sharp'
import { requirePermission } from '@/lib/require-permission'
import { loadRegister } from '@/lib/project-expenses/load'
import type { Expense } from '@/lib/project-expenses/rules'

export const maxDuration = 60

// Trimmed: a value pasted into Vercel with a trailing newline or space is the
// commonest way for this to fail, and it fails looking like a network error.
const billUrl = () => (process.env.PROJECT_BILL_URL ?? '').trim().replace(/^["']|["']$/g, '')
const billToken = () => (process.env.PROJECT_BILL_TOKEN ?? '').trim().replace(/^["']|["']$/g, '').replace(/^PROJECT_BILL_TOKEN\s*=\s*/, '')
const billPreviewEnabled = () => !!(billUrl() && billToken())

// A page of 12 thumbnails is 12 requests; reading the sheet 12 times for it
// would be silly. One copy per warm instance, a minute old at most.
let register: { at: number; rows: Expense[] } | null = null
async function rowsCached(): Promise<Expense[]> {
  if (register && Date.now() - register.at < 60_000) return register.rows
  register = { at: Date.now(), rows: await loadRegister() }
  return register.rows
}

// Bills do not change once uploaded. Keep the last few in memory so flipping
// back and forth in the review screen does not go to Google every time.
const bytes = new Map<string, { mime: string; buf: Buffer; matches: number }>()
const remember = (k: string, v: { mime: string; buf: Buffer; matches: number }) => {
  bytes.set(k, v)
  if (bytes.size > 80) bytes.delete(bytes.keys().next().value!)
}

const fail = (status: number, error: string) => NextResponse.json({ error }, { status })

export async function GET(req: NextRequest) {
  const guard = await requirePermission('accounting'); if (guard) return guard
  if (!billPreviewEnabled()) return fail(503, 'ยังไม่ได้ตั้ง PROJECT_BILL_URL / PROJECT_BILL_TOKEN')

  const id = req.nextUrl.searchParams.get('id') ?? ''
  const kind = req.nextUrl.searchParams.get('kind') === 'full' ? 'full' : 'thumb'
  if (!/^R\d+$/.test(id)) return fail(400, 'ไม่มีเลขรายการ')

  const key = `${id}:${kind}`
  let hit = bytes.get(key)
  if (!hit) {
    let row: Expense | undefined
    try { row = (await rowsCached()).find(r => r.id === id) } catch (e) { return fail(502, (e as Error).message) }
    if (!row) return fail(404, `ไม่พบ ${id} ในชีต`)
    const name = row.sourceFile
    if (!name || /^(Director|For Review|Personal)/.test(name)) return fail(404, 'รายการนี้ไม่มีไฟล์บิล')

    let j: { ok?: boolean; mime?: string; data?: string; matches?: number; error?: string }
    const url = billUrl()
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url))
      return fail(502, 'PROJECT_BILL_URL ต้องเป็นลิงก์ Web app ที่ลงท้ายด้วย /exec (ไม่ใช่ /dev หรือลิงก์หน้าแก้โค้ด)')
    let res: Response
    try {
      // Apps Script answers a POST with a redirect to the result; fetch follows it.
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        // The token rides in the body, never in a URL that could end up in a log.
        body: JSON.stringify({ token: billToken(), name, kind, date: row.uploaded ?? row.date }),
        redirect: 'follow',
        cache: 'no-store',
        // A cold script plus a Drive search can take a while the first time.
        signal: AbortSignal.timeout(50_000),
      })
    } catch (e) {
      return fail(504, (e as Error).name === 'TimeoutError'
        ? 'สคริปต์ดึงบิลตอบช้าเกิน 50 วินาที ลองเปิดใหม่อีกครั้ง'
        : `ติดต่อสคริปต์ดึงบิลไม่ได้ (${(e as Error).message.slice(0, 120)})`)
    }
    const text = await res.text()
    try { j = JSON.parse(text) } catch {
      // Google answers with an HTML page when the deployment is not reachable
      // as "Anyone": a sign-in page, "page not found", or an access request.
      const title = text.match(/<title>([^<]*)/i)?.[1]?.trim()
      return fail(502, `สคริปต์ตอบกลับเป็นหน้าเว็บ ไม่ใช่ข้อมูลบิล (HTTP ${res.status}${title ? ` · ${title}` : ''}) — ตรวจว่า Deploy เป็น Web app, Execute as: Me, Who has access: Anyone และ PROJECT_BILL_URL เป็นลิงก์ /exec ล่าสุด`)
    }
    if (!j.ok || !j.data) return fail(j.error === 'unauthorized' ? 502 : 404, j.error === 'unauthorized' ? 'PROJECT_BILL_TOKEN ไม่ตรงกับสคริปต์' : j.error || 'ไม่พบไฟล์')
    hit = { mime: j.mime || 'application/octet-stream', buf: Buffer.from(j.data, 'base64'), matches: j.matches ?? 1 }
    // Drive often hands back the whole photo for a "thumbnail" — a 1024×1449
    // JPEG to fill a 32 px square, 25 times a page. Shrink it here.
    if (kind === 'thumb' && /^image\/(jpe?g|png|webp|gif)$/i.test(hit.mime)) {
      try {
        const small = await sharp(hit.buf).rotate().resize(160, 160, { fit: 'cover', position: 'top' }).webp({ quality: 70 }).toBuffer()
        hit = { ...hit, mime: 'image/webp', buf: small }
      } catch { /* keep the original; a big thumbnail beats none */ }
    }
    remember(key, hit)
  }

  return new NextResponse(new Uint8Array(hit.buf), {
    headers: {
      'Content-Type': hit.mime,
      // Private: a bill must not sit in a shared cache. A day in the browser is fine.
      'Cache-Control': 'private, max-age=86400',
      'Content-Disposition': `inline; filename="${id}"`,
      'X-Bill-Matches': String(hit.matches),
    },
  })
}
