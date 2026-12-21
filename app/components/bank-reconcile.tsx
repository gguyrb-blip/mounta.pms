'use client'
// Accounting → ชนยอด Statement.
//
// Upload the bank's own CSV and see where our books and the bank disagree.
// Nothing is saved: reconciling is a question whose answer changes the moment
// somebody keys the missing line, so the file is read, compared and forgotten.
//
// The screen leads with the two disagreements, not with the 100 lines that
// matched. Matched rows are the bulk and the least interesting thing here —
// they are kept, collapsed, only so the totals can be checked.
import { useRef, useState } from 'react'
import { tooBig } from '@/lib/photo-shrink'

/* eslint-disable @typescript-eslint/no-explicit-any */

const THB = (n: number) => '฿' + Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

interface Result {
  statement: { account: string | null; accountNo: string | null; periodFrom: string; periodTo: string; opening: number | null; closing: number | null; rowCount: number }
  check: { inSum: number; outSum: number; inCount: number; outCount: number; computedClosing: number | null; inOk: boolean; outOk: boolean; countOk: boolean; closingOk: boolean; chainOk: boolean; chainBreaks: number[] }
  matched: any[]
  bankOnly: any[]
  systemOnly: any[]
  totals: Record<string, number>
}

/** A movement the bank made that nobody has keyed yet. */
export interface UnkeyedMove {
  date: string
  /** Positive = money in. Withdrawals are negative. */
  amount: number
  /** The bank's own word for it, and the counterparty line beneath. */
  kind: string
  detail: string
}

/**
 * Where a bank row goes to be keyed.
 *
 * A new tab, not this one: the list is the work queue and losing it to key one
 * line means finding your place again eighteen times. The form reads these off
 * the URL, so the queue stays open behind it.
 */
export function keyUrl(m: UnkeyedMove): string {
  const q = new URLSearchParams({
    tab: m.amount < 0 ? 'pnl' : 'cashflow',
    key_date: m.date,
    key_amount: String(m.amount),
    key_note: [m.kind, m.detail].filter(Boolean).join(' · '),
  })
  return `/admin/accounting?${q}`
}

