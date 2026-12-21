import Link from 'next/link'
import { BRAND_NAME, HOTEL_PHONE, HOTEL_WA_LINK } from '@/lib/brand'

/**
 * Shown for any URL that does not exist.
 *
 * There was no such file, so this was Next.js's own black-on-white
 * "404 | This page could not be found." — no brand, no Thai, and not a single
 * link out. The person most likely to see it is a guest standing at a door
 * whose stay-pass link has a character missing, which is the worst possible
 * moment to be handed a dead end.
 */
export const metadata = { title: 'ไม่พบหน้านี้' }

const WA = HOTEL_WA_LINK || undefined

export default function NotFound() {
  return (
    <main style={{
      minHeight: '100dvh', display: 'grid', placeItems: 'center',
      padding: '32px 20px', background: 'var(--mt-bg)', color: 'var(--mt-ink)',
      fontFamily: 'var(--ff-sans)',
    }}>
      <div style={{ textAlign: 'center', maxWidth: 420 }}>
        <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display)', color: 'var(--mt-terracotta)', lineHeight: 1 }}>{BRAND_NAME}</div>

        <h1 style={{ fontSize: 'var(--fs-title)', fontWeight: 600, margin: '22px 0 0' }}>ไม่พบหน้านี้</h1>
        <p style={{ fontSize: 'var(--fs-body)', color: 'var(--mt-muted)', margin: '8px 0 0', lineHeight: 1.65 }}>
          ลิงก์อาจหมดอายุ หรือพิมพ์มาไม่ครบ<br />
          ถ้าท่านกำลังหาบัตรเข้าพัก กรุณาเปิดจากลิงก์ในอีเมลยืนยันการจองอีกครั้ง
        </p>

        <p lang="en" style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', margin: '14px 0 0', lineHeight: 1.6 }}>
          We couldn&rsquo;t find that page. The link may have expired or been copied incompletely —
          open your stay pass from the confirmation email again.
        </p>

        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 26 }}>
          <a href={WA} className="mt-btn primary" style={{ textDecoration: 'none' }}>
            ทักแผนกต้อนรับ · Message us
          </a>
          <Link href="/" className="mt-btn secondary" style={{ textDecoration: 'none' }}>
            กลับหน้าแรก · Home
          </Link>
        </div>

        <p style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 20 }}>
          {HOTEL_PHONE && <>หรือโทร <a href={`tel:${HOTEL_PHONE.replace(/\s/g, '')}`} style={{ color: 'var(--mt-terracotta)' }}>{HOTEL_PHONE}</a></>}
        </p>
      </div>
    </main>
  )
}
