'use client'
import React, { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { BRAND_NAME } from '@/lib/brand'

interface Agent { id: string; name: string; company_name: string | null; net_rate: number | null }
interface Quote { available: boolean; reason: string | null; nights: number; net_rate: number; varies?: boolean; rooms_total: number; cleaning_fee: number; total: number; min_nights: number }

const fmt = (n: number) => '฿' + n.toLocaleString('en-US', { maximumFractionDigits: 0 })
function ymd(d: Date) { return d.toISOString().slice(0, 10) }
const todayISO = () => ymd(new Date())

// ── i18n ──
type Lang = 'th' | 'en'
const T: Record<Lang, Record<string, string>> = {
  th: {
    book: 'จองห้องพัก', checkin: 'เช็กอิน', checkout: 'เช็กเอาต์', pickDates: 'เลือกวันบนปฏิทิน',
    availFailed: 'โหลดปฏิทินว่างไม่สำเร็จ จึงยังจองไม่ได้ — กรุณารีเฟรชหน้านี้ หรือติดต่อที่พักโดยตรง',
    guests: 'จำนวนผู้เข้าพัก', guestName: 'ชื่อแขก', phone: 'เบอร์โทรแขก', email: 'อีเมลแขก', voucher: 'Voucher No.',
    note: 'หมายเหตุ', confirm: 'ยืนยันการจอง', booking: 'กำลังจอง…', logout: 'ออก',
    nights: 'คืน', cleaning: 'ค่าทำความสะอาด', total: 'รวมทั้งหมด', booked: 'จองแล้ว',
    success: 'จองสำเร็จ!', nextBooking: 'จองห้องถัดไป', selectDates: 'แตะวันที่เริ่ม แล้วแตะวันที่ออก',
    unavailable: 'ช่วงวันที่นี้ถูกจองแล้ว', netFor: 'ราคา Net สำหรับ', optional: '(ถ้ามี)',
    enterGuest: 'กรุณากรอกชื่อแขก', arrival: 'เวลาถึง / คำขอพิเศษ', perNight: '/คืน',
    feeNote: 'ราคาในปฏิทินยังไม่รวมค่าทำความสะอาด',
    review: 'ตรวจสอบรายละเอียดการจอง', edit: '← แก้ไข', confirmBooking: 'ยืนยันการจอง →',
  },
  en: {
    book: 'Book a stay', checkin: 'Check-in', checkout: 'Check-out', pickDates: 'Pick dates on the calendar',
    availFailed: 'The availability calendar could not be loaded, so booking is closed — refresh the page, or contact the property directly',
    guests: 'Number of guests', guestName: 'Guest name', phone: 'Guest phone', email: 'Guest email', voucher: 'Voucher No.',
    note: 'Note', confirm: 'Confirm booking', booking: 'Booking…', logout: 'Logout',
    nights: 'nights', cleaning: 'Cleaning fee', total: 'Total', booked: 'Booked',
    success: 'Booked!', nextBooking: 'Book another room', selectDates: 'Tap check-in, then check-out',
    unavailable: 'These dates are taken', netFor: 'Net rate for', optional: '(optional)',
    enterGuest: 'Please enter guest name', arrival: 'Arrival time / special requests', perNight: '/night',
    feeNote: 'Calendar prices exclude the cleaning fee of',
    review: 'Review booking', edit: '← Edit', confirmBooking: 'Confirm booking →',
  },
}
const fmtDate = (iso: string, l: Lang) => {
  const d = new Date(iso + 'T00:00:00Z')
  return `${d.getUTCDate()} ${MONTHS[l][d.getUTCMonth()]} ${d.getUTCFullYear()}`
}
const DOW: Record<Lang, string[]> = {
  th: ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'],
  en: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'],
}
const MONTHS: Record<Lang, string[]> = {
  th: ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'],
  en: ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],
}

