'use client'
// /voucher/[code] — where a paid voucher becomes a night.
//
// Reached from the link in the confirmation email, or by typing the code on
// the 11.11 page. No login: the code is the credential, and all it can do is
// claim a bed already paid for.
//
// THE CALENDAR IS THE PAGE. Everything else is confirmation. So the rule the
// promotion is sold on — Sunday to Thursday nights — is enforced by the calendar
// itself rather than by an error after the fact: weekend columns are greyed
// for the whole month, which explains the rule without anyone reading it, and
// free beds are printed under each date so nobody picks a night and is then
// told it is full.
import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'

/* eslint-disable @typescript-eslint/no-explicit-any */

const TH_MONTHS = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน',
  'กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม']
const TH_SHORT = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']
const TH_DOW = ['อา','จ','อ','พ','พฤ','ศ','ส']

const iso = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const dowOf = (date: string) => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}
const addDay = (date: string, n: number) => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}
const fmtShort = (date: string) => {
  const [y, m, d] = date.split('-').map(Number)
  return `${TH_DOW[dowOf(date)]} ${d} ${TH_SHORT[m - 1]} ${String(y + 543).slice(-2)}`
}

interface Loaded {
  voucher: {
    code: string; campaign: string; status: string
    nights: number; beds: number
    expiresOn: string; expiresLabel: string; stayDows: number[]
    surchargeDows?: number[]; surcharge?: number
    propertyName: string | null; buyerFirstName: string
    redeemedAt: string | null
  }
  blocker: string | null
  /** HH:MM from the property record; absent from an older API. */
  checkInTime?: string
  checkOutTime?: string
  today?: string
  windowFrom?: string
  windowTo?: string
  month?: string
  beds?: Record<string, number>
}

