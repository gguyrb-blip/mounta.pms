// Built on first visit and then served from the cache, one copy per URL,
// instead of rendered on the server for every request (see app/layout.tsx).
//
// The page under this layout is a client component that reads its id from the
// URL and fetches everything from /api, so its HTML is the same for every id —
// nothing in the cached copy belongs to one booking or one guest. An empty
// list here means "none at build time, each one when first asked for".
export function generateStaticParams() {
  return []
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