export default function AgentBookPage() {
  const router = useRouter()
  const [lang, setLang] = useState<Lang>('th')
  const tr = T[lang]
  const [agent, setAgent] = useState<Agent | null>(null)
  const [blocked, setBlocked] = useState<Set<string>>(new Set())
  const [rates, setRates] = useState<Record<string, number>>({})
  const [cleaningFee, setCleaningFee] = useState(0)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [review, setReview] = useState(false)
  const [done, setDone] = useState<{ ref: string; total: number; nights: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** True when the calendar could not be loaded. Booking is blocked while it
   *  is set: an unknown calendar must never read as an empty one. */
  const [availFailed, setAvailFailed] = useState(false)
  // calendar
  const today = new Date()
  const [calY, setCalY] = useState(today.getUTCFullYear())
  const [calM, setCalM] = useState(today.getUTCMonth())
  const [checkIn, setCheckIn] = useState<string | null>(null)
  const [checkOut, setCheckOut] = useState<string | null>(null)
  // guest form
  const [form, setForm] = useState({ num_guests: 2, full_name: '', phone: '', email: '', voucher_number: '', note: '' })

  useEffect(() => {
    const saved = (typeof window !== 'undefined' && localStorage.getItem('agent_lang')) as Lang | null
    if (saved === 'en' || saved === 'th') setLang(saved)
    fetch('/api/agent/me')
      .then(r => { if (r.status === 401) { router.push('/agent'); return null } return r.json() })
      .then(d => { if (d?.agent) setAgent(d.agent) })
      .catch(() => router.push('/agent'))
    fetch('/api/agent/availability')
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
      .then(d => {
        setBlocked(new Set(d.unavailable_dates ?? [])); setRates(d.rates ?? {})
        setCleaningFee(d.cleaning_fee ?? 0); setAvailFailed(false)
      })
      .catch(() => setAvailFailed(true))
  }, [router])

  function setLanguage(l: Lang) { setLang(l); try { localStorage.setItem('agent_lang', l) } catch {} }

  // live quote when both dates chosen
  useEffect(() => {
    if (!checkIn || !checkOut || checkOut <= checkIn) { setQuote(null); return }
    let cancelled = false
    fetch(`/api/agent/quote?from=${checkIn}&to=${checkOut}`)
      .then(r => r.json()).then(d => { if (!cancelled) setQuote(d as Quote) }).catch(() => null)
    return () => { cancelled = true }
  }, [checkIn, checkOut])

  // calendar cells
  const cells = useMemo(() => {
    const first = new Date(Date.UTC(calY, calM, 1))
    const daysIn = new Date(Date.UTC(calY, calM + 1, 0)).getUTCDate()
    const arr: (string | null)[] = []
    for (let i = 0; i < first.getUTCDay(); i++) arr.push(null)
    for (let d = 1; d <= daysIn; d++) arr.push(ymd(new Date(Date.UTC(calY, calM, d))))
    while (arr.length % 7) arr.push(null)
    return arr
  }, [calY, calM])

  const inRange = (d: string) => checkIn && checkOut && d >= checkIn && d < checkOut
  // Every NIGHT in [from, to) free? The check-out day itself is not a night.
  function nightsFree(from: string, to: string) {
    let t = new Date(from + 'T00:00:00Z').getTime()
    const end = new Date(to + 'T00:00:00Z').getTime()
    while (t < end) { if (blocked.has(new Date(t).toISOString().slice(0, 10))) return false; t += 86_400_000 }
    return true
  }
  // A booked day can still be a valid CHECK-OUT (turnover day) — you leave that
  // morning while the next guest arrives. Only the nights you sleep must be free.
  const isCheckoutCandidate = (d: string) => !!checkIn && !checkOut && d > checkIn && nightsFree(checkIn, d)
  function clickDay(d: string) {
    if (d < todayISO()) return
    const isBlk = blocked.has(d)
    if (!checkIn || checkOut) { if (isBlk) return; setCheckIn(d); setCheckOut(null); return }
    if (d <= checkIn) { if (isBlk) return; setCheckIn(d); setCheckOut(null); return }
    // d > checkIn → candidate check-out (day itself may be booked; nights must be free)
    if (nightsFree(checkIn, d)) setCheckOut(d)
    else if (!isBlk) { setCheckIn(d); setCheckOut(null) }
  }
  function shiftMonth(n: number) {
    let m = calM + n, y = calY
    if (m < 0) { m = 11; y-- } if (m > 11) { m = 0; y++ }
    setCalM(m); setCalY(y)
  }

  async function logout() { await fetch('/api/agent/logout', { method: 'POST' }); router.push('/agent') }

  // Step 1 — validate then show the review summary
  function openReview(e: React.FormEvent) {
    e.preventDefault(); setError(null)
    if (availFailed) return setError(tr.availFailed)
    if (!checkIn || !checkOut) return setError(tr.pickDates)
    if (!form.full_name.trim()) return setError(tr.enterGuest)
    if (quote && !quote.available) return setError(quote.reason || tr.unavailable)
    setReview(true)
  }

  // Step 2 — confirmed → create the booking
  async function doSubmit() {
    setError(null); setSubmitting(true)
    try {
      const res = await fetch('/api/agent/booking', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          check_in_date: checkIn, check_out_date: checkOut, num_guests: form.num_guests,
          guest: { full_name: form.full_name, phone: form.phone, email: form.email },
          voucher_number: form.voucher_number, note: form.note,
        }),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error ?? 'error')
      setReview(false)
      setDone({ ref: j.booking_ref, total: j.total, nights: j.nights })
    } catch (e) { setError((e as Error).message) }
    finally { setSubmitting(false) }
  }

  if (!agent) return <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: '#8497B0', fontFamily: 'sans-serif' }}>…</div>

  if (done) {
    return (
      <div style={pageBg}>
        <div style={{ ...card, textAlign: 'center', maxWidth: 420 }}>
          <div style={{ fontSize: 46 }}>✅</div>
          <h2 style={{ fontFamily: 'serif', color: '#5C7A4F', margin: '8px 0' }}>{tr.success}</h2>
          <div style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: 'var(--fs-heading)' }}>{done.ref}</div>
          <div style={{ color: '#6B5346', marginTop: 6 }}>{done.nights} {tr.nights} · Net {fmt(done.total)}</div>
          <button style={{ ...btn, marginTop: 20 }} onClick={() => { setDone(null); setCheckIn(null); setCheckOut(null); setForm({ num_guests: 2, full_name: '', phone: '', email: '', voucher_number: '', note: '' }) }}>
            {tr.nextBooking}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div style={pageBg}>
      <div style={{ width: '100%', maxWidth: 480 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, padding: '0 4px' }}>
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/logo.png" alt={BRAND_NAME} style={{ height: 20, width: 'auto', display: 'block', marginBottom: 4 }} />
            <div style={{ fontSize: 'var(--fs-small)', color: '#6B5346' }}>👤 {agent.name}</div>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <div style={{ display: 'flex', border: '1px solid #E2E9F2', borderRadius: 8, overflow: 'hidden' }}>
              {(['th', 'en'] as Lang[]).map(l => (
                <button key={l} onClick={() => setLanguage(l)} style={{ padding: '6px 10px', border: 0, fontSize: 'var(--fs-caption)', fontWeight: 700, cursor: 'pointer', background: lang === l ? '#1774ED' : '#fff', color: lang === l ? '#fff' : '#6B5346' }}>{l.toUpperCase()}</button>
              ))}
            </div>
            <button onClick={logout} style={ghost}>{tr.logout}</button>
          </div>
        </div>

        <form onSubmit={openReview} style={card}>
          <h2 style={{ fontFamily: 'serif', fontSize: 'var(--fs-title)', margin: '0 0 4px' }}>{tr.book}</h2>
          <div style={{ fontSize: 'var(--fs-caption)', color: '#8497B0', marginBottom: 12 }}>{tr.selectDates}</div>

          {/* Calendar */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <button type="button" onClick={() => shiftMonth(-1)} style={navBtn}>‹</button>
            <div style={{ fontWeight: 700 }}>{MONTHS[lang][calM]} {lang === 'th' ? calY + 543 : calY}</div>
            <button type="button" onClick={() => shiftMonth(1)} style={navBtn}>›</button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 3 }}>
            {DOW[lang].map((d, i) => <div key={i} style={{ textAlign: 'center', fontSize: 'var(--fs-micro)', fontWeight: 700, color: i === 0 || i === 6 ? '#1774ED' : '#8497B0', padding: '2px 0' }}>{d}</div>)}
            {cells.map((d, i) => {
              if (!d) return <div key={i} />
              const isPast = d < todayISO()
              const isBlocked = blocked.has(d)
              const canCheckout = isCheckoutCandidate(d)   // booked day usable as check-out
              const isCI = d === checkIn
              const isCO = checkOut && d === checkOut
              const ranged = inRange(d)
              const price = rates[d]
              const dom = Number(d.slice(8, 10))
              const disabled = isPast || (isBlocked && !canCheckout)
              return (
                <button key={d} type="button" disabled={disabled} onClick={() => clickDay(d)}
                  style={{
                    minHeight: 46, border: isCI || isCO ? '2px solid #1774ED' : '1px solid #E2E9F2',
                    background: isPast ? '#F4EFE8' : (isBlocked && !canCheckout) ? '#FBEAEA' : (isCI || isCO || ranged) ? '#FDEBE2' : '#fff',
                    borderRadius: 8, padding: '3px 1px', cursor: disabled ? 'default' : 'pointer',
                    opacity: isPast ? .45 : 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1,
                  }}>
                  <span style={{ fontSize: 'var(--fs-caption)', fontWeight: isCI || isCO ? 800 : 500, color: '#3F2B22' }}>{dom}</span>
                  {(isBlocked && !canCheckout) ? <span style={{ fontSize: 'var(--fs-micro)', color: '#B91C1C', fontWeight: 700 }}>{tr.booked}</span>
                    : (!isBlocked && price != null) ? <span style={{ fontSize: 'var(--fs-micro)', fontFamily: 'monospace', color: '#1774ED' }}>{(price / 1000).toFixed(price % 1000 === 0 ? 0 : 1)}k</span>
                    : null}
                </button>
              )
            })}
          </div>

          {/* Cleaning fee note */}
          {cleaningFee > 0 && (
            <div style={{ fontSize: 'var(--fs-caption)', color: '#8497B0', marginTop: 8, textAlign: 'center' }}>
              * {tr.feeNote} {fmt(cleaningFee)}{lang === 'th' ? '/ครั้ง' : '/stay'}
            </div>
          )}

          {/* Summary */}
          {quote && (
            <div style={{ ...priceBox, ...(quote.available ? {} : { background: '#FEF2F2', borderColor: '#FCA5A5', color: '#B91C1C' }) }}>
              {quote.available ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-small)' }}>
                    <span>{quote.nights} {tr.nights}</span><span>{fmt(quote.rooms_total)}</span>
                  </div>
                  {quote.cleaning_fee > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-small)', marginTop: 4 }}>
                      <span>{tr.cleaning}</span><span>{fmt(quote.cleaning_fee)}</span>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, paddingTop: 8, borderTop: '1px solid #E2E9F2' }}>
                    <b>{tr.total}</b><b style={{ fontSize: 'var(--fs-title)', color: '#1774ED' }}>{fmt(quote.total)}</b>
                  </div>
                </>
              ) : <span>⚠️ {quote.reason}</span>}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 14 }}>
            <L label={tr.guests}><input type="number" min={1} max={12} value={form.num_guests} onChange={e => setForm(f => ({ ...f, num_guests: Number(e.target.value) }))} style={inp} /></L>
            <L label={tr.voucher}><input value={form.voucher_number} onChange={e => setForm(f => ({ ...f, voucher_number: e.target.value }))} style={inp} placeholder={tr.optional} /></L>
          </div>
          <L label={tr.guestName}><input value={form.full_name} onChange={e => setForm(f => ({ ...f, full_name: e.target.value }))} style={inp} /></L>
          <L label={tr.phone}><input value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} style={inp} /></L>
          <L label={tr.email}><input type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} style={inp} placeholder={tr.optional} /></L>
          <L label={tr.note}><input value={form.note} onChange={e => setForm(f => ({ ...f, note: e.target.value }))} style={inp} placeholder={tr.arrival} /></L>

          {/* Said before the agent fills anything in, not after they press
              Confirm — by then they have already chosen dates from a calendar
              that was showing nothing because it failed to load. */}
          {availFailed && (
            <div style={{
              marginTop: 10, padding: '11px 13px', borderRadius: 12, fontSize: 'var(--fs-small)', lineHeight: 1.55,
              background: '#FBEFEA', border: '1px solid #E3BBAA', color: '#0958AE',
            }}>{tr.availFailed}</div>
          )}
          {error && <div style={{ color: '#1774ED', fontSize: 'var(--fs-small)', marginTop: 8 }}>{error}</div>}
          <button type="submit" disabled={availFailed || submitting || !!(quote && !quote.available) || !checkIn || !checkOut} style={{ ...btn, marginTop: 14, opacity: (availFailed || submitting || (quote && !quote.available) || !checkIn || !checkOut) ? .6 : 1 }}>
            {submitting ? tr.booking : tr.confirm}
          </button>
          <div style={{ textAlign: 'center', fontSize: 'var(--fs-caption)', color: '#A99C8C', marginTop: 8 }}>
            {tr.netFor} {agent.company_name || agent.name}
          </div>

          {review && (
            <div onClick={() => !submitting && setReview(false)} style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(0,0,0,.45)', display: 'grid', placeItems: 'center', padding: 16 }}>
              <div onClick={e => e.stopPropagation()} style={{ ...card, maxWidth: 420, width: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
                <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700 }}>{tr.review}</div>
                <div style={{ width: 32, height: 2, background: '#B23D1D66', margin: '6px 0 14px' }} />
                <R label={tr.checkin} value={checkIn ? fmtDate(checkIn, lang) : '—'} />
                <R label={tr.checkout} value={checkOut ? fmtDate(checkOut, lang) : '—'} />
                <R label={tr.guests} value={String(form.num_guests)} />
                <R label={tr.guestName} value={form.full_name} />
                <R label={tr.phone} value={form.phone || '—'} />
                <R label={tr.email} value={form.email || '—'} />
                {form.voucher_number && <R label={tr.voucher} value={form.voucher_number} />}
                {form.note && <R label={tr.note} value={form.note} />}
                {quote && (
                  <div style={{ background: '#F4F7FB', borderRadius: 10, padding: 12, marginTop: 14, fontSize: 'var(--fs-body)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{quote.nights} {tr.nights}</span><span>{fmt(quote.rooms_total)}</span></div>
                    {quote.cleaning_fee > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}><span>{tr.cleaning}</span><span>{fmt(quote.cleaning_fee)}</span></div>}
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #E2E9F2', marginTop: 8, paddingTop: 8, fontWeight: 700, color: '#1774ED' }}><span>{tr.total}</span><span>{fmt(quote.total)}</span></div>
                  </div>
                )}
                {error && <div style={{ color: '#1774ED', fontSize: 'var(--fs-small)', marginTop: 10 }}>{error}</div>}
                <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
                  <button type="button" onClick={() => setReview(false)} disabled={submitting} style={{ flex: 1, padding: 13, border: '1px solid #E2E9F2', borderRadius: 12, background: '#fff', color: '#3F2B22', fontSize: 'var(--fs-body)', fontWeight: 600, cursor: 'pointer', opacity: submitting ? .6 : 1 }}>{tr.edit}</button>
                  <button type="button" onClick={doSubmit} disabled={submitting} style={{ flex: 1, padding: 13, border: 0, borderRadius: 12, background: '#1774ED', color: '#fff', fontSize: 'var(--fs-body)', fontWeight: 700, cursor: 'pointer', opacity: submitting ? .6 : 1 }}>{submitting ? tr.booking : tr.confirmBooking}</button>
                </div>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  )
}

function L({ label, children }: { label: string; children: React.ReactNode }) {
  return <label style={{ display: 'block', marginBottom: 12 }}>
    <span style={{ display: 'block', fontSize: 'var(--fs-caption)', fontWeight: 600, color: '#6B5346', marginBottom: 5 }}>{label}</span>{children}
  </label>
}
function R({ label, value }: { label: string; value: string }) {
  return <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '7px 0', borderTop: '1px solid #F0E7DA', fontSize: 'var(--fs-body)' }}>
    <span style={{ color: '#8B7B6B', flexShrink: 0 }}>{label}</span><span style={{ fontWeight: 600, textAlign: 'right' }}>{value}</span>
  </div>
}
const pageBg: React.CSSProperties = { minHeight: '100vh', background: 'linear-gradient(180deg,#F1F5FA,#EEF2F7)', display: 'grid', placeItems: 'center', padding: 16, fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif', color: '#3F2B22' }
const card: React.CSSProperties = { background: '#fff', borderRadius: 18, padding: 22, border: '1px solid #E2E9F2', boxShadow: '0 12px 36px -12px rgba(13,41,74,.18)' }
const inp: React.CSSProperties = { width: '100%', padding: '10px 12px', border: '1px solid #E2E9F2', borderRadius: 9, fontSize: 'var(--fs-body)', boxSizing: 'border-box', outline: 'none' }
const priceBox: React.CSSProperties = { background: '#FBF5EC', border: '1px solid #E2E9F2', borderRadius: 11, padding: '12px 14px', marginTop: 12 }
const btn: React.CSSProperties = { width: '100%', padding: 14, border: 0, borderRadius: 12, background: '#1774ED', color: '#fff', fontSize: 'var(--fs-heading)', fontWeight: 700, cursor: 'pointer' }
const ghost: React.CSSProperties = { padding: '7px 12px', border: '1px solid #E2E9F2', background: '#fff', borderRadius: 8, fontSize: 'var(--fs-caption)', color: '#6B5346', cursor: 'pointer' }
const navBtn: React.CSSProperties = { width: 34, height: 34, border: '1px solid #E2E9F2', background: '#fff', borderRadius: 8, cursor: 'pointer', fontSize: 16 }