export default function VoucherPage() {
  const code = String(useParams()?.code ?? '')
  const [d, setD] = useState<Loaded | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [month, setMonth] = useState<string | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [tel, setTel] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ bookingRef: string; checkIn: string; checkOut: string; bed: string;
    balanceDue?: number; payUrl?: string | null; checkinUrl?: string | null } | null>(null)

  const load = useCallback(async (m?: string) => {
    try {
      const r = await fetch(`/api/public/voucher/${encodeURIComponent(code)}${m ? `?month=${m}` : ''}`)
      const j = await r.json()
      if (!r.ok) { setErr(j.error ?? 'ไม่พบรหัส Voucher นี้'); return }
      setD(j); setMonth(j.month ?? null); setErr(null)
    } catch { setErr('เชื่อมต่อไม่สำเร็จ') }
  }, [code])

  useEffect(() => { void load() }, [load])

  async function confirm() {
    if (!sel) return
    setBusy(true); setErr(null)
    try {
      const r = await fetch(`/api/public/voucher/${encodeURIComponent(code)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: sel, guest_name: name, guest_phone: tel }),
      })
      const j = await r.json()
      if (!r.ok) {
        setErr(j.error ?? 'จองไม่สำเร็จ')
        // A night that filled up while the page was open: refresh the counts
        // so the calendar stops offering it.
        if (j.code === 'UNAVAILABLE') { setSel(null); void load(month ?? undefined) }
        return
      }
      setDone(j)
    } catch { setErr('เชื่อมต่อไม่สำเร็จ') }
    finally { setBusy(false) }
  }

  // ── states before the calendar ──────────────────────────────────────
  if (err && !d) return <Shell><Msg bad>{err}</Msg></Shell>
  if (!d) return <Shell><Msg>กำลังโหลด…</Msg></Shell>

  const times = d.checkInTime ?? '15:00'
  const timesOut = d.checkOutTime ?? '11:00'

  if (done) {
    return (
      <Shell>
        <div style={{ textAlign: 'center', padding: '30px 0' }}>
          <div style={{
            width: 66, height: 66, borderRadius: '50%', background: 'var(--sann-success)', color: '#fff',
            fontSize: 32, display: 'flex', alignItems: 'center', justifyContent: 'center',
            margin: '0 auto 16px',
          }}>✓</div>
          <h2 style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-md)', fontWeight: 400 }}>
            จองเรียบร้อย</h2>
          {/* No email is sent on redemption — the route creates the booking and
              tells the desk, and nothing goes to the guest. Saying otherwise
              had people waiting for a message that never came, and with a ฿30
              balance on the screen that matters more than it used to. */}
          <p style={{ color: 'var(--sann-muted)', marginTop: 6, fontSize: 'var(--fs-small)' }}>
            บันทึกเลขการจองนี้ไว้ หรือถ่ายหน้าจอเก็บไว้ได้เลยครับ</p>
          <div style={{
            fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-display-sm)', letterSpacing: '.1em',
            background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)',
            borderRadius: 16, padding: 12, marginTop: 14, fontWeight: 600,
          }}>{done.bookingRef}</div>
        </div>
        <Card>
          <Row k="วันเข้าพัก" v={fmtShort(done.checkIn)} />
          <Row k="เช็คเอาท์" v={fmtShort(done.checkOut)} />
          <Row k="เตียง" v={done.bed} />
          <Row k="Voucher" v={d.voucher.code} mono />
          <Row k="ยอดชำระ"
            v={(done.balanceDue ?? 0) > 0 ? `฿${done.balanceDue} — ค่าคืนวันหยุด` : '฿0 — จ่ายแล้ว'}
            ok={(done.balanceDue ?? 0) === 0} />
        </Card>

        {/* The bed is already held — this is the ฿30, not a gate in front of
            the booking. Said plainly, because a guest who sees an unpaid
            amount after "จองเรียบร้อย" will otherwise assume it failed. */}
        {(done.balanceDue ?? 0) > 0 && (
          <Card>
            <div style={LABEL}>ค่าเข้าพักคืนวันหยุด</div>
            <p style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)', lineHeight: 1.7, margin: '6px 0 12px' }}>
              การจองของท่านยืนยันแล้ว เตียงถูกจองไว้ให้เรียบร้อย
              เหลือค่าเข้าพักคืนวันศุกร์/เสาร์อีก <b style={{ color: 'var(--sann-ink)' }}>฿{done.balanceDue}</b> —
              ชำระตอนนี้ด้วย QR พร้อมเพย์ หรือชำระที่เคาน์เตอร์ตอนเช็คอินก็ได้
            </p>
            {done.payUrl ? (
              <a href={done.payUrl} target="_blank" rel="noreferrer" style={{
                display: 'block', textAlign: 'center', textDecoration: 'none',
                border: 0, borderRadius: 16, padding: 16,
                background: 'var(--sann-terracotta)', color: '#fff',
                fontFamily: 'inherit', fontSize: 'var(--fs-heading)', fontWeight: 600,
              }}>ชำระ ฿{done.balanceDue} ด้วย QR พร้อมเพย์</a>
            ) : (
              <Msg>สร้างลิงก์ชำระเงินไม่สำเร็จ — ชำระที่เคาน์เตอร์ตอนเช็คอินได้เลยครับ</Msg>
            )}
          </Card>
        )}

        {/* Staying tonight: the email that normally invites them to check in
            online goes out the day before, so it never will for this booking.
            The link is here instead — and the door code comes from it. */}
        {done.checkinUrl && (
          <Card>
            <div style={LABEL}>เข้าพักคืนนี้</div>
            <p style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)', lineHeight: 1.7, margin: '6px 0 12px' }}>
              เช็คอินออนไลน์ได้เลยตอนนี้ ไม่ต้องรออีเมล — รหัสประตูจะแสดงเมื่อเช็คอินเสร็จ
            </p>
            <a href={done.checkinUrl} target="_blank" rel="noreferrer" style={{
              display: 'block', textAlign: 'center', textDecoration: 'none',
              border: 0, borderRadius: 16, padding: 16,
              background: 'var(--sann-terracotta)', color: '#fff',
              fontFamily: 'inherit', fontSize: 'var(--fs-heading)', fontWeight: 600,
            }}>เช็คอินออนไลน์</a>
          </Card>
        )}

        <p style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', textAlign: 'center', marginTop: 18, lineHeight: 1.7 }}>
          เช็คอิน {times} · เช็คเอาท์ {timesOut}
          {!done.checkinUrl && <><br />รหัสประตูจะส่งให้ก่อนวันเข้าพัก</>}
        </p>
      </Shell>
    )
  }

  if (d.blocker) {
    return (
      <Shell>
        <Ticket v={d.voucher} />
        <Msg bad>{d.blocker}</Msg>
        {d.voucher.status === 'redeemed' && (
          <p style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', textAlign: 'center', marginTop: 12 }}>
            หากต้องการเปลี่ยนวันเข้าพัก กรุณาติดต่อที่พักโดยตรง
          </p>
        )}
      </Shell>
    )
  }

  // ── the calendar ────────────────────────────────────────────────────
  const m = month ?? d.month ?? (d.windowFrom ?? '').slice(0, 7)
  const [my, mm] = m.split('-').map(Number)
  const daysInMonth = new Date(Date.UTC(my, mm, 0)).getUTCDate()
  const lead = (new Date(Date.UTC(my, mm - 1, 1)).getUTCDay() + 6) % 7
  const beds = d.beds ?? {}
  const canGoPrev = m > (d.windowFrom ?? '').slice(0, 7)
  const canGoNext = m < (d.windowTo ?? '').slice(0, 7)

  const ready = !!sel && name.trim().split(/\s+/).filter(Boolean).length >= 2

  // The surcharge rule, and what the chosen night costs under it.
  const extra = Number(d.voucher.surcharge) || 0
  const dowIso = (date: string) => (dowOf(date) === 0 ? 7 : dowOf(date))
  const selExtra = sel && extra > 0 && (d.voucher.surchargeDows ?? []).includes(dowIso(sel)) ? extra : 0

  return (
    <Shell>
      <Ticket v={d.voucher} />

      <Card>
        <h2 style={H2}>เลือกวันเข้าพัก</h2>
        <p style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)', marginBottom: 14 }}>
          เลือกได้เฉพาะคืน <b style={{ color: 'var(--sann-ink)' }}>
            {d.voucher.stayDows.map(n => TH_DOW[n % 7]).join(' ')}
          </b> ตามเงื่อนไขโปรโมชั่น
          {extra > 0 && (
            <> · คืนวัน<b style={{ color: 'var(--sann-ink)' }}>
              {(d.voucher.surchargeDows ?? []).map(n => TH_DOW[n % 7]).join(' ')}
            </b> เลือกได้ โดยชำระเพิ่ม <b style={{ color: 'var(--sann-ink)' }}>฿{extra}</b></>
          )}
        </p>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <NavBtn disabled={!canGoPrev} onClick={() => { const p = addMonth(m, -1); setMonth(p); void load(p) }}>‹</NavBtn>
          <strong style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-sm)', fontWeight: 400 }}>
            {TH_MONTHS[mm - 1]} {my + 543}
          </strong>
          <NavBtn disabled={!canGoNext} onClick={() => { const nx = addMonth(m, 1); setMonth(nx); void load(nx) }}>›</NavBtn>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 3, marginBottom: 5 }}>
          {['จ','อ','พ','พฤ','ศ','ส','อา'].map((x, i) => (
            <span key={x} style={{
              textAlign: 'center', fontSize: 'var(--fs-micro)', fontWeight: 700, padding: '3px 0',
              color: i > 3 ? 'var(--sann-line)' : 'var(--sann-muted)',
            }}>{x}</span>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 3 }}>
          {Array.from({ length: lead }, (_, i) => <span key={`p${i}`} />)}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const date = iso(my, mm, i + 1)
            const dow = dowOf(date) === 0 ? 7 : dowOf(date)
            const paysExtra = extra > 0 && (d.voucher.surchargeDows ?? []).includes(dow)
            const inWindow = (d.voucher.stayDows.includes(dow) || paysExtra)
              && date >= (d.windowFrom ?? '') && date <= (d.windowTo ?? '')
            const free = beds[date]
            // -1 means the availability lookup failed. Showing it as open is
            // deliberate: the POST re-checks, and refusing a night we simply
            // could not read would lose a redemption for no reason.
            const full = inWindow && free === 0
            const on = sel === date
            return (
              <button key={date} type="button" disabled={!inWindow || full}
                onClick={() => setSel(date)}
                aria-label={`${i + 1} ${TH_MONTHS[mm - 1]}${full ? ' — เต็ม' : free > 0 ? ` — ว่าง ${free} เตียง` : ''}`}
                style={{
                  aspectRatio: '1', border: 0, borderRadius: 11, fontFamily: 'inherit', fontSize: 'var(--fs-body)',
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2,
                  cursor: inWindow && !full ? 'pointer' : 'default',
                  ...(on ? { background: 'var(--sann-terracotta)', color: '#fff', fontWeight: 600 }
                    : full ? { color: 'var(--sann-muted)', border: '1px solid var(--sann-line)',
                        background: 'repeating-linear-gradient(-45deg,transparent,transparent 4px,var(--sann-bg-2) 4px,var(--sann-bg-2) 8px)' }
                    : inWindow ? { background: 'var(--sann-card)', border: '1px solid var(--sann-line)', fontWeight: 600, color: 'var(--sann-ink)' }
                    : { background: 'transparent', color: 'var(--sann-line)' }),
                }}>
                <span>{i + 1}</span>
                {inWindow && free > 0 && (
                  // On a surcharged night the price is the thing to know, not
                  // the bed count: the count is what makes the day pickable,
                  // the ฿30 is what makes it a decision.
                  <span style={{
                    fontSize: 9, lineHeight: 1, fontWeight: 700,
                    color: on ? 'rgba(255,255,255,.9)'
                      : paysExtra ? 'var(--sann-warning-ink, #845D1E)' : 'var(--sann-success)',
                  }}>
                    {paysExtra ? `+฿${extra}` : `${free} เตียง`}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </Card>

      <Card>
        <div style={LABEL}>การจองของท่าน</div>
        <Row k="วันเข้าพัก" v={sel ? fmtShort(sel) : '— เลือกวันก่อน —'} />
        <Row k="เช็คเอาท์" v={sel ? fmtShort(addDay(sel, 1)) : '—'} />
        <Row k="ห้อง" v="ดอร์มชาย · 1 เตียง" />
        <Row k="ชำระเพิ่ม"
          v={selExtra > 0 ? `฿${selExtra} — คืนวัน${TH_DOW[(dowIso(sel!)) % 7]}` : '฿0 — จ่ายแล้ว'}
          ok={selExtra === 0} bold />

        <Field label="ชื่อผู้เข้าพัก" id="g-name">
          <input id="g-name" value={name} onChange={e => setName(e.target.value)}
            placeholder="ชื่อ และ นามสกุล" autoComplete="name" style={INPUT} />
        </Field>
        <Field label="เบอร์โทร" id="g-tel">
          <input id="g-tel" value={tel} onChange={e => setTel(e.target.value)}
            type="tel" inputMode="numeric" placeholder="08x-xxx-xxxx" autoComplete="tel" style={INPUT} />
        </Field>

        {err && <Msg bad>{err}</Msg>}

        <button onClick={confirm} disabled={!ready || busy} style={{
          width: '100%', border: 0, borderRadius: 16, padding: 16, marginTop: 14,
          fontFamily: 'inherit', fontSize: 'var(--fs-heading)', fontWeight: 600,
          cursor: ready && !busy ? 'pointer' : 'default',
          background: ready && !busy ? 'var(--sann-terracotta)' : 'var(--sann-line)',
          color: ready && !busy ? '#fff' : 'var(--sann-muted)',
        }}>
          {busy ? 'กำลังจอง…' : !sel ? 'เลือกวันเข้าพักก่อน' : !name.trim() ? 'กรอกชื่อผู้เข้าพัก' : 'ยืนยันการจอง'}
        </button>
      </Card>

      <p style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', textAlign: 'center', marginTop: 16, lineHeight: 1.7 }}>
        เช็คอิน {times} · เช็คเอาท์ {timesOut}<br />
        รหัสประตูและรายละเอียดจะส่งให้ทางอีเมลก่อนวันเข้าพัก
      </p>
    </Shell>
  )
}

function addMonth(m: string, by: number) {
  const [y, mm] = m.split('-').map(Number)
  const d = new Date(Date.UTC(y, mm - 1 + by, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

// ── small pieces ──────────────────────────────────────────────────────

const H2: React.CSSProperties = {
  fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-title)', fontWeight: 400, marginBottom: 10,
}
const LABEL: React.CSSProperties = {
  fontSize: 'var(--fs-micro)', letterSpacing: '.14em', textTransform: 'uppercase',
  color: 'var(--sann-muted)', fontWeight: 700, marginBottom: 8,
}
const INPUT: React.CSSProperties = {
  width: '100%', padding: '12px 13px', borderRadius: 16, fontFamily: 'inherit', fontSize: 'var(--fs-body)',
  border: '1px solid var(--sann-line)', background: 'var(--sann-card)', color: 'var(--sann-ink)',
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main style={{ background: 'var(--sann-bg)', minHeight: '100vh' }}>
      <div style={{ maxWidth: 460, margin: '0 auto', padding: '18px 16px 60px' }}>{children}</div>
    </main>
  )
}

function Card({ children }: { children: React.ReactNode }) {
  return <div style={{
    background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 20,
    padding: 18, marginTop: 14,
  }}>{children}</div>
}

function Ticket({ v }: { v: Loaded['voucher'] }) {
  return (
    <div style={{
      background: 'linear-gradient(135deg,var(--sann-terracotta),var(--sann-terracotta-2))', color: '#fff', borderRadius: 20,
      padding: 20, position: 'relative', overflow: 'hidden',
    }}>
      <div style={{ fontSize: 'var(--fs-micro)', letterSpacing: '.24em', textTransform: 'uppercase', opacity: .75, fontWeight: 700 }}>
        {v.campaign} Voucher · Dorm Bed
      </div>
      <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 26, letterSpacing: '.14em', margin: '7px 0 2px', fontWeight: 600 }}>
        {v.code}
      </div>
      <div style={{ fontSize: 'var(--fs-small)', opacity: .9 }}>{v.beds} เตียง {v.nights} คืน · ห้องดอร์มชาย</div>
      <div style={{ borderTop: '1.5px dashed rgba(255,255,255,.35)', margin: '15px 0 12px' }} />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 'var(--fs-micro)', fontWeight: 700, background: 'rgba(255,255,255,.18)', padding: '4px 11px', borderRadius: 999 }}>
          {v.status === 'active' ? '● ยังไม่ได้ใช้' : v.status === 'redeemed' ? '✓ ใช้แล้ว' : '· ' + v.status}
        </span>
        <span style={{ fontSize: 'var(--fs-caption)', opacity: .85 }}>หมดอายุ {v.expiresLabel}</span>
      </div>
    </div>
  )
}

function Row({ k, v, ok, bold, mono }: { k: string; v: string; ok?: boolean; bold?: boolean; mono?: boolean }) {
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', gap: 12, padding: '7px 0',
      fontSize: bold ? 16 : 14, fontWeight: bold ? 600 : 400,
      ...(bold ? { borderTop: '1px solid var(--sann-line)', marginTop: 6, paddingTop: 12 } : {}),
    }}>
      <span style={{ color: 'var(--sann-muted)' }}>{k}</span>
      <b style={{ color: ok ? 'var(--sann-success)' : 'var(--sann-ink)', fontWeight: 600, ...(mono ? { fontFamily: 'var(--ff-mono)' } : {}) }}>{v}</b>
    </div>
  )
}

function Field({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div style={{ marginTop: 12 }}>
      <label htmlFor={id} style={{ display: 'block', fontSize: 'var(--fs-caption)', fontWeight: 600, marginBottom: 5 }}>{label}</label>
      {children}
    </div>
  )
}

function NavBtn({ children, disabled, onClick }: { children: React.ReactNode; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} style={{
      width: 32, height: 32, borderRadius: '50%', border: '1px solid var(--sann-line)',
      background: 'var(--sann-card)', color: 'var(--sann-ink)', fontFamily: 'inherit', fontSize: 'var(--fs-body)',
      cursor: disabled ? 'default' : 'pointer', opacity: disabled ? .3 : 1,
    }}>{children}</button>
  )
}

function Msg({ children, bad }: { children: React.ReactNode; bad?: boolean }) {
  return <div style={{
    fontSize: 'var(--fs-small)', textAlign: 'center', marginTop: 12, padding: '11px 13px', borderRadius: 14,
    color: bad ? 'var(--sann-danger)' : 'var(--sann-muted)',
    background: bad ? 'var(--sann-bg-2)' : 'transparent',
    border: bad ? '1px solid var(--sann-danger)' : 0,
  }}>{children}</div>
}
