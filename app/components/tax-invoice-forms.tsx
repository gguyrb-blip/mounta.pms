'use client'
// Tax invoice forms shared by the Tax invoices tab and the booking page:
// issue a tax invoice (optionally from a booking's folio) and correct one with
// a credit note. Both call the same API; the database numbers and locks them.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'

export interface Line { description: string; qty: number; unit_price: number; amount: number }
export interface Doc {
  id: string; kind: 'invoice' | 'credit_note'; doc_no: string; issue_date: string
  booking_id: string | null; booking_ref: string | null
  buyer_name: string; buyer_tax_id: string | null
  subtotal: number; vat_amount: number; total: number
  credited: number; ref_doc_no: string | null; reason: string | null; issued_by: string | null
}
export interface Config {
  enabled: boolean; blocker: string | null; vat_rate: number; prices_include_vat: boolean
  seller: { name: string; address: string; tax_id: string; branch: string }
}
export interface Draft {
  booking: { id: string; ref: string; guest: string }
  lines: Line[]; charged: number; paid: number; invoiced: number
  prior: { id: string; kind: string; doc_no: string; total: number }[]
}

export const money = (n: number) => n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
export const thDate = (d: string) => new Date(d + 'T00:00:00+07:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Bangkok' })
export const thisMonth = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7)

function totalsOf(lines: Line[], rate: number, inclusive: boolean) {
  const gross = r2(lines.reduce((s, l) => s + r2((Number(l.qty) || 0) * (Number(l.unit_price) || 0)), 0))
  if (inclusive) { const sub = r2(gross * 100 / (100 + rate)); return { subtotal: sub, vat: r2(gross - sub), total: gross } }
  const vat = r2(gross * rate / 100)
  return { subtotal: gross, vat, total: r2(gross + vat) }
}

export const card: React.CSSProperties = { background: '#fff', border: '1px solid var(--mt-line)', borderRadius: 14, padding: '16px 18px' }
export const inp: React.CSSProperties = { width: '100%', border: '1px solid var(--mt-line)', borderRadius: 8, padding: '8px 10px', fontSize: 'var(--fs-small)', background: '#fff', fontFamily: 'inherit' }
export const lbl: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 600 }
export const btn: React.CSSProperties = { background: '#fff', border: '1px solid var(--mt-line)', borderRadius: 999, padding: '8px 16px', fontSize: 'var(--fs-small)', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', color: 'var(--mt-ink)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }
export const primary: React.CSSProperties = { ...btn, background: 'var(--mt-ink)', color: '#fff', border: 0 }
export const th: React.CSSProperties = { textAlign: 'left', fontSize: 'var(--fs-caption)', fontWeight: 600, color: 'var(--mt-muted)', padding: '10px 10px', whiteSpace: 'nowrap', borderBottom: '1px solid var(--mt-line)' }
export const td: React.CSSProperties = { padding: '10px 10px', fontSize: 'var(--fs-small)', borderBottom: '1px solid var(--mt-line)', verticalAlign: 'top' }

export function Modal({ title, sub, onClose, footer, children }: { title: string; sub?: string; onClose: () => void; footer?: React.ReactNode; children: React.ReactNode }) {
  // Lock the page behind so a phone scrolls the form, not the list under it.
  // onClose is an inline arrow that changes every render; a ref keeps the
  // effect from re-running and capturing 'hidden' as the value to restore.
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current() }
    document.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = prev; document.removeEventListener('keydown', onKey) }
  }, [])
  return (
    <div className="tf-backdrop" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="tf-panel" onClick={e => e.stopPropagation()}>
        <div className="tf-head">
          <div style={{ minWidth: 0 }}>{sub && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>{sub}</div>}<h2 style={{ margin: 0, fontSize: 20 }}>{title}</h2></div>
          <button onClick={onClose} aria-label="ปิด" className="tf-x">×</button>
        </div>
        <div className="tf-body">{children}</div>
        {footer && <div className="tf-foot">{footer}</div>}
      </div>
    </div>
  )
}

