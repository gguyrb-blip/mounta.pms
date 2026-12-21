'use client'
// Walk-in locker page: creates the booking first, then assigns locker
import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import KioskFrame from '@/components/kiosk/frame'
import KioskTopBar from '@/components/kiosk/top-bar'
import KioskFooter from '@/components/kiosk/footer'
import { CheckIcon, KeyIcon, BedIcon, TowelIcon, BottleIcon, SparkIcon } from '@/components/kiosk/icons'
import { useWalkIn } from '@/lib/walkin-context'
import type { Locker } from '@/lib/types'

type Phase = 'assigning' | 'generating' | 'ready'

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.1em', textTransform: 'uppercase' }}>{label}</div>
      <div style={{ fontFamily: mono ? 'var(--ff-mono)' : 'inherit', fontSize: 'var(--fs-heading)', color: 'var(--sann-ink)', fontWeight: mono ? 500 : 400 }}>{value}</div>
    </div>
  )
}

export default function WalkLockerPage() {
  const router = useRouter()
  const { state, dispatch } = useWalkIn()
  const [phase, setPhase] = useState<Phase>('assigning')
  const [locker, setLocker] = useState<Locker | null>(null)
  const [bookingId, setBookingId] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function run() {
    // Create booking
    const bookingRes = await fetch('/api/walkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    })
    const bookingJson = await bookingRes.json()
    if (!bookingRes.ok) { setError(bookingJson.error ?? 'Failed to create booking'); return }
    const bid = bookingJson.booking.id
    setBookingId(bid)

    await delay(1200)
    setPhase('generating')

    // Complete check-in (assigns locker)
    const ciRes = await fetch('/api/checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookingId: bid, signatureData: state.signatureData }),
    })
    const ciJson = await ciRes.json()
    if (!ciRes.ok) { setError(ciJson.error ?? 'Failed to assign locker'); return }

    await delay(800)
    setLocker(ciJson.locker as Locker)
    dispatch({ type: 'SET_LOCKER', locker: ciJson.locker })
    setPhase('ready')
  }

  const code = locker?.current_code?.split('') ?? []
  const validUntil = locker?.code_valid_until
    ? new Date(locker.code_valid_until).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' · 11:00' : '—'

  return (
    <KioskFrame>
      <KioskTopBar />

      <div style={{ position: 'absolute', inset: '80px 64px 100px 64px', display: 'grid', gridTemplateColumns: '1fr 1.15fr', gap: 32 }}>
        <div style={{ background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 32, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 22 }}>
          <LockerVisual no={locker?.locker_number ?? '—'} phase={phase} />
          <div style={{ textAlign: 'center', maxWidth: 340 }}>
            <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-md)', lineHeight: 1.15 }}>
              {phase === 'assigning' ? 'Assigning your locker…' : phase === 'generating' ? 'Generating your code…' : 'Your locker is ready'}
            </div>
            <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)', marginTop: 6 }}>
              {phase === 'ready' ? `Locker ${locker?.locker_number} · ${locker?.floor ?? 4}F · next to the lift.` : 'Please wait a moment…'}
            </div>
          </div>
          {phase === 'ready' && code.length === 4 && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', letterSpacing: '.22em', textTransform: 'uppercase' }}>Locker code</div>
              <div style={{ display: 'flex', gap: 10 }}>
                {code.map((d, i) => (
                  <div key={i} style={{ width: 56, height: 72, borderRadius: 12, background: 'var(--sann-card)', border: '1px solid var(--sann-line)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--ff-mono)', fontSize: 38, fontWeight: 500, animation: 'sann-rise .3s ease both', animationDelay: `${i*80}ms` }}>{d}</div>
                ))}
              </div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>Enter on the keypad · valid until {validUntil}</div>
            </div>
          )}
          {phase === 'generating' && <div style={{ width: 32, height: 32, borderRadius: '50%', border: '3px solid var(--sann-line)', borderTopColor: 'var(--sann-terracotta)', animation: 'sann-spin 1s linear infinite' }} />}
          {error && <div style={{ color: 'var(--sann-danger)', fontSize: 'var(--fs-body)', textAlign: 'center' }}>{error}</div>}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.12em', textTransform: 'uppercase' }}>Booking summary</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <Field label="Guest" value={state.guestName || '—'} />
              <Field label="Locker" value={locker ? `No. ${locker.locker_number} · ${locker.floor ?? 4}F` : '—'} mono />
              <Field label="Check-in" value={state.checkInDate} />
              <Field label="Check-out" value={state.checkOutDate} />
              <Field label="Nights" value={String(state.nights)} />
              <Field label="Total paid" value={`฿ ${state.totalAmount.toLocaleString()}`} mono />
            </div>
          </div>
          <div style={{ background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 22, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.12em', textTransform: 'uppercase' }}>Inside your locker</div>
              <span className="sann-chip" style={{ fontSize: 'var(--fs-caption)' }}>4 items</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {[
                { Icon: KeyIcon, title: 'Keycard', sub: 'Room · taps to enter' },
                { Icon: BedIcon, title: 'Pillow', sub: 'Fresh · clean today' },
                { Icon: TowelIcon, title: 'Bath towel', sub: 'One per guest' },
                { Icon: BottleIcon, title: 'Drinking water', sub: '1 bottle · 600 ml' },
              ].map(({ Icon, title, sub }) => (
                <div key={title} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 12px', borderRadius: 10, background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line-2)' }}>
                  <div style={{ width: 30, height: 30, borderRadius: 8, background: 'var(--sann-card)', border: '1px solid var(--sann-line)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Icon size={14} color="var(--sann-terracotta)" />
                  </div>
                  <div>
                    <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 500 }}>{title}</div>
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{sub}</div>
                  </div>
                </div>
              ))}
            </div>
            <div style={{ padding: '10px 12px', background: 'var(--sann-bg-2)', borderRadius: 10, fontSize: 'var(--fs-caption)', display: 'flex', gap: 8 }}>
              <SparkIcon size={14} color="var(--sann-terracotta)" style={{ flexShrink: 0, marginTop: 1 }} />
              Tap the code on the keypad. Door auto-locks in 30 sec.
            </div>
          </div>
        </div>
      </div>

      <KioskFooter
        right={
          phase === 'ready'
            ? <button className="sann-btn primary" onClick={() => { dispatch({ type: 'RESET' }); router.push('/kiosk') }}>
                Done — enjoy your stay <CheckIcon size={18} color="#fff" />
              </button>
            : <button className="sann-btn secondary" disabled>Waiting…</button>
        }
      />
    </KioskFrame>
  )
}

