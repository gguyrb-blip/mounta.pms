'use client'
// /admin/vouchers — the 11.11 campaign, and what it still owes.
//
// Two numbers run this page and they are not the same number:
//
//   ยอดขายรวม   cash that came in
//   คงค้าง       cash taken for nights not yet slept in — a LIABILITY
//
// The second is the one nobody expects. Sell sixty-four vouchers in November
// and the bank balance says one thing while the hostel has promised sixty-four
// nights it has not yet provided; counting that as November income flatters
// the month and leaves March serving guests with no revenue against the cost.
// So the figure is stated plainly, with the reason beside it, because an
// accounting rule nobody can see is one somebody will eventually undo.
//
// Revenue appears on its own, through the booking a redemption creates, dated
// to the night of the stay. Nothing on this page is revenue.
//
// Furniture is the admin's own — admin-page-header, admin-table, sann-btn —
// so this reads as another page of the same product rather than one somebody
// styled by hand.
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AdminTopbar } from '../admin-shell'
import { SannLoader } from '@/components/sann-loader'
import { CampaignControl } from '@/components/campaign-control'
import { thDate, thb, type VoucherTotals } from '@/lib/vouchers'

/* eslint-disable @typescript-eslint/no-explicit-any */

type Filter = 'all' | 'active' | 'redeemed' | 'expired' | 'cancelled'

/**
 * Voucher states, borrowing the booking pills.
 *
 * admin-v2.css reshapes .admin-pill per variant — and only the variants it
 * knows: confirmed, checked_in, checked_out, cancelled, no_show, paid,
 * partial, pending. A fifth colour invented here would keep its v1 look while
 * everything around it changed, which is exactly the way a page stops
 * belonging to the product. So each voucher state borrows the booking state
 * that means the same thing.
 */
const STATUS: Record<string, { th: string; pill: string }> = {
  active:    { th: 'ยังไม่ใช้', pill: 'confirmed'   },  // paid for, not yet used
  redeemed:  { th: 'ใช้แล้ว',   pill: 'checked_in'  },  // became a stay
  expired:   { th: 'หมดอายุ',   pill: 'checked_out' },  // over, nothing owed
  cancelled: { th: 'ยกเลิก',    pill: 'cancelled'   },
}

const FILTERS: [Filter, string][] = [
  ['all', 'ทั้งหมด'], ['active', 'ยังไม่ใช้'], ['redeemed', 'ใช้แล้ว'],
  ['expired', 'หมดอายุ'], ['cancelled', 'ยกเลิก'],
]

