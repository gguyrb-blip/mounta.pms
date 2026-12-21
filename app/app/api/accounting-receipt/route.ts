// GET /api/accounting-receipt?path=<storage path>&sig=<hmac>[&inline=1]
// Stable, shareable link to an expense bill for the accounting Google Sheet.
// Verifies the per-path HMAC (see lib/receipt-link). Public (outside /api/admin)
// so the accountant can open it; the signature authorises that one path only.
//   default      → 302-redirects to a fresh short-lived signed storage URL
//                  (link never expires, file access stays time-limited).
//   &inline=1    → streams the file bytes directly with its content-type, so
//                  Google Sheets =IMAGE("…") can render the bill as a thumbnail.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { verifyReceiptSig } from '@/lib/receipt-link'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CT_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
  webp: 'image/webp', heic: 'image/heic', pdf: 'application/pdf',
}

export async function GET(req: NextRequest) {
  const path = req.nextUrl.searchParams.get('path') || ''
  const sig = req.nextUrl.searchParams.get('sig') || ''
  const inline = req.nextUrl.searchParams.get('inline') === '1'
  if (!path || !verifyReceiptSig(path, sig)) {
    return NextResponse.json({ error: 'invalid or expired link' }, { status: 403 })
  }

  const supabase = await createClient()

  // Inline: stream the bytes so =IMAGE() (Google fetches the URL server-side) works.
  if (inline) {
    const { data, error } = await supabase.storage.from('receipts').download(path)
    if (error || !data) return NextResponse.json({ error: 'bill not found' }, { status: 404 })
    const buf = Buffer.from(await data.arrayBuffer())
    const ext = (path.split('.').pop() || '').toLowerCase()
    const contentType = data.type || CT_BY_EXT[ext] || 'application/octet-stream'
    return new NextResponse(buf, {
      headers: { 'Content-Type': contentType, 'Cache-Control': 'public, max-age=3600' },
    })
  }

  // Default: redirect to a fresh signed URL (efficient for click-to-open).
  const { data, error } = await supabase.storage.from('receipts').createSignedUrl(path, 3600)
  if (error || !data?.signedUrl) {
    return NextResponse.json({ error: 'bill not found' }, { status: 404 })
  }
  return NextResponse.redirect(data.signedUrl)
}
