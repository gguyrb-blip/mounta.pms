// Canonical public URL of this admin app — where guest-facing links (the check-in
// form) live. Defaults to the production domain so generated links never expose the
// *.vercel.app preview host, regardless of which URL staff opened the admin from.
// Override with NEXT_PUBLIC_APP_URL if the domain ever changes.
export const APP_URL =
  (process.env.NEXT_PUBLIC_APP_URL || 'https://app.sannstay.com').replace(/\/+$/, '')
