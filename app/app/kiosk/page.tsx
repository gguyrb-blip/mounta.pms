'use client'
import React, { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Image from 'next/image'
import KioskFrame from '@/components/kiosk/frame'
import KioskTopBar from '@/components/kiosk/top-bar'
import KioskFooter from '@/components/kiosk/footer'
import { QRIcon, WalkIcon, WifiIcon } from '@/components/kiosk/icons'
import { useCheckIn } from '@/lib/checkin-context'
import { useWalkIn } from '@/lib/walkin-context'
import { BRAND_NAME, HOTEL_PHONE } from '@/lib/brand'

function ActionTile({ icon: Icon, title, sub, primary, onClick }: {
  icon: React.ComponentType<{ size?: number; color?: string }>
  title: string; sub: string; primary?: boolean; onClick: () => void
}) {
  return (
    <button onClick={onClick} style={{
      background: primary ? 'var(--mt-terracotta)' : 'var(--mt-card)',
      color: primary ? '#fff' : 'var(--mt-ink)',
      border: '1px solid ' + (primary ? 'transparent' : 'var(--mt-line)'),
      borderRadius: 'var(--r-lg)', padding: '22px 22px', minHeight: 120,
      display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 14,
      boxShadow: primary ? '0 10px 30px -10px rgba(23,116,237,.5)' : 'var(--shadow-sm)',
      cursor: 'pointer', textAlign: 'left', width: '100%',
      transition: 'transform .1s ease',
    }}
      onMouseDown={e => (e.currentTarget.style.transform = 'scale(.98)')}
      onMouseUp={e => (e.currentTarget.style.transform = 'scale(1)')}
    >
      <div style={{
        width: 44, height: 44, borderRadius: 12,
        background: primary ? 'rgba(255,255,255,.18)' : 'var(--mt-bg-2)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <Icon size={22} color={primary ? '#fff' : 'var(--mt-ink)'} />
      </div>
      <div>
        <div style={{ fontSize: 'var(--fs-title)', fontWeight: 500, marginBottom: 4 }}>{title}</div>
        <div style={{ fontSize: 'var(--fs-small)', opacity: primary ? .85 : .65, color: primary ? '#fff' : 'var(--mt-muted)' }}>{sub}</div>
      </div>
    </button>
  )
}

export default function WelcomePage() {
  const router = useRouter()
  const { dispatch: ciDispatch } = useCheckIn()
  const { dispatch: wiDispatch } = useWalkIn()
  const [lang, setLang] = useState<'EN' | 'TH'>('EN')
  const [hostelActive, setHostelActive] = useState<boolean | null>(null)

  useEffect(() => {
    fetch('/api/admin/properties')
      .then(r => r.json())
      .then(({ properties }) => {
        const hostel = (properties ?? []).find((p: { property_type: string }) => p.property_type === 'hostel')
        setHostelActive(!!hostel)
      })
      .catch(() => setHostelActive(true))
  }, [])

  function startCheckIn() {
    ciDispatch({ type: 'RESET' })
    router.push('/kiosk/checkin/identify')
  }
  function startWalkIn() {
    wiDispatch({ type: 'RESET' })
    router.push('/kiosk/walkin/stay')
  }

  // Coming soon overlay if no active hostel property
  if (hostelActive === false) {
    return (
      <KioskFrame>
        <div className="mt-welcome-bg" style={{ position: 'absolute', inset: 0 }} />
        <KioskTopBar lang={lang} onLangChange={setLang} />
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 80 }}>
          <div style={{ textAlign: 'center', maxWidth: 600 }}>
            <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', letterSpacing: '.16em', textTransform: 'uppercase', marginBottom: 16 }}>
              ◐ {BRAND_NAME}
            </div>
            <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 64, lineHeight: 1.05, marginBottom: 24 }}>
              Opening <em>soon</em>.
            </div>
            <div style={{ fontSize: 'var(--fs-body)', color: 'var(--mt-muted)', lineHeight: 1.6, marginBottom: 32 }}>
              The kiosk will go live once a hostel property is switched on in Settings.
            </div>
            <a href="/admin" style={{
              display: 'inline-flex', alignItems: 'center', gap: 10,
              padding: '14px 28px', borderRadius: 12,
              background: 'var(--mt-terracotta)', color: '#fff',
              fontSize: 'var(--fs-body)', fontWeight: 500, textDecoration: 'none',
              boxShadow: '0 10px 30px -10px rgba(23,116,237,.5)',
            }}>
              Go to Admin dashboard →
            </a>
          </div>
        </div>
      </KioskFrame>
    )
  }

  return (
    <KioskFrame>
      <div className="mt-welcome-bg" style={{ position: 'absolute', inset: 0 }} />
      <KioskTopBar lang={lang} onLangChange={setLang} />

      {/* Hero image — right strip */}
      <div style={{
        position: 'absolute', top: 80, right: 32, bottom: 96, width: 520,
        borderRadius: 'var(--r-2xl)', overflow: 'hidden', boxShadow: 'var(--shadow-lg)',
      }}>
        <Image src="/assets/hero-bedroom.png" alt={BRAND_NAME} fill style={{ objectFit: 'cover' }} />
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(6,22,42,0) 50%, rgba(6,22,42,.45) 100%)', pointerEvents: 'none' }} />
        <div style={{ position: 'absolute', left: 20, bottom: 18, color: '#F1F5FA' }}>
          <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', letterSpacing: '.18em', opacity: .7, marginBottom: 4 }}>{BRAND_NAME.toUpperCase()}</div>
          <div style={{ fontFamily: 'var(--ff-serif)', fontStyle: 'italic', fontSize: 'var(--fs-title)', lineHeight: 1.1 }}>Soft afternoons, quiet floors.</div>
        </div>
      </div>

      {/* Left content */}
      <div style={{ position: 'absolute', top: 120, left: 64, width: 580, display: 'flex', flexDirection: 'column', gap: 36 }}>
        <div>
          <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', letterSpacing: '.16em', textTransform: 'uppercase', marginBottom: 18, display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ display: 'inline-block', width: 24, height: 1, background: 'var(--mt-muted)', verticalAlign: 'middle' }} />
            Sawadee · Welcome
          </div>
          <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 68, lineHeight: 1.05, color: 'var(--mt-ink)', fontWeight: 400 }}>
            Welcome to <em>Sann</em>,<br />
            where every stay<br />feels like home.
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginTop: 8 }}>
          <ActionTile icon={QRIcon} title="Check in" sub="Booking number or phone" primary onClick={startCheckIn} />
          <ActionTile icon={WalkIcon} title="Walk-in booking" sub="No reservation? Start here" onClick={startWalkIn} />
        </div>
        {/* "Extend stay" and "Need help?" used to sit here with
            `onClick={() => {}}`. Neither was ever wired to anything, and a
            tile that answers a press with nothing is worse than no tile.
            Bring them back when they lead somewhere. */}
        <div style={{ fontSize: 'var(--fs-body)', color: 'var(--mt-muted)', maxWidth: 480 }}>
          To extend a stay or ask for anything else, speak to the front desk — the number is at
          the bottom of this screen.
        </div>
      </div>

      <KioskFooter
        left={
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="mt-chip"><WifiIcon size={13} color="var(--mt-muted)" />mt_guest</span>
            {HOTEL_PHONE && <span className="mt-chip">Front desk · 24/7 · {HOTEL_PHONE}</span>}
          </div>
        }
      />
    </KioskFrame>
  )
}
