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

function ActionTile({ icon: Icon, title, sub, primary, onClick }: {
  icon: React.ComponentType<{ size?: number; color?: string }>
  title: string; sub: string; primary?: boolean; onClick: () => void
}) {
  return (
    <button onClick={onClick} style={{
      background: primary ? 'var(--sann-terracotta)' : 'var(--sann-card)',
      color: primary ? '#fff' : 'var(--sann-ink)',
      border: '1px solid ' + (primary ? 'transparent' : 'var(--sann-line)'),
      borderRadius: 'var(--r-lg)', padding: '22px 22px', minHeight: 120,
      display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 14,
      boxShadow: primary ? '0 10px 30px -10px rgba(178,61,29,.5)' : 'var(--shadow-sm)',
      cursor: 'pointer', textAlign: 'left', width: '100%',
      transition: 'transform .1s ease',
    }}
      onMouseDown={e => (e.currentTarget.style.transform = 'scale(.98)')}
      onMouseUp={e => (e.currentTarget.style.transform = 'scale(1)')}
    >
      <div style={{
        width: 44, height: 44, borderRadius: 12,
        background: primary ? 'rgba(255,255,255,.18)' : 'var(--sann-bg-2)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <Icon size={22} color={primary ? '#fff' : 'var(--sann-ink)'} />
      </div>
      <div>
        <div style={{ fontSize: 'var(--fs-title)', fontWeight: 500, marginBottom: 4 }}>{title}</div>
        <div style={{ fontSize: 'var(--fs-small)', opacity: primary ? .85 : .65, color: primary ? '#fff' : 'var(--sann-muted)' }}>{sub}</div>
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
        <div className="sann-welcome-bg" style={{ position: 'absolute', inset: 0 }} />
        <KioskTopBar lang={lang} onLangChange={setLang} />
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 80 }}>
          <div style={{ textAlign: 'center', maxWidth: 600 }}>
            <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.16em', textTransform: 'uppercase', marginBottom: 16 }}>
              ◐ SANN Thungsao Hostel
            </div>
            <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 64, lineHeight: 1.05, marginBottom: 24 }}>
              Opening <em>soon</em>.
            </div>
            <div style={{ fontSize: 'var(--fs-body)', color: 'var(--sann-muted)', lineHeight: 1.6, marginBottom: 32 }}>
              The kiosk will go live when SANN Thungsao Hostel opens.<br />
              For now, our SANN Stay Hatyai 4BR house is welcoming guests.
            </div>
            <a href="/admin" style={{
              display: 'inline-flex', alignItems: 'center', gap: 10,
              padding: '14px 28px', borderRadius: 12,
              background: 'var(--sann-terracotta)', color: '#fff',
              fontSize: 'var(--fs-body)', fontWeight: 500, textDecoration: 'none',
              boxShadow: '0 10px 30px -10px rgba(178,61,29,.5)',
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
      <div className="sann-welcome-bg" style={{ position: 'absolute', inset: 0 }} />
      <KioskTopBar lang={lang} onLangChange={setLang} />

      {/* Hero image — right strip */}
      <div style={{
        position: 'absolute', top: 80, right: 32, bottom: 96, width: 520,
        borderRadius: 'var(--r-2xl)', overflow: 'hidden', boxShadow: 'var(--shadow-lg)',
      }}>
        <Image src="/assets/hero-bedroom.png" alt="Sann bedroom" fill style={{ objectFit: 'cover' }} />
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(20,12,8,0) 50%, rgba(20,12,8,.45) 100%)', pointerEvents: 'none' }} />
        <div style={{ position: 'absolute', left: 20, bottom: 18, color: '#F8F6F2' }}>
          <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', letterSpacing: '.18em', opacity: .7, marginBottom: 4 }}>SANN THUNGSAO HOSTEL</div>
          <div style={{ fontFamily: 'var(--ff-serif)', fontStyle: 'italic', fontSize: 'var(--fs-title)', lineHeight: 1.1 }}>Soft afternoons, quiet floors.</div>
        </div>
      </div>

      {/* Left content */}
      <div style={{ position: 'absolute', top: 120, left: 64, width: 580, display: 'flex', flexDirection: 'column', gap: 36 }}>
        <div>
          <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.16em', textTransform: 'uppercase', marginBottom: 18, display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ display: 'inline-block', width: 24, height: 1, background: 'var(--sann-muted)', verticalAlign: 'middle' }} />
            Sawadee · Welcome
          </div>
          <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 68, lineHeight: 1.05, color: 'var(--sann-ink)', fontWeight: 400 }}>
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
        <div style={{ fontSize: 'var(--fs-body)', color: 'var(--sann-muted)', maxWidth: 480 }}>
          To extend a stay or ask for anything else, speak to the front desk — the number is at
          the bottom of this screen.
        </div>
      </div>

      <KioskFooter
        left={
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="sann-chip"><WifiIcon size={13} color="var(--sann-muted)" />sann_guest</span>
            <span className="sann-chip">Front desk · 24/7 · +66 65 634 6834</span>
          </div>
        }
      />
    </KioskFrame>
  )
}
