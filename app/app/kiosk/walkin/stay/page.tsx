'use client'
import React, { useState } from 'react'
import { useRouter } from 'next/navigation'
import Image from 'next/image'
import KioskFrame from '@/components/kiosk/frame'
import KioskTopBar from '@/components/kiosk/top-bar'
import KioskFooter from '@/components/kiosk/footer'
import StepDots from '@/components/kiosk/step-dots'
import { ArrowLIcon, ArrowRIcon, HelpIcon } from '@/components/kiosk/icons'
import { useWalkIn } from '@/lib/walkin-context'

const STEPS = ['Stay', 'Room', 'Bed', 'You', 'Pay']

const ROOM_PRICES: Record<number, number> = { 1: 490, 2: 490, 3: 490, 4: 490 }

export default function WalkStayPage() {
  const router = useRouter()
  const { state, dispatch } = useWalkIn()
  const [nights, setNights] = useState(state.nights || 2)

  const checkIn = new Date()
  const checkOut = new Date(checkIn)
  checkOut.setDate(checkOut.getDate() + nights)

  const fmt = (d: Date) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  const totalAmount = nights * 490 + 80 + 40 // dorm + linen + city tax

  function proceed() {
    dispatch({
      type: 'SET_NIGHTS',
      nights,
      checkInDate: checkIn.toISOString().slice(0, 10),
      checkOutDate: checkOut.toISOString().slice(0, 10),
      totalAmount,
    })
    router.push('/kiosk/walkin/room')
  }

  return (
    <KioskFrame>
      <KioskTopBar />

      <div style={{ position: 'absolute', top: 74, left: 64, right: 64, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="sann-chip" style={{ background: 'var(--sann-terracotta-soft)', color: 'var(--sann-terracotta)', borderColor: 'transparent' }}>Walk-in booking</span>
          <span style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>Step 1 of 5 · Stay</span>
        </div>
        <StepDots total={5} current={0} labels={STEPS} />
      </div>

      <div style={{ position: 'absolute', inset: '150px 64px 100px 64px', display: 'grid', gridTemplateColumns: '1.1fr 1fr', gap: 32 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div>
            <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 44, lineHeight: 1.1 }}>How many <em>nights</em>?</div>
            <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)', marginTop: 10, maxWidth: 480 }}>
              No reservation needed. Pick your stay, we'll find you a bed.
            </div>
          </div>

          <div style={{ background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 24, display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.12em' }}>Nights</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 10 }}>
              {[1, 2, 3, 4].map(n => (
                <button key={n} onClick={() => setNights(n)} style={{
                  padding: '18px 0', borderRadius: 14, cursor: 'pointer', border: 0,
                  background: n === nights ? 'var(--sann-terracotta)' : 'var(--sann-bg-2)',
                  color: n === nights ? '#fff' : 'var(--sann-ink)',
                  boxShadow: n === nights ? '0 8px 20px -8px rgba(178,61,29,.5)' : 'none',
                  transition: 'all .15s',
                }}>
                  <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-display-md)', fontWeight: 500 }}>{n}</div>
                  <div style={{ fontSize: 'var(--fs-caption)', opacity: .8 }}>{n === 1 ? 'night' : 'nights'}</div>
                </button>
              ))}
            </div>

            <div style={{ height: 1, background: 'var(--sann-line)' }} />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>
              <div>
                <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.12em' }}>Check in</div>
                <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 500, marginTop: 6 }}>Tonight</div>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{fmt(checkIn)} · from now</div>
              </div>
              <div>
                <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.12em' }}>Check out</div>
                <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 500, marginTop: 6 }}>{fmt(checkOut)}</div>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>by 11:00</div>
              </div>
            </div>
          </div>

          <div style={{ background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 14 }}>
            <HelpIcon size={18} color="var(--sann-muted)" />
            <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>Already booked online? Go <b style={{ color: 'var(--sann-ink)' }}>Back</b> and choose <b style={{ color: 'var(--sann-ink)' }}>Check in</b>.</div>
          </div>
        </div>

        {/* Right: image + availability */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ flex: 1, minHeight: 220, borderRadius: 'var(--r-md)', overflow: 'hidden', position: 'relative', boxShadow: 'var(--shadow-md)' }}>
            <Image src="/assets/hero-bedroom.png" alt="Sann room" fill style={{ objectFit: 'cover' }} />
            <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(20,12,8,0) 55%, rgba(20,12,8,.5) 100%)' }} />
            <div style={{ position: 'absolute', left: 14, bottom: 12, color: '#F8F6F2' }}>
              <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-micro)', letterSpacing: '.16em', opacity: .7 }}>OUR ROOMS</div>
              <div style={{ fontFamily: 'var(--ff-serif)', fontStyle: 'italic', fontSize: 'var(--fs-heading)' }}>Warm light, kind beds.</div>
            </div>
          </div>
          <div style={{ background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 22, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.12em' }}>Tonight</div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 14 }}>
              <span style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-display)', fontWeight: 500 }}>12</span>
              <span style={{ fontSize: 'var(--fs-body)', color: 'var(--sann-muted)' }}>beds open</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
              <span className="sann-chip">Mixed dorm · ฿ 490</span>
              <span className="sann-chip">Female dorm · ฿ 540</span>
              <span className="sann-chip">Private twin · ฿ 1,090</span>
            </div>
          </div>
        </div>
      </div>

      <KioskFooter
        left={<button className="sann-btn ghost" onClick={() => router.push('/kiosk')}><ArrowLIcon size={18} /> Back to welcome</button>}
        right={<button className="sann-btn primary" onClick={proceed}>Continue · {nights} night{nights !== 1 ? 's' : ''} <ArrowRIcon size={18} color="#fff" /></button>}
      />
    </KioskFrame>
  )
}
