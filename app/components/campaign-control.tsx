'use client'
// The campaign, editable — price, window, weekdays, and the off switch.
//
// Everything here used to be a constant in lib/vouchers.ts, which meant moving
// one date cost two deployments and left the sale open to the public in
// between. This is that, as a form.
//
// TWO THINGS IT IS CAREFUL ABOUT
//
// The master switch is separate from the dates and sits where it can be hit in
// one press, because "stop selling, now" and "the sale runs the 10th to the
// 16th" are different decisions and conflating them loses the window.
//
// And it says, in the panel, that editing changes nothing already sold. Every
// rule travels on the voucher row at purchase, so a price edit cannot reach
// somebody who has already paid — but a form that silently might is a form
// nobody dares touch.
import { useCallback, useEffect, useState } from 'react'

/* eslint-disable @typescript-eslint/no-explicit-any */

const DOWS: [number, string][] = [
  [1, 'จ'], [2, 'อ'], [3, 'พ'], [4, 'พฤ'], [5, 'ศ'], [6, 'ส'], [7, 'อา'],
]

const REASON: Record<string, string> = {
  paused:       'ปิดด้วยสวิตช์',
  payments_off: 'ระบบชำระเงินยังไม่พร้อม',
  not_started:  'ยังไม่ถึงวันเปิดขาย',
  sales_closed: 'ปิดการขายแล้ว',
}

