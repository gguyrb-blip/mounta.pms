import Link from 'next/link'
import { BRAND_NAME, HOTEL_WA_LINK, PRODUCT_NAME } from '@/lib/brand'

/**
 * What the bare domain shows.
 *
 * This used to be `redirect('/admin')`, which the middleware then bounced to
 * `/login`. So anyone who typed the domain — including a guest who had been
 * handed it instead of their stay-pass link — met a staff password form with
 * no explanation and no way onward. The file's own comment had said to replace
 * this with a chooser "when Thungsao opens"; Thungsao opened in July 2026.
 *
 * Two doors, because there are exactly two kinds of person who arrive here.
 */
export const metadata = { title: { absolute: 'Mounta PMS' } }

const CARD: React.CSSProperties = {
  display: 'block', textDecoration: 'none', color: 'inherit',
  background: 'var(--mt-card)', border: '1px solid var(--mt-line)',
  borderRadius: 'var(--r-md)', padding: '20px 22px',
}

export default function Root() {
  return (
    <main style={{
      minHeight: '100dvh', display: 'grid', placeItems: 'center',
      padding: '40px 20px', background: 'var(--mt-bg)', color: 'var(--mt-ink)',
      fontFamily: 'var(--ff-sans)',
    }}>
      <div style={{ width: '100%', maxWidth: 440 }}>
        <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 38, color: 'var(--mt-terracotta)', lineHeight: 1 }}>{BRAND_NAME}</div>
        <p style={{ fontSize: 'var(--fs-body)', color: 'var(--mt-muted)', margin: '10px 0 26px', lineHeight: 1.6 }}>
          ระบบจัดการที่พัก {BRAND_NAME}
          <span lang="en" style={{ display: 'block' }}>Stay management by {PRODUCT_NAME}</span>
        </p>

        <div style={{ display: 'grid', gap: 12 }}>
          <Link href="/checkin" style={{ ...CARD, borderColor: 'var(--mt-terracotta)' }}>
            <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 600 }}>ฉันเป็นผู้เข้าพัก</div>
            <div style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', marginTop: 3, lineHeight: 1.55 }}>
              เช็คอินออนไลน์ · ดูบัตรเข้าพัก รหัสประตู และ Wi-Fi
              <span lang="en" style={{ display: 'block' }}>Check in, or open your stay pass</span>
            </div>
          </Link>

          <Link href="/login" style={CARD}>
            <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 600 }}>ฉันเป็นทีมงาน</div>
            <div style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', marginTop: 3, lineHeight: 1.55 }}>
              เข้าสู่ระบบจัดการ
              <span lang="en" style={{ display: 'block' }}>Staff sign-in</span>
            </div>
          </Link>
        </div>

        <p style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 24, lineHeight: 1.7 }}>
          ต้องการความช่วยเหลือ · <a href={HOTEL_WA_LINK || undefined} style={{ color: 'var(--mt-terracotta)' }}>ทักเราทาง WhatsApp</a>
          {' · '}
          <a href="/privacy" style={{ color: 'var(--mt-terracotta)' }}>ความเป็นส่วนตัว</a>
        </p>
      </div>
    </main>
  )
}
