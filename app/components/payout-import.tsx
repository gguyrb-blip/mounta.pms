'use client'
// Accounting → City Ledger → นำเข้าไฟล์ Payout.
//
// Upload what the channel already knows and let it clear the ledger, instead of
// asking a person to pick the bookings behind a bank credit and type the total.
//
// NOTHING IS WRITTEN UNTIL THE SECOND ROUND TRIP
//
// The same file is posted twice: once to be read and shown, once with `confirm`
// and the exact lines to settle. So the screen below is a proposal — every row
// says what would happen to it and why, and the ones that cannot be settled
// safely are shown just as loudly as the ones that can. A file whose lines
// quietly disappeared would be worse than no import at all: the desk would tick
// the total off against the bank and never learn that two bookings are still
// sitting in the ledger.
//
// WHAT THE DESK ACTUALLY HAS TO DECIDE
//
// Only two things, and both are flagged rather than assumed:
//
//   · Trip.com states no payout date — the admin presses Collect and the money
//     lands when it lands — so the date is typed from the bank statement.
//   · A line that matched a cancelled booking, disagreed on the amount, or
//     matched several bookings at once is a judgement. Those link straight to
//     the booking; fix it there and upload the file again.
import React, { useRef, useState } from 'react'
import { tooBig } from '@/lib/photo-shrink'
import Link from 'next/link'

const THB = (n: number) => '฿' + Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

type LineState = 'ready' | 'already' | 'unmatched' | 'cancelled' | 'partial' | 'amount_differs' | 'multiple'

interface Line {
  otaReservationNo: string | null
  bookingRef: string | null
  gross: number | null
  net: number
  guestName: string | null
  checkIn: string | null
  checkOut: string | null
  isRefund: boolean
  note?: string | null
}
interface Row {
  key: string
  state: LineState
  line: Line
  bookingId: string | null
  bookingRef: string | null
  candidates?: { id: string; ref: string; status: string; total: number | null }[]
  bookingTotal: number | null
  bookingStatus: string | null
  propertyId: string | null
  propertyName: string | null
  settledOn: string | null
  note: string | null
}
interface Group {
  key: string
  reference: string | null
  payoutDate: string | null
  statedTotal: number | null
  fileTotal: number
  readyTotal: number
  alreadySeen: string | null
  byProperty: { propertyId: string | null; name: string; count: number; amount: number }[]
  rows: Row[]
}
interface Preview {
  provider: string
  warnings: string[]
  needsDate: boolean
  groups: Group[]
}

const PROVIDER: Record<string, { label: string; icon: string }> = {
  beam: { label: 'Beam', icon: '💳' },
  booking_com: { label: 'Booking.com', icon: '🏨' },
  trip_com: { label: 'Trip.com', icon: '✈' },
  airbnb: { label: 'Airbnb', icon: '🏡' },
}

// Tone carries the meaning here, so it is set once: green is money that will
// move, grey is agreement with the ledger, amber needs a person, red is a line
// nothing in the system answers to.
const STATE: Record<LineState, { label: string; bg: string; fg: string; selectable: boolean }> = {
  ready:          { label: '✓ พร้อมรับเงิน',   bg: '#ECFDF5', fg: '#047857', selectable: true },
  already:        { label: '· รับไปแล้ว',      bg: '#F3F4F6', fg: '#6B7280', selectable: false },
  cancelled:      { label: '⚠ ยกเลิก/ไม่มาพัก', bg: '#FEF3C7', fg: '#92400E', selectable: false },
  // Selectable, unlike the states around it: a part payment is an ordinary
  // outcome, not a problem to resolve before the money can be received.
  partial:        { label: '◐ จ่ายบางส่วน',    bg: '#EFF6FF', fg: '#1D4ED8', selectable: true  },
  amount_differs: { label: '⚠ ยอดไม่ตรง',      bg: '#FEF3C7', fg: '#92400E', selectable: false },
  multiple:       { label: '⚠ ผูกหลายรายการ',  bg: '#EFF6FF', fg: '#1E40AF', selectable: false },
  unmatched:      { label: '✕ ไม่พบการจอง',    bg: '#FEF2F2', fg: '#991B1B', selectable: false },
}

