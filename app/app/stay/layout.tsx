import type { Metadata } from 'next'
import { GuestFont } from '@/components/guest-font'
import { BRAND_NAME } from '@/lib/brand'

export const metadata: Metadata = {
  title: { absolute: `เข้าพัก · ${BRAND_NAME}` },
  description: `เช็คอินด้วยตัวเอง หรือจองห้องเลย (Walk-in) ที่ ${BRAND_NAME}`,
  robots: { index: false, follow: false },
}

// Shell: phone-width column centered on bigger screens (matches the 390px
// design artboards); the page inside provides its own top bar + sticky CTA.
// `guest-font` sets the Thai in LINE Seed Sans TH here and on the Stay Pass
// under it (app/globals.css).
export default function StayLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="guest-font" style={{ minHeight: '100dvh', background: '#F0EEE9', display: 'flex', justifyContent: 'center' }}>
      <div style={{
        width: '100%', maxWidth: 430, minHeight: '100dvh', background: 'var(--mt-bg)',
        color: 'var(--mt-ink)', fontFamily: 'var(--ff-sans)',
        display: 'flex', flexDirection: 'column', position: 'relative',
        boxShadow: '0 0 40px rgba(13,41,74,.08)',
      }}>
        {/* Also puts the face on <body>, for the popups that render there. */}
        <GuestFont>{children}</GuestFont>
      </div>
    </div>
  )
}