export default function BankReconcile() {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [r, setR] = useState<Result | null>(null)
  const [showMatched, setShowMatched] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  async function upload(f: File) {
    setBusy(true); setErr(null)
    try {
      // A statement file is kilobytes, but Vercel drops a request body over
      // 4.5 MB before the route runs and answers in plain text, so say it here.
      if (tooBig(f)) { setErr('ไฟล์ใหญ่เกินไป (เกิน 4 MB)'); return }
      const fd = new FormData(); fd.append('file', f)
      const res = await fetch('/api/admin/reconcile', { method: 'POST', body: fd })
      const j = await res.json()
      if (!res.ok) { setErr(j.error ?? 'อ่านไฟล์ไม่สำเร็จ'); setR(null); return }
      setR(j)
    } catch { setErr('เชื่อมต่อไม่สำเร็จ') }
    finally { setBusy(false) }
  }

  return (
    <div>
      {/* ── Upload ─────────────────────────────────────────────────── */}
      <div style={{
        border: '2px dashed var(--sann-line)', borderRadius: 14, padding: '26px 20px',
        textAlign: 'center', background: 'var(--sann-card)', marginBottom: 18,
      }}
        onDragOver={e => e.preventDefault()}
        onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) void upload(f) }}>
        <div style={{ fontSize: 30, marginBottom: 8 }}>🏦</div>
        <div style={{ fontSize: 'var(--fs-body)', fontWeight: 600, marginBottom: 4 }}>อัปโหลด statement ธนาคาร (PDF หรือ CSV)</div>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.6, marginBottom: 14 }}>
          <b>PDF</b> — statement รายเดือนที่ธนาคารส่งมาทางอีเมล ใช้ได้เลย
          <br /><b>CSV</b> — K PLUS / K BIZ → รายการเดินบัญชี → ส่งออกเป็น CSV
          <br />ลากมาวางตรงนี้ได้ · ระบบจะเทียบกับ Cash Flow ให้ — ไม่มีการบันทึกไฟล์ลงระบบ
        </div>
        <input ref={fileRef} type="file" accept=".pdf,.csv,application/pdf,text/csv" style={{ display: 'none' }}
          onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f) }} />
        <button className="sann-btn" disabled={busy} onClick={() => fileRef.current?.click()}
          style={{ padding: '10px 22px', borderRadius: 10, fontSize: 'var(--fs-body)', fontWeight: 600, cursor: busy ? 'default' : 'pointer' }}>
          {busy ? 'กำลังเทียบ…' : 'เลือกไฟล์'}
        </button>
      </div>

      {err && (
        <div style={{ padding: '12px 14px', borderRadius: 10, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 'var(--fs-small)', lineHeight: 1.6, marginBottom: 16 }}>
          {err}
        </div>
      )}

      {r && (() => {
        // Every check the file allows. The PDF states no usable totals but
        // prints a running balance, so chainOk is what proves that one; the CSV
        // states totals and no balance column on some exports, so the two
        // together mean "whichever proof this file offers, it passed".
        const ok = r.check.inOk && r.check.outOk && r.check.countOk
          && r.check.closingOk && r.check.chainOk
        return (
        <>
          {/* ── Did we read the file right? ────────────────────────── */}
          {/* Shown before the findings, because a misread file produces
              confident nonsense and the bank prints its own totals to check
              against. */}
          <div style={{
            padding: '12px 15px', borderRadius: 10, marginBottom: 16, fontSize: 'var(--fs-caption)', lineHeight: 1.7,
            background: ok ? '#F0F7EE' : '#FEF2F2',
            border: `1px solid ${ok ? '#CBE0C2' : '#FECACA'}`,
          }}>
            <b>{r.statement.account ?? 'บัญชี'}</b> {r.statement.accountNo ?? ''} ·{' '}
            {r.statement.periodFrom} → {r.statement.periodTo} · {r.statement.rowCount} รายการ
            <br />
            {ok
              ? `✓ อ่านไฟล์ครบถ้วน — ยอดยกมา ${THB(r.statement.opening ?? 0)} + เข้า ${THB(r.check.inSum)} − ออก ${THB(r.check.outSum)} = ${THB(r.statement.closing ?? 0)}`
                + ` · เงินเข้า ${r.check.inCount} เงินออก ${r.check.outCount} รายการ ตรงกับที่ธนาคารระบุ`
                + (r.check.chainOk ? ' · ยอดคงเหลือไล่ต่อกันได้ทุกบรรทัด' : '')
              : r.check.chainBreaks?.length
                ? `⚠ ยอดคงเหลือไม่ต่อกันที่บรรทัด ${r.check.chainBreaks.slice(0, 5).join(', ')}${r.check.chainBreaks.length > 5 ? ' และอื่น ๆ' : ''} — อ่านไฟล์ไม่ครบ ผลด้านล่างเชื่อไม่ได้`
                : '⚠ ยอดรวมหรือจำนวนรายการไม่ตรงกับที่ธนาคารระบุ — ผลด้านล่างอาจไม่ครบ'}
          </div>

          {/* ── The two disagreements ──────────────────────────────── */}
          <Bucket
            tone="warn"
            title={`ธนาคารมี แต่ระบบยังไม่ได้ลง · ${r.bankOnly.length} รายการ`}
            hint="เงินเข้า/ออกจริงที่ยังไม่มีในระบบ — กดที่รายการเพื่อเปิดแท็บใหม่ พร้อมวันที่ ยอด และหมายเหตุ · รายการนี้ยังค้างไว้ให้ทำต่อ"
            empty="ไม่มี — ทุกรายการในธนาคารมีในระบบครบ"
            rows={r.bankOnly.map((b: any) => ({
              date: b.date,
              amount: b.amount,
              label: b.kind,
              sub: [b.channel, b.detail].filter(Boolean).join(' · '),
              // Clicking carries the row to the form that can record it. Only
              // this bucket: the other one is a claim to correct, not a
              // movement to key.
              pick: () => window.open(keyUrl({
                date: b.date, amount: b.amount, kind: b.kind ?? '',
                detail: [b.channel, b.detail].filter(Boolean).join(' · '),
              }), '_blank', 'noopener'),
            }))}
          />

          <Bucket
            tone="info"
            title={`ระบบลงไว้ แต่ธนาคารไม่มี · ${r.systemOnly.length} รายการ`}
            hint="ส่วนใหญ่คือเงินที่ยังไม่เข้าบัญชีจริง (กดรับชำระไว้ล่วงหน้า) หรือลงวันที่ผิด"
            empty="ไม่มี — ทุกรายการในระบบมีเงินจริงรองรับ"
            rows={r.systemOnly.map((s: any) => ({
              date: s.date,
              amount: s.amount,
              label: s.label,
              sub: s.bookingRefs?.length ? s.bookingRefs.join(' + ') : null,
            }))}
          />

          {/* ── Matched, collapsed ─────────────────────────────────── */}
          <div style={{ marginTop: 18 }}>
            <button onClick={() => setShowMatched(v => !v)}
              style={{ border: 0, background: 'none', color: 'var(--sann-terracotta)', fontSize: 'var(--fs-small)', padding: 0, cursor: 'pointer' }}>
              {showMatched ? '▾' : '▸'} ตรงกันแล้ว {r.matched.length} รายการ
              {r.matched.filter((m: any) => m.grouped).length > 0
                && ` (รวมก้อน ${r.matched.filter((m: any) => m.grouped).length})`}
            </button>
            {showMatched && (
              <div style={{ marginTop: 10, border: '1px solid var(--sann-line)', borderRadius: 10, overflow: 'hidden' }}>
                {r.matched.map((m: any, i: number) => (
                  <div key={i} style={{ padding: '9px 13px', borderTop: i ? '1px solid var(--sann-line-2)' : 0, fontSize: 'var(--fs-caption)' }}>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <span style={{ fontFamily: 'var(--ff-mono)', color: 'var(--sann-muted)' }}>{m.bank.date}</span>
                      <span style={{ flex: 1 }}>{m.bank.kind}</span>
                      <span style={{ fontFamily: 'var(--ff-mono)', color: m.bank.amount > 0 ? '#047857' : 'var(--sann-ink)' }}>
                        {m.bank.amount > 0 ? '+' : '−'}{THB(Math.abs(m.bank.amount))}
                      </span>
                    </div>
                    {/* A bank line explained by several of ours is worth
                        showing in full: it is the case a reader would otherwise
                        assume was wrong. */}
                    {m.grouped && (
                      <div style={{ marginTop: 4, paddingLeft: 14, color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)', lineHeight: 1.7 }}>
                        {m.system.map((s: any, j: number) => (
                          <div key={j}>= {THB(Math.abs(s.amount))} · {s.label}{s.bookingRefs?.length ? ` · ${s.bookingRefs.join(' + ')}` : ''}</div>
                        ))}
                      </div>
                    )}
                    {m.dayGap > 0 && !m.grouped && (
                      <div style={{ paddingLeft: 14, color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)' }}>
                        ระบบลงวันที่ {m.system[0].date} (ห่าง {m.dayGap} วัน) · {m.system[0].label}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
        )
      })()}
    </div>
  )
}

function Bucket({ title, hint, empty, rows, tone }: {
  title: string; hint: string; empty: string; tone: 'warn' | 'info'
  rows: { date: string; amount: number; label: string; sub: string | null; pick?: () => void }[]
}) {
  const c = tone === 'warn'
    ? { bg: '#FEF2F2', border: '#FECACA', fg: '#991B1B' }
    : { bg: '#EFF6FF', border: '#BFDBFE', fg: '#1E40AF' }
  const ok = rows.length === 0
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{
        padding: '11px 14px', borderRadius: ok ? 10 : '10px 10px 0 0',
        background: ok ? '#F0F7EE' : c.bg,
        border: `1px solid ${ok ? '#CBE0C2' : c.border}`,
        borderBottom: ok ? undefined : 'none',
      }}>
        <div style={{ fontSize: 'var(--fs-small)', fontWeight: 700, color: ok ? '#3F5A34' : c.fg }}>
          {ok ? `✓ ${empty}` : title}
        </div>
        {!ok && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3, lineHeight: 1.5 }}>{hint}</div>}
      </div>
      {!ok && (
        <div style={{ border: `1px solid ${c.border}`, borderTop: 'none', borderRadius: '0 0 10px 10px', overflow: 'hidden' }}>
          {rows.map((x, i) => {
            // A row you can act on is a button; one you can only read stays a
            // div. Nothing here looks clickable unless pressing it does
            // something.
            const Tag = (x.pick ? 'button' : 'div') as 'button' | 'div'
            return (
              <Tag key={i} onClick={x.pick} title={x.pick ? 'คีย์รายการนี้เข้าระบบ' : undefined}
                style={{
                  display: 'flex', gap: 12, alignItems: 'baseline', padding: '10px 14px',
                  borderTop: i ? '1px solid var(--sann-line-2)' : 0, borderLeft: 0, borderRight: 0, borderBottom: 0,
                  background: 'var(--sann-card)', fontSize: 'var(--fs-small)', width: '100%', textAlign: 'left',
                  font: 'inherit', cursor: x.pick ? 'pointer' : undefined,
                }}>
                <span style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', flexShrink: 0 }}>{x.date}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  {x.label}
                  {x.sub && <span style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>{x.sub}</span>}
                </span>
                <span style={{
                  fontFamily: 'var(--ff-mono)', fontWeight: 700, whiteSpace: 'nowrap',
                  color: x.amount > 0 ? '#047857' : '#B91C1C',
                }}>
                  {x.amount > 0 ? 'เข้า ' : 'ออก '}{THB(Math.abs(x.amount))}
                </span>
                {x.pick && <span style={{ flexShrink: 0, color: 'var(--sann-terracotta)', fontSize: 'var(--fs-caption)' }}>คีย์ ↗</span>}
              </Tag>
            )
          })}
        </div>
      )}
    </div>
  )
}
