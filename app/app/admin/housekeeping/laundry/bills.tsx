'use client'
// The laundry's invoices: which collections are on one, and whether we paid.
//
// The month figure above this used to be the answer to "what do we owe the
// laundry", and it never matched the paper. The shop does not bill a calendar
// month — against the real October invoices, ลีการ์เดนท์ ran 28 Sep → 22 Oct
// and ทุ่งเสา 27 Sep → 29 Oct, same shop, same month. No date rule reproduces
// that because the shop is not applying one.
//
// So a bill here is what a person ticked off against the paper in their hand.
// That is also the only version anyone can argue with the shop about: "these
// fifteen collections, this total" is an argument; "our software says
// October" is not.
import { useCallback, useEffect, useState } from 'react'
import { thb } from '@/lib/laundry-items'

/* eslint-disable @typescript-eslint/no-explicit-any */

const bkkToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())

export default function Bills({ propertyId, onMsg }: {
  propertyId: string | null
  onMsg: (ok: boolean, text: string) => void
}) {
  const [d, setD] = useState<any>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [making, setMaking] = useState(false)
  const [ref, setRef] = useState('')
  const [billDate, setBillDate] = useState(bkkToday())
  const [billed, setBilled] = useState('')
  const [busy, setBusy] = useState(false)
  const [openBill, setOpenBill] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/admin/laundry/bills${propertyId ? `?property_id=${propertyId}` : ''}`)
      const j = await r.json()
      if (!r.ok) { onMsg(false, j.error ?? 'โหลดบิลไม่สำเร็จ'); return }
      setD(j)
    } catch { onMsg(false, 'เชื่อมต่อไม่สำเร็จ') }
  }, [propertyId, onMsg])
  useEffect(() => { void load() }, [load])

  const unbilled: any[] = d?.unbilled ?? []
  const bills: any[] = d?.bills ?? []
  const chosen = unbilled.filter(b => picked.has(b.id))
  const ourSum = chosen.reduce((s, b) => s + (Number(b.cost) || 0), 0)
  const diff = billed === '' ? null : Math.round((Number(billed) - ourSum) * 100) / 100

  function toggle(id: string) {
    setPicked(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  async function create() {
    setBusy(true)
    try {
      const r = await fetch('/api/admin/laundry/bills', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batch_ids: [...picked], ref: ref.trim(), bill_date: billDate,
          amount_billed: billed === '' ? null : Number(billed),
        }),
      })
      const j = await r.json()
      if (!r.ok) { onMsg(false, j.error ?? 'สร้างบิลไม่สำเร็จ'); return }
      onMsg(true, `สร้างบิลแล้ว · ${j.batches} รอบ${j.unpriced ? ` · มี ${j.unpriced} ชิ้นที่ยังไม่มีราคา` : ''}`)
      setPicked(new Set()); setRef(''); setBilled(''); setMaking(false)
      void load()
    } catch { onMsg(false, 'เชื่อมต่อไม่สำเร็จ') }
    finally { setBusy(false) }
  }

  async function act(id: string, action: string, extra: Record<string, unknown> = {}) {
    setBusy(true)
    try {
      const r = await fetch('/api/admin/laundry/bills', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action, ...extra }),
      })
      const j = await r.json()
      if (!r.ok) { onMsg(false, j.error ?? 'ไม่สำเร็จ'); return }
      onMsg(true, action === 'pay' ? 'บันทึกว่าชำระแล้ว' : action === 'unpay' ? 'ยกเลิกการชำระแล้ว' : 'บันทึกแล้ว')
      void load()
    } catch { onMsg(false, 'เชื่อมต่อไม่สำเร็จ') }
    finally { setBusy(false) }
  }

  async function removeBill(id: string) {
    if (!confirm('ลบบิลนี้? รอบที่อยู่ในบิลจะกลับไปเป็นยังไม่ได้วางบิล (ข้อมูลผ้าไม่หาย)')) return
    setBusy(true)
    try {
      const r = await fetch(`/api/admin/laundry/bills?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
      const j = await r.json()
      if (!r.ok) { onMsg(false, j.error ?? 'ลบไม่สำเร็จ'); return }
      onMsg(true, `ลบบิลแล้ว · คืน ${j.released} รอบ`)
      void load()
    } catch { onMsg(false, 'เชื่อมต่อไม่สำเร็จ') }
    finally { setBusy(false) }
  }

  const unpaid = bills.filter(b => b.status === 'open')
  const owed = unpaid.reduce((s, b) => s + Number(b.amount_billed ?? b.amount_ours), 0)

  return (
    <div style={{ border: '1px solid var(--sann-line)', borderRadius: 12, background: 'var(--sann-card)', marginBottom: 18, overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '12px 14px' }}>
        <span style={{ fontSize: 'var(--fs-small)', fontWeight: 700 }}>ใบวางบิลจากโรงซัก</span>
        {unpaid.length > 0 && (
          <span className="sann-chip" style={{ color: 'var(--sann-warning-ink)', background: 'var(--sann-warning-soft)' }}>
            ยังไม่ชำระ {unpaid.length} ใบ · {thb(owed)}
          </span>
        )}
        <span style={{ flex: 1 }} />
        <button onClick={() => setMaking(v => !v)} className="sann-chip"
          style={{ cursor: 'pointer', fontWeight: 600, background: 'var(--sann-card)' }}>
          {making ? 'ยกเลิก' : `+ สร้างบิล (${unbilled.length} รอบยังไม่ได้วางบิล)`}
        </button>
      </div>

      {/* ── picking the collections that are on the paper ── */}
      {making && (
        <div style={{ borderTop: '1px solid var(--sann-line)', padding: '12px 14px', background: 'var(--sann-bg-2)' }}>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 10, lineHeight: 1.6 }}>
            ติ๊กรอบที่อยู่บนใบวางบิลที่ถืออยู่ — ไม่ต้องสนใจว่าข้ามเดือนหรือไม่ รอบบิลของร้านไม่ตรงกับเดือนปฏิทิน
          </div>

          {!unbilled.length ? (
            <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)', padding: '12px 0' }}>
              ทุกรอบที่ผ้ากลับแล้วถูกวางบิลหมดแล้ว
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 2, maxHeight: 280, overflowY: 'auto' }}>
              {unbilled.map(b => {
                const on = picked.has(b.id)
                return (
                  <label key={b.id} style={{
                    display: 'flex', alignItems: 'center', gap: 10, padding: '7px 9px', borderRadius: 8,
                    cursor: 'pointer', fontSize: 'var(--fs-small)',
                    background: on ? 'var(--sann-terracotta-soft)' : 'var(--sann-card)',
                    border: `1px solid ${on ? 'var(--sann-terracotta)' : 'var(--sann-line)'}`,
                  }}>
                    <input type="checkbox" checked={on} onChange={() => toggle(b.id)} />
                    <span style={{ flex: 1 }}>
                      ส่ง {b.sent_date}
                      <span style={{ color: 'var(--sann-muted)' }}> · รับคืน {b.returned_date ?? '—'}</span>
                    </span>
                    <span style={{ color: 'var(--sann-muted)', fontVariantNumeric: 'tabular-nums' }}>{b.totals.sent} ชิ้น</span>
                    <span style={{ width: 72, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{thb(b.cost)}</span>
                  </label>
                )
              })}
            </div>
          )}

          {picked.size > 0 && (
            <>
              <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', marginTop: 12 }}>
                <Field label="วันที่บนใบวางบิล">
                  <input type="date" value={billDate} onChange={e => setBillDate(e.target.value)} style={INPUT} />
                </Field>
                <Field label="เลขที่ใบวางบิล (ถ้ามี)">
                  <input value={ref} onChange={e => setRef(e.target.value)} placeholder="เช่น 31-10-2569" style={INPUT} />
                </Field>
                <Field label="ยอดที่ร้านเรียกเก็บ">
                  <input type="number" inputMode="decimal" value={billed} onChange={e => setBilled(e.target.value)}
                    placeholder="ไม่ใส่ก็ได้" style={INPUT} />
                </Field>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 12, fontSize: 'var(--fs-small)' }}>
                <span>{picked.size} รอบ · ของเราคิดได้ <b>{thb(ourSum)}</b></span>
                {/* The gap between our arithmetic and theirs is the reason for
                    keeping a count at all; it is shown before the bill is
                    saved, while somebody still has the paper open. */}
                {diff !== null && diff !== 0 && (
                  <span style={{ color: diff > 0 ? 'var(--sann-danger)' : 'var(--sann-success)', fontWeight: 600 }}>
                    {diff > 0 ? 'ร้านเรียกเก็บมากกว่า' : 'ร้านเรียกเก็บน้อยกว่า'} {thb(Math.abs(diff))}
                  </span>
                )}
                {diff === 0 && <span style={{ color: 'var(--sann-success)', fontWeight: 600 }}>ตรงกันพอดี ✓</span>}
              </div>

              <button onClick={create} disabled={busy} className="sann-btn"
                style={{ width: '100%', marginTop: 10, padding: '11px', borderRadius: 10, fontSize: 'var(--fs-body)', fontWeight: 600, cursor: busy ? 'default' : 'pointer' }}>
                {busy ? 'กำลังบันทึก…' : `สร้างบิลจาก ${picked.size} รอบ`}
              </button>
            </>
          )}
        </div>
      )}

      {/* ── the bills themselves ── */}
      {bills.length > 0 && (
        <div style={{ borderTop: '1px solid var(--sann-line)' }}>
          {bills.map(b => {
            const open = openBill === b.id
            const gap = b.amount_billed == null ? null
              : Math.round((Number(b.amount_billed) - Number(b.amount_ours)) * 100) / 100
            return (
              <div key={b.id} style={{ borderBottom: '1px solid var(--sann-line)', padding: '11px 14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span className={`admin-pill ${b.status === 'paid' ? 'checked_in' : 'confirmed'}`}>
                    {b.status === 'paid' ? 'ชำระแล้ว' : 'ยังไม่ชำระ'}
                  </span>
                  <span style={{ fontSize: 'var(--fs-small)', fontWeight: 600 }}>
                    {b.bill_date}{b.ref ? ` · ${b.ref}` : ''}
                  </span>
                  <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                    {b.batch_count} รอบ
                  </span>
                  <span style={{ flex: 1 }} />
                  <span style={{ fontSize: 'var(--fs-body)', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                    {thb(Number(b.amount_billed ?? b.amount_ours))}
                  </span>
                </div>

                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 4 }}>
                  ของเราคิดได้ {thb(Number(b.amount_ours))}
                  {gap !== null && gap !== 0 && (
                    <span style={{ color: 'var(--sann-danger)' }}>
                      {' '}· ต่าง {thb(Math.abs(gap))} ({gap > 0 ? 'ร้านมากกว่า' : 'ร้านน้อยกว่า'})
                    </span>
                  )}
                  {gap === 0 && <span style={{ color: 'var(--sann-success)' }}> · ตรงกัน ✓</span>}
                  {b.status === 'paid' && b.paid_at && (
                    <> · ชำระ {String(b.paid_at).slice(0, 10)}{b.paid_by ? ` โดย ${b.paid_by}` : ''}{b.paid_method ? ` (${b.paid_method})` : ''}</>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 7, marginTop: 8, flexWrap: 'wrap' }}>
                  <Chip onClick={() => setOpenBill(open ? null : b.id)}>{open ? 'ซ่อนรอบ' : `ดู ${b.batch_count} รอบ`}</Chip>
                  {b.status === 'open'
                    ? <Chip onClick={() => act(b.id, 'pay', { method: prompt('ชำระด้วยวิธีไหน? (เงินสด / โอน)') ?? '' })} busy={busy}>✓ บันทึกว่าชำระแล้ว</Chip>
                    : <Chip onClick={() => act(b.id, 'unpay')} busy={busy}>ยกเลิกการชำระ</Chip>}
                  {b.status === 'open' && <Chip danger onClick={() => removeBill(b.id)} busy={busy}>ลบบิล</Chip>}
                </div>

                {open && (
                  <div style={{ marginTop: 9, display: 'grid', gap: 2 }}>
                    {b.batches.map((x: any) => (
                      <div key={x.id} style={{ display: 'flex', gap: 10, fontSize: 'var(--fs-caption)', padding: '4px 9px', background: 'var(--sann-bg-2)', borderRadius: 7 }}>
                        <span style={{ flex: 1 }}>ส่ง {x.sent_date} · รับคืน {x.returned_date ?? '—'}</span>
                        <span style={{ color: 'var(--sann-muted)' }}>{x.totals.sent} ชิ้น</span>
                        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{thb(x.cost)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

const INPUT: React.CSSProperties = {
  width: '100%', padding: '8px 10px', borderRadius: 8, fontSize: 'var(--fs-small)',
  border: '1px solid var(--sann-line)', background: 'var(--sann-card)',
  color: 'var(--sann-ink)', fontFamily: 'inherit',
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'block' }}>
      <span style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 4 }}>{label}</span>
      {children}
    </label>
  )
}

function Chip({ children, onClick, busy, danger }: {
  children: React.ReactNode; onClick: () => void; busy?: boolean; danger?: boolean
}) {
  return (
    <button onClick={onClick} disabled={busy} className="sann-chip" style={{
      cursor: busy ? 'default' : 'pointer', fontWeight: 600, background: 'var(--sann-card)',
      opacity: busy ? .5 : 1, ...(danger ? { color: 'var(--sann-danger)' } : {}),
    }}>{children}</button>
  )
}
