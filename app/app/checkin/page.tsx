'use client'
// /checkin — the one link staff can give out, for both properties.
//
// Booking.com removes any URL from a guest message unless it is on the
// property's approved-links list, and that list holds fixed URLs. The
// per-booking link (/checkin-form/<token>) is a different URL for every
// booking, so it could never be approved and guests simply never received it.
// This page is a fixed URL: approve it once, send it to everyone.
//
// It only finds the booking, and it does that through the lookup that already
// serves sannstay.com/checkin rather than a second one of its own. What
// happens next is the flow that already exists — the Hat Yai check-in form, or
// Thungsao's self check-in — so there is one place where check-in lives.
import React, { useState } from 'react'
import { useRouter } from 'next/navigation'
import { BOOKING_REF_PREFIX, BRAND_NAME, HOTEL_PHONE, HOTEL_WA_LINK } from '@/lib/brand'

type Lang = 'en' | 'th'

const LANG_KEY = 'mt_checkin_lang'

export default function CheckinFinder() {
  const router = useRouter()
  const [lang, setLang] = useState<Lang>('en')
  const [ref, setRef] = useState('')
  const [name, setName] = useState('')
  const [arrival, setArrival] = useState('')
  // Only asked for once the server says this booking already holds its codes.
  const [phone, setPhone] = useState('')
  const [needsPhone, setNeedsPhone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Shares the check-in form's stored choice, so a guest who picked Thai there
  // is not asked again here.
  React.useEffect(() => {
    try {
      const saved = localStorage.getItem(LANG_KEY)
      if (saved === 'th' || saved === 'en') setLang(saved)
    } catch { /* private mode */ }
  }, [])
  const pickLang = (l: Lang) => {
    setLang(l)
    try { localStorage.setItem(LANG_KEY, l) } catch { /* private mode */ }
  }

  const t = (en: string, th: string) => (lang === 'th' ? th : en)

  async function find(e?: React.FormEvent) {
    e?.preventDefault()
    if (!name.trim()) { setError(t('Please enter the name on the booking', 'กรุณากรอกชื่อผู้จอง')); return }
    if (!ref.trim() && !arrival) { setError(t('Enter your booking number, or your arrival date', 'กรุณากรอกหมายเลขการจอง หรือวันเข้าพัก')); return }
    setBusy(true); setError(null)
    try {
      const r = await fetch('/api/public/checkin-lookup', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ref: ref.trim(), name: name.trim(), arrival_date: arrival, phone: phone.trim(), lang,
          // No property picker: the guest knows which house they booked, not
          // which slug we file it under. The lookup works it out.
        }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) {
        if (d.needs_phone) setNeedsPhone(true)
        setError(d.error ?? t('Something went wrong', 'ทำรายการไม่สำเร็จ'))
        return
      }
      // An absolute URL on the app's own origin — router.push wants the path.
      router.push(String(d.url).replace(/^https?:\/\/[^/]+/, ''))
    } catch {
      setError(t('Could not reach the server', 'เชื่อมต่อไม่สำเร็จ'))
    } finally { setBusy(false) }
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--mt-bg)' }}>
      <div style={{ maxWidth: 540, margin: '0 auto', padding: '16px 16px 48px' }}>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <div style={{ display: 'inline-flex', border: '1px solid var(--mt-line)', borderRadius: 999, overflow: 'hidden', background: '#fff' }}>
            {(['en', 'th'] as const).map(l => (
              <button key={l} type="button" onClick={() => pickLang(l)}
                style={{
                  padding: '5px 14px', fontSize: 'var(--fs-caption)', fontWeight: 600, cursor: 'pointer', border: 'none', fontFamily: 'inherit',
                  background: lang === l ? 'var(--mt-terracotta)' : 'transparent',
                  color: lang === l ? '#fff' : 'var(--mt-muted)',
                }}>
                {l === 'en' ? 'EN' : 'ไทย'}
              </button>
            ))}
          </div>
        </div>

        <header style={{ textAlign: 'center', padding: '20px 4px 4px' }}>
          <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-md)', fontStyle: 'italic', color: 'var(--mt-terracotta)' }}>{BRAND_NAME}</div>
          <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-sm)', lineHeight: 1.2, marginTop: 14 }}>
            {t('Find your booking', 'ค้นหาการจองของท่าน')}
          </div>
          <div style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', lineHeight: 1.6, marginTop: 8 }}>
            {t('Enter your booking number — or find it with your name and arrival date.',
               'กรอกหมายเลขการจอง — หรือค้นหาด้วยชื่อและวันที่เข้าพัก')}
          </div>
        </header>

        <form onSubmit={find} style={{ background: '#fff', borderRadius: 16, padding: 18, border: '1px solid var(--mt-line)', marginTop: 18 }}>
          {/* The booking number leads, because most guests have one and it
              finds exactly one stay. The name sits with it rather than under
              the fork below: it is required either way — a reservation number
              alone is a number anyone can count up to — and asking for it once,
              above the choice, is shorter than asking for it in both halves. */}
          <Field label={t('Booking number', 'หมายเลขการจอง')}>
            <input className="form-input" value={ref} onChange={e => setRef(e.target.value)}
              style={{ fontFamily: 'var(--ff-mono)' }} placeholder={`${BOOKING_REF_PREFIX}00123 / 1622929617316379`} />
          </Field>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', lineHeight: 1.55, margin: '-6px 0 14px' }}>
            {t('Our booking number, or the confirmation code from Booking.com / Airbnb.',
               'เลขการจองของเรา หรือรหัสยืนยันจาก Booking.com / Airbnb')}
          </div>

          <Field label={t('Name on the booking *', 'ชื่อผู้จอง *')}>
            <input className="form-input" value={name} onChange={e => setName(e.target.value)} autoComplete="name"
              placeholder={t('First or last name is enough', 'กรอกชื่อหรือนามสกุลก็ได้')} />
          </Field>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '0 0 12px' }}>
            <div style={{ flex: 1, height: 1, background: 'var(--mt-line)' }} />
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', letterSpacing: '.08em', textTransform: 'uppercase' }}>{t('or', 'หรือ')}</div>
            <div style={{ flex: 1, height: 1, background: 'var(--mt-line)' }} />
          </div>

          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', lineHeight: 1.55, marginBottom: 10 }}>
            {t('No booking number? Booked on Trip.com or Agoda? Their number is different from ours — find your stay with the name above and your arrival date.',
               'ไม่มีหมายเลขการจอง หรือจองผ่าน Trip.com / Agoda? เลขของเขาคนละเลขกับของเรา ใช้ชื่อด้านบนคู่กับวันที่เข้าพักได้เลย')}
          </div>

          <Field label={t('Arrival date', 'วันที่เข้าพัก')}>
            <input className="form-input" type="date" value={arrival} onChange={e => setArrival(e.target.value)} />
          </Field>

          {/* Only after the server has said this booking already holds its
              codes. Asking everybody up front would stop the guest who has not
              checked in yet and has no registered ID to quote. */}
          {needsPhone && (
            <div style={{ padding: '12px 13px', background: '#EEF5FF', border: '1px solid #C9DDF5', borderRadius: 10, marginBottom: 14 }}>
              <div style={{ fontSize: 'var(--fs-caption)', lineHeight: 1.55, marginBottom: 10 }}>
                🔒 {t('You have already checked in, so this opens your stay pass with your door code on it. Please confirm the phone number on the booking.',
                      'ท่านเช็คอินเรียบร้อยแล้ว ระบบจะพาไปที่บัตรเข้าพักซึ่งมีรหัสประตูของท่าน กรุณายืนยันเบอร์โทรที่ใช้จอง')}
              </div>
              <Field label={t('Phone number on the booking', 'เบอร์โทรที่ใช้จอง')}>
                <input className="form-input" value={phone} type="tel" inputMode="tel" autoComplete="tel"
                  onChange={e => setPhone(e.target.value)}
                  style={{ fontFamily: 'var(--ff-mono)' }} placeholder="081 234 5678 / +60 12 345 6789" />
              </Field>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', lineHeight: 1.5 }}>
                {t('With or without the country code — either works.', 'ใส่รหัสประเทศหรือไม่ใส่ก็ได้')}
              </div>
            </div>
          )}

          {error && (
            <div style={{ padding: '10px 12px', background: '#FEE2E2', color: '#991B1B', borderRadius: 8, fontSize: 'var(--fs-caption)', lineHeight: 1.55, marginBottom: 14 }}>
              {error}
            </div>
          )}

          <button type="submit" disabled={busy}
            style={{
              width: '100%', padding: '14px 12px', borderRadius: 12, border: 0,
              background: 'var(--mt-terracotta)', color: '#fff', fontSize: 'var(--fs-body)', fontWeight: 600,
              fontFamily: 'inherit', cursor: busy ? 'progress' : 'pointer',
            }}>
            {busy ? t('Searching…', 'กำลังค้นหา…') : t('Continue', 'ดำเนินการต่อ')}
          </button>
        </form>

        <div style={{ textAlign: 'center', marginTop: 20 }}>
          <a href={HOTEL_WA_LINK || undefined} style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-terracotta)', textDecoration: 'none', fontWeight: 600 }}>
            💬 {t('Can’t find it? Message us', 'หาไม่เจอ? ทักหาเราได้เลย')}{HOTEL_PHONE && ` · ${HOTEL_PHONE}`}
          </a>
        </div>
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <label style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.1em', marginBottom: 6, fontFamily: 'var(--ff-mono)' }}>{label}</label>
      {children}
    </div>
  )
}