export default function VouchersPage() {
  const [d, setD] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<Filter>('all')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/admin/vouchers')
      const j = await r.json()
      if (!r.ok) { setMsg({ ok: false, text: j.error ?? 'โหลดไม่สำเร็จ' }); return }
      setD(j); setMsg(null)
    } catch { setMsg({ ok: false, text: 'เชื่อมต่อไม่สำเร็จ' }) }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  async function act(code: string, action: 'resend' | 'cancel', reason?: string) {
    setBusy(code)
    try {
      const r = await fetch('/api/admin/vouchers', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, action, reason }),
      })
      const j = await r.json()
      if (!r.ok) { setMsg({ ok: false, text: j.error ?? 'ไม่สำเร็จ' }); return }
      setMsg({ ok: true, text: action === 'resend'
        ? `ส่งอีเมลไปที่ ${j.to} แล้ว (${j.count} ใบ)` : 'ยกเลิก Voucher แล้ว' })
      void load()
    } catch { setMsg({ ok: false, text: 'เชื่อมต่อไม่สำเร็จ' }) }
    finally { setBusy(null) }
  }

  const t: VoucherTotals = d?.totals ?? {
    sold: 0, redeemed: 0, active: 0, expired: 0, cancelled: 0, grossSold: 0, liability: 0,
  }
  const rows: any[] = d?.vouchers ?? []
  const shown = filter === 'all' ? rows : rows.filter(v => v.status === filter)
  const count = (k: Filter) => k === 'all' ? t.sold : (t as any)[k] ?? 0

  function exportCsv() {
    // The Beam ids are in here because this is where a payout actually gets
    // reconciled: the settlement file goes in one column and this goes in the
    // next. Matching by ฿299 and a timestamp was the only way before.
    const head = ['code','status','buyer_name','buyer_email','buyer_phone','price_paid',
      'paid_at','expires_on','redeemed_at','booking_ref','order_ref',
      'pay_method','pay_status','pay_amount','beam_payment_id','beam_charge_id']
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const pick = (v: any, h: string) => {
      switch (h) {
        case 'booking_ref':     return v.booking?.booking_ref ?? ''
        case 'pay_method':      return v.payment?.method ?? ''
        case 'pay_status':      return v.payment?.status ?? ''
        case 'pay_amount':      return v.payment?.amount ?? ''
        case 'beam_payment_id': return v.payment?.paymentId ?? ''
        case 'beam_charge_id':  return v.payment?.chargeId ?? ''
        default:                return v[h]
      }
    }
    const body = shown.map(v => head.map(h => esc(pick(v, h))).join(','))
    const blob = new Blob(['﻿' + [head.join(','), ...body].join('\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `vouchers-${d?.campaign ?? '1111'}-${d?.today ?? ''}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <>
      <AdminTopbar title="Vouchers" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>Vouchers</h1>
            <div className="sub">
              {d?.campaign ?? '11.11'} Super Sale · {t.sold} ขายแล้ว · {shown.length} shown
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button className="sann-btn secondary" onClick={exportCsv} disabled={!shown.length}>
              ↓ CSV
            </button>
          </div>
        </div>

        {msg && (
          <div style={{
            fontSize: 'var(--fs-small)', padding: '11px 14px', borderRadius: 14, marginBottom: 14,
            color: msg.ok ? 'var(--sann-success)' : 'var(--sann-danger)',
            background: 'var(--sann-bg-2)',
            border: `1px solid ${msg.ok ? 'var(--sann-success)' : 'var(--sann-danger)'}`,
          }}>{msg.text}</div>
        )}

        {/* Above the numbers, because closing a sale is the thing somebody
            opens this page in a hurry to do. Collapsed by default so it
            costs one line rather than pushing the figures off the screen. */}
        <CampaignControl onChanged={load} />

        {/* The Overview's KPI row, exactly: the same grid, the same
            .admin-stat, the same mono value. Four tinted boxes of my own
            invention sat here first and were the loudest thing on the page in
            v1 and the only unchanged thing in v2. */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 14 }}>
          <Stat label="ขายแล้ว"   value={String(t.sold)}      sub="ใบ · รับเงินแล้วทุกใบ" />
          <Stat label="ใช้แล้ว"   value={String(t.redeemed)}  sub={t.sold ? `${Math.round(t.redeemed / t.sold * 100)}% ของที่ขาย` : '—'} up />
          <Stat label="ยังไม่ใช้" value={String(t.active)}    sub={thb(t.liability) + ' คงค้าง'} />
          <Stat label="ยอดขายรวม" value={thb(t.grossSold)}    sub="เงินเข้าแล้ว" />
        </div>

        {/* The liability, given its own width because it is the only number
            on this page that exists nowhere else in the admin. Built from
            .admin-stat's own parts — label, value, sub — so both themes dress
            it; the serif figure it had before stayed serif under v2, where
            every other heading turns to sans. */}
        <div className="admin-stat voucher-liability">
          <div>
            <div className="label">คงค้างเป็นคืนที่ต้องให้บริการ</div>
            <div className="value">{thb(t.liability)}</div>
            <div className="sub">{t.active} คืน · รับเงินแล้ว ยังไม่ได้ให้บริการ</div>
          </div>
          <div className="voucher-liability__why">
            <b>ยังไม่ใช่รายได้</b> — เงินก้อนนี้เข้าบัญชีแล้ว แต่โฮสเทลจะได้มันจริง
            ตอนแขกมานอน ระบบจึงรับรู้เป็นรายได้ตอน redeem ไม่ใช่ตอนขาย
          </div>
        </div>

        <div style={{
          background: 'var(--sann-warning-soft)', borderRadius: 'var(--r-md)',
          borderLeft: '3px solid var(--sann-warning)',
          padding: '12px 15px', fontSize: 'var(--fs-caption)',
          color: 'var(--sann-warning-ink)', marginTop: 12, lineHeight: 1.65,
        }}>
          <b>⚠ เป็นรายได้รับล่วงหน้า</b> — เงิน {thb(t.liability)} ที่ยังไม่ได้ใช้
          ยังไม่ใช่รายได้ของเดือนนี้ ระบบรับรู้เป็นรายได้ตอนลูกค้าเข้าพักจริง
          ผ่านการจองที่เกิดจากการใช้ Voucher — ตัวเลขในหน้านี้จึงไม่ปรากฏใน P&L
        </div>

        {d?.pendingCount > 0 && (
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 10 }}>
            มีอีก {d.pendingCount} รายการที่เริ่มสั่งซื้อแต่ยังไม่ได้ชำระเงิน — ไม่นับเป็นยอดขาย
          </div>
        )}

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '20px 0 12px' }}>
          {/* .sann-chip is the shared pill; the selected one inverts. */}
          {FILTERS.map(([k, label]) => (
            <button key={k} onClick={() => setFilter(k)} className="sann-chip"
              aria-pressed={filter === k}
              style={{
                cursor: 'pointer', fontWeight: 600,
                ...(filter === k
                  ? { background: 'var(--sann-ink)', borderColor: 'var(--sann-ink)', color: '#fff' }
                  : { background: 'var(--sann-card)' }),
              }}>{label} {count(k)}</button>
          ))}
        </div>

        {loading ? (
          <SannLoader label="กำลังโหลด Voucher…" />
        ) : !shown.length ? (
          <div className="admin-table">
            <div className="empty" style={{ padding: 60 }}>ยังไม่มี Voucher ในหมวดนี้</div>
          </div>
        ) : (
          <table className="admin-table admin-table--cards" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th>Code</th>
                <th>ผู้ซื้อ</th>
                <th>ซื้อเมื่อ</th>
                <th>ราคา</th>
                <th>ชำระเงิน</th>
                <th>สถานะ</th>
                <th>การใช้งาน</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map(v => {
                const st = STATUS[v.status] ?? { th: v.status, pill: 'checked_out' }
                return (
                  <tr key={v.id}>
                    <td data-label="Code">
                      <span style={{ fontFamily: 'var(--ff-mono)', fontWeight: 600, letterSpacing: '.03em' }}>
                        {v.code}
                      </span>
                      <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }}>
                        {v.order_ref}
                      </div>
                    </td>
                    <td data-label="ผู้ซื้อ">
                      <b style={{ fontWeight: 600 }}>{v.buyer_name}</b>
                      <div style={{
                        fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)',
                        maxWidth: 190, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      }}>
                        {v.buyer_email}{v.buyer_phone ? ` · ${v.buyer_phone}` : ''}
                      </div>
                    </td>
                    <td data-label="ซื้อเมื่อ">
                      {v.paid_at ? thDate(String(v.paid_at).slice(0, 10)) : '—'}
                    </td>
                    <td data-label="ราคา">{thb(Number(v.price_paid))}</td>
                    <td data-label="ชำระเงิน"><PayCell p={v.payment} /></td>
                    <td data-label="สถานะ">
                      <span className={`admin-pill ${st.pill}`}>{st.th}</span>
                    </td>
                    <td data-label="การใช้งาน">
                      {v.booking ? (
                        <>
                          <Link href={`/admin/bookings/${v.booking_id}`}
                            style={{ color: 'var(--sann-terracotta)', fontWeight: 600, textDecoration: 'none' }}>
                            {v.booking.booking_ref}
                          </Link>
                          <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }}>
                            {thDate(v.booking.check_in_date)}
                          </div>
                        </>
                      ) : v.status === 'active' ? (
                        <span style={{ color: 'var(--sann-muted)' }}>
                          หมดอายุ {thDate(v.expires_on)}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--sann-muted)' }}>{v.note || '—'}</span>
                      )}
                    </td>
                    <td data-label="">
                      {v.status === 'active' && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <SmallBtn busy={busy === v.code} onClick={() => act(v.code, 'resend')}>
                            ส่งเมลซ้ำ
                          </SmallBtn>
                          <SmallBtn busy={busy === v.code} danger onClick={() => {
                            const reason = prompt(`ยกเลิก ${v.code} เพราะอะไร?`)
                            if (reason?.trim()) void act(v.code, 'cancel', reason.trim())
                          }}>ยกเลิก</SmallBtn>
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* The two money blocks sit side by side once there is room; stacked on a
          phone the right-aligned one reads as lost, so it is left-aligned. */}
      <style>{`
        /* .admin-stat is a column; this one holds two things side by side
           once there is room. Everything it draws with comes from the class
           and the tokens, so v2 restyles it along with the rest. */
        .voucher-liability {
          flex-direction: row; align-items: center; gap: 24px; flex-wrap: wrap;
          border-left: 3px solid var(--sann-terracotta);
        }
        /* No size of its own. .admin-stat .value is 28px everywhere in the
           admin; making this one bigger because the number matters more is
           how a page ends up with a type scale nobody else is on. Its weight
           comes from the width it gets and the rule down its left edge. */
        .voucher-liability__why {
          flex: 1; min-width: 240px; font-size: var(--fs-small);
          color: var(--sann-muted); line-height: 1.65;
        }
        .voucher-liability__why b { color: var(--sann-ink); }
      `}</style>
    </>
  )
}


