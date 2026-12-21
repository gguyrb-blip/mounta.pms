import type { Metadata } from 'next'
import { BRAND_NAME } from '@/lib/brand'

// The pass serves both properties, so it cannot inherit /stay's title.
//
// /stay is the Thungsao self check-in and says so, but a Hat Yai guest opening
// their pass was getting "เข้าพัก · SANN Thungsao Hostel" in the tab and in
// every chat app's link preview — the wrong building named on the one page
// that tells them how to get into the right one. Neither property is named
// here rather than reading the booking for a tab title.
//
// Its own manifest, too: "Add to Home Screen" from here makes an icon that
// opens this guest's pass full screen, which on an iPhone is the only way the
// pass can receive the desk's chat replies as notifications.
// Built on first visit and then cached per token, instead of rendered for every
// request (see app/layout.tsx). The page fetches the pass from /api; the only
// thing in this HTML that depends on the token is the manifest link set in
// generateMetadata below, which is the same every time for that token.
export function generateStaticParams() {
  return []
}

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params
  return {
    ...BASE,
    manifest: `/api/stay/manifest?token=${encodeURIComponent(token)}`,
    appleWebApp: { capable: true, title: `${BRAND_NAME}`, statusBarStyle: 'default' },
  }
}

const BASE: Metadata = {
  title: { absolute: `บัตรเข้าพัก · ${BRAND_NAME}` },
  description: `ข้อมูลการเข้าพักของท่านที่ ${BRAND_NAME}`,
  robots: { index: false, follow: false },
  openGraph: {
    title: `บัตรเข้าพัก · ${BRAND_NAME}`,
    description: `ข้อมูลการเข้าพักของท่านที่ ${BRAND_NAME}`,
    images: ['/images/logo.png'],
    type: 'website',
  },
}

export default function StayPassLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
