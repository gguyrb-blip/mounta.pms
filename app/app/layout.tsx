import type { Metadata, Viewport } from 'next'
import './globals.css'
import { TRANSLATE_GUARD } from '@/lib/translate-guard'
import { SwNav } from '@/components/sw-nav'
import { BRAND_NAME, PRODUCT_NAME } from '@/lib/brand'

/**
 * The title and description every page inherits.
 *
 * These used to read "SANN · Hostel Kiosk" and "Self check-in kiosk for SANN
 * Thungsao Hostel". The kiosk is one of a dozen surfaces now, and naming one
 * property meant a Hat Yai guest's check-in page announced the other hostel.
 * Sixty of the sixty-three pages inherit whatever is set here, so it has to be
 * true of all of them.
 *
 * `template` lets any page that can export metadata set just its own name;
 * `default` covers the rest. Admin pages are client components and cannot
 * export metadata at all, so the admin shell sets `document.title` itself —
 * see app/admin/layout.tsx.
 *
 * `robots: index false` is the right default here because there is no page in
 * this app that belongs in a search result: a staff login, a guest's stay pass
 * and a check-in form are all things you reach from a link you were given.
 * /privacy opts back in.
 */
const BASE_METADATA: Metadata = {
  title: {
    template: `%s · ${BRAND_NAME}`,
    default: 'Mounta PMS',
  },
  description: `ระบบจัดการที่พัก ${BRAND_NAME} · ${PRODUCT_NAME} PMS`,
  robots: { index: false, follow: false },
  // The label under the home-screen icon on iOS; otherwise it is the page
  // title, cut to "เข้าพัก · SANN Th…".
  appleWebApp: { title: `${BRAND_NAME}` },
  // Without this a link pasted into LINE or WhatsApp renders as a bare card.
  openGraph: {
    siteName: `${BRAND_NAME}`,
    title: 'Mounta PMS',
    description: `ระบบจัดการที่พัก ${BRAND_NAME} · ${PRODUCT_NAME} PMS`,
    images: ['/images/logo.png'],
    type: 'website',
  },
}

/**
 * Which manifest, and so how the home-screen icon opens.
 *
 * Guests get public/manifest.webmanifest: no `display`, so the shortcut opens
 * a normal browser tab — payment redirects and LINE links need one, and
 * without a `start_url` it reopens the page it was added from, so a stay pass
 * stays a stay pass.
 *
 * Staff pages get public/staff.webmanifest, which is the same plus `display:
 * standalone` — set by app/admin/layout.tsx and app/clean/layout.tsx, which
 * override this. That is what makes the icon open as an app, and on iPhone it
 * is the condition for notifications at all: iOS only allows Web Push to a
 * home-screen web app.
 */
export const metadata: Metadata = {
  ...BASE_METADATA,
  manifest: '/manifest.webmanifest',
  appleWebApp: { title: `${BRAND_NAME}`, capable: false },
}

/** Next 15 moved themeColor out of `metadata`; set there it is dropped. */
export const viewport: Viewport = {
  themeColor: '#1774ED',
}

// NOT force-dynamic. This line used to read `export const dynamic =
// 'force-dynamic'`, and the root layout also read a request header for the
// manifest. Either one alone made EVERY page render on the server for every
// request — the guest pages, all the admin screens on every click between
// them, and the 404 a bot gets — which is what spent most of the Vercel Hobby
// plan's 4 hours of CPU a month. Almost all of those pages are client
// components that fetch their own data from /api; their HTML is the same for
// everyone and can be built once and served from the CDN.
//
// A page that does read cookies or the database while rendering is still
// rendered per request: Next sees cookies() and makes it dynamic by itself,
// and the two that need saying (app/u/[token], app/project) say
// force-dynamic. API routes are unaffected — a route handler is never cached
// unless it opts in.

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Thai is the primary language of this interface — the admin screens, the
  // housekeeping sheets and most guest copy are Thai. Declaring "en" told
  // screen readers to pronounce Thai with an English voice, which produces
  // nothing usable, and stopped browsers offering to translate for the guests
  // who need it. English sections carry their own lang where it matters.
  return (
    <html lang="th">
      <head>
        {/* Before React runs, so a guest who translates the page doesn't
            crash it. See lib/translate-guard.ts. */}
        <script dangerouslySetInnerHTML={{ __html: TRANSLATE_GUARD }} />
      </head>
      <body>{children}<SwNav /></body>
    </html>
  )
}