/** The admin's own stat card. No colours of its own — both themes dress it. */
function Stat({ label, value, sub, up }: { label: string; value: string; sub?: string; up?: boolean }) {
  return (
    <div className="admin-stat">
      <div className="row"><span className="label">{label}</span></div>
      <div className="value">{value}</div>
      {sub && <div className={`sub${up ? ' up' : ''}`}>{sub}</div>}
    </div>
  )
}

function SmallBtn({ children, onClick, busy, danger }: {
  children: React.ReactNode; onClick: () => void; busy?: boolean; danger?: boolean
}) {
  return (
    <button onClick={onClick} disabled={busy} className="sann-chip" style={{
      cursor: busy ? 'default' : 'pointer', fontWeight: 600,
      background: 'transparent', whiteSpace: 'nowrap', opacity: busy ? .5 : 1,
      ...(danger ? { color: 'var(--sann-danger)' } : {}),
    }}>{busy ? '…' : children}</button>
  )
}

/**
 * How the money arrived, and the two ids Beam prints on its own receipt.
 *
 * All of this was already in payment_intents and none of it was shown, so
 * reconciling a Beam payout against a voucher meant opening the Beam dashboard
 * and matching ฿299 lines by timestamp — and on a day with two buyers that is
 * a guess, not a match.
 *
 * The ids are the point, so they are selectable and copy on click rather than
 * being decoration. The charge id is long enough to break the column, so it is
 * shown shortened with the whole of it in the title and on the clipboard.
 */
