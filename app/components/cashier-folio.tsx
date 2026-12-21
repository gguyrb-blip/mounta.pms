'use client'
// CashierFolio — per-booking guest folio (Phase 1): charges ↔ settlements ↔ balance.
// Add extra charges (early check-in, minibar…) and settle against a method
// (cash / bank transfer + slip / City Ledger). Cash & bank settlements post to Cash Flow.
import { openFileAfter } from '@/lib/open-file'
import { shrinkForUpload, tooBig } from '@/lib/photo-shrink'
import React, { useCallback, useEffect, useState } from 'react'
import { ActionSheet, ActionGroup, ActionRow, SheetIcon } from '@/components/action-sheet'

interface Txn { id: string; posted_date: string; kind: 'charge' | 'settlement'; type: string; description: string | null; amount: number; slip_url: string | null; note: string | null }
interface Voided { kind: string; type: string; amount: number; description?: string | null; reason: string; voided_at: string; voided_by: string | null }
interface Folio { transactions: Txn[]; voided?: Voided[]; charges_total: number; settlements_total: number; balance: number }

const CHARGE_TYPES: [string, string][] = [
  ['room', 'ค่าห้อง'], ['early_checkin', 'เช็คอินก่อนเวลา'], ['late_checkout', 'เช็คเอาต์สาย'],
  ['extra_bed', 'เตียงเสริม'], ['extra_person', 'คนเพิ่ม'], ['cleaning', 'ค่าทำความสะอาด'],
  ['reserved_parking', 'ค่าที่จอดรถ'],
  ['minibar', 'มินิบาร์'], ['laundry', 'ซักรีด'], ['damage', 'ค่าเสียหาย'], ['misc', 'อื่นๆ'],
]
const SETTLE_TYPES: [string, string][] = [
  ['cash', 'เงินสด'], ['bank_transfer', 'โอนเข้าบัญชี (แนบสลิป)'],
  // Paid by the guest, not yet received by us — the gateway settles on its own
  // payout cycle, so it sits in City Ledger · ค้างรับ like OTA credit.
  ['beam', 'Beam (รอรับโอน)'], ['city_ledger', 'City Ledger (OTA)'],
  // Posted by a voucher redemption, never chosen by hand — the money was
  // banked when the voucher was sold, so it is cash in hand, not a gateway
  // balance. It is in this list so the folio prints a name rather than a key.
  ['voucher', 'Voucher (ชำระแล้วตอนซื้อ)'], ['other', 'อื่นๆ'],
]
const LABELS: Record<string, string> = Object.fromEntries([...CHARGE_TYPES, ...SETTLE_TYPES])
// The same names without the form's hints, for reading a line back.
const SHOW: Record<string, string> = { ...LABELS, bank_transfer: 'โอนเข้าบัญชี', beam: 'Beam' }
const THB = (n: number) => '฿' + (Math.round(n * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })
const inp: React.CSSProperties = { width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid var(--sann-line)', fontSize: 'var(--fs-body)', fontFamily: 'inherit', color: 'var(--sann-ink)', background: '#fff', boxSizing: 'border-box' }
const lbl: React.CSSProperties = { fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 600, marginBottom: 5, display: 'block' }

export default function CashierFolio({ bookingId, bookingRef, onBalance }: { bookingId: string; bookingRef: string; onBalance?: (balance: number) => void }) {
  const [folio, setFolio] = useState<Folio | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [modal, setModal] = useState<null | 'charge' | 'settle'>(null)
  const [saving, setSaving] = useState(false)
  // charge form
  const [cType, setCType] = useState('misc'); const [cAmt, setCAmt] = useState(''); const [cDesc, setCDesc] = useState('')
  // settlement form
  const [sType, setSType] = useState('bank_transfer'); const [sAmt, setSAmt] = useState(''); const [sNote, setSNote] = useState(''); const [sSlip, setSSlip] = useState<File | null>(null)
  const [sDate, setSDate] = useState(() => new Date().toISOString().slice(0, 10))

  const load = useCallback(async () => {
    setLoading(true)
    try { const r = await fetch(`/api/admin/bookings/${bookingId}/folio`); const j = await r.json(); if (!r.ok) throw new Error(j.error || 'error'); setFolio(j) }
    catch (e) { setErr((e as Error).message) } finally { setLoading(false) }
  }, [bookingId])
  useEffect(() => { load() }, [load])
  // Surface the balance to the parent (so it can gate a Check-out button, etc.)
  useEffect(() => { if (folio && onBalance) onBalance(folio.balance) }, [folio, onBalance])

  function openCharge() { setErr(''); setCType('misc'); setCAmt(''); setCDesc(''); setModal('charge') }
  function openSettle() { setErr(''); setSType('bank_transfer'); setSAmt(folio && folio.balance > 0 ? String(folio.balance) : ''); setSNote(''); setSSlip(null); setSDate(new Date().toISOString().slice(0, 10)); setModal('settle') }

  async function submitCharge() {
    const amount = Number(cAmt); if (!(amount > 0)) { setErr('กรอกจำนวนเงิน'); return }
    setSaving(true); setErr('')
    try {
      const r = await fetch(`/api/admin/bookings/${bookingId}/folio`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'charge', type: cType, amount, description: cDesc || null }) })
      const j = await r.json(); if (!r.ok) throw new Error(j.error || 'error'); setFolio(j); setModal(null)
    } catch (e) { setErr((e as Error).message) } finally { setSaving(false) }
  }
  async function submitSettle() {
    const amount = Number(sAmt); if (!(amount > 0)) { setErr('กรอกจำนวนเงิน'); return }
    setSaving(true); setErr('')
    try {
      let slip_url: string | null = null
      if (sSlip) {
        const blob = await shrinkForUpload(sSlip)
        if (tooBig(blob)) throw new Error('ไฟล์สลิปใหญ่เกินไป (เกิน 4 MB) — ลองถ่ายรูปแทนการแนบ PDF')
        const fd = new FormData(); fd.append('file', blob, sSlip.name)
        const ur = await fetch('/api/admin/expenses/receipt', { method: 'POST', body: fd })
        const uj = await ur.json().catch(() => ({})); if (!ur.ok) throw new Error(uj.error || 'อัปโหลดสลิปไม่สำเร็จ'); slip_url = uj.path
      }
      const r = await fetch(`/api/admin/bookings/${bookingId}/folio`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'settlement', type: sType, amount, note: sNote || null, slip_url, posted_date: sDate }) })
      const j = await r.json(); if (!r.ok) throw new Error(j.error || 'error'); setFolio(j); setModal(null)
    } catch (e) { setErr((e as Error).message) } finally { setSaving(false) }
  }
  function viewSlip(path: string) {
    openFileAfter(fetch(`/api/admin/expenses/receipt?path=${encodeURIComponent(path)}`).then(r => r.json()).then(j => j.url))
  }
  // Taking a line off asks why, and keeps what it was (see the folio route).
  const [voidTxn, setVoidTxn] = useState<Txn | null>(null)
  const [voidReason, setVoidReason] = useState('')
  async function submitVoid() {
    if (!voidTxn) return
    if (!voidReason.trim()) { setErr('กรุณาระบุเหตุผล'); return }
    setSaving(true); setErr('')
    try {
      const r = await fetch(`/api/admin/bookings/${bookingId}/folio?txn_id=${voidTxn.id}&reason=${encodeURIComponent(voidReason.trim())}`, { method: 'DELETE' })
      const j = await r.json(); if (!r.ok) throw new Error(j.error || 'ยกเลิกไม่สำเร็จ'); setFolio(j); setVoidTxn(null)
    } catch (e) { setErr((e as Error).message) } finally { setSaving(false) }
  }

  // The guest's copy: the folio PDF in Thai or English, to view, save or email.
  const [docsOpen, setDocsOpen] = useState(false)
  const [docLang, setDocLang] = useState<'th' | 'en'>('th')
  const [mailing, setMailing] = useState(false)
  const [mailMsg, setMailMsg] = useState('')
  async function emailFolio() {
    const email = (prompt('ส่งใบ Folio ไปที่อีเมล (เว้นว่าง = อีเมลในข้อมูลผู้เข้าพัก)') ?? null)
    if (email === null) return
    setMailing(true); setMailMsg('')
    try {
      const r = await fetch(`/api/admin/bookings/${bookingId}/folio-email`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lang: docLang, email: email.trim() || null }) })
      const j = await r.json().catch(() => ({}))
      setMailMsg(r.ok ? `ส่งใบ Folio ไปที่ ${j.to} แล้ว` : (j.error || 'ส่งไม่สำเร็จ'))
    } catch { setMailMsg('เชื่อมต่อไม่สำเร็จ') } finally { setMailing(false) }
  }

  const bal = folio?.balance ?? 0
  const balSettled = Math.abs(bal) < 0.005
  const tone = balSettled ? 'ok' : bal > 0 ? 'due' : 'credit'
  const balTag = balSettled ? 'ชำระครบแล้ว' : bal > 0 ? 'ค้างชำระ' : 'ชำระเกิน'
  const paidPct = folio && folio.charges_total > 0 ? Math.min(100, Math.round((folio.settlements_total / folio.charges_total) * 100)) : (balSettled ? 100 : 0)
  // Lines grouped under their day, the way the desk remembers them.
  const days: [string, Txn[]][] = []
  for (const t of folio?.transactions ?? []) {
    const last = days[days.length - 1]
    if (last && last[0] === t.posted_date) last[1].push(t); else days.push([t.posted_date, [t]])
  }
  const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('th-TH', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })

  return (
    <div className="admin-card folio" style={{ padding: '20px 22px' }}>
      <div className="folio-head">
        <div className="folio-eyebrow">Folio · {bookingRef}</div>
        <span className={`folio-tag is-${tone}`}>{balTag}</span>
      </div>

      {loading && !folio ? <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>กำลังโหลด…</div> : (
        <>
          <div className="folio-balance">
            <div>
              <div className="folio-k">{tone === 'credit' ? 'ยอดเครดิต (ชำระเกิน)' : 'ยอดคงเหลือ'}</div>
              <div className={`folio-amt is-${tone}`}>{THB(Math.abs(bal))}</div>
            </div>
          </div>
          <div className="folio-bar" role="img" aria-label={`ชำระแล้ว ${paidPct}%`}><i style={{ width: `${paidPct}%` }} /></div>
          <div className="folio-tiles">
            <div><span>ค่าใช้จ่ายรวม</span><b>{THB(folio?.charges_total ?? 0)}</b></div>
            <div><span>ชำระแล้ว</span><b className="is-ok">{THB(folio?.settlements_total ?? 0)}</b></div>
          </div>
          <div className="folio-acts">
            <button type="button" className="folio-btn" onClick={openCharge}><FolioIcon name="plus" /> ค่าใช้จ่าย</button>
            <button type="button" className="folio-btn is-primary" onClick={openSettle}><FolioIcon name="cash" /> รับชำระ</button>
            <button type="button" className="folio-btn" onClick={() => { setMailMsg(''); setDocsOpen(true) }}><FolioIcon name="doc" /> ใบ Folio</button>
          </div>

          {err && !modal && !voidTxn && <div className="folio-err">{err}</div>}

          {folio && folio.transactions.length === 0 && (
            <div className="folio-empty">ยังไม่มีรายการ · ค่าห้องจะลงให้อัตโนมัติเมื่อปิดรอบวัน (Night audit) · เพิ่มค่าใช้จ่ายหรือรับชำระได้เลย</div>
          )}
          {days.length > 0 && (
            <div className="folio-list">
              {days.map(([d, rows]) => (
                <div key={d}>
                  <div className="folio-day">{dayLabel(d)}</div>
                  {rows.map(t => {
                    const pay = t.kind === 'settlement'
                    return (
                      <div key={t.id} className="folio-row">
                        <span className={`folio-ico${pay ? ' is-pay' : ''}`} aria-hidden><FolioIcon name={pay ? 'check' : iconFor(t.type)} /></span>
                        <span className="folio-text">
                          <span className="folio-t">{pay ? `ชำระ · ${SHOW[t.type] ?? t.type}` : (SHOW[t.type] ?? t.type)}{t.description ? ` · ${t.description}` : ''}</span>
                          {(t.note || t.slip_url) && (
                            <span className="folio-s">
                              {t.note}
                              {t.slip_url && <button type="button" className="folio-link" onClick={() => viewSlip(t.slip_url!)}><FolioIcon name="clip" size={13} /> ดูสลิป</button>}
                            </span>
                          )}
                        </span>
                        <span className={`folio-a${pay ? ' is-ok' : ''}`}>{pay ? '−' : ''}{THB(t.amount)}</span>
                        <button type="button" className="folio-x" onClick={() => { setErr(''); setVoidReason(''); setVoidTxn(t) }} aria-label="ยกเลิกรายการนี้" title="ยกเลิกรายการ (ลงผิด)"><FolioIcon name="x" size={15} /></button>
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          )}

          {(folio?.voided?.length ?? 0) > 0 && (
            <details className="folio-voided">
              <summary>รายการที่ยกเลิกแล้ว ({folio!.voided!.length})</summary>
              {folio!.voided!.map((v, i) => (
                <div key={i} className="folio-row is-void">
                  <span className="folio-ico" aria-hidden><FolioIcon name="x" /></span>
                  <span className="folio-text">
                    <span className="folio-t"><s>{v.kind === 'settlement' ? `ชำระ · ${SHOW[v.type] ?? v.type}` : (SHOW[v.type] ?? v.type)}{v.description ? ` · ${v.description}` : ''}</s></span>
                    <span className="folio-s">เหตุผล: {v.reason} · {v.voided_by ?? '—'} · {new Date(v.voided_at).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                  </span>
                  <span className="folio-a"><s>{THB(v.amount)}</s></span>
                  <span />
                </div>
              ))}
            </details>
          )}
        </>
      )}

      {voidTxn && (
        <Overlay onClose={() => !saving && setVoidTxn(null)}>
          <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700, marginBottom: 6 }}>ยกเลิกรายการ</div>
          <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)', marginBottom: 14 }}>
            {voidTxn.kind === 'settlement' ? `ชำระ · ${SHOW[voidTxn.type] ?? voidTxn.type}` : (SHOW[voidTxn.type] ?? voidTxn.type)} · {THB(voidTxn.amount)}
            {voidTxn.kind === 'settlement' && (voidTxn.type === 'cash' || voidTxn.type === 'bank_transfer') ? ' · รายการเงินเข้าใน Cash Flow จะถูกลบด้วย' : ''}
          </div>
          <div style={{ marginBottom: 16 }}>
            <label style={lbl} htmlFor="folio-void-reason">เหตุผล *</label>
            <input id="folio-void-reason" value={voidReason} onChange={e => setVoidReason(e.target.value)} placeholder="เช่น ลงยอดผิด / ลงซ้ำ" style={inp} autoFocus />
          </div>
          {err && <div style={{ padding: '8px 10px', background: '#FEE2E2', color: '#991B1B', borderRadius: 6, fontSize: 'var(--fs-caption)', marginBottom: 12 }}>{err}</div>}
          <ModalActions saving={saving} onCancel={() => setVoidTxn(null)} onSave={submitVoid} saveLabel="ยกเลิกรายการ" danger />
        </Overlay>
      )}

      {docsOpen && (
        <ActionSheet title={`ใบ Folio · ${bookingRef}`} onClose={() => setDocsOpen(false)}>
          <div className="action-seg" role="group" aria-label="ภาษา">
            <button type="button" aria-pressed={docLang === 'th'} onClick={() => setDocLang('th')}>ภาษาไทย</button>
            <button type="button" aria-pressed={docLang === 'en'} onClick={() => setDocLang('en')}>English</button>
          </div>
          <ActionGroup label="ใบแจ้งยอด (Folio)">
            <ActionRow icon={<SheetIcon name="doc" />} label="ดูใบ Folio PDF" sub="เปิดในแท็บใหม่" href={`/api/admin/bookings/${bookingId}/folio-pdf?lang=${docLang}`} newTab />
            <ActionRow icon={<SheetIcon name="download" />} label="ดาวน์โหลด PDF" href={`/api/admin/bookings/${bookingId}/folio-pdf?lang=${docLang}&download=1`} download />
            <ActionRow icon={<SheetIcon name="mail" />} label={mailing ? 'กำลังส่ง…' : 'ส่งใบ Folio ทางอีเมล'} sub={mailMsg || 'แนบ PDF ไปกับอีเมลถึงลูกค้า'} disabled={mailing} onClick={emailFolio} />
          </ActionGroup>
        </ActionSheet>
      )}

      {/* Add charge modal */}
      {modal === 'charge' && (
        <Overlay onClose={() => !saving && setModal(null)}>
          <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700, marginBottom: 14 }}>เพิ่มค่าใช้จ่าย · {bookingRef}</div>
          <div style={{ marginBottom: 12 }}>
            <label style={lbl}>ประเภท</label>
            <select value={cType} onChange={e => setCType(e.target.value)} style={inp}>
              {CHARGE_TYPES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div style={{ marginBottom: 12 }}>
            <label style={lbl}>จำนวนเงิน (บาท) *</label>
            <input type="number" value={cAmt} onChange={e => setCAmt(e.target.value)} style={{ ...inp, fontFamily: 'var(--ff-mono)' }} autoFocus />
          </div>
          <div style={{ marginBottom: 18 }}>
            <label style={lbl}>รายละเอียด (ถ้ามี)</label>
            <input value={cDesc} onChange={e => setCDesc(e.target.value)} placeholder="เช่น เช็คอิน 11:00" style={inp} />
          </div>
          {err && <div style={{ padding: '8px 10px', background: '#FEE2E2', color: '#991B1B', borderRadius: 6, fontSize: 'var(--fs-caption)', marginBottom: 12 }}>{err}</div>}
          <ModalActions saving={saving} onCancel={() => setModal(null)} onSave={submitCharge} saveLabel="เพิ่มค่าใช้จ่าย" />
        </Overlay>
      )}

      {/* Settlement modal */}
      {modal === 'settle' && (
        <Overlay onClose={() => !saving && setModal(null)}>
          <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700, marginBottom: 4 }}>รับชำระ / ตัดจ่าย · {bookingRef}</div>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 14 }}>ยอดคงเหลือปัจจุบัน {THB(bal)}</div>
          <div style={{ marginBottom: 12 }}>
            <label style={lbl}>ตัดจ่ายด้วยวิธี</label>
            <select value={sType} onChange={e => setSType(e.target.value)} style={inp}>
              {SETTLE_TYPES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 5 }}>
              {sType === 'city_ledger' ? 'ตัดเข้า City Ledger — ไปเก็บเงินจาก OTA ตามรอบ (ไม่เข้า Cash Flow ตอนนี้)'
                : sType === 'beam' ? 'ลูกค้าจ่ายผ่าน Beam แล้ว — รอ Beam โอนเข้าบัญชีตามรอบ · แสดงใน City Ledger · ค้างรับ (ยังไม่เข้า Cash Flow)'
                : (sType === 'cash' || sType === 'bank_transfer') ? '→ จะสร้างรายการเงินเข้าใน Cash Flow อัตโนมัติ' : ''}
            </div>
          </div>
          <div style={{ marginBottom: 12 }}>
            <label style={lbl}>จำนวนเงิน (บาท) *</label>
            <input type="number" value={sAmt} onChange={e => setSAmt(e.target.value)} style={{ ...inp, fontFamily: 'var(--ff-mono)' }} autoFocus />
          </div>
          <div style={{ marginBottom: 12 }}>
            <label style={lbl}>วันที่</label>
            <input type="date" value={sDate} onChange={e => setSDate(e.target.value)} style={inp} />
          </div>
          <div style={{ marginBottom: 12 }}>
            <label style={lbl}>แนบสลิป (ถ้ามี)</label>
            <label style={{ ...inp, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8, color: sSlip ? 'var(--sann-ink)' : 'var(--sann-muted)' }}>
              📎 {sSlip ? sSlip.name.slice(0, 26) : 'เลือกไฟล์รูป/PDF'}
              <input type="file" accept="image/*,application/pdf" onChange={e => setSSlip(e.target.files?.[0] ?? null)} style={{ display: 'none' }} />
            </label>
          </div>
          <div style={{ marginBottom: 18 }}>
            <label style={lbl}>หมายเหตุ (ถ้ามี)</label>
            <textarea value={sNote} onChange={e => setSNote(e.target.value)} rows={2} style={{ ...inp, resize: 'vertical' }} />
          </div>
          {err && <div style={{ padding: '8px 10px', background: '#FEE2E2', color: '#991B1B', borderRadius: 6, fontSize: 'var(--fs-caption)', marginBottom: 12 }}>{err}</div>}
          <ModalActions saving={saving} onCancel={() => setModal(null)} onSave={submitSettle} saveLabel="บันทึกการชำระ" />
        </Overlay>
      )}
    </div>
  )
}

