'use client'
// Admin → Housekeeping → Laundry: the HK Manager's re-check.
//
// The two counts on the public page are made by whoever was working that day,
// on a page with no login. That is deliberate — there is no permanent
// housekeeper, and a password nobody has been issued is a reason to write the
// count on a receipt instead. It is also why those two signatures cannot be
// the control. This screen is the third: a staff account, checking the
// shortfall against what left, before a batch is closed.
//
// The queue leads with what is wrong, because a list sorted by date buries a
// three-towel loss under a fortnight of batches that balanced.
import { openFileAfter } from '@/lib/open-file'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AdminTopbar, useAdminProperty } from '../../admin-shell'
import { propertyThByName } from '@/lib/property-th'
import Bills from './bills'
import { shrinkForUpload, tooBig } from '@/lib/photo-shrink'
import {
  LAUNDRY_ITEMS, LAUNDRY_ALL_ITEMS, RETIRED_ITEMS, LAUNDRY_STATUS, LAUNDRY_VENDORS, LAUNDRY_QUOTE, LAUNDRY_PRICE,
  shortLines, daysOut, vendorLabel, costOf, thb,
  type LaundryStatus,
} from '@/lib/laundry-items'

/* eslint-disable @typescript-eslint/no-explicit-any */

interface Batch {
  id: string; property_id: string; property_name: string; vendor: string
  sent_date: string; sent_by: string; status: LaundryStatus
  returned_date: string | null; received_by: string | null
  verified_at: string | null; verified_by: string | null; verify_note: string | null
  items: Record<string, { sent?: number; returned?: number; returned_reported?: number; sent_reported?: number }>
  note: string | null
  bill_photo_url: string | null
  totals: { sent: number; returned: number; short: number }
}