function PayCell({ p }: { p: any }) {
  const [copied, setCopied] = useState<string | null>(null)
  if (!p) return <span style={{ color: 'var(--sann-muted)' }}>—</span>

  const copy = (label: string, value: string) => {
    navigator.clipboard?.writeText(value)
      .then(() => { setCopied(label); setTimeout(() => setCopied(null), 1400) })
      .catch(() => null)
  }
  const mono: React.CSSProperties = {
    fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-micro)',
    cursor: 'pointer', border: 0, background: 'transparent', padding: 0,
    color: 'var(--sann-muted)', display: 'block', maxWidth: 190,
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left',
  }
  const short = (v: string) => (v.length > 20 ? `${v.slice(0, 10)}…${v.slice(-6)}` : v)

  return (
    <div style={{ lineHeight: 1.6 }}>
      <div style={{ fontSize: 'var(--fs-caption)' }}>
        {p.method ?? '—'}
        {p.status && p.status !== 'paid' && (
          <span style={{ color: 'var(--sann-danger)' }}> · {p.status}</span>
        )}
      </div>
      {p.paymentId && (
        <button type="button" style={mono} title={`Beam Payment ID — ${p.paymentId}`}
          onClick={() => copy('payment', p.paymentId)}>
          {copied === 'payment' ? '✓ คัดลอกแล้ว' : p.paymentId}
        </button>
      )}
      {p.chargeId && (
        <button type="button" style={mono} title={`Beam Transaction ID — ${p.chargeId}`}
          onClick={() => copy('charge', p.chargeId)}>
          {copied === 'charge' ? '✓ คัดลอกแล้ว' : short(p.chargeId)}
        </button>
      )}
    </div>
  )
}