export function CampaignControl({ onChanged }: { onChanged?: () => void }) {
  const [d, setD] = useState<any>(null)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'settings' | 'issue'>('settings')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [f, setF] = useState<any>(null)

  const load = useCallback(async () => {
    const r = await fetch('/api/admin/campaign')
    const j = await r.json().catch(() => ({}))
    if (!r.ok) { setMsg({ ok: false, text: j.error ?? 'โหลดแคมเปญไม่สำเร็จ' }); return }
    setD(j)
    setF({ ...j.campaign })
  }, [])
  useEffect(() => { void load() }, [load])

  if (!d || !f) return null
  const C = d.campaign

  async function patch(body: any, okText: string) {
    setBusy(true); setMsg(null)
    try {
      const r = await fetch('/api/admin/campaign', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setMsg({ ok: false, text: j.error ?? 'บันทึกไม่สำเร็จ' }); return }
      setMsg({ ok: true, text: okText })
      await load(); onChanged?.()
    } catch { setMsg({ ok: false, text: 'เชื่อมต่อไม่สำเร็จ' }) }
    finally { setBusy(false) }
  }

  const liveLabel = d.live.open ? 'เปิดขายอยู่' : (REASON[d.live.reason] ?? 'ปิด')

  return (
    <div className="sann-card" style={{ padding: 0, overflow: 'hidden', marginBottom: 16 }}>

      {/* ── the bar: what the public sees, and the one switch ── */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
        padding: '13px 16px',
      }}>
        <span className={`admin-pill ${d.live.open ? 'checked_in' : 'cancelled'}`}>{liveLabel}</span>
        <span style={{ fontSize: 'var(--fs-small)' }}>
          <b>{C.name}</b>
          <span style={{ color: 'var(--sann-muted)' }}>
            {' · '}฿{C.price} (ปกติ ฿{C.faceValue}){' · '}ขาย {C.salesOpenAt} – {C.salesCloseAt}
          </span>
        </span>

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          {/* One press, reversible, and it never touches the dates. */}
          <button
            className={`sann-btn ${C.enabled ? 'secondary' : ''}`}
            disabled={busy || !d.stored}
            onClick={() => {
              if (C.enabled && !confirm('ปิดการขายเดี๋ยวนี้?\n\nหน้าเว็บจะหยุดรับคำสั่งซื้อทันที วันที่ขายไม่ถูกแก้ เปิดกลับได้ตลอด'))
                return
              void patch({ enabled: !C.enabled }, C.enabled ? 'ปิดการขายแล้ว' : 'เปิดขายแล้ว')
            }}>
            {C.enabled ? 'ปิดการขายเดี๋ยวนี้' : 'เปิดขาย'}
          </button>
          <button className="sann-btn secondary" onClick={() => setOpen(o => !o)}>
            {open ? 'ปิด' : 'ตั้งค่า'}
          </button>
        </div>
      </div>

      {!d.stored && (
        // A form that discards every save is worse than no form. Said here
        // rather than letting the fields look editable.
        <div style={{
          padding: '11px 16px', fontSize: 'var(--fs-caption)', lineHeight: 1.65,
          background: 'var(--sann-warning-soft)', color: 'var(--sann-warning-ink)',
          borderTop: '1px solid var(--sann-line)',
        }}>
          <b>ยังไม่ได้รัน migration 090</b> — ตอนนี้ระบบใช้ค่าที่ฝังมาในโค้ด แก้ในหน้านี้ไม่ได้
          จนกว่าจะรัน SQL ใน Supabase
        </div>
      )}

      {msg && (
        <div style={{
          padding: '10px 16px', fontSize: 'var(--fs-caption)',
          borderTop: '1px solid var(--sann-line)',
          color: msg.ok ? 'var(--sann-success)' : 'var(--sann-danger)',
        }}>{msg.text}</div>
      )}

      {open && (
        <div style={{ borderTop: '1px solid var(--sann-line)', padding: 16 }}>

          <div style={{ display: 'flex', gap: 6, marginBottom: 16 }}>
            {([['settings', 'ตั้งค่าแคมเปญ'], ['issue', 'ออก Voucher เอง']] as const).map(([k, l]) => (
              <button key={k} className="sann-chip" onClick={() => { setTab(k); setMsg(null) }}
                aria-pressed={tab === k}
                style={{
                  cursor: 'pointer', fontWeight: 600,
                  ...(tab === k
                    ? { background: 'var(--sann-ink)', borderColor: 'var(--sann-ink)', color: '#fff' }
                    : { background: 'var(--sann-card)' }),
                }}>{l}</button>
            ))}
          </div>

          {tab === 'settings' ? (
            <>
              <p style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.7, margin: '0 0 16px' }}>
                การแก้ที่นี่มีผลกับ <b>คนที่ซื้อหลังจากนี้</b> เท่านั้น —
                Voucher ที่ขายไปแล้วเก็บเงื่อนไขของตัวเองไว้ในใบนั้น (ราคา วันที่ใช้ได้ วันหมดอายุ)
                จึงไม่มีทางเปลี่ยนสิ่งที่ลูกค้าจ่ายเงินไปแล้ว
              </p>

              <Row>
                <Field label="ชื่อแคมเปญ" wide>
                  <input style={input} value={f.name}
                    onChange={e => setF({ ...f, name: e.target.value })} />
                </Field>
              </Row>
              <Row>
                <Field label="ราคาขาย (บาท)">
                  <input style={input} type="number" min={1} value={f.price}
                    onChange={e => setF({ ...f, price: Number(e.target.value) })} />
                </Field>
                <Field label="ราคาปกติ (บาท)" hint="ใช้คำนวณป้าย “ประหยัด”">
                  <input style={input} type="number" min={1} value={f.faceValue}
                    onChange={e => setF({ ...f, faceValue: Number(e.target.value) })} />
                </Field>
                <Field label="ซื้อได้สูงสุด / คำสั่งซื้อ">
                  <input style={input} type="number" min={1} max={50} value={f.maxPerOrder}
                    onChange={e => setF({ ...f, maxPerOrder: Number(e.target.value) })} />
                </Field>
              </Row>
              <Row>
                <Field label="เปิดขาย">
                  <input style={input} type="date" value={f.salesOpenAt}
                    onChange={e => setF({ ...f, salesOpenAt: e.target.value })} />
                </Field>
                <Field label="ปิดขาย" hint="รวมวันนี้ด้วย">
                  <input style={input} type="date" value={f.salesCloseAt}
                    onChange={e => setF({ ...f, salesCloseAt: e.target.value })} />
                </Field>
                <Field label="ใช้ได้ถึง" hint="วันสุดท้ายที่เริ่มเข้าพักได้">
                  <input style={input} type="date" value={f.expiresOn}
                    onChange={e => setF({ ...f, expiresOn: e.target.value })} />
                </Field>
              </Row>

              <Field label="วันที่เริ่มเข้าพักได้" hint="เลือกวันที่ใช้ Voucher ได้ฟรี">
                <DowPicker value={f.stayDows}
                  onChange={v => setF({ ...f, stayDows: v, surchargeDows: f.surchargeDows.filter((d: number) => !v.includes(d)) })} />
              </Field>
              <Field label="วันที่ใช้ได้เมื่อจ่ายเพิ่ม" hint="เว้นว่างไว้ = ไม่มี">
                <DowPicker value={f.surchargeDows} disabled={f.stayDows}
                  // Clearing the days clears the amount too: a surcharge of
                  // ฿30 attached to no weekday is a number that outlives the
                  // rule it belonged to and confuses whoever reads the row next.
                  onChange={v => setF({ ...f, surchargeDows: v, surcharge: v.length ? f.surcharge : 0 })} />
              </Field>
              {f.surchargeDows.length > 0 && (
                <Field label="จ่ายเพิ่ม (บาท/คืน)">
                  <input style={{ ...input, maxWidth: 160 }} type="number" min={0} value={f.surcharge}
                    onChange={e => setF({ ...f, surcharge: Number(e.target.value) })} />
                </Field>
              )}

              <button className="sann-btn" disabled={busy || !d.stored} style={{ marginTop: 14 }}
                onClick={() => void patch({
                  name: f.name, price: f.price, faceValue: f.faceValue,
                  salesOpenAt: f.salesOpenAt, salesCloseAt: f.salesCloseAt, expiresOn: f.expiresOn,
                  maxPerOrder: f.maxPerOrder,
                  stayDows: f.stayDows, surchargeDows: f.surchargeDows, surcharge: f.surcharge,
                }, 'บันทึกแล้ว — หน้าเว็บอัปเดตภายใน 10 วินาที')}>
                {busy ? 'กำลังบันทึก…' : 'บันทึก'}
              </button>
            </>
          ) : (
            <IssueForm onDone={() => { void load(); onChanged?.() }} price={C.price} />
          )}
        </div>
      )}
    </div>
  )
}