export function IssueForm({ config, bookingId, onClose, onDone }: { config: Config; bookingId: string; onClose: () => void; onDone: (no: string) => void }) {
  const [ref, setRef] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [lines, setLines] = useState<Line[]>([{ description: '', qty: 1, unit_price: 0, amount: 0 }])
  const [company, setCompany] = useState(false)
  const [buyer, setBuyer] = useState({ name: '', address: '', tax_id: '', branch: 'สำนักงานใหญ่' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const fetchDraft = useCallback(async (q: string) => {
    setErr(null)
    const r = await fetch(`/api/admin/tax-invoices/draft?${q}`)
    const d = await r.json()
    if (!r.ok) { setErr(d.error || 'ไม่พบการจอง'); return }
    setDraft(d); setRef(d.booking.ref)
    setBuyer(b => ({ ...b, name: b.name || d.booking.guest }))
    // Already partly invoiced: start from what is left rather than the whole folio.
    const left = r2(d.charged - d.invoiced)
    setLines(d.invoiced > 0 ? [{ description: `ค่าบริการห้องพัก การจอง ${d.booking.ref} (ส่วนที่เหลือ)`, qty: 1, unit_price: left, amount: left }]
      : d.lines.length ? d.lines : [{ description: '', qty: 1, unit_price: 0, amount: 0 }])
  }, [])
  useEffect(() => { if (bookingId) fetchDraft(`booking=${bookingId}`) }, [bookingId, fetchDraft])

  const t = useMemo(() => totalsOf(lines, config.vat_rate, config.prices_include_vat), [lines, config])
  const left = draft ? r2(draft.charged - draft.invoiced) : null
  const over = left !== null && (config.prices_include_vat ? t.total : t.subtotal) > left + 0.005
  const setLine = (i: number, p: Partial<Line>) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...p } : l)))

  async function issue() {
    setErr(null)
    if (!window.confirm(`ออกใบกำกับภาษี ยอด ฿${money(t.total)} ให้ ${buyer.name}?\n\nเมื่อออกแล้วจะได้เลขที่เอกสารทันที และแก้ไขหรือลบไม่ได้ (แก้ได้ด้วยใบลดหนี้เท่านั้น)`)) return
    setBusy(true)
    try {
      const r = await fetch('/api/admin/tax-invoices', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          booking_id: draft?.booking.id ?? null,
          buyer_name: buyer.name, buyer_address: buyer.address,
          buyer_tax_id: company ? buyer.tax_id : '', buyer_branch: company ? buyer.branch : '',
          lines: lines.map(l => ({ ...l, amount: r2(l.qty * l.unit_price) })),
        }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'ออกใบกำกับภาษีไม่สำเร็จ')
      window.open(`/api/admin/tax-invoices/${d.doc.id}/pdf`, '_blank')
      onDone(d.doc.doc_no)
    } catch (e) { setErr(e instanceof Error ? e.message : 'error') } finally { setBusy(false) }
  }

  return (
    <Modal title="ออกใบกำกับภาษี" sub={`${config.seller.name} · เลขประจำตัวผู้เสียภาษี ${config.seller.tax_id}`} onClose={onClose} footer={<>
        <div className="tf-tot">
          {[['มูลค่าก่อน VAT', t.subtotal], [`VAT ${config.vat_rate}%`, t.vat]].map(([k, v]) => (
            <div key={k as string} style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', color: 'var(--mt-muted)' }}><span>{k}</span><span>{money(v as number)}</span></div>
          ))}
          <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--mt-ink)', marginTop: 4, paddingTop: 6, fontWeight: 700, fontSize: 18 }}><span>รวมทั้งสิ้น</span><span>฿{money(t.total)}</span></div>
          {over && <div style={{ color: '#B42335', fontSize: 'var(--fs-caption)', marginTop: 6 }}>ยอดเกินกว่าที่ยังไม่ได้ออกใบกำกับของการจองนี้ (฿{money(left ?? 0)})</div>}
        </div>

        {err && <div style={{ color: '#B42335', fontSize: 'var(--fs-small)' }}>{err}</div>}
        <div className="tf-btns">
          <button style={btn} onClick={onClose}>ยกเลิก</button>
          <button style={{ ...primary, opacity: busy || over || t.total <= 0 || !buyer.name.trim() ? 0.5 : 1 }}
            disabled={busy || over || t.total <= 0 || !buyer.name.trim() || (company && (buyer.tax_id.length !== 13 || !buyer.address.trim()))}
            onClick={issue}>{busy ? 'กำลังออก…' : 'ออกใบกำกับภาษี'}</button>
        </div>
</>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <label style={{ ...lbl, flex: '1 1 220px' }}>เลขที่การจอง (ไม่บังคับ)
            <input value={ref} onChange={e => setRef(e.target.value)} placeholder="เช่น NOWN00021" style={{ ...inp, fontFamily: 'var(--ff-mono)' }}
              onKeyDown={e => { if (e.key === 'Enter' && ref.trim()) fetchDraft(`ref=${encodeURIComponent(ref.trim())}`) }} />
          </label>
          <button style={btn} disabled={!ref.trim()} onClick={() => fetchDraft(`ref=${encodeURIComponent(ref.trim())}`)}>ดึงรายการจาก folio</button>
        </div>
        {draft && (
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', background: 'var(--mt-bg)', borderRadius: 10, padding: '10px 12px', lineHeight: 1.6 }}>
            การจอง <b style={{ fontFamily: 'var(--ff-mono)' }}>{draft.booking.ref}</b> · ค่าใช้จ่ายใน folio ฿{money(draft.charged)} · ชำระแล้ว ฿{money(draft.paid)}
            {draft.invoiced > 0 && <> · ออกใบกำกับไปแล้ว ฿{money(draft.invoiced)} ({draft.prior.map(p => p.doc_no).join(', ')}) · <b>เหลือ ฿{money(left ?? 0)}</b></>}
            {draft.paid + 0.005 < draft.charged && <div style={{ color: '#8A5A12' }}>⚠ การจองนี้ยังชำระไม่ครบ ปกติควรออกใบกำกับภาษีเมื่อได้รับชำระแล้ว</div>}
          </div>
        )}

        <div>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>ผู้ซื้อ</div>
          <div className="tf-seg" role="radiogroup" aria-label="ประเภทผู้ซื้อ">
            <button type="button" role="radio" aria-checked={!company} className={company ? '' : 'on'} onClick={() => setCompany(false)}>บุคคลทั่วไป</button>
            <button type="button" role="radio" aria-checked={company} className={company ? 'on' : ''} onClick={() => setCompany(true)}>บริษัท (มีเลขภาษี)</button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
            <label style={lbl}>ชื่อ{company ? 'บริษัท' : 'ผู้ซื้อ'} *<input value={buyer.name} onChange={e => setBuyer({ ...buyer, name: e.target.value })} style={inp} /></label>
            {company && <label style={lbl}>เลขประจำตัวผู้เสียภาษี (13 หลัก) *<input inputMode="numeric" maxLength={13} value={buyer.tax_id} onChange={e => setBuyer({ ...buyer, tax_id: e.target.value.replace(/\D/g, '') })} style={{ ...inp, fontFamily: 'var(--ff-mono)' }} /></label>}
            {company && <label style={lbl}>สาขา<input value={buyer.branch} onChange={e => setBuyer({ ...buyer, branch: e.target.value })} placeholder="สำนักงานใหญ่ หรือ 00001" style={inp} /></label>}
            <label style={{ ...lbl, gridColumn: '1 / -1' }}>ที่อยู่{company ? ' *' : ''}<textarea rows={2} value={buyer.address} onChange={e => setBuyer({ ...buyer, address: e.target.value })} style={inp} /></label>
          </div>
        </div>

        <div>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>รายการ <span style={{ fontWeight: 400, fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>· ราคา{config.prices_include_vat ? 'รวม' : 'ไม่รวม'} VAT {config.vat_rate}%</span></div>
          <div className="tf-lines">
            {lines.map((l, i) => (
              <div className="tf-line" key={i}>
                <label className="tf-desc">รายการ<input value={l.description} onChange={e => setLine(i, { description: e.target.value })} placeholder="เช่น ค่าห้องพัก" style={inp} /></label>
                <label>จำนวน<input type="number" inputMode="decimal" min={0} step="1" value={l.qty} onChange={e => setLine(i, { qty: Number(e.target.value) })} style={inp} /></label>
                <label>ราคาต่อหน่วย<input type="number" inputMode="decimal" min={0} step="0.01" value={l.unit_price} onChange={e => setLine(i, { unit_price: Number(e.target.value) })} style={inp} /></label>
                <div className="tf-amt"><span>จำนวนเงิน</span><b>{money(r2(l.qty * l.unit_price))}</b></div>
                {lines.length > 1 && <button aria-label="ลบรายการ" className="tf-rm" onClick={() => setLines(ls => ls.filter((_, j) => j !== i))}>×</button>}
              </div>
            ))}
          </div>
          <button style={{ ...btn, marginTop: 8 }} onClick={() => setLines(ls => [...ls, { description: '', qty: 1, unit_price: 0, amount: 0 }])}>+ เพิ่มรายการ</button>
        </div>

      </div>
    </Modal>
  )
}

export function CreditForm({ doc, onClose, onDone }: { doc: Doc; onClose: () => void; onDone: (no: string) => void }) {
  const left = r2(doc.total - doc.credited)
  const [full, setFull] = useState(true)
  const [amount, setAmount] = useState(left)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  async function submit() {
    setErr(null)
    if (!window.confirm(`ออกใบลดหนี้ ฿${money(full ? left : amount)} อ้างถึง ${doc.doc_no}?\n\nใบลดหนี้แก้ไขหรือลบไม่ได้เช่นกัน`)) return
    setBusy(true)
    try {
      const r = await fetch(`/api/admin/tax-invoices/${doc.id}/credit-note`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason, amount: full ? null : amount }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'ออกใบลดหนี้ไม่สำเร็จ')
      window.open(`/api/admin/tax-invoices/${d.doc.id}/pdf`, '_blank')
      onDone(d.doc.doc_no)
    } catch (e) { setErr(e instanceof Error ? e.message : 'error') } finally { setBusy(false) }
  }
  return (
    <Modal title="ออกใบลดหนี้" sub={`อ้างถึง ${doc.doc_no} · ${doc.buyer_name} · ยอดคงเหลือ ฿${money(left)}`} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 'var(--fs-small)' }}>
        <label><input type="radio" checked={full} onChange={() => setFull(true)} /> ยกเลิกทั้งใบ (ลดหนี้ ฿{money(left)})</label>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="radio" checked={!full} onChange={() => setFull(false)} /> ลดหนี้บางส่วน
          <input type="number" min={0.01} max={left} step="0.01" disabled={full} value={amount} onChange={e => setAmount(Number(e.target.value))} style={{ ...inp, width: 160 }} /> บาท (รวม VAT)</label>
        <label style={lbl}>เหตุผลที่ลดหนี้ * <span style={{ fontWeight: 400 }}>(พิมพ์บนใบลดหนี้)</span>
          <input value={reason} onChange={e => setReason(e.target.value)} placeholder="เช่น ออกชื่อผู้ซื้อผิด · ลดราคาค่าห้อง · ยกเลิกบริการ" style={inp} />
        </label>
        <div style={{ color: 'var(--mt-muted)', fontSize: 'var(--fs-caption)', lineHeight: 1.6 }}>
          ถ้าออกชื่อหรือที่อยู่ผู้ซื้อผิด ให้ยกเลิกทั้งใบด้วยใบลดหนี้ แล้วออกใบกำกับภาษีใหม่ที่ถูกต้อง
        </div>
        {err && <div style={{ color: '#B42335' }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button style={btn} onClick={onClose}>ยกเลิก</button>
          <button style={{ ...primary, opacity: busy || !reason.trim() ? 0.5 : 1 }} disabled={busy || !reason.trim() || (!full && !(amount > 0 && amount <= left))} onClick={submit}>{busy ? 'กำลังออก…' : 'ออกใบลดหนี้'}</button>
        </div>
      </div>
    </Modal>
  )
}
