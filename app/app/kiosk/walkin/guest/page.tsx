'use client'
import React, { useState } from 'react'
import { useRouter } from 'next/navigation'
import KioskFrame from '@/components/kiosk/frame'
import KioskTopBar from '@/components/kiosk/top-bar'
import KioskFooter from '@/components/kiosk/footer'
import StepDots from '@/components/kiosk/step-dots'
import { ArrowLIcon, ArrowRIcon, UserIcon, GlobeIcon, CalendarIcon, PhoneIcon, TicketIcon, CheckIcon } from '@/components/kiosk/icons'
import { useWalkIn } from '@/lib/walkin-context'

const STEPS = ['Stay', 'Room', 'Bed', 'You', 'Pay']

export default function WalkGuestPage() {
  const router = useRouter()
  const { state, dispatch } = useWalkIn()
  const [form, setForm] = useState({
    name: state.guestName,
    nationality: state.guestNationality,
    dob: state.guestDob,
    phone: state.guestPhone,
    email: state.guestEmail,
    passport: state.passportNumber,
    consent: state.tm30Consent,
  })

  function set(k: keyof typeof form, v: string | boolean) {
    setForm(f => ({ ...f, [k]: v }))
  }

  const canContinue = form.name && form.consent

  function proceed() {
    dispatch({
      type: 'SET_GUEST',
      data: {
        guestName: form.name,
        guestNationality: form.nationality,
        guestDob: form.dob,
        guestPhone: form.phone,
        guestEmail: form.email,
        passportNumber: form.passport,
        tm30Consent: form.consent,
      },
    })
    router.push('/kiosk/walkin/payment')
  }

  return (
    <KioskFrame>
      <KioskTopBar />

      <div style={{ position: 'absolute', top: 74, left: 64, right: 64, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="sann-chip" style={{ background: 'var(--sann-terracotta-soft)', color: 'var(--sann-terracotta)', borderColor: 'transparent' }}>Walk-in booking</span>
          <span style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>Step 4 of 5 · Your details</span>
        </div>
        <StepDots total={5} current={3} labels={STEPS} />
      </div>

      <div style={{ position: 'absolute', inset: '150px 64px 100px 64px', display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 32 }}>
        {/* Left: form */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div>
            <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 38, lineHeight: 1.1 }}>A few <em>quick details</em></div>
            <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)', marginTop: 6 }}>Required for Thai immigration (TM-30). We never share your data.</div>
          </div>

          <div style={{ background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="sann-field">
              <UserIcon size={18} color="var(--sann-muted)" />
              <input value={form.name} onChange={e => set('name', e.target.value)} placeholder="Full name (as on passport)" autoFocus />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="sann-field" style={{ padding: '14px 18px', fontSize: 'var(--fs-body)' }}>
                <GlobeIcon size={16} color="var(--sann-muted)" />
                <input value={form.nationality} onChange={e => set('nationality', e.target.value)} placeholder="Nationality" />
              </div>
              <div className="sann-field" style={{ padding: '14px 18px', fontSize: 'var(--fs-body)' }}>
                <CalendarIcon size={16} color="var(--sann-muted)" />
                <input value={form.dob} onChange={e => set('dob', e.target.value)} placeholder="Date of birth (DD/MM/YYYY)" />
              </div>
            </div>
            <div className="sann-field">
              <PhoneIcon size={18} color="var(--sann-muted)" />
              <input value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="Phone (WhatsApp / LINE)" type="tel" />
            </div>
            <div className="sann-field">
              <TicketIcon size={18} color="var(--sann-muted)" />
              <input value={form.email} onChange={e => set('email', e.target.value)} placeholder="Email address" type="email" />
            </div>
          </div>
        </div>

        {/* Right: passport info */}
        <div style={{ background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 22, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.12em', textTransform: 'uppercase' }}>Passport / ID</div>

          <div className="sann-field" style={{ background: 'var(--sann-card)' }}>
            <UserIcon size={18} color="var(--sann-muted)" />
            <input value={form.passport} onChange={e => set('passport', e.target.value)} placeholder="Passport number" />
          </div>

          <div style={{
            borderRadius: 14, padding: 18, color: '#F2EDE7',
            background: 'linear-gradient(135deg, #2A4738 0%, #1A2D24 100%)',
            boxShadow: '0 18px 36px -16px rgba(20,40,30,.5)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 }}>
              <div>
                <div style={{ fontFamily: 'var(--ff-serif)', fontStyle: 'italic', fontSize: 'var(--fs-heading)' }}>passport</div>
                <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-micro)', opacity: .7, letterSpacing: '.2em', marginTop: 2 }}>
                  {form.nationality ? form.nationality.toUpperCase() : 'NATIONALITY'}
                </div>
              </div>
              {form.passport && <CheckIcon size={20} color="#9CC58E" />}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '56px 1fr', gap: 12, alignItems: 'center' }}>
              <div style={{ width: 56, height: 72, borderRadius: 6, background: 'repeating-linear-gradient(135deg,#3a5949 0 6px,#324f3f 6px 12px)' }} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 'var(--fs-caption)' }}>
                {[
                  ['NAME', form.name?.toUpperCase() || '—'],
                  ['NO.',  form.passport || '—'],
                  ['DOB',  form.dob || '—'],
                ].map(([k, v]) => (
                  <div key={k} style={{ display: 'flex', gap: 10 }}>
                    <span style={{ opacity: .55, width: 40 }}>{k}</span>
                    <span style={{ fontFamily: 'var(--ff-mono)' }}>{v}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {form.passport && <span className="sann-chip dot" style={{ color: 'var(--sann-success)', alignSelf: 'flex-start' }}>Passport number recorded</span>}

          <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '12px 14px', borderRadius: 12, background: 'var(--sann-card)', border: '1px solid var(--sann-line)', cursor: 'pointer' }}
            onClick={() => set('consent', !form.consent)}>
            <div style={{
              width: 20, height: 20, borderRadius: 6, flexShrink: 0,
              background: form.consent ? 'var(--sann-terracotta)' : 'transparent',
              border: '1.5px solid ' + (form.consent ? 'var(--sann-terracotta)' : 'var(--sann-line)'),
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              {form.consent && <CheckIcon size={12} color="#fff" />}
            </div>
            <div style={{ fontSize: 'var(--fs-caption)', lineHeight: 1.5 }}>I consent to data being shared with Thai authorities (TM-30) for the duration of my stay.</div>
          </label>
        </div>
      </div>

      <KioskFooter
        left={<button className="sann-btn ghost" onClick={() => router.back()}><ArrowLIcon size={18} /> Back</button>}
        right={<button className="sann-btn primary" disabled={!canContinue} onClick={proceed}>Continue to payment <ArrowRIcon size={18} color="#fff" /></button>}
      />
    </KioskFrame>
  )
}