/** Issue vouchers with no payment link — comp, or cash at the desk. */
function IssueForm({ onDone, price }: { onDone: () => void; price: number }) {
  const [v, setV] = useState({ name: '', email: '', phone: '', qty: 1, pricePaid: 0, note: '' })
  const [busy, setBusy] = useState(false)
  const [out, setOut] = useState<any>(null)
  const [err, setErr] = useState<string | null>(null)

  async function issue() {
    if (!confirm(
      `ออก Voucher ${v.qty} ใบให้ ${v.email}\n\n`
      + (v.pricePaid === 0
        ? 'บันทึกเป็นแจกฟรี (เงินเข้า ฿0) และส่งอีเมลให้ทันที'
        : `บันทึกว่ารับเงิน ฿${v.pricePaid} ต่อใบ และส่งอีเมลให้ทันที`))) return
    setBusy(true); setErr(null); setOut(null)
    try {
      const r = await fetch('/api/admin/campaign', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(v),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setErr(j.error ?? 'ออก Voucher ไม่สำเร็จ'); return }
      setOut(j); onDone()
    } catch { setErr('เชื่อมต่อไม่สำเร็จ') }
    finally { setBusy(false) }
  }

  if (out) return (
    <div>
      <p style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-success)', margin: '0 0 10px' }}>
        ออก {out.codes.length} ใบแล้ว · {out.orderRef}
        {out.emailed ? ' · ส่งอีเมลแล้ว' : ''}
      </p>
      {!out.emailed && (
        // The codes exist and work. Only the email failed, and Admin →
        // Vouchers can resend it — so this is a warning, not a failure.
        <p style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-danger)', margin: '0 0 10px', lineHeight: 1.6 }}>
          แต่ <b>ส่งอีเมลไม่สำเร็จ</b>: {out.emailError} — Voucher ใช้ได้แล้ว
          กดปุ่ม “ส่งอีเมลซ้ำ” ในตารางด้านล่างได้เลย
        </p>
      )}
      <div style={{
        fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-small)', lineHeight: 1.9,
        background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)',
        borderRadius: 9, padding: '10px 13px',
      }}>{out.codes.map((c: string) => <div key={c}>{c}</div>)}</div>
      <button className="sann-btn secondary" style={{ marginTop: 12 }}
        onClick={() => { setOut(null); setV({ name: '', email: '', phone: '', qty: 1, pricePaid: 0, note: '' }) }}>
        ออกใบใหม่
      </button>
    </div>
  )

  const ok = v.name.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email.trim())
    && v.qty >= 1 && v.qty <= 20 && v.note.trim()

  return (
    <>
      <p style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.7, margin: '0 0 16px' }}>
        ใช้กับกรณีที่ปุ่มซื้อหน้าเว็บทำไม่ได้ — ขายหน้าเคาน์เตอร์เป็นเงินสด ชดเชยลูกค้า หรือแจก
        Voucher จะ <b>ใช้ได้ทันที</b> และส่งอีเมลฉบับเดียวกับที่ลูกค้าซื้อเองได้รับ
      </p>

      <Row>
        <Field label="ชื่อผู้ถือ" wide>
          <input style={input} value={v.name} onChange={e => setV({ ...v, name: e.target.value })} />
        </Field>
        <Field label="อีเมล" wide hint="รหัสจะถูกส่งไปที่นี่">
          <input style={input} type="email" value={v.email} onChange={e => setV({ ...v, email: e.target.value })} />
        </Field>
      </Row>
      <Row>
        <Field label="เบอร์โทร (ถ้ามี)">
          <input style={input} value={v.phone} onChange={e => setV({ ...v, phone: e.target.value })} />
        </Field>
        <Field label="จำนวน (1–20)">
          <input style={input} type="number" min={1} max={20} value={v.qty}
            onChange={e => setV({ ...v, qty: Number(e.target.value) })} />
        </Field>
        <Field label="รับเงินจริง (บาท/ใบ)" hint="0 = แจกฟรี">
          <input style={input} type="number" min={0} value={v.pricePaid}
            onChange={e => setV({ ...v, pricePaid: Number(e.target.value) })} />
          {v.pricePaid === 0 && (
            <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
              ไม่นับเป็นยอดขาย · ใส่ {price} ถ้าเก็บเงินสดมาแล้ว
            </span>
          )}
        </Field>
      </Row>
      <Field label="เหตุผล" hint="จำเป็น — เก็บไว้ใน log และในใบ Voucher">
        <input style={input} value={v.note} placeholder="เช่น ชดเชยห้องเสียงดัง / ขายหน้าเคาน์เตอร์ เงินสด"
          onChange={e => setV({ ...v, note: e.target.value })} />
      </Field>

      {err && <p style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-danger)', marginTop: 10 }}>{err}</p>}

      <button className="sann-btn" disabled={busy || !ok} style={{ marginTop: 14 }} onClick={issue}>
        {busy ? 'กำลังออก…' : `ออก Voucher ${v.qty} ใบ`}
      </button>
    </>
  )
}