function delay(ms: number) { return new Promise(r => setTimeout(r, ms)) }

function LockerVisual({ no, phase }: { no: string; phase: Phase }) {
  const active = phase === 'ready', encoding = phase === 'generating'
  return (
    <div style={{ position: 'relative', width: 180, height: 210, animation: phase === 'assigning' ? 'sann-pulse 1.8s ease-in-out infinite' : 'none' }}>
      <div style={{ position: 'absolute', inset: 0, borderRadius: 12, background: 'linear-gradient(180deg, #4A342E 0%, #2A1C18 100%)', padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ padding: '5px 10px', borderRadius: 5, background: 'linear-gradient(135deg,#B89469,#8B6A47)', color: '#1f1410', fontWeight: 600, fontSize: 'var(--fs-caption)', fontFamily: 'var(--ff-mono)', alignSelf: 'flex-start' }}>No. {no}</div>
        <div style={{ flex: 1, borderRadius: 8, background: '#1A1110', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ height: 24, borderRadius: 4, background: active ? 'rgba(127,158,108,.18)' : encoding ? 'rgba(178,61,29,.18)' : 'rgba(255,255,255,.04)', border: '1px solid ' + (active ? 'rgba(127,158,108,.5)' : encoding ? 'rgba(178,61,29,.45)' : 'rgba(255,255,255,.08)'), display: 'flex', alignItems: 'center', justifyContent: 'center', color: active ? '#A8C58F' : encoding ? '#E89976' : 'rgba(242,237,231,.4)', fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', letterSpacing: '.3em' }}>
            {active ? '● ● ● ●' : encoding ? '· · · ·' : '— — — —'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 4, flex: 1 }}>
            {['1','2','3','4','5','6','7','8','9','*','0','#'].map(k => <div key={k} style={{ borderRadius: 4, background: 'rgba(255,255,255,.05)', color: 'rgba(242,237,231,.7)', fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-micro)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{k}</div>)}
          </div>
        </div>
      </div>
      {active && <div style={{ position: 'absolute', top: -8, right: -8, width: 28, height: 28, borderRadius: '50%', background: 'var(--sann-success)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><CheckIcon size={14} color="#fff" /></div>}
      {encoding && <div style={{ position: 'absolute', inset: -6, border: '2px solid var(--sann-terracotta)', borderRadius: 16, borderTopColor: 'transparent', animation: 'sann-spin 1.4s linear infinite' }} />}
    </div>
  )
}
