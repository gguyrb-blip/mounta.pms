// middleware.ts — decide which routes need a staff session.
//
// Edge-runtime safe: does a lightweight cookie-existence check instead of
// calling supabase.auth.getUser() (which can fail on Vercel Edge).
// The route handlers / pages re-verify the session via getCurrentStaff().
//
// WHY /kiosk AND /staff ARE IN HERE
//
// They used to be public, because a kiosk stands in a lobby and a lobby is
// public. But the thing standing in the lobby was never finished: the walk-in
// flow still carried a "Simulate payment (demo)" button and a drawn-on QR
// code, and POSTed to /api/walkin, which asked for no credentials and wrote a
// real booking marked `payment_status: 'paid'`. Anyone on the internet could
// open that page and book a bed for nothing.
//
// A staff session is the right gate for now because the kiosk is a device the
// hotel owns and signs in once. If it ever needs to serve guests who are not
// signed in, that wants a device token issued per kiosk — not an open door.
import { NextRequest, NextResponse } from 'next/server'

// Supabase SSR stores the session under a cookie like
//   sb-<project-ref>-auth-token
// We just check for ANY such cookie to decide whether to let the request through.
function hasSupabaseAuthCookie(req: NextRequest): boolean {
  const all = req.cookies.getAll()
  return all.some(c => /^sb-.*-auth-token/.test(c.name) && c.value && c.value !== 'null')
}

/** Routes that answer with JSON, so a refusal is 401 and not a redirect into
 *  a login page the caller cannot render. */
const isApi = (pathname: string) =>
  pathname.startsWith('/api/admin') || pathname === '/api/walkin'

/** Everything that requires a signed-in staff member. */
const isProtected = (pathname: string) =>
  pathname.startsWith('/admin') ||
  pathname.startsWith('/kiosk') ||
  pathname.startsWith('/staff') ||
  // Pre-company expense dashboard: same staff login as /admin, its own link.
  pathname.startsWith('/project') ||
  isApi(pathname)

// There used to be an x-sann-area header set here for /admin and /clean, so the
// root layout could pick the staff manifest. Reading it made every page in the
// app render per request; the manifest is now set by app/admin/layout.tsx and
// app/clean/layout.tsx, and /clean (public, PIN not login) left the matcher.

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl

  // Public paths — let through immediately
  if (!isProtected(pathname)) return NextResponse.next()

  // Cookie check (cheap, Edge-safe)
  if (hasSupabaseAuthCookie(req)) {
    return NextResponse.next()
  }

  // No auth cookie → block
  if (isApi(pathname)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const url = req.nextUrl.clone()
  url.pathname = '/login'
  url.searchParams.set('next', pathname)
  return NextResponse.redirect(url)
}

export const config = {
  matcher: ['/admin/:path*', '/project/:path*', '/api/admin/:path*', '/kiosk/:path*', '/staff/:path*', '/api/walkin'],
}