const box: React.CSSProperties = {
  border: '1px solid var(--sann-line)', borderRadius: 12,
  background: 'var(--sann-card)', padding: 16, marginBottom: 14,
}

export default function PayoutImport({ onSettled }: { onSettled?: () => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [pv, setPv] = useState<Preview | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  // A bank date per deposit. Seeded from the file and then the desk's to fix:
  // no channel reliably prints the day the money actually landed, and only the
  // person holding the statement can say.
  const [dates, setDates] = useState<Record<string, string>>({})
  const [done, setDone] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  function reset() {
    setPv(null); setFile(null); setPicked(new Set()); setErr(null); setDone(null); setDates({})
    if (fileRef.current) fileRef.current.value = ''
  }

  async function preview(f: File) {
    setBusy(true); setErr(null); setDone(null)
    try {
      // A statement file is kilobytes, but Vercel drops a request body over
      // 4.5 MB before the route runs and answers in plain text, so say it here.
      if (tooBig(f)) { setErr('ไฟล์ใหญ่เกินไป (เกิน 4 MB)'); return }
      const fd = new FormData(); fd.append('file', f)
      const res = await fetch('/api/admin/payouts/import', { method: 'POST', body: fd })
      const j = await res.json()
      if (!res.ok) { setErr(j.error ?? 'อ่านไฟล์ไม่สำเร็จ'); setPv(null); setFile(null); return }
      setPv(j); setFile(f)
      // Everything settleable starts ticked — the common case is "the file is
      // right, take it all" and unticking is easier than hunting for 40 boxes.
      setPicked(new Set<string>((j.groups as Group[]).flatMap(g => g.rows.filter(r => r.state === 'ready').map(r => r.key))))
      setDates(Object.fromEntries((j.groups as Group[]).map(g => [g.key, g.payoutDate ?? ''])))
    } catch { setErr('เชื่อมต่อไม่สำเร็จ') }
    finally { setBusy(false) }
  }

  async function confirm() {
    if (!file || !pv) return
    setBusy(true); setErr(null)
    try {
      const fd = new FormData()
      fd.append('file', file); fd.append('confirm', '1')
      fd.append('keys', [...picked].join(','))
      fd.append('payout_dates', JSON.stringify(dates))
      const res = await fetch('/api/admin/payouts/import', { method: 'POST', body: fd })
      const j = await res.json()
      if (!res.ok) { setErr(j.error ?? 'บันทึกไม่สำเร็จ'); return }
      const failed = (j.results ?? []).filter((x: { error?: string }) => x.error)
      setDone(`รับเงินเข้าบัญชีแล้ว ${j.settled} รายการ`
        // Said out loud, because it is a write the desk did not tick a box for:
        // these are the lines the channel has charged but not yet deposited, so
        // only their net was filled in and no money was received.
        + (j.net_filled ? ` · เติม net ให้อีก ${j.net_filled} การจองที่ยังไม่โอน (ค่าธรรมเนียมขึ้น P&L แล้ว ยังไม่ได้รับเงิน)` : '')
        + (failed.length ? ` · มี ${failed.length} ก้อนที่ไม่สำเร็จ: ${failed.map((x: { error?: string }) => x.error).join(', ')}` : ''))
      setPv(null); setFile(null); setPicked(new Set())
      if (fileRef.current) fileRef.current.value = ''
      onSettled?.()
    } catch { setErr('เชื่อมต่อไม่สำเร็จ') }
    finally { setBusy(false) }
  }

  const allRows = pv?.groups.flatMap(g => g.rows) ?? []
  const readyRows = allRows.filter(r => r.state === 'ready')
  const pickedRows = readyRows.filter(r => picked.has(r.key))
  const pickedSum = Math.round(pickedRows.reduce((s, r) => s + r.line.net, 0) * 100) / 100
  // Every deposit that will actually be written needs a real date on it.
  const groupsToWrite = (pv?.groups ?? []).filter(g => g.rows.some(r => r.state === 'ready' && picked.has(r.key)))
  const missingDate = groupsToWrite.filter(g => !/^\d{4}-\d{2}-\d{2}$/.test(dates[g.key] ?? ''))
  const needsDate = missingDate.length > 0
  const attention = allRows.filter(r => r.state !== 'ready' && r.state !== 'already')

  function toggle(k: string) {
    setPicked(prev => { const n = new Set(prev); n.has(k) ? n.delete(k) : n.add(k); return n })
  }

  return (
    <div>
      {/* ── Upload ─────────────────────────────────────────────────── */}
      {!pv && (
        <div style={{
          border: '2px dashed var(--sann-line)', borderRadius: 14, padding: '24px 20px',
          textAlign: 'center', background: 'var(--sann-card)', marginBottom: 16,
        }}
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) void preview(f) }}>
          <div style={{ fontSize: 28, marginBottom: 6 }}>📥</div>
          <div style={{ fontSize: 'var(--fs-body)', fontWeight: 600, marginBottom: 4 }}>นำเข้าไฟล์ Payout → รับเงินเข้าบัญชีอัตโนมัติ</div>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.75, marginBottom: 14 }}>
            <b>Booking.com</b> — Finance → Payout statement (PDF) ·{' '}
            <b>Trip.com</b> — Past Payouts → Prepay statement (XLS)
            <br /><b>Airbnb</b> — Earnings → ดาวน์โหลด CSV ·{' '}
            <b>Beam</b> — Transaction History (CSV)
            <br />ระบบจะจับคู่กับการจองให้เอง และบอกก่อนเสมอว่ารายการไหนเคยรับเงินไปแล้ว
          </div>
          <input ref={fileRef} type="file" accept=".pdf,.csv,.xls,.xlsx,application/pdf,text/csv" style={{ display: 'none' }}
            onChange={e => { const f = e.target.files?.[0]; if (f) void preview(f) }} />
          <button className="sann-btn" disabled={busy} onClick={() => fileRef.current?.click()}
            style={{ padding: '10px 22px', borderRadius: 10, fontSize: 'var(--fs-body)', fontWeight: 600 }}>
            {busy ? 'กำลังอ่านไฟล์…' : 'เลือกไฟล์'}
          </button>
        </div>
      )}

      {err && (
        <div style={{ padding: '12px 14px', borderRadius: 10, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 'var(--fs-small)', lineHeight: 1.6, marginBottom: 14 }}>
          {err}
        </div>
      )}
      {done && (
        <div style={{ padding: '12px 14px', borderRadius: 10, background: '#F0F7EE', border: '1px solid #CBE0C2', color: '#3F5A34', fontSize: 'var(--fs-small)', lineHeight: 1.6, marginBottom: 14 }}>
          ✓ {done}
        </div>
      )}

      {pv && (
        <>
          {/* ── What we read ───────────────────────────────────────── */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 'var(--fs-body)', fontWeight: 700 }}>
              {PROVIDER[pv.provider]?.icon ?? '📄'} {PROVIDER[pv.provider]?.label ?? pv.provider}
            </span>
            <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{file?.name}</span>
            <button className="sann-btn secondary" onClick={reset} style={{ marginLeft: 'auto', fontSize: 'var(--fs-caption)' }}>เลือกไฟล์อื่น</button>
          </div>

          {pv.warnings.map((w, i) => (
            <div key={i} style={{ padding: '10px 13px', borderRadius: 9, background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', fontSize: 'var(--fs-caption)', lineHeight: 1.6, marginBottom: 10 }}>
              ⚠ {w}
            </div>
          ))}

          {pv.groups.length === 0 && (
            <div style={{ ...box, textAlign: 'center', color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>
              อ่านไฟล์ได้ แต่ไม่พบรายการที่รับเงินได้ในนั้น
            </div>
          )}

          {pv.groups.map(g => (
            <div key={g.reference ?? 'g'} style={box}>
              {/* ── One bank credit ──────────────────────────────── */}
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'baseline' }}>
                <div>
                  <div style={{ fontSize: 'var(--fs-body)', fontWeight: 700, fontFamily: 'var(--ff-mono)' }}>{g.reference ?? 'ไม่มีเลขอ้างอิงในไฟล์'}</div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 4, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span>วันที่เงินเข้าบัญชี</span>
                    <input type="date" value={dates[g.key] ?? ''}
                      onChange={e => setDates(d => ({ ...d, [g.key]: e.target.value }))}
                      style={{
                        padding: '5px 8px', borderRadius: 7, fontSize: 'var(--fs-caption)', fontFamily: 'inherit',
                        border: `1px solid ${missingDate.includes(g) ? '#DC2626' : 'var(--sann-line)'}`,
                      }} />
                    {g.payoutDate && dates[g.key] !== g.payoutDate && (
                      <button onClick={() => setDates(d => ({ ...d, [g.key]: g.payoutDate! }))}
                        style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer', font: 'inherit', fontSize: 'var(--fs-caption)', color: 'var(--sann-terracotta)' }}>
                        ↺ ไฟล์ระบุ {g.payoutDate}
                      </button>
                    )}
                    <span>· {g.rows.length} รายการในไฟล์</span>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-title)' }}>{THB(g.fileTotal)}</div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>ยอดรวมในไฟล์</div>
                </div>
              </div>

              {/* The statement prints its own total; if ours disagrees we read
                  the file wrong, and that is worth more than a quiet note. */}
              {g.statedTotal != null && Math.abs(g.statedTotal - g.fileTotal) > 0.01 && (
                <div style={{ marginTop: 10, padding: '9px 12px', borderRadius: 8, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 'var(--fs-caption)' }}>
                  ⚠ ยอดที่อ่านได้ {THB(g.fileTotal)} ไม่ตรงกับที่ไฟล์ระบุ {THB(g.statedTotal)} — อ่านไฟล์ไม่ครบ
                </div>
              )}

              {/* The desk is about to bank less than the channel says it sent.
                  Usually harmless — the rest was banked on an earlier upload —
                  but it is also how a refund sitting in a LATER deposit than
                  its stay goes missing, so the gap is named rather than left to
                  be noticed. */}
              {g.readyTotal > 0 && Math.abs(g.readyTotal - g.fileTotal) > 0.011 && (
                <div style={{ marginTop: 10, padding: '9px 12px', borderRadius: 8, background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', fontSize: 'var(--fs-caption)', lineHeight: 1.7 }}>
                  ⚠ จะบันทึกเงินเข้า <b>{THB(g.readyTotal)}</b> แต่ช่องทางระบุยอดโอน <b>{THB(g.fileTotal)}</b>
                  {' '}— ต่างกัน {THB(Math.abs(g.fileTotal - g.readyTotal))} มาจากรายการที่รับไปแล้วหรือที่ต้องตรวจเอง
                  <br />ถ้ายอดนี้ควรตรงกับ statement ธนาคาร ให้ตรวจรายการด้านล่างก่อนกด
                </div>
              )}

              {g.alreadySeen && (
                <div style={{ marginTop: 10, padding: '9px 12px', borderRadius: 8, background: '#F3F4F6', border: '1px solid var(--sann-line)', color: '#4B5563', fontSize: 'var(--fs-caption)' }}>
                  ℹ เคยนำเข้าก้อนนี้แล้วเมื่อ {g.alreadySeen} — รายการที่รับไปแล้วจะไม่ถูกรับซ้ำ
                </div>
              )}

              {/* A credit that becomes two entries, said before it happens. */}
              {g.byProperty.length > 1 && (
                <div style={{ marginTop: 10, padding: '9px 12px', borderRadius: 8, background: '#EFF6FF', border: '1px solid #BFDBFE', color: '#1E40AF', fontSize: 'var(--fs-caption)', lineHeight: 1.7 }}>
                  เงินก้อนนี้มีของ {g.byProperty.length} สาขา — จะบันทึกแยกให้ตามสาขา เพื่อให้กระแสเงินสดของแต่ละสาขาถูกต้อง
                  {g.byProperty.map(p => (
                    <div key={p.propertyId ?? '-'} style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)' }}>
                      · {p.name} — {p.count} รายการ {THB(p.amount)}
                    </div>
                  ))}
                </div>
              )}

              {/* ── Lines ────────────────────────────────────────── */}
              <div style={{ overflowX: 'auto', marginTop: 12 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-caption)' }}>
                  <thead>
                    <tr style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)', textAlign: 'left' }}>
                      <th style={{ width: 28, paddingBottom: 6 }}>
                        <input type="checkbox"
                          checked={readyRows.length > 0 && readyRows.every(r => picked.has(r.key))}
                          onChange={() => setPicked(prev =>
                            readyRows.every(r => prev.has(r.key)) ? new Set() : new Set(readyRows.map(r => r.key)))} />
                      </th>
                      <th>เลขอ้างอิงในไฟล์</th>
                      <th>แขก</th>
                      <th>การจอง</th>
                      <th>สถานะ</th>
                      <th style={{ textAlign: 'right' }}>เข้าบัญชี</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.rows.map(r => {
                      const st = STATE[r.state]
                      const on = picked.has(r.key)
                      const note = [r.note, r.settledOn].filter(Boolean).join(' · ')
                      return (
                        <React.Fragment key={r.key}>
                        <tr style={{
                          borderTop: '1px solid var(--sann-line)',
                          background: on ? '#F0FDF4' : undefined,
                          opacity: st.selectable || r.state === 'already' ? 1 : 0.95,
                        }}>
                          <td style={{ padding: '8px 0' }}>
                            {st.selectable
                              ? <input type="checkbox" checked={on} onChange={() => toggle(r.key)} />
                              : <span style={{ color: 'var(--sann-line)' }}>—</span>}
                          </td>
                          <td style={{ padding: '8px 8px 8px 0', fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', whiteSpace: 'nowrap' }}>
                            {r.line.otaReservationNo ?? r.line.bookingRef ?? '—'}
                            {r.line.isRefund && <span style={{ marginLeft: 6, fontSize: 'var(--fs-micro)', padding: '1px 5px', borderRadius: 4, background: '#FEE2E2', color: '#991B1B', fontWeight: 700 }}>คืนเงิน</span>}
                          </td>
                          <td style={{ padding: '8px 8px 8px 0' }}>
                            {r.line.guestName ?? <span style={{ color: 'var(--sann-muted)' }}>—</span>}
                            {(r.line.checkIn || r.line.checkOut) && (
                              <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }}>{r.line.checkIn ?? '?'} → {r.line.checkOut ?? '?'}</div>
                            )}
                          </td>
                          <td style={{ padding: '8px 8px 8px 0', whiteSpace: 'nowrap' }}>
                            {r.bookingId ? (
                              <Link href={`/admin/bookings/${r.bookingId}`} style={{ fontFamily: 'var(--ff-mono)', color: 'var(--sann-terracotta)', textDecoration: 'none', borderBottom: '1px dotted var(--sann-terracotta)' }}>
                                {r.bookingRef}
                              </Link>
                            ) : r.candidates?.length ? (
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                {r.candidates.map(c => (
                                  <Link key={c.id} href={`/admin/bookings/${c.id}`} title={`สถานะ ${c.status}`}
                                    style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-terracotta)', textDecoration: 'none', borderBottom: '1px dotted var(--sann-terracotta)' }}>
                                    {c.ref}
                                  </Link>
                                ))}
                              </div>
                            ) : <span style={{ color: 'var(--sann-muted)' }}>—</span>}
                            {r.propertyName && g.byProperty.length > 1 && (
                              <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }}>{r.propertyName}</div>
                            )}
                          </td>
                          <td style={{ padding: '8px 8px 8px 0' }}>
                            <span style={{ fontSize: 'var(--fs-caption)', padding: '2px 8px', borderRadius: 6, background: st.bg, color: st.fg, fontWeight: 600, whiteSpace: 'nowrap' }}>{st.label}</span>
                          </td>
                          <td style={{ padding: '8px 0', textAlign: 'right', fontFamily: 'var(--ff-mono)', fontWeight: 600, whiteSpace: 'nowrap', color: r.line.net < 0 ? '#B91C1C' : undefined }}>
                            {THB(r.line.net)}
                          </td>
                        </tr>
                        {/* The reason gets the full width rather than a fifth
                            of it. Squeezed into the status cell it pushed the
                            amount — the figure being checked against the bank —
                            off the right edge of the table. */}
                        {note && (
                          <tr style={{ background: on ? '#F0FDF4' : undefined }}>
                            <td />
                            <td colSpan={5} style={{ padding: '0 0 9px', fontSize: 'var(--fs-caption)', color: st.selectable ? 'var(--sann-muted)' : st.fg, lineHeight: 1.55 }}>
                              {note}
                            </td>
                          </tr>
                        )}
                        </React.Fragment>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}

          {/* ── What still needs a person ──────────────────────────── */}
          {attention.length > 0 && (
            <div style={{ padding: '11px 14px', borderRadius: 10, background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', fontSize: 'var(--fs-caption)', lineHeight: 1.7, marginBottom: 14 }}>
              <b>{attention.length} รายการรับเงินอัตโนมัติไม่ได้</b> — เปิดการจองในตารางด้านบนเพื่อแก้ แล้วอัปโหลดไฟล์เดิมซ้ำได้เลย
              รายการที่รับไปแล้วจะไม่ถูกรับซ้ำ
            </div>
          )}

          {/* ── Confirm ────────────────────────────────────────────── */}
          <div style={{
            ...box, position: 'sticky', bottom: 12, marginBottom: 0,
            borderColor: 'var(--sann-terracotta)', background: 'var(--sann-bg-2, #FAEEE1)',
          }}>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 'var(--fs-body)' }}>รับเงินเข้าบัญชี {pickedRows.length} รายการ</div>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>
                  รวม <b style={{ fontFamily: 'var(--ff-mono)', color: 'var(--sann-ink)' }}>{THB(pickedSum)}</b>
                  {' '}— บันทึกตามวันที่เงินเข้าบัญชีที่กรอกไว้แต่ละก้อน และเคลียร์ออกจาก City Ledger
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <button className="sann-btn" onClick={confirm}
                  disabled={busy || pickedRows.length === 0 || needsDate}
                  style={{ background: 'var(--sann-terracotta)', opacity: busy || pickedRows.length === 0 || needsDate ? 0.5 : 1 }}>
                  {busy ? '…' : `✓ รับเงินเข้าบัญชี ${THB(pickedSum)}`}
                </button>
              </div>
            </div>
            {needsDate && (
              <div style={{ fontSize: 'var(--fs-caption)', color: '#B91C1C', marginTop: 8 }}>
                ยังไม่ได้กรอกวันที่เงินเข้าบัญชีอีก {missingDate.length} ก้อน — กรอกจาก statement ธนาคารก่อน
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
