// app/clean/layout.tsx — the housekeeping sheets open as an app, like /admin.
// See app/admin/layout.tsx for why the manifest is set here and not in the
// root layout.
import type { Metadata } from 'next'
import { BRAND_NAME } from '@/lib/brand'

export const metadata: Metadata = {
  manifest: '/staff.webmanifest',
  appleWebApp: { title: `${BRAND_NAME}`, capable: true },
}

export default function CleanLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
