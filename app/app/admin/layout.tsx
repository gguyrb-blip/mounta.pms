// app/admin/layout.tsx — the staff manifest, around the admin shell.
//
// A server file only so that it can export metadata: the shell itself
// (admin-shell.tsx) is a client component, and a client component cannot.
//
// The staff manifest (public/staff.webmanifest: `display: standalone`) is what
// makes the home-screen icon open as an app, and on iPhone that is the
// condition for Web Push at all. It used to be picked in the ROOT layout by
// reading a header the middleware set — and reading a header there made every
// page of the app render on the server for every request, guest pages and
// 404s included. Set per section instead, the root can be static.
import type { Metadata } from 'next'
import AdminShell from './admin-shell'
import { BRAND_NAME } from '@/lib/brand'

export const metadata: Metadata = {
  manifest: '/staff.webmanifest',
  appleWebApp: { title: `${BRAND_NAME}`, capable: true },
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminShell>{children}</AdminShell>
}
