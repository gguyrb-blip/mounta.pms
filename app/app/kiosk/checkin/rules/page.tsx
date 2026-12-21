'use client'
import React, { useRef, useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import KioskFrame from '@/components/kiosk/frame'
import KioskTopBar from '@/components/kiosk/top-bar'
import KioskFooter from '@/components/kiosk/footer'
import StepDots from '@/components/kiosk/step-dots'
import { ArrowLIcon, ArrowRIcon, PenIcon, CheckIcon } from '@/components/kiosk/icons'
import { useCheckIn } from '@/lib/checkin-context'

const STEPS = ['Identify', 'Confirm', 'Rules', 'Locker']

const RULES = [
  ['Quiet hours', '22:00 – 08:00. Take calls in the lounge.'],
  ['No smoking indoors', 'Rooftop & garden have ashtrays.'],
  ['Lock your locker', 'Padlocks ฿ 100 at reception.'],
  ['Check-out by 11:00', 'Late check-out ฿ 200/hour, ask reception.'],
  ['Be kind', "We don't tolerate harassment or discrimination."],
]

export default function RulesPage() {
  const router = useRouter()
  const { state, dispatch } = useCheckIn()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [drawing, setDrawing] = useState(false)
  const [hasSig, setHasSig] = useState(false)
  const [agreed, setAgreed] = useState(false)

  useEffect(() => {
    if (!state.booking) router.replace('/kiosk/checkin/identify')
  }, [state.booking, router])

  function startDraw(e: React.MouseEvent<HTMLCanvasElement>) {
    const c = canvasRef.current!
    const ctx = c.getContext('2d')!
    ctx.strokeStyle = '#4A342E'; ctx.lineWidth = 2.5
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'
    const rect = c.getBoundingClientRect()
    ctx.beginPath(); ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top)
    setDrawing(true)
  }
  function continueDraw(e: React.MouseEvent<HTMLCanvasElement>) {
    if (!drawing) return
    const c = canvasRef.current!
    const ctx = c.getContext('2d')!
    const rect = c.getBoundingClientRect()
    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top)
    ctx.stroke()
    setHasSig(true)
  }
  function endDraw() { setDrawing(false) }
  function clearSig() {
    const c = canvasRef.current!
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height)
    setHasSig(false)
  }

  async function proceed() {
    const sigData = canvasRef.current?.toDataURL('image/png') ?? null
    dispatch({ type: 'SET_SIGNATURE', signatureData: sigData! })
    router.push('/kiosk/checkin/locker')
  }

  const canContinue = hasSig && agreed

  return (
    <KioskFrame>
      <KioskTopBar />

      <div style={{ position: 'absolute', top: 74, left: 64, right: 64, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="sann-chip">Self check-in</span>
          <span style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>Step 3 of 4 · House rules</span>
        </div>
        <StepDots total={4} current={2} labels={STEPS} />
      </div>

      <div style={{ position: 'absolute', inset: '150px 64px 100px 64px', display: 'grid', gridTemplateColumns: '1.1fr 1fr', gap: 32 }}>
        {/* Left: rules */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div>
            <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 40 }}>A few <em>house notes</em></div>
            <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)', maxWidth: 480, marginTop: 6 }}>Quick read — these keep the place calm for everyone.</div>
          </div>

          <div style={{ background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 22, display: 'flex', flexDirection: 'column', gap: 14 }}>
            {RULES.map(([h, b], i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
                <div style={{ fontFamily: 'var(--ff-mono)', width: 24, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', paddingTop: 2 }}>0{i + 1}</div>
                <div>
                  <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>{h}</div>
                  <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)', marginTop: 2 }}>{b}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right: signature pad */}
        <div style={{ background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.12em', textTransform: 'uppercase' }}>Digital signature</div>

          <div style={{
            height: 260, borderRadius: 'var(--r-md)',
            background: 'var(--sann-bg-2)', border: '1.5px dashed var(--sann-line)',
            position: 'relative', overflow: 'hidden',
          }}>
            <canvas
              ref={canvasRef}
              width={480} height={260}
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', cursor: 'crosshair', touchAction: 'none' }}
              onMouseDown={startDraw}
              onMouseMove={continueDraw}
              onMouseUp={endDraw}
              onMouseLeave={endDraw}
            />
            {!hasSig && (
              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, color: 'var(--sann-muted)', fontSize: 'var(--fs-small)', pointerEvents: 'none' }}>
                <PenIcon size={16} color="var(--sann-muted)" /> Sign here with your finger or stylus
              </div>
            )}
            <div style={{ position: 'absolute', bottom: 12, left: 14, fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
              {state.booking?.guests?.full_name} · {new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
            </div>
            <button onClick={clearSig} style={{ position: 'absolute', top: 10, right: 12, fontSize: 'var(--fs-caption)', background: 'transparent', border: 0, color: 'var(--sann-muted)', cursor: 'pointer', fontFamily: 'inherit' }}>
              Clear
            </button>
          </div>

          <label
            style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '12px 14px', borderRadius: 12, background: 'var(--sann-bg-2)', cursor: 'pointer' }}
            onClick={() => setAgreed(!agreed)}
          >
            <div style={{
              width: 22, height: 22, borderRadius: 6, flexShrink: 0,
              background: agreed ? 'var(--sann-terracotta)' : 'transparent',
              border: '1.5px solid ' + (agreed ? 'var(--sann-terracotta)' : 'var(--sann-line)'),
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              transition: 'all .15s',
            }}>
              {agreed && <CheckIcon size={14} color="#fff" />}
            </div>
            <div style={{ fontSize: 'var(--fs-small)', lineHeight: 1.5 }}>
              I agree to the house rules and confirm my passport/ID has been provided for TM-30 registration.
            </div>
          </label>
        </div>
      </div>

      <KioskFooter
        left={<button className="sann-btn ghost" onClick={() => router.back()}><ArrowLIcon size={18} /> Back</button>}
        right={
          <button className="sann-btn primary" onClick={proceed} disabled={!canContinue}>
            Continue to locker <ArrowRIcon size={18} color="#fff" />
          </button>
        }
      />
    </KioskFrame>
  )
}