function DowPicker({ value, onChange, disabled = [] }: {
  value: number[]; onChange: (v: number[]) => void; disabled?: number[]
}) {
  return (
    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
      {DOWS.map(([n, label]) => {
        const on = value.includes(n)
        const off = disabled.includes(n)
        return (
          <button key={n} type="button" disabled={off}
            onClick={() => onChange(on ? value.filter(x => x !== n) : [...value, n].sort())}
            style={{
              minWidth: 42, padding: '7px 9px', borderRadius: 8, cursor: off ? 'not-allowed' : 'pointer',
              fontSize: 'var(--fs-caption)', fontWeight: 600, fontFamily: 'inherit',
              border: `1px solid ${on ? 'var(--sann-ink)' : 'var(--sann-line)'}`,
              background: on ? 'var(--sann-ink)' : 'var(--sann-card)',
              color: on ? '#fff' : off ? 'var(--sann-muted)' : 'var(--sann-ink)',
              opacity: off ? .45 : 1,
            }}>{label}</button>
        )
      })}
    </div>
  )
}

const Row = ({ children }: { children: React.ReactNode }) => (
  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>{children}</div>
)

function Field({ label, hint, wide, children }: {
  label: string; hint?: string; wide?: boolean; children: React.ReactNode
}) {
  return (
    <label style={{ flex: wide ? '1 1 220px' : '0 1 170px', minWidth: 140, marginBottom: 12 }}>
      <span style={{ display: 'block', fontSize: 'var(--fs-caption)', fontWeight: 600, marginBottom: 5 }}>
        {label}
      </span>
      {children}
      {hint && (
        <span style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 4 }}>
          {hint}
        </span>
      )}
    </label>
  )
}

const input: React.CSSProperties = {
  width: '100%', padding: '8px 11px', border: '1px solid var(--sann-line)',
  borderRadius: 8, fontSize: 'var(--fs-small)', fontFamily: 'inherit',
  background: 'var(--sann-card)', color: 'var(--sann-ink)',
}
