'use client'
import React, { useState } from 'react'
import { useRouter } from 'next/navigation'
import KioskFrame from '@/components/kiosk/frame'
import KioskTopBar from '@/components/kiosk/top-bar'
import KioskFooter from '@/components/kiosk/footer'
import StepDots from '@/components/kiosk/step-dots'
import { ArrowLIcon, ArrowRIcon, CardIcon, MoneyIcon, CheckIcon } from '@/components/kiosk/icons'
import { useWalkIn } from '@/lib/walkin-context'

const STEPS = ['Stay', 'Room', 'Bed', 'You', 'Pay']

// PromptPay is deliberately absent until there is a real gateway behind it.
// The QR this page used to draw came out of `seed = (seed*9301+49297)%233280`
// — a picture of a QR code, not a payable one — and the button beneath it set
// the booking to paid without any money moving. A method that cannot take
// money does not belong on the screen that takes money.
type Method = 'card' | 'cash'

export default function WalkPaymentPage() {
  const router = useRouter()
  const { state, dispatch } = useWalkIn()
  const [method, setMethod] = useState<Method>('cash')
  const [paid, setPaid] = useState(false)
  const [creating, setCreating] = useState(false)

  const linen = 80, tax = 40
  const roomRate = state.totalAmount - linen - tax
  const total = state.totalAmount

  async function proceed() {
    if (!paid && method !== 'cash') return
    setCreating(true)
    const ref = `BK-W-${Date.now().toString().slice(-5)}`
    dispatch({ type: 'SET_PAYMENT', method, ref })
    // Create booking in DB
    const res = await fetch('/api/walkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...state, paymentMethod: method, paymentRef: ref }),
    })
    const json = await res.json()
    if (json.booking) {
      // Update context with booking ID for the rules/locker step
      router.push('/kiosk/walkin/rules')
    } else {
      setCreating(false)
      alert('Error creating booking: ' + (json.error ?? 'Unknown'))
    }
  }

  const canContinue = paid || method === 'cash'


  return (
    <KioskFrame>
      <KioskTopBar />

      <div style={{ position: 'absolute', top: 74, left: 64, right: 64, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="sann-chip" style={{ background: 'var(--sann-terracotta-soft)', color: 'var(--sann-terracotta)', borderColor: 'transparent' }}>Walk-in booking</span>
          <span style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>Step 5 of 5 · Payment</span>
        </div>
        <StepDots total={5} current={4} labels={STEPS} />
      </div>

      <div style={{ position: 'absolute', inset: '150px 64px 100px 64px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 32 }}>
        {/* Left */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div>
            <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 38, lineHeight: 1.1 }}>Almost there.</div>
            <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)', marginTop: 6 }}>Settle by card on the terminal, or cash at reception.</div>
          </div>

          <div style={{ background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 22, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.12em', textTransform: 'uppercase' }}>Summary</div>
            {[
              [`${state.nights} nights × ${state.selectedRoomType?.replace('_', ' ') ?? 'room'}`, `฿ ${roomRate.toLocaleString()}`],
              ['Linen kit', `฿ ${linen}`],
              ['City tax', `฿ ${tax}`],
            ].map(([l, v]) => (
              <div key={l} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-body)' }}>
                <span>{l}</span><span style={{ fontFamily: 'var(--ff-mono)' }}>{v}</span>
              </div>
            ))}
            <div style={{ height: 1, background: 'var(--sann-line)' }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <span style={{ fontSize: 'var(--fs-body)' }}>Total due</span>
              <span style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-display-sm)', fontWeight: 500 }}>฿ {total.toLocaleString()}</span>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            {([
              { key: 'card' as Method, label: 'Card', sub: 'Visa · Master', Icon: CardIcon },
              { key: 'cash' as Method, label: 'Cash', sub: 'At reception', Icon: MoneyIcon },
            ]).map(({ key, label, sub, Icon }) => (
              <button key={key} onClick={() => { setMethod(key); setPaid(false) }} style={{
                padding: '16px 14px', borderRadius: 12, cursor: 'pointer', textAlign: 'left',
                background: method === key ? 'var(--sann-card)' : 'transparent',
                border: '1.5px solid ' + (method === key ? 'var(--sann-ink)' : 'var(--sann-line)'),
                display: 'flex', flexDirection: 'column', gap: 8,
                boxShadow: method === key ? '0 0 0 3px rgba(74,52,46,.06)' : 'none',
                transition: 'all .15s',
              }}>
                <Icon size={20} color="var(--sann-ink)" />
                <div>
                  <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>{label}</div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{sub}</div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Right: QR pay panel */}
        <div style={{
          background: paid ? 'rgba(92,122,79,.08)' : 'var(--sann-card)',
          border: '1px solid ' + (paid ? 'rgba(92,122,79,.4)' : 'var(--sann-line)'),
          borderRadius: 'var(--r-lg)', padding: 28,
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 18,
        }}>
          {paid ? (
            <>
              <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'var(--sann-success)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <CheckIcon size={32} color="#fff" />
              </div>
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-md)' }}>Payment received</div>
                <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)', marginTop: 6 }}>฿ {total.toLocaleString()} via {method === 'card' ? 'card' : 'cash'}</div>
              </div>
            </>
          ) : method === 'cash' ? (
            <div style={{ textAlign: 'center', color: 'var(--sann-muted)', fontSize: 'var(--fs-body)' }}>
              Pay ฿ {total.toLocaleString()} at the front desk after check-in.
            </div>
          ) : (
            <>
              <div style={{ textAlign: 'center', color: 'var(--sann-muted)', fontSize: 'var(--fs-body)' }}>
                Take ฿ {total.toLocaleString()} on the card terminal, then confirm it here.
              </div>
              {/* A person pressing this is stating that the terminal approved
                  the payment. Nothing on this screen can know that by itself. */}
              <button className="sann-btn" style={{ fontSize: 'var(--fs-body)', padding: '12px 20px' }} onClick={() => setPaid(true)}>
                Card payment approved
              </button>
            </>
          )}
        </div>
      </div>

      <KioskFooter
        left={<button className="sann-btn ghost" onClick={() => router.back()}><ArrowLIcon size={18} /> Back</button>}
        right={
          <button className="sann-btn primary" disabled={(!canContinue) || creating} onClick={proceed}>
            {creating ? 'Creating booking…' : 'Continue to rules'} <ArrowRIcon size={18} color="#fff" />
          </button>
        }
      />
    </KioskFrame>
  )
}
