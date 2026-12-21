// /u/[token] — unsubscribe, in one click, with nothing to fill in.
//
// This is the obligation the rest of the marketing system is built around. A
// promotion nobody asked for has to carry a way out that works on the first
// press: no sign-in, no "manage your preferences" with eleven checkboxes, no
// confirmation step whose only purpose is to lose people on the way.
//
// It acts on GET. That is unusual and deliberate — Gmail's own one-click
// control and the List-Unsubscribe header both fetch the link without a human
// pressing anything, and an unsubscribe that waits for a form submission is an
// unsubscribe those never complete.
//
// The address comes from the token, never from the URL. An opt-out link you
// could assemble from somebody's email address is an opt-out link anybody
// could press on their behalf.
import { createClient } from '@/lib/supabase/server'
import { SITE_HOST, SITE_URL } from '@/lib/brand'

export const dynamic = 'force-dynamic'

export default async function UnsubscribePage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const { token } = await params
  const supabase = await createClient()

  const { data: r } = await supabase.from('email_recipients')
    .select('id, email, campaign_id').eq('token', token).maybeSingle()

  let done = false
  if (r?.email) {
    // Idempotent: pressing it twice, or Gmail fetching it and the person
    // pressing it too, must not read as an error.
    await supabase.from('email_optouts')
      .upsert({ email: String(r.email).toLowerCase(), reason: 'unsubscribed', campaign_id: r.campaign_id },
              { onConflict: 'email' })
    done = true
  }

  return (
    <main style={{
      minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: '#F1F5FA', padding: 24, fontFamily: 'var(--ff-sans)',
    }}>
      <div style={{
        maxWidth: 420, width: '100%', background: '#fff', borderRadius: 20, padding: '34px 28px',
        textAlign: 'center', boxShadow: '0 2px 10px rgba(42,31,24,.07)',
      }}>
        <div style={{
          width: 56, height: 56, borderRadius: 999, margin: '0 auto 18px',
          background: done ? '#5c7a4f' : '#1774ED', color: '#fff',
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 26,
        }}>{done ? '✓' : '!'}</div>

        <h1 style={{ fontSize: 21, margin: '0 0 8px', color: '#0D294A' }}>
          {done ? 'ยกเลิกรับข่าวสารแล้ว' : 'ไม่พบลิงก์นี้'}
        </h1>
        <p style={{ fontSize: 14, lineHeight: 1.7, color: '#5B6B82', margin: 0 }}>
          {done ? (<>
            เราจะไม่ส่งอีเมลโปรโมชั่นถึง <b style={{ color: '#0D294A' }}>{r?.email}</b> อีก
            <span style={{ display: 'block', marginTop: 6 }}>
              You will not receive promotional email from us again.
            </span>
          </>) : (<>
            ลิงก์อาจหมดอายุหรือไม่ถูกต้อง
            <span style={{ display: 'block', marginTop: 6 }}>This link is not valid.</span>
          </>)}
        </p>

        {done && (
          // Said plainly, because somebody who unsubscribes from promotions
          // and then stops receiving their own booking confirmation would be
          // right to be alarmed.
          <p style={{ fontSize: 12.5, lineHeight: 1.65, color: '#8497B0', marginTop: 18 }}>
            อีเมลเกี่ยวกับการจองของท่าน เช่น ยืนยันการจองและรหัสประตู จะยังส่งตามปกติ
            <span style={{ display: 'block' }}>
              Emails about your own bookings — confirmations, door codes — are unaffected.
            </span>
          </p>
        )}

        <a href={SITE_URL} style={{
          display: 'inline-block', marginTop: 22, fontSize: 13, color: '#1774ED', textDecoration: 'none',
        }}>{SITE_HOST}</a>
      </div>
    </main>
  )
}