function Overlay({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 130, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: 24, maxWidth: 440, width: '100%', boxShadow: '0 20px 60px rgba(0,0,0,.3)', maxHeight: '90vh', overflowY: 'auto' }}>{children}</div>
    </div>
  )
}
function ModalActions({ saving, onCancel, onSave, saveLabel, danger }: { saving: boolean; onCancel: () => void; onSave: () => void; saveLabel: string; danger?: boolean }) {
  return (
    <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
      <button className="sann-btn" style={{ background: 'var(--sann-card)', color: 'var(--sann-ink)', border: '1px solid var(--sann-line)', opacity: saving ? 0.6 : 1 }} onClick={onCancel} disabled={saving}>ยกเลิก</button>
      <button className="sann-btn" style={{ background: danger ? '#B91C1C' : '#16A34A', color: '#fff', border: 'none', opacity: saving ? 0.6 : 1 }} onClick={onSave} disabled={saving}>{saving ? 'กำลังบันทึก…' : saveLabel}</button>
    </div>
  )
}

/** Which line icon a charge type gets. */
function iconFor(type: string): FolioIconName {
  if (type === 'room') return 'bed'
  if (type === 'early_checkin' || type === 'late_checkout') return 'clock'
  if (type === 'extra_bed' || type === 'extra_person') return 'user-plus'
  if (type === 'reserved_parking') return 'car'
  if (type === 'laundry') return 'shirt'
  if (type === 'minibar') return 'cup'
  if (type === 'cleaning') return 'sparkle'
  if (type === 'damage') return 'alert'
  return 'tag'
}