export default function LaundryReviewPage() {
  const { activeId } = useAdminProperty()
  const [rows, setRows] = useState<Batch[]>([])
  const [today, setToday] = useState('')
  const [loading, setLoading] = useState(true)
  const [openId, setOpenId] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  // Empty until a month is picked: the bill is a monthly conversation with the
  // laundry, and it is not what the desk opens this page for day to day.
  const [month, setMonth] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch(`/api/admin/laundry${activeId ? `?property_id=${activeId}` : ''}`)
      const j = await r.json()
      setRows(j.batches ?? []); setToday(j.today ?? '')
    } finally { setLoading(false) }
  }, [activeId])
  useEffect(() => { void load() }, [load])

  const toCheck = rows.filter(r => r.status === 'returned')
  const stillOut = rows.filter(r => r.status === 'sent')
  const closed = rows.filter(r => r.status === 'verified')
  const lostPieces = closed.reduce((s, r) => s + Math.max(0, r.totals.short), 0)

  // ── Which month a batch is billed in ────────────────────────────────
  //
  // The date the laundry DELIVERS, not the date we hand the bags over. This
  // was the other way round, on the reasoning that the shop's own slip carries
  // the collection date — it does not. The owner reads the real invoices: the
  // shop bills on the day it brings the clean linen back, so a bundle
  // collected on the 31st and returned on the 2nd belongs to the next month's
  // bill, and filing it by collection put it on the wrong one.
  //
  // A batch still out has no return date and therefore no month. That is
  // right rather than a gap: the shop has not delivered it, so it is on
  // nobody's invoice yet. It reappears the moment it is counted back.
  const billMonth = (r: Batch) => r.returned_date?.slice(0, 7) ?? null

  // Every month that has a batch in it, newest first — a picker offering
  // months with nothing in them is a picker that mostly shows empty reports.
  const months = [...new Set(rows.map(billMonth).filter(Boolean) as string[])].sort().reverse()
  const monthRows = month ? rows.filter(r => billMonth(r) === month) : []
  const monthStillOut = rows.filter(r => !r.returned_date).length
  const monthCost = monthRows.reduce((acc, r) => {
    // Priced on the tariff in force when it came back, for the same reason:
    // that is the day the shop works out what to charge.
    const c = costOf(r.items, 'sent', r.returned_date ?? r.sent_date)
    acc.subtotal += c.subtotal
    acc.vat += c.vat
    acc.priced += c.pricedPieces
    acc.unpriced += c.unpricedPieces
    for (const l of c.lines) {
      const cur = acc.byItem.get(l.key) ?? { th: l.th, qty: 0, unit: l.unit, amount: 0 }
      cur.qty += l.qty; cur.amount += l.amount
      acc.byItem.set(l.key, cur)
    }
    for (const u of c.unpriced) {
      const cur = acc.noPrice.get(u.key) ?? { th: u.th, qty: 0 }
      cur.qty += u.qty
      acc.noPrice.set(u.key, cur)
    }
    return acc
  }, {
    subtotal: 0, vat: 0, priced: 0, unpriced: 0,
    byItem: new Map<string, { th: string; qty: number; unit: number; amount: number }>(),
    noPrice: new Map<string, { th: string; qty: number }>(),
  })

  const monthVat = Math.round(monthCost.vat * 100) / 100
  const monthTotal = Math.round((monthCost.subtotal + monthVat) * 100) / 100

  return (
    <>
      <AdminTopbar title="Laundry" />
      <div className="admin-page" style={{ padding: '18px 20px 90px' }}>
        <div className="admin-page-header">
          <div>
            <h1>Laundry</h1>
            <div className="sub">ตรวจสอบผ้าส่งซัก · ป้องกันผ้าหาย</div>
          </div>
          <button className="sann-btn secondary" onClick={load}>↻ Refresh</button>
        </div>

        {msg && (
          <div style={{
            padding: '11px 14px', borderRadius: 10, marginBottom: 14, fontSize: 'var(--fs-small)',
            background: msg.ok ? '#ECFDF5' : '#FEF2F2', border: `1px solid ${msg.ok ? '#A7F3D0' : '#FECACA'}`,
            color: msg.ok ? '#065F46' : '#991B1B',
          }}>{msg.text}</div>
        )}

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 18 }}>
          <Chip n={toCheck.length} label="รอตรวจสอบ" fg="#1D4ED8" bg="#EFF6FF" />
          <Chip n={stillOut.length} label="ยังไม่ได้ผ้ากลับ" fg="#B45309" bg="#FFF7ED" />
          <Chip n={lostPieces} label="ผ้าขาดสะสม (ชิ้น)" fg={lostPieces ? '#B91C1C' : '#047857'} bg={lostPieces ? '#FEF2F2' : '#ECFDF5'} />
        </div>

        {/* ── The monthly bill ──────────────────────────────────────────
            Closed by default. This page is opened every day to check a
            shortfall; the invoice conversation happens once a month, and a
            report permanently expanded above the queue would push the work
            below the fold for the sake of a number nobody needs today. */}
        {/* The invoices themselves, above the month figure: this is what
            anybody actually owes money against. The month below stays as a
            rough view — useful for a glance, but the shop's billing cycle is
            not a calendar month, so it is not what gets paid. */}
        <Bills propertyId={activeId ?? null}
          onMsg={(ok, text) => setMsg({ ok, text })} />

        {months.length > 0 && (
          <div style={{ border: '1px solid var(--sann-line)', borderRadius: 12, background: 'var(--sann-card)', marginBottom: 18, overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '12px 14px' }}>
              <span style={{ fontSize: 'var(--fs-small)', fontWeight: 700 }}>ค่าซักรายเดือน</span>
              <select value={month} onChange={e => setMonth(e.target.value)}
                style={{
                  padding: '7px 11px', borderRadius: 8, fontSize: 'var(--fs-small)', fontFamily: 'inherit',
                  border: '1px solid var(--sann-line)', background: 'var(--sann-bg-2)', color: 'var(--sann-ink)',
                }}>
                <option value="">— เลือกเดือน —</option>
                {months.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
              {month && (
                <>
                  <span style={{ flex: 1 }} />
                  <span style={{ fontSize: 'var(--fs-title)', fontWeight: 800, color: 'var(--sann-terracotta)' }}>{thb(monthTotal)}</span>
                </>
              )}
            </div>

            {month && (
              <div style={{ borderTop: '1px solid var(--sann-line)', padding: '12px 14px' }}>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 10 }}>
                  {monthRows.length} รอบ · นับตามวันที่โรงซักส่งผ้าคืน
                  {' '}· คิดราคาได้ {monthCost.priced} ชิ้น
                  {' '}· ราคาต่อชิ้นตาม{LAUNDRY_QUOTE.ref} ({LAUNDRY_QUOTE.date})
                  {/* A bundle still at the shop is on nobody's invoice yet.
                      Said here so a total that looks light has a reason
                      beside it rather than leaving someone to hunt. */}
                  {monthStillOut > 0 && (
                    <> · ยังมี {monthStillOut} รอบที่ยังไม่ได้ผ้ากลับ ยังไม่เข้าบิลเดือนไหน</>
                  )}
                  {monthVat > 0
                    ? ` · รวม VAT ${thb(monthVat)} แล้ว`
                    : (LAUNDRY_QUOTE.vatNote ?? ' · ราคารวม VAT แล้ว')}
                </div>

                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-small)' }}>
                  <thead>
                    <tr>
                      {['ชนิดผ้า', 'จำนวน', 'ราคา/ชิ้น', 'รวม'].map((h, i) => (
                        <th key={h} style={{ textAlign: i ? 'right' : 'left', padding: '0 0 7px', fontSize: 'var(--fs-caption)', letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--sann-muted)', borderBottom: '1px solid var(--sann-line)' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[...monthCost.byItem.values()].sort((a, b) => b.amount - a.amount).map(l => (
                      <tr key={l.th}>
                        <td style={{ padding: '7px 0', borderBottom: '1px solid var(--sann-line)' }}>{l.th}</td>
                        <td style={{ padding: '7px 0', textAlign: 'right', borderBottom: '1px solid var(--sann-line)', fontVariantNumeric: 'tabular-nums' }}>{l.qty}</td>
                        <td style={{ padding: '7px 0', textAlign: 'right', borderBottom: '1px solid var(--sann-line)', color: 'var(--sann-muted)', fontVariantNumeric: 'tabular-nums' }}>{thb(l.unit)}</td>
                        <td style={{ padding: '7px 0', textAlign: 'right', borderBottom: '1px solid var(--sann-line)', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{thb(l.amount)}</td>
                      </tr>
                    ))}
                    <tr>
                      <td style={{ padding: '9px 0', fontWeight: 700 }}>รวมทั้งเดือน</td>
                      <td style={{ padding: '9px 0', textAlign: 'right', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{monthCost.priced}</td>
                      <td />
                      <td style={{ padding: '9px 0', textAlign: 'right', fontWeight: 800, fontSize: 'var(--fs-body)', color: 'var(--sann-terracotta)', fontVariantNumeric: 'tabular-nums' }}>{thb(monthTotal)}</td>
                    </tr>
                  </tbody>
                </table>

                {/* Named, not hidden. A total that quietly leaves pieces out is
                    worse than one that says which pieces it left out. */}
                {monthCost.unpriced > 0 && (
                  <div style={{ marginTop: 11, padding: '10px 12px', borderRadius: 9, background: '#FFF7ED', border: '1px solid #FED7AA', fontSize: 'var(--fs-caption)', color: '#9A5B0D', lineHeight: 1.7 }}>
                    ยังไม่รวม {monthCost.unpriced} ชิ้น ที่ไม่มีราคาในใบเสนอราคา —{' '}
                    {[...monthCost.noPrice.values()].map(u => `${u.th} ${u.qty}`).join(' · ')}
                    <br />ต้องขอราคาจากโรงซักเพิ่ม แล้วจึงจะรวมเข้ายอดได้
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {loading && <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)' }}>กำลังโหลด…</div>}

        {toCheck.length > 0 && (
          <Section title={`รอตรวจสอบ · ${toCheck.length}`}>
            {/* Short batches first: the ones that need a decision, not a tick. */}
            {[...toCheck].sort((a, b) => b.totals.short - a.totals.short).map(b => (
              <Card key={b.id} b={b} today={today}
                open={openId === b.id} onToggle={() => setOpenId(openId === b.id ? null : b.id)}
                onDone={(t) => { setOpenId(null); setMsg({ ok: true, text: t }); void load() }}
                onError={(t) => setMsg({ ok: false, text: t })} />
            ))}
          </Section>
        )}

        {stillOut.length > 0 && (
          <Section title={`ยังไม่ได้ผ้ากลับ · ${stillOut.length}`}>
            {stillOut.map(b => (
              <Card key={b.id} b={b} today={today}
                open={openId === b.id} onToggle={() => setOpenId(openId === b.id ? null : b.id)}
                onDone={(t) => { setMsg({ ok: true, text: t }); void load() }}
                onError={(t) => setMsg({ ok: false, text: t })} />
            ))}
          </Section>
        )}

        {closed.length > 0 && (
          <Section title={`ตรวจสอบแล้ว · ${closed.length}`}>
            {closed.slice(0, 40).map(b => (
              <Card key={b.id} b={b} today={today}
                open={openId === b.id} onToggle={() => setOpenId(openId === b.id ? null : b.id)}
                onDone={(t) => { setMsg({ ok: true, text: t }); void load() }}
                onError={(t) => setMsg({ ok: false, text: t })} />
            ))}
          </Section>
        )}

        {!loading && !rows.length && (
          <div style={{ textAlign: 'center', color: 'var(--sann-muted)', fontSize: 'var(--fs-body)', padding: '40px 0' }}>
            ยังไม่มีรายการส่งผ้า — แม่บ้านบันทึกได้ที่ <code>app.sannstay.com/laundry</code>
          </div>
        )}
      </div>
    </>
  )
}

function Card({ b, today, open, onToggle, onDone, onError }: {
  b: Batch; today: string; open: boolean; onToggle: () => void
  onDone: (msg: string) => void; onError: (msg: string) => void
}) {
  const st = LAUNDRY_STATUS[b.status]
  const lines = shortLines(b.items)
  // What this bundle costs to wash, priced on what left.
  // Priced on the tariff in force the day the shop delivered, which is the
  // day it works out what to charge — the same basis the monthly bill uses.
  // While the batch is still out there is no such day yet, so today's tariff
  // stands in and the figure is an estimate.
  const cost = costOf(b.items, 'sent', b.returned_date ?? undefined)
  const [note, setNote] = useState('')
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  // Correcting which laundry, or a date — the mis-taps, as opposed to the
  // miscounts, which go through verify() below and keep their original.
  const [editing, setEditing] = useState(false)
  const [eVendor, setEVendor] = useState(b.vendor)
  const [eSent, setESent] = useState(b.sent_date)
  const [eBack, setEBack] = useState(b.returned_date ?? '')
  const [sentCounts, setSentCounts] = useState<Record<string, string>>({})
  const canVerify = b.status === 'returned'
  // A batch still out is always editable: nothing has been compared yet.
  const canEditSent = b.status === 'sent'
  // A counted batch — returned or verified — can be reopened and corrected on
  // BOTH sides. It could not be: the rule was that what left is fixed once the
  // bundle is back, because moving it rewrites a shortfall somebody may have
  // acted on. True, and it left the manager who finds a miscount a week later
  // with no way to fix it, so the month stayed wrong because the record was
  // easier to leave than to correct. Reopening is now explicit, both originals
  // are kept, and a reason is required.
  const counted = b.status === 'returned' || b.status === 'verified'
  const [fixing, setFixing] = useState(false)
  const editCounts = fixing && counted

  const sentEdited = Object.entries(sentCounts).filter(([k, v]) =>
    v !== '' && (Number(v) || 0) !== (Number(b.items?.[k]?.sent) || 0))
  const backEdited = Object.entries(counts).filter(([k, v]) =>
    v !== '' && (Number(v) || 0) !== (Number(b.items?.[k]?.returned) || 0))

  async function saveFix() {
    if (!note.trim()) { onError('ต้องใส่หมายเหตุว่าแก้เพราะอะไร'); return }
    setBusy(true)
    try {
      const r = await fetch('/api/admin/laundry', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: b.id, action: 'edit', note: note.trim(),
          ...(sentEdited.length ? { sent_items: Object.fromEntries(sentEdited.map(([k, v]) => [k, Number(v) || 0])) } : {}),
          ...(backEdited.length ? { returned_items: Object.fromEntries(backEdited.map(([k, v]) => [k, Number(v) || 0])) } : {}),
        }),
      })
      const j = await r.json()
      if (!r.ok) { onError(j.error ?? 'บันทึกไม่สำเร็จ'); return }
      const bits = [
        sentEdited.length ? `ส่ง ${sentEdited.length}` : '',
        backEdited.length ? `กลับ ${backEdited.length}` : '',
      ].filter(Boolean).join(' · ')
      onDone(`แก้จำนวนแล้ว (${bits})`)
    } catch { onError('เชื่อมต่อไม่สำเร็จ') }
    finally { setBusy(false) }
  }

  async function saveSent() {
    setBusy(true)
    try {
      const r = await fetch('/api/admin/laundry', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: b.id, action: 'edit', note: note.trim() || null,
          sent_items: Object.fromEntries(sentEdited.map(([k, v]) => [k, Number(v) || 0])),
        }),
      })
      const j = await r.json()
      if (!r.ok) { onError(j.error ?? 'บันทึกไม่สำเร็จ'); return }
      onDone(`แก้จำนวนที่ส่งแล้ว ${sentEdited.length} รายการ`)
    } catch { onError('เชื่อมต่อไม่สำเร็จ') }
    finally { setBusy(false) }
  }

  // A separate confirm step, not a browser confirm(): the reason is required,
  // and a native dialog has nowhere to type one.
  const [killing, setKilling] = useState(false)
  const [killWhy, setKillWhy] = useState('')

  async function remove() {
    if (!killWhy.trim()) { onError('ต้องใส่เหตุผลที่ลบด้วย'); return }
    setBusy(true)
    try {
      const r = await fetch(`/api/admin/laundry?id=${b.id}&reason=${encodeURIComponent(killWhy.trim())}`,
        { method: 'DELETE' })
      const j = await r.json()
      if (!r.ok) { onError(j.error ?? 'ลบไม่สำเร็จ'); return }
      onDone(`ลบรอบวันที่ ${b.sent_date} (${j.deleted.sent} ชิ้น) แล้ว`)
    } catch { onError('เชื่อมต่อไม่สำเร็จ') }
    finally { setBusy(false) }
  }

  async function saveEdit() {
    setBusy(true)
    try {
      const r = await fetch('/api/admin/laundry', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: b.id, action: 'edit',
          vendor: eVendor, sent_date: eSent,
          ...(b.status !== 'sent' && eBack ? { returned_date: eBack } : {}),
        }),
      })
      const j = await r.json()
      if (!r.ok) { onError(j.error ?? 'บันทึกไม่สำเร็จ'); return }
      setEditing(false)
      onDone(j.action === 'unchanged' ? 'ไม่มีอะไรเปลี่ยน' : 'แก้ไขรายการแล้ว')
    } catch { onError('เชื่อมต่อไม่สำเร็จ') }
    finally { setBusy(false) }
  }

  const edited = Object.entries(counts).filter(([k, v]) =>
    v !== '' && (Number(v) || 0) !== (Number(b.items?.[k]?.returned) || 0))

  async function verify() {
    if (edited.length && !note.trim()) {
      onError('แก้จำนวนแล้วต้องใส่หมายเหตุว่าแก้เพราะอะไร'); return
    }
    setBusy(true)
    try {
      const r = await fetch('/api/admin/laundry', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: b.id, note: note.trim() || null,
          items: Object.fromEntries(edited.map(([k, v]) => [k, Number(v) || 0])),
        }),
      })
      const j = await r.json()
      if (!r.ok) { onError(j.error ?? 'บันทึกไม่สำเร็จ'); return }
      onDone(j.totals.short > 0
        ? `ตรวจสอบแล้ว — บันทึกผ้าขาด ${j.totals.short} ชิ้น`
        : 'ตรวจสอบแล้ว — ผ้าครบ')
    } catch { onError('เชื่อมต่อไม่สำเร็จ') }
    finally { setBusy(false) }
  }

  return (
    <div style={{
      border: `1px solid ${b.totals.short > 0 && b.status !== 'sent' ? '#FCA5A5' : 'var(--sann-line)'}`,
      borderRadius: 12, padding: 14, background: 'var(--sann-card)', marginBottom: 10,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, padding: '3px 8px', borderRadius: 999, background: st.bg, color: st.fg }}>{st.th}</span>
        <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{propertyThByName(b.property_name)} · {vendorLabel(b.vendor)}</span>
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{b.sent_date}</span>
      </div>

      <div style={{ fontSize: 'var(--fs-body)', marginTop: 7 }}>
        ส่ง <b>{b.totals.sent}</b> ชิ้น
        {b.status !== 'sent' && <> · กลับ <b>{b.totals.returned}</b></>}
        {b.status !== 'sent' && b.totals.short > 0 && <span style={{ color: '#B91C1C', fontWeight: 700 }}> · ขาด {b.totals.short} ชิ้น</span>}
        {b.status !== 'sent' && b.totals.short === 0 && <span style={{ color: '#047857', fontWeight: 700 }}> · ครบ</span>}
      </div>

      <div style={{ fontSize: 'var(--fs-small)', marginTop: 4, color: 'var(--sann-muted)' }}>
        ค่าซัก <b style={{ color: 'var(--sann-ink)' }}>{thb(cost.total)}</b>
        {cost.unpricedPieces > 0 && (
          <span style={{ color: '#B45309' }}> · ยังไม่รวม {cost.unpricedPieces} ชิ้นที่ไม่มีราคา</span>
        )}
      </div>

      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3, lineHeight: 1.6 }}>
        ผู้ส่ง {b.sent_by}
        {b.received_by && <> · ผู้นับกลับ {b.received_by} ({b.returned_date})</>}
        {b.verified_by && <> · ✓ ตรวจโดย {b.verified_by}</>}
        {b.status === 'sent' && <> · ออกไปแล้ว {daysOut(b.sent_date, today)} วัน</>}
      </div>

      {/* The laundry's own slip. Said either way on a counted batch: a bill
          nobody attached is a gap in the evidence, and a card that simply
          shows nothing looks the same as one that was never checked. */}
      {b.status !== 'sent' && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 'var(--fs-caption)', marginTop: 4 }}>
          {b.bill_photo_url
            ? <BillLink path={b.bill_photo_url} />
            : <span style={{ color: '#B45309' }}>ไม่ได้แนบบิลจากโรงซัก</span>}
          <BillAttach batchId={b.id} replacing={!!b.bill_photo_url} onDone={onDone} onError={onError} />
        </div>
      )}

      {b.note && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 4 }}>หมายเหตุผู้ส่ง: {b.note}</div>}
      {b.verify_note && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-ink)', marginTop: 4, fontStyle: 'italic' }}>ผู้ตรวจ: {b.verify_note}</div>}

      {lines.length > 0 && b.status !== 'sent' && (
        <div style={{ fontSize: 'var(--fs-caption)', color: '#B91C1C', marginTop: 6, lineHeight: 1.6 }}>
          {lines.map(l => `${l.th}: ส่ง ${l.sent} กลับ ${l.returned}`).join(' · ')}
        </div>
      )}

      {/* Editing is offered on EVERY batch, including ones still out and ones
          already verified: a laundry picked wrong on the way out is wrong for
          the whole life of the row, and the moment it is noticed is whenever
          somebody happens to read the card. */}
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginTop: 9 }}>
        {/* Every status opens. A batch still out had no way to show what is
            in it, which is exactly the batch whose list is worth checking —
            it is the number the eventual shortfall gets measured against.

            Drawn as buttons rather than as coloured words. These sit under
            three lines of prose on a wide card, and a text link there reads as
            part of the sentence above it: the one on the still-out batches did
            nothing when pressed for a week and nobody could tell, because
            nothing about it looked pressable in the first place. */}
        <CardBtn onClick={onToggle} primary={canVerify || canEditSent} open={open}>
          {open ? 'ซ่อนรายละเอียด'
            : canVerify ? 'ตรวจสอบรายการนี้'
            : canEditSent ? 'ดู / แก้รายการผ้า'
            : 'ดูรายละเอียด'}
        </CardBtn>
        <CardBtn onClick={() => setEditing(v => !v)} open={editing}>
          {editing ? 'ยกเลิกการแก้ไข' : '✎ แก้โรงซัก / วันที่'}
        </CardBtn>
      </div>

      {editing && (
        <div style={{ marginTop: 11, padding: 13, borderRadius: 10, background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)' }}>
          <div style={{ display: 'grid', gap: 10 }}>
            <label style={{ display: 'grid', gap: 4 }}>
              <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>โรงซัก</span>
              <select value={eVendor} onChange={e => setEVendor(e.target.value)} style={EDIT_FIELD}>
                {/* The batch's own vendor stays selectable even after we stop
                    using that laundry, so opening this box cannot silently
                    reassign a historical row just by being opened. */}
                {!LAUNDRY_VENDORS.some(v => v.key === b.vendor) && (
                  <option value={b.vendor}>{vendorLabel(b.vendor)}</option>
                )}
                {LAUNDRY_VENDORS.map(v => <option key={v.key} value={v.key}>{v.th}</option>)}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 4 }}>
              <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>วันที่ส่ง</span>
              <input type="date" value={eSent} onChange={e => setESent(e.target.value)} style={EDIT_FIELD} />
            </label>
            {b.status !== 'sent' && (
              <label style={{ display: 'grid', gap: 4 }}>
                <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>วันที่รับคืน</span>
                <input type="date" value={eBack} onChange={e => setEBack(e.target.value)} style={EDIT_FIELD} />
              </label>
            )}
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.6 }}>
              แก้ได้เฉพาะโรงซักและวันที่ — จำนวนผ้าแก้ที่ &ldquo;ตรวจสอบรายการนี้&rdquo; ซึ่งจะเก็บยอดเดิมที่แม่บ้านนับไว้ด้วย
            </div>
            <button onClick={saveEdit} disabled={busy}
              style={{
                padding: '9px 16px', borderRadius: 8, border: 0, cursor: busy ? 'default' : 'pointer',
                background: 'var(--sann-terracotta)', color: '#fff', fontSize: 'var(--fs-small)', fontWeight: 600,
                fontFamily: 'inherit', justifySelf: 'start', opacity: busy ? .6 : 1,
              }}>
              {busy ? 'กำลังบันทึก…' : 'บันทึกการแก้ไข'}
            </button>

            {/* A mis-tap makes a row that is not wrong so much as fictional —
                a duplicate, a blank, the wrong property — and there is nothing
                underneath it to correct. But this is the only destructive door
                into an evidence table, so it asks why, and the whole row goes
                to the audit log before it goes. */}
            <div style={{ borderTop: '1px solid var(--sann-line)', paddingTop: 11, marginTop: 3 }}>
              {!killing ? (
                <button onClick={() => setKilling(true)}
                  style={{
                    border: '1px solid #FECACA', background: '#FEF2F2', color: '#B91C1C',
                    padding: '7px 13px', borderRadius: 8, fontSize: 'var(--fs-caption)', fontWeight: 600,
                    fontFamily: 'inherit', cursor: 'pointer',
                  }}>
                  🗑 ลบรอบนี้ทิ้ง
                </button>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  <div style={{ fontSize: 'var(--fs-caption)', color: '#B91C1C', lineHeight: 1.6 }}>
                    ลบรอบวันที่ <b>{b.sent_date}</b> · ส่ง <b>{b.totals.sent} ชิ้น</b> · ผู้ส่ง {b.sent_by}
                    {b.status !== 'sent' && ' (นับผ้ากลับไปแล้ว)'} — ย้อนกลับไม่ได้
                  </div>
                  <input value={killWhy} onChange={e => setKillWhy(e.target.value)}
                    placeholder="จำเป็น — ลบเพราะอะไร เช่น คีย์ซ้ำ"
                    style={{ ...EDIT_FIELD, border: `1px solid ${killWhy.trim() ? 'var(--sann-line)' : '#FCA5A5'}` }} />
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button onClick={remove} disabled={busy || !killWhy.trim()}
                      style={{
                        padding: '8px 15px', borderRadius: 8, border: 0, fontSize: 'var(--fs-small)', fontWeight: 600,
                        fontFamily: 'inherit', background: '#B91C1C', color: '#fff',
                        cursor: busy || !killWhy.trim() ? 'default' : 'pointer',
                        opacity: busy || !killWhy.trim() ? .5 : 1,
                      }}>
                      {busy ? 'กำลังลบ…' : 'ยืนยันลบ'}
                    </button>
                    <button onClick={() => { setKilling(false); setKillWhy('') }}
                      style={{ ...EDIT_FIELD, cursor: 'pointer', fontWeight: 600, color: 'var(--sann-muted)' }}>
                      ยกเลิก
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {open && (
        <div style={{ marginTop: 12, borderTop: '1px solid var(--sann-line)', paddingTop: 12 }}>
          <div style={{ display: 'grid', gap: 4 }}>
            {/* While the batch is out, every line of the printed form shows,
                not just the ones with a number: a housekeeper who missed a
                line entirely cannot be corrected on a list that only contains
                the lines she filled in. */}
            {LAUNDRY_ALL_ITEMS.filter(i =>
              ((canEditSent || editCounts) && !RETIRED_ITEMS.some(r => r.key === i.key))
              || (Number(b.items?.[i.key]?.sent) || 0) > 0
              || (Number(b.items?.[i.key]?.returned) || 0) > 0).map(i => {
              const sent = Number(b.items[i.key]?.sent) || 0
              const back = Number(b.items[i.key]?.returned) || 0
              const rep = b.items[i.key]?.returned_reported
              const sentRep = b.items[i.key]?.sent_reported
              return (
                <div key={i.key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--fs-small)', padding: '3px 0' }}>
                  <span style={{ flex: 1, color: canEditSent && !sent ? 'var(--sann-muted)' : 'var(--sann-ink)' }}>{i.th}</span>
                  {canEditSent || editCounts ? (
                    <input type="number" min={0} inputMode="numeric"
                      value={sentCounts[i.key] ?? String(sent)}
                      onChange={e => setSentCounts(c => ({ ...c, [i.key]: e.target.value }))}
                      style={{
                        width: 58, padding: '5px 6px', textAlign: 'center', fontSize: 'var(--fs-small)',
                        borderRadius: 7, border: '1px solid var(--sann-line)',
                        background: 'var(--sann-card)', color: 'var(--sann-ink)', fontFamily: 'inherit',
                      }} />
                  ) : (
                    <span style={{ color: 'var(--sann-muted)', fontVariantNumeric: 'tabular-nums' }}>{sent} →</span>
                  )}
                  {canEditSent && !editCounts ? null : canVerify || editCounts ? (
                    <input type="number" min={0} inputMode="numeric"
                      value={counts[i.key] ?? String(back)}
                      onChange={e => setCounts(c => ({ ...c, [i.key]: e.target.value }))}
                      style={{
                        width: 58, padding: '5px 6px', textAlign: 'center', fontSize: 'var(--fs-small)',
                        borderRadius: 7, border: `1px solid ${sent !== back ? '#FCA5A5' : 'var(--sann-line)'}`,
                        background: 'var(--sann-card)', color: 'var(--sann-ink)', fontFamily: 'inherit',
                      }} />
                  ) : (
                    <span style={{ width: 58, textAlign: 'center', fontWeight: sent !== back ? 700 : 400, color: sent !== back ? '#B91C1C' : 'var(--sann-ink)', fontVariantNumeric: 'tabular-nums' }}>{back}</span>
                  )}
                  {/* What the housekeeper wrote, when the manager changed it —
                      the pattern of who miscounts is the point. */}
                  {rep !== undefined && rep !== back && (
                    <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', whiteSpace: 'nowrap' }}>(แจ้ง {rep})</span>
                  )}
                  {sentRep !== undefined && sentRep !== sent && (
                    <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', whiteSpace: 'nowrap' }}>(ส่งแจ้ง {sentRep})</span>
                  )}
                  {/* Priced off what left, per line, so the batch total can be
                      checked against the shop's slip without a calculator. */}
                  <span style={{ width: 82, textAlign: 'right', fontSize: 'var(--fs-caption)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', color: LAUNDRY_PRICE[i.key] == null ? '#B45309' : 'var(--sann-muted)' }}>
                    {!sent ? '' : LAUNDRY_PRICE[i.key] == null ? 'ไม่มีราคา' : `${sent}×${LAUNDRY_PRICE[i.key]} = ${thb(sent * LAUNDRY_PRICE[i.key])}`}
                  </span>
                </div>
              )
            })}
          </div>

          {canEditSent && (
            <>
              <input value={note} onChange={e => setNote(e.target.value)}
                placeholder="หมายเหตุ (ถ้ามี) — แก้เพราะอะไร"
                style={{
                  width: '100%', marginTop: 12, padding: '10px 12px', fontSize: 'var(--fs-body)', borderRadius: 10,
                  border: '1px solid var(--sann-line)', background: 'var(--sann-card)',
                  color: 'var(--sann-ink)', fontFamily: 'inherit',
                }} />
              <button onClick={saveSent} disabled={busy || !sentEdited.length} className="sann-btn"
                style={{
                  width: '100%', marginTop: 10, padding: '11px', borderRadius: 10, fontSize: 'var(--fs-body)',
                  fontWeight: 600, cursor: busy || !sentEdited.length ? 'default' : 'pointer',
                  opacity: sentEdited.length ? 1 : .5,
                }}>
                {busy ? 'กำลังบันทึก…'
                  : sentEdited.length ? `บันทึกจำนวนที่ส่ง (แก้ ${sentEdited.length} รายการ)`
                  : 'แก้ตัวเลขด้านบนเพื่อบันทึก'}
              </button>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 7, lineHeight: 1.6 }}>
                จำนวนเดิมที่แม่บ้านแจ้งจะถูกเก็บไว้ และแสดงคู่กันหลังแก้
              </div>
            </>
          )}

          {/* Reopening a counted batch. Behind a deliberate click rather than
              always-on inputs: on a verified row the numbers are a finished
              record, and a text box invites a stray keystroke into one. */}
          {counted && !fixing && (
            <button onClick={() => setFixing(true)} className="sann-chip"
              style={{ marginTop: 12, cursor: 'pointer', fontWeight: 600, background: 'var(--sann-card)' }}>
              ✎ แก้จำนวนส่ง / รับ
            </button>
          )}

          {editCounts && (
            <>
              <div style={{
                marginTop: 12, padding: '10px 13px', borderRadius: 'var(--r-md)',
                background: 'var(--sann-warning-soft)', borderLeft: '3px solid var(--sann-warning)',
                fontSize: 'var(--fs-caption)', color: 'var(--sann-warning-ink)', lineHeight: 1.6,
              }}>
                {b.status === 'verified'
                  ? 'รอบนี้ตรวจสอบไปแล้ว — การแก้จะถูกบันทึกว่าแก้หลังตรวจ พร้อมเลขเดิมและเหตุผล'
                  : 'เลขเดิมที่แจ้งไว้จะถูกเก็บและแสดงคู่กันหลังแก้'}
              </div>
              <input value={note} onChange={e => setNote(e.target.value)}
                placeholder="จำเป็น — แก้เพราะอะไร"
                style={{
                  width: '100%', marginTop: 10, padding: '10px 12px', fontSize: 'var(--fs-body)', borderRadius: 10,
                  border: `1px solid ${(sentEdited.length || backEdited.length) && !note.trim() ? 'var(--sann-danger)' : 'var(--sann-line)'}`,
                  background: 'var(--sann-card)', color: 'var(--sann-ink)', fontFamily: 'inherit',
                }} />
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <button onClick={() => { setFixing(false); setSentCounts({}); setCounts({}); setNote('') }}
                  className="sann-chip" style={{ cursor: 'pointer', fontWeight: 600, background: 'var(--sann-card)', padding: '10px 16px' }}>
                  ยกเลิก
                </button>
                <button onClick={saveFix} disabled={busy || !(sentEdited.length || backEdited.length)} className="sann-btn"
                  style={{
                    flex: 1, padding: '11px', borderRadius: 10, fontSize: 'var(--fs-body)', fontWeight: 600,
                    cursor: busy || !(sentEdited.length || backEdited.length) ? 'default' : 'pointer',
                    opacity: (sentEdited.length || backEdited.length) ? 1 : .5,
                  }}>
                  {busy ? 'กำลังบันทึก…'
                    : (sentEdited.length || backEdited.length)
                      ? `บันทึก (ส่ง ${sentEdited.length} · กลับ ${backEdited.length})`
                      : 'แก้ตัวเลขด้านบนเพื่อบันทึก'}
                </button>
              </div>
            </>
          )}

          {canVerify && (
            <>
              <input value={note} onChange={e => setNote(e.target.value)}
                placeholder={edited.length ? 'จำเป็น — แก้จำนวนเพราะอะไร' : 'หมายเหตุการตรวจ (ถ้ามี)'}
                style={{
                  width: '100%', marginTop: 12, padding: '10px 12px', fontSize: 'var(--fs-body)', borderRadius: 10,
                  border: `1px solid ${edited.length && !note.trim() ? '#FCA5A5' : 'var(--sann-line)'}`,
                  background: 'var(--sann-card)', color: 'var(--sann-ink)', fontFamily: 'inherit',
                }} />
              <button onClick={verify} disabled={busy} className="sann-btn"
                style={{ width: '100%', marginTop: 10, padding: '11px', borderRadius: 10, fontSize: 'var(--fs-body)', fontWeight: 600, cursor: busy ? 'default' : 'pointer' }}>
                {busy ? 'กำลังบันทึก…' : edited.length ? `✓ แก้ ${edited.length} รายการ แล้วยืนยัน` : '✓ ยืนยันว่าตรวจแล้ว'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

const Chip = ({ n, label, fg, bg }: { n: number; label: string; fg: string; bg: string }) => (
  <div style={{ padding: '9px 14px', borderRadius: 10, background: bg, minWidth: 108 }}>
    <div style={{ fontSize: 'var(--fs-title)', fontWeight: 700, color: fg, lineHeight: 1.1 }}>{n}</div>
    <div style={{ fontSize: 'var(--fs-caption)', color: fg, opacity: .85, marginTop: 2 }}>{label}</div>
  </div>
)

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div style={{ marginBottom: 22 }}>
    <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--sann-muted)', marginBottom: 9 }}>{title}</div>
    {children}
  </div>
)

/** Opens the bill in a new tab. The bucket is private, so the URL has to be
 *  signed first, and it is signed when asked for rather than for every row. */
function BillLink({ path }: { path: string }) {
  const [busy, setBusy] = useState(false)
  return (
    <button disabled={busy} onClick={async () => {
      setBusy(true)
      try {
        await openFileAfter(fetch(`/api/admin/laundry?bill=${encodeURIComponent(path)}`)
          .then(r => r.json().catch(() => ({}))).then(j => j?.url))
      } finally { setBusy(false) }
    }} style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '5px 11px', borderRadius: 999, cursor: busy ? 'default' : 'pointer',
      fontSize: 'var(--fs-caption)', fontWeight: 600, fontFamily: 'inherit',
      color: 'var(--sann-ink)', background: 'var(--sann-card)',
      border: '1px solid var(--sann-line)',
    }}>
      {busy ? 'กำลังเปิด…' : '📄 ดูบิลจากโรงซัก'}
    </button>
  )
}

/**
 * Attach the laundry's own slip to a batch that came back without one.
 *
 * The housekeeper's page can only attach a bill while the bundle is still out,
 * which is the right rule for a page with no login and the wrong one for the
 * sixteen counted batches sitting in the review queue. The slip gets missed —
 * the shop had not written it yet, the phone would not focus — and until now
 * that gap was permanent, so the month was reconciled against our count alone.
 *
 * Replacing an existing slip is allowed and recorded; the file it replaced is
 * kept, because a correction that destroys what it corrected is the thing this
 * whole table exists to prevent.
 */
function BillAttach({ batchId, replacing, onDone, onError }: {
  batchId: string; replacing: boolean; onDone: (m: string) => void; onError: (m: string) => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  async function send(f: File) {
    setBusy(true)
    try {
      // Same reason as everywhere else: Vercel drops a request body over
      // 4.5 MB before the route runs. See lib/photo-shrink.
      const blob = await shrinkForUpload(f)
      if (tooBig(blob)) { onError('ไฟล์ใหญ่เกินไป (เกิน 4 MB) — ถ้าเป็น PDF ลองถ่ายรูปบิลแทน'); return }
      const fd = new FormData()
      fd.append('id', batchId)
      fd.append('file', blob, f.name || 'bill.jpg')
      const r = await fetch('/api/admin/laundry/bill', { method: 'POST', body: fd })
      // A 413 is Vercel's, in plain text — reading it as JSON would turn a
      // knowable cause into a bare 'แนบบิลไม่สำเร็จ'.
      if (!r.ok) {
        const j = r.status === 413 ? null : await r.json().catch(() => null)
        onError(j?.error ?? (r.status === 413 ? 'รูปใหญ่เกินไป ลองถ่ายใหม่อีกครั้ง' : 'แนบบิลไม่สำเร็จ'))
        return
      }
      onDone(replacing ? 'เปลี่ยนบิลจากโรงซักแล้ว' : 'แนบบิลจากโรงซักแล้ว')
    } catch { onError('เชื่อมต่อไม่สำเร็จ') }
    finally { setBusy(false) }
  }

  return (
    <>
      <input ref={ref} type="file" accept="image/*,application/pdf" style={{ display: 'none' }}
        onChange={e => { const f = e.target.files?.[0]; if (f) void send(f); e.target.value = '' }} />
      <button disabled={busy} onClick={() => ref.current?.click()} style={{
        display: 'inline-flex', alignItems: 'center', gap: 5,
        padding: '5px 11px', borderRadius: 999, cursor: busy ? 'default' : 'pointer',
        fontSize: 'var(--fs-caption)', fontWeight: 600, fontFamily: 'inherit',
        color: replacing ? 'var(--sann-muted)' : 'var(--sann-ink)',
        background: replacing ? 'transparent' : 'var(--sann-bg-2)',
        border: `1px ${replacing ? 'solid' : 'dashed'} var(--sann-line)`,
      }}>
        {busy ? 'กำลังอัปโหลด…' : replacing ? 'เปลี่ยนบิล' : '📎 แนบบิล'}
      </button>
    </>
  )
}

const EDIT_FIELD: React.CSSProperties = {
  padding: '8px 10px', borderRadius: 8, border: '1px solid var(--sann-line)',
  background: 'var(--sann-card)', color: 'var(--sann-ink)', fontSize: 'var(--fs-small)', fontFamily: 'inherit',
}

/**
 * A button on a batch card.
 *
 * `primary` is the one action this card is actually asking for — verifying a
 * returned batch, or checking the list of one still out. The other is a
 * correction nobody is being asked to make, so it stays quiet.
 */
function CardBtn({ children, onClick, primary, open }: {
  children: React.ReactNode; onClick: () => void; primary?: boolean; open?: boolean
}) {
  return (
    <button onClick={onClick} style={{
      display: 'inline-flex', alignItems: 'center', gap: 6,
      padding: '7px 14px', borderRadius: 999, cursor: 'pointer',
      fontSize: 'var(--fs-small)', fontWeight: 600, fontFamily: 'inherit', lineHeight: 1.4,
      border: `1px solid ${primary && !open ? 'var(--sann-terracotta)' : 'var(--sann-line)'}`,
      background: primary && !open ? 'var(--sann-terracotta)' : 'var(--sann-card)',
      color: primary && !open ? '#fff' : 'var(--sann-muted)',
    }}>
      {children}
      <span aria-hidden style={{ fontSize: 'var(--fs-caption)', opacity: .8 }}>{open ? '▲' : '▼'}</span>
    </button>
  )
}
