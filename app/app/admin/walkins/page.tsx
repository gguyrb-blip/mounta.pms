'use client'
import React, { useEffect, useState } from 'react'
import NationalityPicker from '@/components/NationalityPicker'
import Link from 'next/link'
import { useAdminProperty, AdminTopbar } from '../admin-shell'
import { WalkIcon, PlusIcon, CalendarIcon } from '@/components/kiosk/icons'
import { roomLabel } from '@/lib/room-label'

interface Room {
  id: string
  room_number: string
  floor: number
  type: string
  capacity: number
  price_per_night: number
}

function today() { return new Date().toISOString().slice(0, 10) }
function addDays(date: string, n: number) {
  const d = new Date(date); d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

const TYPE_LABEL: Record<string, string> = {
  private_queen: 'Private Queen',
  private_twin: 'Private Twin',
  mixed_dorm: 'Mixed Dorm',
  female_dorm: 'Female Dorm',
  male_dorm: 'Male Dorm',
}

type Step = 'dates' | 'room' | 'guest' | 'payment' | 'confirm'

export default function WalkInsPage() {
  const { activeId, activeProperty } = useAdminProperty()
  const [step, setStep] = useState<Step>('dates')
  const [rooms, setRooms] = useState<Room[]>([])
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState<{ booking_ref: string; id: string } | null>(null)

  const [checkIn, setCheckIn] = useState(today())
  const [checkOut, setCheckOut] = useState(addDays(today(), 1))
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null)
  const [guestName, setGuestName] = useState('')
  const [guestNat, setGuestNat] = useState('')
  const [guestPhone, setGuestPhone] = useState('')
  const [guestEmail, setGuestEmail] = useState('')
  const [passport, setPassport] = useState('')
  const [numGuests, setNumGuests] = useState(1)
  const [payMethod, setPayMethod] = useState<'cash' | 'promptpay' | 'card'>('cash')
  const [notes, setNotes] = useState('')

  const nights = Math.max(1, Math.round((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / 86400000))
  const total = (selectedRoom?.price_per_night ?? 0) * nights

  useEffect(() => {
    if (!activeId || step !== 'room') return
    setLoading(true)
    fetch(`/api/admin/rooms?property_id=${activeId}`)
      .then(r => r.json())
      .then(d => { setRooms(d.rooms ?? []); setLoading(false) })
      .catch(() => setLoading(false))
  }, [activeId, step])

  async function handleSubmit() {
    if (!activeId || !selectedRoom) return
    setSubmitting(true)
    const res = await fetch('/api/admin/walkins', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        property_id: activeId,
        room_id: selectedRoom.id,
        check_in_date: checkIn,
        check_out_date: checkOut,
        nights,
        room_type: selectedRoom.type,
        num_guests: numGuests,
        total_amount: total,
        paid_amount: total,
        payment_method: payMethod,
        guest_name: guestName,
        nationality: guestNat,
        phone: guestPhone,
        email: guestEmail,
        passport_number: passport,
        internal_notes: notes || null,
      }),
    })
    const data = await res.json()
    setSubmitting(false)
    if (data.booking_ref) setDone(data)
  }

  if (done) {
    return (
      <>
        <AdminTopbar title="Walk-in" />
        <div className="admin-content" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 'calc(100vh - 64px)' }}>
          <div className="admin-card" style={{ padding: 40, textAlign: 'center', maxWidth: 400 }}>
            <div style={{ fontSize: 48, marginBottom: 16 }}>✅</div>
            <div style={{ fontSize: 'var(--fs-title)', fontWeight: 700, marginBottom: 8 }}>Walk-in Created!</div>
            <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-heading)', color: 'var(--sann-terracotta)', marginBottom: 20 }}>{done.booking_ref}</div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <Link href={`/admin/bookings/${done.id}`} className="admin-btn primary" style={{ textDecoration: 'none' }}>View Booking</Link>
              <button className="admin-btn ghost"
                onClick={() => { setDone(null); setStep('dates'); setGuestName(''); setSelectedRoom(null) }}>
                New Walk-in
              </button>
            </div>
          </div>
        </div>
      </>
    )
  }

  const STEPS: Step[] = ['dates', 'room', 'guest', 'payment', 'confirm']
  const stepIdx = STEPS.indexOf(step)

  return (
    <>
      <AdminTopbar title="Walk-in" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>Walk-in booking</h1>
            <div className="sub">Create a booking on the spot</div>
          </div>
        </div>

        {/* Step indicator */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 28, alignItems: 'center' }}>
          {(['Dates', 'Room', 'Guest', 'Payment', 'Confirm'] as string[]).map((label, i) => (
            <React.Fragment key={label}>
              <div style={{
                width: 28, height: 28, borderRadius: '50%',
                background: i <= stepIdx ? 'var(--sann-terracotta)' : 'var(--sann-line)',
                color: i <= stepIdx ? '#fff' : 'var(--sann-muted)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 'var(--fs-caption)', fontWeight: 700, flexShrink: 0,
              }}>{i + 1}</div>
              {/* On a phone all five labels together leave about 10px each and
                  "Dates" comes out five lines tall, so only the step you are
                  on is named — see .wk-step in admin.css. */}
              <span className={`wk-step${i === stepIdx ? ' is-current' : ''}`}
                style={{ fontSize: 'var(--fs-caption)', color: i === stepIdx ? 'var(--sann-ink)' : 'var(--sann-muted)', fontWeight: i === stepIdx ? 600 : 400 }}>{label}</span>
              {i < 4 && <div style={{ flex: 1, height: 1, background: 'var(--sann-line)', minWidth: 12 }} />}
            </React.Fragment>
          ))}
        </div>

        <div className="sann-card" style={{ padding: 28, maxWidth: 560 }}>

          {/* Step 1: Dates */}
          {step === 'dates' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700 }}>Select dates</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                {[['Check-in', checkIn, setCheckIn], ['Check-out', checkOut, setCheckOut]].map(([label, val, setter]) => (
                  <label key={label as string} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 600 }}>{label as string}</span>
                    <input type="date" value={val as string} onChange={e => (setter as (v: string) => void)(e.target.value)}
                      style={{ padding: '9px 12px', border: '1px solid var(--sann-line)', borderRadius: 8, fontSize: 'var(--fs-body)', background: 'var(--sann-bg)', color: 'var(--sann-ink)' }} />
                  </label>
                ))}
              </div>
              <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>{nights} night{nights !== 1 ? 's' : ''}</div>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 120 }}>
                <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 600 }}>No. of Guests</span>
                <input type="number" min={1} max={20} value={numGuests} onChange={e => setNumGuests(Number(e.target.value))}
                  style={{ padding: '9px 12px', border: '1px solid var(--sann-line)', borderRadius: 8, fontSize: 'var(--fs-body)', background: 'var(--sann-bg)', color: 'var(--sann-ink)' }} />
              </label>
              <button className="sann-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setStep('room')}>Next →</button>
            </div>
          )}

          {/* Step 2: Room */}
          {step === 'room' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700 }}>Select room</div>
              {loading ? <div style={{ color: 'var(--sann-muted)' }}>Loading…</div> : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {rooms.map(r => (
                    <div key={r.id} onClick={() => setSelectedRoom(r)}
                      style={{
                        padding: '14px 16px', borderRadius: 10, cursor: 'pointer',
                        border: selectedRoom?.id === r.id ? '2px solid var(--sann-terracotta)' : '1px solid var(--sann-line)',
                        background: selectedRoom?.id === r.id ? '#FEF3F0' : 'var(--sann-bg)',
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      }}>
                      <div>
                        <div style={{ fontWeight: 600 }}>{roomLabel(r.room_number)}</div>
                        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{TYPE_LABEL[r.type] ?? r.type} · {r.capacity} pax</div>
                      </div>
                      <div style={{ fontWeight: 700, color: 'var(--sann-terracotta)' }}>฿{Number(r.price_per_night).toLocaleString()}/n</div>
                    </div>
                  ))}
                </div>
              )}
              {selectedRoom && (
                <div style={{ padding: '10px 14px', background: '#FEF3F0', borderRadius: 8, fontSize: 'var(--fs-small)' }}>
                  Total: <strong>฿{total.toLocaleString()}</strong> ({nights} nights)
                </div>
              )}
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={() => setStep('dates')} style={{ padding: '9px 16px', borderRadius: 8, border: '1px solid var(--sann-line)', background: 'var(--sann-card)', cursor: 'pointer', fontSize: 'var(--fs-small)' }}>← Back</button>
                <button className="sann-btn" disabled={!selectedRoom} onClick={() => setStep('guest')} style={{ opacity: selectedRoom ? 1 : .4 }}>Next →</button>
              </div>
            </div>
          )}

          {/* Step 3: Guest */}
          {step === 'guest' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700 }}>Guest details</div>
              {[
                ['Full name *', 'text', guestName, setGuestName],
                ['Passport / ID', 'text', passport, setPassport],
                ['Phone', 'tel', guestPhone, setGuestPhone],
                ['Email', 'email', guestEmail, setGuestEmail],
              ].map(([label, type, val, setter]) => (
                <label key={label as string} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 600 }}>{label as string}</span>
                  <input type={type as string} value={val as string} onChange={e => (setter as (v: string) => void)(e.target.value)}
                    style={{ padding: '9px 12px', border: '1px solid var(--sann-line)', borderRadius: 8, fontSize: 'var(--fs-body)', background: 'var(--sann-bg)', color: 'var(--sann-ink)' }} />
                </label>
              ))}
              {/* Lifted out of the text-input loop: nationality is a code from
                  a fixed list, not something to be typed. Four spellings of
                  Malaysia in one column is what typing it produced. */}
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 600 }}>Nationality</span>
                <NationalityPicker value={guestNat} onChange={setGuestNat}
                  style={{ padding: '9px 12px', border: '1px solid var(--sann-line)', borderRadius: 8, fontSize: 'var(--fs-body)', background: 'var(--sann-bg)', color: 'var(--sann-ink)' }} />
              </label>
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={() => setStep('room')} style={{ padding: '9px 16px', borderRadius: 8, border: '1px solid var(--sann-line)', background: 'var(--sann-card)', cursor: 'pointer', fontSize: 'var(--fs-small)' }}>← Back</button>
                <button className="sann-btn" disabled={!guestName.trim()} onClick={() => setStep('payment')} style={{ opacity: guestName.trim() ? 1 : .4 }}>Next →</button>
              </div>
            </div>
          )}

          {/* Step 4: Payment */}
          {step === 'payment' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700 }}>Payment</div>
              <div style={{ display: 'flex', gap: 8 }}>
                {(['cash', 'promptpay', 'card'] as const).map(m => (
                  <button key={m} onClick={() => setPayMethod(m)}
                    style={{
                      flex: 1, padding: '10px 8px', borderRadius: 8, cursor: 'pointer', fontSize: 'var(--fs-small)', fontWeight: 600,
                      border: payMethod === m ? '2px solid var(--sann-terracotta)' : '1px solid var(--sann-line)',
                      background: payMethod === m ? 'var(--sann-terracotta)' : 'var(--sann-card)',
                      color: payMethod === m ? '#fff' : 'var(--sann-ink)',
                    }}>
                    {m === 'cash' ? '💵 Cash' : m === 'promptpay' ? '📱 PromptPay' : '💳 Card'}
                  </button>
                ))}
              </div>
              <div style={{ padding: '14px 16px', background: '#FEF3F0', borderRadius: 10, fontSize: 'var(--fs-body)' }}>
                Total due: <strong style={{ color: 'var(--sann-terracotta)', fontSize: 'var(--fs-title)' }}>฿{total.toLocaleString()}</strong>
              </div>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 600 }}>Internal notes (optional)</span>
                <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2}
                  style={{ padding: '9px 12px', border: '1px solid var(--sann-line)', borderRadius: 8, fontSize: 'var(--fs-small)', background: 'var(--sann-bg)', color: 'var(--sann-ink)', resize: 'vertical' }} />
              </label>
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={() => setStep('guest')} style={{ padding: '9px 16px', borderRadius: 8, border: '1px solid var(--sann-line)', background: 'var(--sann-card)', cursor: 'pointer', fontSize: 'var(--fs-small)' }}>← Back</button>
                <button className="sann-btn" onClick={() => setStep('confirm')}>Review →</button>
              </div>
            </div>
          )}

          {/* Step 5: Confirm */}
          {step === 'confirm' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700 }}>Confirm booking</div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', fontSize: 'var(--fs-small)', borderCollapse: 'collapse' }}>
                  <tbody>
                    {[
                      ['Guest', guestName],
                      ['Nationality', guestNat || '—'],
                      ['Passport', passport || '—'],
                      ['Phone', guestPhone || '—'],
                      ['Room', roomLabel(selectedRoom?.room_number).replace('🏠 ', '')],
                      ['Check-in', checkIn],
                      ['Check-out', checkOut],
                      ['Nights', nights],
                      ['Guests', numGuests],
                      ['Payment', payMethod.toUpperCase()],
                      ['Total', `฿${total.toLocaleString()}`],
                    ].map(([k, v]) => (
                      <tr key={k as string} style={{ borderBottom: '1px solid var(--sann-line)' }}>
                        <td style={{ padding: '8px 4px', color: 'var(--sann-muted)', width: '40%' }}>{k}</td>
                        <td style={{ padding: '8px 4px', fontWeight: 500 }}>{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={() => setStep('payment')} style={{ padding: '9px 16px', borderRadius: 8, border: '1px solid var(--sann-line)', background: 'var(--sann-card)', cursor: 'pointer', fontSize: 'var(--fs-small)' }}>← Back</button>
                <button className="sann-btn" disabled={submitting} onClick={handleSubmit} style={{ opacity: submitting ? .6 : 1 }}>
                  {submitting ? 'Creating…' : '✓ Confirm & Create'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