type FolioIconName = 'plus' | 'cash' | 'doc' | 'check' | 'x' | 'clip' | 'bed' | 'clock' | 'user-plus' | 'car' | 'shirt' | 'cup' | 'sparkle' | 'alert' | 'tag'
/** Line icons only: emoji turn into coloured tiles on an iPhone. */
function FolioIcon({ name, size = 16 }: { name: FolioIconName; size?: number }) {
  const p: Record<FolioIconName, React.ReactNode> = {
    plus: <path d="M12 5v14M5 12h14" />,
    cash: <><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /></>,
    doc: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></>,
    check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
    x: <path d="M6 6l12 12M18 6 6 18" />,
    clip: <path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7" />,
    bed: <path d="M3 18v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6M3 14h18M7 10V7h4v3" />,
    clock: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>,
    'user-plus': <><circle cx="10" cy="8" r="4" /><path d="M3 21a7 7 0 0 1 14 0M19 8v6M16 11h6" /></>,
    car: <><path d="M5 16V11l2-5h10l2 5v5M5 16h14M5 16v2M19 16v2" /><circle cx="8" cy="13.5" r=".8" /><circle cx="16" cy="13.5" r=".8" /></>,
    shirt: <path d="M8 3 3 6l2 4 3-1v12h8V9l3 1 2-4-5-3a4 4 0 0 1-8 0z" />,
    cup: <path d="M5 8h12v5a6 6 0 0 1-12 0zM17 9h1.5a2.5 2.5 0 0 1 0 5H17M8 3v2M12 3v2" />,
    sparkle: <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" />,
    alert: <><path d="M12 3 2 20h20z" /><path d="M12 10v4M12 17h.01" /></>,
    tag: <><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="7.5" r="1.3" /></>,
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ display: 'block', flexShrink: 0 }}>{p[name]}</svg>
  )
}
