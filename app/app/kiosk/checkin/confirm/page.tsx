'use client'
import React, { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import KioskFrame from '@/components/kiosk/frame'
import KioskTopBar from '@/components/kiosk/top-bar'
import KioskFooter from '@/components/kiosk/footer'
import StepDots from '@/components/kiosk/step-dots'
import { ArrowLIcon, ArrowRIcon, SparkIcon } from '@/components/kiosk/icons'
import { useCheckIn } from '@/lib/checkin-context'

const STEPS = ['Identify', 'Confirm', 'Rules', 'Locker']

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.1em', textTransform: 'uppercase' }}>{label}</div>
      <div style={{ fontFamily: mono ? 'var(--ff-mono)' : 'inherit', fontSize: 'var(--fs-heading)', color: 'var(--sann-ink)', fontWeight: mono ? 500 : 400 }}>{value}</div>
    </div>
  )
}
function Row({ label, value, bold, muted }: { label: string; value: string; bold?: boolean; muted?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: 'var(--fs-body)', color: muted ? 'var(--sann-muted)' : 'var(--sann-ink)' }}>
      <span>{label}</span>
      <span style={{ fontFamily: 'var(--ff-mono)', fontWeight: bold ? 500 : 400 }}>{value}</span>
    </div>
  )
}

export default function ConfirmPage() {
  const router = useRouter()
  const { state } = useCheckIn()
  const { booking } = state

  useEffect(() => {
    if (!booking) router.replace('/kiosk/checkin/identify')
  }, [booking, router])

  if (!booking) return null

  const g = booking.guests
  const formatDate = (d: string) => new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  const nightLabel = `${booking.nights} night${booking.nights !== 1 ? 's' : ''} × ${
    booking.room_type?.replace('_', ' ') ?? 'room'
  }`
  const balance = booking.total_amount - booking.paid_amount

  return (
    <KioskFrame>
      <KioskTopBar />

      <div style={{ position: 'absolute', top: 74, left: 64, right: 64, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="sann-chip">Self check-in</span>
          <span style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>Step 2 of 4 · Confirm</span>
        </div>
        <StepDots total={4} current={1} labels={STEPS} />
      </div>

      <div style={{ position: 'absolute', inset: '150px 64px 100px 64px', display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 32 }}>
        {/* Left */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div>
            <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 40 }}>
              Welcome back, <em>{g?.full_name?.split(' ')[0] ?? 'Guest'}</em>.
            </div>
            <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)', maxWidth: 480, marginTop: 8 }}>
              Please confirm everything looks right before we send you to your locker.
            </div>
          </div>

          <div style={{ background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 28, display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.12em', textTransform: 'uppercase' }}>Booking</div>
                <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-title)', marginTop: 4 }}>{booking.booking_ref}</div>
              </div>
              <span className="sann-chip dot" style={{ color: booking.payment_status === 'paid' ? 'var(--sann-success)' : 'var(--sann-warning)' }}>
                {booking.payment_status === 'paid' ? 'Paid' : 'Balance due'} · {booking.booking_source?.replace('_', '.') ?? 'Direct'}
              </span>
            </div>

            <div style={{ height: 1, background: 'var(--sann-line)' }} />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>
              <Field label="Guest" value={g?.full_name ?? '—'} />
              <Field label="Nationality" value={g?.nationality ?? '—'} />
              <Field label="Check-in" value={`${formatDate(booking.check_in_date)} · from 14:00`} />
              <Field label="Check-out" value={`${formatDate(booking.check_out_date)} · by 11:00`} />
              <Field label="Nights" value={String(booking.nights)} />
              <Field label="Guests" value="1 adult" />
            </div>
            <div style={{ height: 1, background: 'var(--sann-line)' }} />
            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: 18 }}>
              <Field label="Room type" value={booking.room_type?.replace('_', ' ') ?? '—'} />
              <Field label="Room" value={booking.rooms?.room_number ?? '—'} mono />
              <Field label="Floor" value={booking.rooms?.floor ? `${booking.rooms.floor}F` : '—'} mono />
            </div>
          </div>
        </div>

        {/* Right */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.12em', textTransform: 'uppercase' }}>Payment summary</div>
            <Row label={nightLabel} value={`฿ ${booking.total_amount.toLocaleString()}`} />
            <div style={{ height: 1, background: 'var(--sann-line)' }} />
            <Row label="Total" value={`฿ ${booking.total_amount.toLocaleString()}`} bold />
            {booking.paid_amount > 0 && <Row label="Paid via OTA" value={`−฿ ${booking.paid_amount.toLocaleString()}`} muted />}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 6 }}>
              <span style={{ fontSize: 'var(--fs-body)' }}>Balance due now</span>
              <span style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-display-sm)', fontWeight: 500 }}>฿ {balance.toFixed(2)}</span>
            </div>
          </div>

          <div style={{ background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 18, display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--sann-terracotta-soft)', color: 'var(--sann-terracotta)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <SparkIcon size={18} />
            </div>
            <div style={{ flex: 1, fontSize: 'var(--fs-small)' }}>
              <b>Your locker is ready</b> — contains keycard, pillow, towel + water.<br />
              <span style={{ color: 'var(--sann-muted)' }}>You'll get the code on the next screen.</span>
            </div>
          </div>
        </div>
      </div>

      <KioskFooter
        left={<button className="sann-btn ghost" onClick={() => router.back()}><ArrowLIcon size={18} /> Back</button>}
        right={
          <>
            <button className="sann-btn secondary" onClick={() => router.push('/kiosk')}>Something's wrong</button>
            <button className="sann-btn primary" onClick={() => router.push('/kiosk/checkin/rules')}>
              Yes, continue <ArrowRIcon size={18} color="#fff" />
            </button>
          </>
        }
      />
    </KioskFrame>
  )
}
