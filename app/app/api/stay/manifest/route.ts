// GET /api/stay/manifest?token=… — the web-app manifest for one guest's pass.
//
// "Add to Home Screen" on the pass should give the guest an icon that opens
// THEIR pass, full screen — and on an iPhone, full screen (standalone) is the
// only way a web page may receive notifications at all. The site-wide guest
// manifest has no start_url and opens in the browser, so the pass links this
// one instead (app/stay/pass/[token]/layout.tsx).
//
// No database read: the token is only echoed back into the start URL, and the
// pass itself checks it on open.
import { NextRequest, NextResponse } from 'next/server'
import { BRAND_NAME } from '@/lib/brand'

export const runtime = 'nodejs'

export function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') ?? ''
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(token)) return NextResponse.json({ error: 'bad token' }, { status: 400 })
  const manifest = {
    name: `${BRAND_NAME} · Stay pass`,
    short_name: `${BRAND_NAME}`,
    id: `/stay/pass/${token}`,
    start_url: `/stay/pass/${token}?app=1`,
    scope: `/stay/pass/${token}`,
    display: 'standalone',
    theme_color: '#B23D1D',
    background_color: '#F6F1EA',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
  return new NextResponse(JSON.stringify(manifest), {
    headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=86400' },
  })
}
