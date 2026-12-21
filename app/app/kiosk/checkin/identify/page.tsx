'use client'
import React, { useState } from 'react'
import { useRouter } from 'next/navigation'
import KioskFrame from '@/components/kiosk/frame'
import KioskTopBar from '@/components/kiosk/top-bar'
import KioskFooter from '@/components/kiosk/footer'
import StepDots from '@/components/kiosk/step-dots'
import { TicketIcon, PhoneIcon, UserIcon, ArrowLIcon, ArrowRIcon } from '@/components/kiosk/icons'
import { useCheckIn } from '@/lib/checkin-context'
import type { Booking } from '@/lib/types'
import { BOOKING_REF_PREFIX } from '@/lib/brand'

const STEPS = ['Identify', 'Confirm', 'Rules', 'Locker']

export default function IdentifyPage() {
  const router = useRouter()
  const { dispatch } = useCheckIn()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'idle' | 'loading' | 'found' | 'error'>('idle')
  const [errorMsg, setErrorMsg] = useState('')

  async function lookup() {
    if (!query.trim()) return
    setStatus('loading')
    setErrorMsg('')
    try {
      const res = await fetch('/api/bookings/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query }),
      })
      const json = await res.json()
      if (!res.ok) { setStatus('error'); setErrorMsg(json.error ?? 'Not found'); return }
      dispatch({ type: 'SET_REF', bookingRef: query.trim().toUpperCase() })
      dispatch({ type: 'SET_BOOKING', booking: json.booking as Booking })
      setStatus('found')
    } catch {
      setStatus('error')
      setErrorMsg('Connection error. Please try again.')
    }
  }

  function proceed() { router.push('/kiosk/checkin/confirm') }

  return (
    <KioskFrame>
      <KioskTopBar />

      {/* Step header */}
      <div style={{ position: 'absolute', top: 74, left: 64, right: 64, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="mt-chip">Self check-in</span>
          <span style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)' }}>Step 1 of 4 · Identify</span>
        </div>
        <StepDots total={4} current={0} labels={STEPS} />
      </div>

      <div style={{ position: 'absolute', inset: '150px 64px 100px 64px', display: 'grid', gridTemplateColumns: '1.1fr 1fr', gap: 36 }}>
        {/* Left */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div>
            <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 44, lineHeight: 1.1, color: 'var(--mt-ink)' }}>Find your booking</div>
            <div style={{ color: 'var(--mt-muted)', fontSize: 'var(--fs-body)', marginTop: 10, maxWidth: 440 }}>
              Enter your booking number — ours looks like SANN00123 — or the confirmation code from
              Booking.com, Airbnb or Trip.com. The phone number you booked with works too.
            </div>
          </div>

          <div style={{ background: 'var(--mt-card)', border: '1px solid var(--mt-line)', borderRadius: 'var(--r-lg)', padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <label style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.12em' }}>Booking number or phone</label>
            <div className="mt-field" style={{ padding: '22px 22px' }}>
              <TicketIcon size={20} color="var(--mt-muted)" />
              <input
                value={query}
                onChange={e => { setQuery(e.target.value); setStatus('idle') }}
                onKeyDown={e => e.key === 'Enter' && lookup()}
                placeholder={`${BOOKING_REF_PREFIX}00123`}
                style={{ fontSize: 'var(--fs-heading)', letterSpacing: '0.02em' }}
                autoFocus
              />
              {status === 'found' && <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--mt-success)', whiteSpace: 'nowrap' }}>✓ found</div>}
              {status === 'error' && <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--mt-danger)', whiteSpace: 'nowrap' }}>✗ not found</div>}
            </div>

            {status === 'error' && (
              <div style={{ padding: '12px 16px', borderRadius: 'var(--r-sm)', background: 'rgba(168,69,59,.08)', border: '1px solid rgba(168,69,59,.2)', color: 'var(--mt-danger)', fontSize: 'var(--fs-body)' }}>
                {errorMsg}
              </div>
            )}

            <button
              className="mt-btn primary"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={status === 'found' ? proceed : lookup}
              disabled={!query.trim() || status === 'loading'}
            >
              {status === 'loading' ? 'Searching…' : status === 'found' ? 'Continue →' : 'Find booking'}
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: 14, color: 'var(--mt-muted)', fontSize: 'var(--fs-small)' }}>
              <div style={{ height: 1, background: 'var(--mt-line)', flex: 1 }} />
              or
              <div style={{ height: 1, background: 'var(--mt-line)', flex: 1 }} />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              {[
                { Icon: PhoneIcon, title: 'Phone lookup', sub: 'Use phone number' },
                { Icon: UserIcon, title: 'Passport scan', sub: 'ID reader below' },
              ].map(({ Icon, title, sub }) => (
                <button key={title} className="mt-btn secondary" style={{ justifyContent: 'flex-start', padding: '18px 18px', gap: 14 }}>
                  <div style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--mt-bg-2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Icon size={18} />
                  </div>
                  <div style={{ textAlign: 'left' }}>
                    <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>{title}</div>
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>{sub}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* QR panel */}
        <div style={{ background: 'var(--mt-bg-2)', border: '1px solid var(--mt-line)', borderRadius: 'var(--r-lg)', padding: 28, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 18 }}>
          <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.14em' }}>Scan QR · hold ~15cm</div>
          <div style={{ position: 'relative', width: 240, height: 240, borderRadius: 'var(--r-lg)', background: '#fff', boxShadow: 'var(--shadow-md)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <QrVisual size={196} />
            {/* corner brackets */}
            {([[0,0],[1,0],[0,1],[1,1]] as const).map(([x,y], i) => (
              <div key={i} style={{
                position: 'absolute', width: 24, height: 24,
                borderTop: y === 0 ? '2px solid var(--mt-terracotta)' : 'none',
                borderBottom: y === 1 ? '2px solid var(--mt-terracotta)' : 'none',
                borderLeft: x === 0 ? '2px solid var(--mt-terracotta)' : 'none',
                borderRight: x === 1 ? '2px solid var(--mt-terracotta)' : 'none',
                top: y === 0 ? -8 : 'auto', bottom: y === 1 ? -8 : 'auto',
                left: x === 0 ? -8 : 'auto', right: x === 1 ? -8 : 'auto', borderRadius: 6,
              }} />
            ))}
          </div>
          <div style={{ fontSize: 'var(--fs-body)', color: 'var(--mt-ink)', textAlign: 'center', maxWidth: 240 }}>
            Type the number on the left. Scanning is not available on this kiosk yet.
          </div>
        </div>
      </div>

      <KioskFooter
        left={<button className="mt-btn ghost" onClick={() => router.push('/kiosk')}><ArrowLIcon size={18} /> Back</button>}
        right={
          status === 'found'
            ? <button className="mt-btn primary" onClick={proceed}>Continue <ArrowRIcon size={18} color="#fff" /></button>
            : <button className="mt-btn secondary" onClick={() => router.push('/kiosk')}>Back to welcome</button>
        }
      />
    </KioskFrame>
  )
}

function QrVisual({ size }: { size: number }) {
  const cells = 21; const cell = size / cells
  const rows: number[][] = []
  let seed = 7
  for (let y = 0; y < cells; y++) {
    const row: number[] = []
    for (let x = 0; x < cells; x++) { seed = (seed * 9301 + 49297) % 233280; row.push(seed / 233280 > 0.52 ? 1 : 0) }
    rows.push(row)
  }
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {rows.flatMap((row, y) => row.map((v, x) => v ? <rect key={`${x}-${y}`} x={x * cell} y={y * cell} width={cell} height={cell} fill="#4A342E" /> : null))}
      {([[0, 0], [14, 0], [0, 14]] as const).map(([x, y], i) => (
        <g key={i}>
          <rect x={x * cell} y={y * cell} width={cell * 7} height={cell * 7} fill="#fff" />
          <rect x={x * cell} y={y * cell} width={cell * 7} height={cell * 7} fill="none" stroke="#4A342E" strokeWidth={cell} />
          <rect x={(x + 2) * cell} y={(y + 2) * cell} width={cell * 3} height={cell * 3} fill="#4A342E" />
        </g>
      ))}
    </svg>
  )
}
