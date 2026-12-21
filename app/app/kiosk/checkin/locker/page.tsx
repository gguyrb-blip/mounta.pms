'use client'
import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import KioskFrame from '@/components/kiosk/frame'
import KioskTopBar from '@/components/kiosk/top-bar'
import KioskFooter from '@/components/kiosk/footer'
import StepDots from '@/components/kiosk/step-dots'
import { CheckIcon, KeyIcon, BedIcon, TowelIcon, BottleIcon, SparkIcon } from '@/components/kiosk/icons'
import { useCheckIn } from '@/lib/checkin-context'
import type { Locker } from '@/lib/types'

const STEPS = ['Identify', 'Confirm', 'Rules', 'Locker']
type Phase = 'assigning' | 'generating' | 'ready'

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.1em', textTransform: 'uppercase' }}>{label}</div>
      <div style={{ fontFamily: mono ? 'var(--ff-mono)' : 'inherit', fontSize: 'var(--fs-heading)', color: 'var(--sann-ink)', fontWeight: mono ? 500 : 400 }}>{value}</div>
    </div>
  )
}

function LockerItem({ icon: Icon, title, sub }: { icon: React.ComponentType<{size?:number;color?:string}>; title: string; sub: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '12px 12px', borderRadius: 10, background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line-2)' }}>
      <div style={{ width: 34, height: 34, borderRadius: 9, background: 'var(--sann-card)', border: '1px solid var(--sann-line)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <Icon size={16} color="var(--sann-terracotta)" />
      </div>
      <div>
        <div style={{ fontSize: 'var(--fs-small)', fontWeight: 500 }}>{title}</div>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 1 }}>{sub}</div>
      </div>
    </div>
  )
}

export default function LockerPage() {
  const router = useRouter()
  const { state, dispatch } = useCheckIn()
  const [phase, setPhase] = useState<Phase>('assigning')
  const [locker, setLocker] = useState<Locker | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!state.booking) { router.replace('/kiosk/checkin/identify'); return }
    // Start check-in sequence
    runCheckIn()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function runCheckIn() {
    // Phase 1: assigning (1.5s)
    await delay(1500)
    setPhase('generating')
    // Phase 2: generating (call API)
    try {
      const res = await fetch('/api/checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId: state.booking!.id, signatureData: state.signatureData }),
      })
      const json = await res.json()
      if (!res.ok) { setError(json.error ?? 'Failed'); return }
      await delay(800)
      setLocker(json.locker as Locker)
      dispatch({ type: 'SET_LOCKER', locker: json.locker })
      setPhase('ready')
    } catch {
      setError('Connection error. Please call the front desk.')
    }
  }

  const code = locker?.current_code?.split('') ?? []
  const guestName = state.booking?.guests?.full_name ?? ''
  const validUntil = locker?.code_valid_until
    ? new Date(locker.code_valid_until).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' · 11:00'
    : '—'

  return (
    <KioskFrame>
      <KioskTopBar />

      <div style={{ position: 'absolute', top: 74, left: 64, right: 64, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="sann-chip">Self check-in</span>
          <span style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>Step 4 of 4 · Locker</span>
        </div>
        <StepDots total={4} current={3} labels={STEPS} />
      </div>

      <div style={{ position: 'absolute', inset: '150px 64px 100px 64px', display: 'grid', gridTemplateColumns: '1fr 1.15fr', gap: 32 }}>
        {/* Left: locker visual */}
        <div style={{ background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 32, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 22 }}>
          <LockerVisual no={locker?.locker_number ?? '—'} phase={phase} />

          <div style={{ textAlign: 'center', maxWidth: 340 }}>
            <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-md)', lineHeight: 1.15 }}>
              {phase === 'assigning' ? 'Assigning your locker…'
               : phase === 'generating' ? 'Generating your code…'
               : 'Your locker is ready'}
            </div>
            <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)', marginTop: 6 }}>
              {phase === 'assigning' ? 'Matching you to a locker on the 4th floor.'
               : phase === 'generating' ? `A one-time code is being set on locker ${locker?.locker_number ?? '—'}.`
               : `Locker ${locker?.locker_number} · ${locker?.floor ?? 4}F · ${locker?.location ?? 'next to the lift'}.`}
            </div>
          </div>

          {phase === 'ready' && code.length === 4 && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', letterSpacing: '.22em', textTransform: 'uppercase' }}>Locker code</div>
              <div style={{ display: 'flex', gap: 10 }}>
                {code.map((d, i) => (
                  <div key={i} style={{
                    width: 56, height: 72, borderRadius: 12,
                    background: 'var(--sann-card)', border: '1px solid var(--sann-line)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontFamily: 'var(--ff-mono)', fontSize: 38, fontWeight: 500,
                    boxShadow: 'inset 0 1px 0 #fff, 0 6px 18px -10px rgba(74,52,46,.3)',
                    animation: 'sann-rise .3s ease both',
                    animationDelay: `${i * 80}ms`,
                  }}>{d}</div>
                ))}
              </div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>Enter on the keypad · valid until {validUntil}</div>
            </div>
          )}

          {phase === 'generating' && (
            <div style={{ width: 32, height: 32, borderRadius: '50%', border: '3px solid var(--sann-line)', borderTopColor: 'var(--sann-terracotta)', animation: 'sann-spin 1s linear infinite' }} />
          )}

          {error && <div style={{ color: 'var(--sann-danger)', fontSize: 'var(--fs-body)', textAlign: 'center' }}>{error}</div>}
        </div>

        {/* Right: details + contents */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.12em', textTransform: 'uppercase' }}>Locker assignment</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <Field label="Guest" value={guestName} />
              <Field label="Locker" value={locker ? `No. ${locker.locker_number} · ${locker.floor ?? 4}F` : '—'} mono />
              <Field label="Location" value={locker?.location ?? '—'} />
              <Field label="Code" value={phase === 'ready' ? code.join(' ') : '· · · ·'} mono />
              <Field label="Valid from" value={new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} />
              <Field label="Valid until" value={validUntil} />
            </div>
          </div>

          <div style={{ background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 22, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.12em', textTransform: 'uppercase' }}>Inside your locker</div>
              <span className="sann-chip" style={{ fontSize: 'var(--fs-caption)' }}>4 items · prepared by housekeeping</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <LockerItem icon={KeyIcon} title="Keycard" sub="Room · taps to enter" />
              <LockerItem icon={BedIcon} title="Pillow" sub="Fresh case · clean today" />
              <LockerItem icon={TowelIcon} title="Bath towel" sub="One per guest · fresh" />
              <LockerItem icon={BottleIcon} title="Drinking water" sub="1 bottle · 600 ml · on us" />
            </div>
            <div style={{ padding: '10px 12px', background: 'var(--sann-bg-2)', borderRadius: 10, fontSize: 'var(--fs-caption)', display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <SparkIcon size={14} color="var(--sann-terracotta)" style={{ marginTop: 2, flexShrink: 0 }} />
              Tap the code on the locker keypad — it stays unlocked while you take everything out. Door auto-locks in 30 sec.
            </div>
          </div>
        </div>
      </div>

      <KioskFooter
        left={<button className="sann-btn ghost" style={{ opacity: .6 }}>Send code to phone</button>}
        right={
          phase === 'ready'
            ? <button className="sann-btn primary" onClick={() => { dispatch({ type: 'RESET' }); router.push('/kiosk') }}>
                Done — see you upstairs <CheckIcon size={18} color="#fff" />
              </button>
            : <button className="sann-btn secondary" disabled>Waiting…</button>
        }
      />
    </KioskFrame>
  )
}

function delay(ms: number) { return new Promise(r => setTimeout(r, ms)) }

function LockerVisual({ no, phase }: { no: string; phase: Phase }) {
  const active = phase === 'ready'
  const encoding = phase === 'generating'
  const pulsing = phase === 'assigning'
  return (
    <div style={{ position: 'relative', width: 220, height: 260, animation: pulsing ? 'sann-pulse 1.8s ease-in-out infinite' : 'none' }}>
      <div style={{
        position: 'absolute', inset: 0, borderRadius: 14,
        background: 'linear-gradient(180deg, #4A342E 0%, #2A1C18 100%)',
        boxShadow: '0 28px 60px -22px rgba(74,52,46,.5), inset 0 1px 0 rgba(255,255,255,.06)',
        padding: 14, display: 'flex', flexDirection: 'column', gap: 10,
      }}>
        <div style={{ alignSelf: 'flex-start', padding: '6px 12px', borderRadius: 6, background: 'linear-gradient(135deg,#B89469,#8B6A47)', color: '#1f1410', fontWeight: 600, fontSize: 'var(--fs-body)', fontFamily: 'var(--ff-mono)', letterSpacing: '.12em', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.4)' }}>
          No. {no}
        </div>
        <div style={{ flex: 1, borderRadius: 10, background: '#1A1110', border: '1px solid rgba(255,255,255,.06)', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{
            height: 30, borderRadius: 5,
            background: active ? 'rgba(127,158,108,.18)' : encoding ? 'rgba(178,61,29,.18)' : 'rgba(255,255,255,.04)',
            border: '1px solid ' + (active ? 'rgba(127,158,108,.5)' : encoding ? 'rgba(178,61,29,.45)' : 'rgba(255,255,255,.08)'),
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: active ? '#A8C58F' : encoding ? '#E89976' : 'rgba(242,237,231,.4)',
            fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-body)', letterSpacing: '.3em',
          }}>
            {active ? '● ● ● ●' : encoding ? '· · · ·' : '— — — —'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 6, flex: 1 }}>
            {['1','2','3','4','5','6','7','8','9','*','0','#'].map(k => (
              <div key={k} style={{ borderRadius: 5, background: 'rgba(255,255,255,.05)', border: '1px solid rgba(255,255,255,.06)', color: 'rgba(242,237,231,.7)', fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{k}</div>
            ))}
          </div>
        </div>
        <div style={{ height: 10, borderRadius: 5, background: 'linear-gradient(180deg, #C9A878 0%, #8B6A47 100%)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.3)' }} />
      </div>
      {active && (
        <div style={{ position: 'absolute', top: -10, right: -10, width: 36, height: 36, borderRadius: '50%', background: 'var(--sann-success)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 8px 20px -6px rgba(127,158,108,.5)' }}>
          <CheckIcon size={18} color="#fff" />
        </div>
      )}
      {encoding && (
        <div style={{ position: 'absolute', inset: -8, border: '2px solid var(--sann-terracotta)', borderRadius: 18, borderTopColor: 'transparent', animation: 'sann-spin 1.4s linear infinite' }} />
      )}
    </div>
  )
}
