'use client'
// Business review — rooms and money across both properties, on one page.
//
// Headline figures are CLOSED MONTHS ONLY. The month in progress has revenue
// for nights already booked across the whole month but costs only as far as
// they have been paid, so folding it in would report a margin nobody earned.
// It is shown, shaded, beside the rest.
import React, { useMemo, useState } from 'react'
import { AdminTopbar } from '../../admin-shell'
import {
  B, K, N, PC, Bi, Bars, Legend, Panel, Kpi, Flag, ScopePills, Loading, ErrorBox,
  card, eb, sub, mono, tone, th, td, tdR, table, scrollX, CHART_H,
  useInsights, inScope, snap, monthsOf, isFuture, isCurrent, merge, expensesOf, monthName, daysIn,
} from '../_shared'
import type { PropertyInsights } from '@/lib/insights'
import { BRAND_NAME } from '@/lib/brand'

/** Closed months for a set of properties — the comparable ones. */
function closedOf(p: PropertyInsights[]) {
  return snap(p, monthsOf(p).filter(m => !isFuture(p, m) && !isCurrent(p, m)))
}
/** The current month and everything after it. */
function aheadOf(p: PropertyInsights[]) {
  return snap(p, monthsOf(p).filter(m => isFuture(p, m) || isCurrent(p, m)))
}

const METRICS = [
  { k: 'rev', en: 'Revenue', th: 'รายได้', fmt: K },
  { k: 'nights', en: 'Room-nights', th: 'จำนวนคืน', fmt: N },
  { k: 'occ', en: 'Occupancy', th: 'อัตราเข้าพัก', fmt: (v: number) => v.toFixed(1) + '%' },
  { k: 'adr', en: 'ADR', th: 'ราคาเฉลี่ย/คืน', fmt: K },
  { k: 'revpar', en: 'RevPAR', th: 'รายได้/ยูนิต', fmt: K },
] as const

export default function BusinessReviewPage() {
  const { data, error, loading, reload } = useInsights()
  const [scope, setScope] = useState('all')
  const [metric, setMetric] = useState<typeof METRICS[number]['k']>('rev')
  const [roomView, setRoomView] = useState<'stayed' | 'books'>('stayed')
  const [fMonth, setFMonth] = useState<string | null>(null)
  const [fCat, setFCat] = useState<string | null>(null)
  const [fPayer, setFPayer] = useState<string | null>(null)

  const props = useMemo(() => data ? inScope(data, scope) : [], [data, scope])
  const months = useMemo(() => monthsOf(props), [props])
  const closed = useMemo(() => months.filter(m => !isFuture(props, m) && !isCurrent(props, m)), [props, months])
  const ahead = useMemo(() => months.filter(m => isFuture(props, m) || isCurrent(props, m)), [props, months])

  if (loading) return <Shell><Loading /></Shell>
  if (error || !data) return <Shell><ErrorBox message={error ?? 'no data'} onRetry={reload} /></Shell>

  const S = snap(props, closed)
  const book = snap(props, ahead)
  const recv = props.reduce((a, p) => a + p.receivable, 0)
  const dirs = data.directors.reduce((a, d) => a + d.owed, 0)
  const deposits = props.reduce((a, p) => a + p.months.reduce((x, m) => x + m.deposit, 0), 0)
  const kindOf = (m: string) => isFuture(props, m) ? 'future' as const : isCurrent(props, m) ? 'current' as const : 'closed' as const
  const mv = (m: string) => { const s = snap(props, [m]); return s[metric] as number }
  const curM = months.find(m => isCurrent(props, m))

  // Best-selling rooms. Dorm beds are one product, not ten.
  const rooms = (() => {
    const by = new Map<string, { k: string; prop: string; units: number; bk: number; nights: number; rev: number }>()
    for (const p of props) for (const r of p.rooms) {
      if ((roomView === 'stayed') === r.future) continue
      const id = r.k + '|' + p.id
      const o = by.get(id) ?? { k: r.k, prop: p.name, units: 0, bk: 0, nights: 0, rev: 0 }
      o.units = Math.max(o.units, r.units); o.bk += r.bk; o.nights += r.nights; o.rev += r.rev
      by.set(id, o)
    }
    const out = [...by.values()]
    const tn = out.reduce((a, o) => a + o.nights, 0)
    return out.map(o => ({ ...o, adr: o.nights ? o.rev / o.nights : 0, share: tn ? o.nights / tn * 100 : 0 }))
      .sort((a, b) => b.rev - a.rev)
  })()

  // Expense ledger and the two panels that filter it. Capital rows (refundable
  // deposits) are not expenses, so they are not in either.
  const allRows = expensesOf(props).filter(e => e.catKey !== 'deposit')
  let rows = allRows
  if (fMonth) rows = rows.filter(r => r.d.slice(0, 7) === fMonth)
  if (fCat) rows = rows.filter(r => r.cat === fCat)
  if (fPayer) rows = rows.filter(r => r.by === fPayer)
  const roll = (key: 'cat' | 'by') => {
    const by = new Map<string, number>()
    for (const r of allRows) by.set(r[key], (by.get(r[key]) ?? 0) + r.amt)
    const t = [...by.values()].reduce((a, b) => a + b, 0)
    return { items: [...by].map(([k, v]) => ({ k, v, pct: t ? v / t * 100 : 0 })).sort((a, b) => b.v - a.v), total: t }
  }
  const cats = roll('cat'), payers = roll('by')
  const ledgerTotal = rows.reduce((a, r) => a + r.amt, 0)
  const chips = [fMonth && ['month', monthName(fMonth), () => setFMonth(null)] as const,
    fCat && ['cat', fCat, () => setFCat(null)] as const,
    fPayer && ['payer', fPayer, () => setFPayer(null)] as const].filter(Boolean) as [string, string, () => void][]

  const grp = scope === 'all'

  return (
    <Shell>
      <ScopePills data={data} scope={scope} setScope={s => { setScope(s); setFMonth(null); setFCat(null); setFPayer(null) }} />

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 10 }}>
        <Kpi label="Revenue" th="รายได้" value={B(S.rev)}
          detail={<>{closed.length} closed months · <b>{closed.length ? `${monthName(closed[0])} – ${monthName(closed[closed.length - 1])}` : '—'}</b></>} />
        <Kpi label="Expenses" th="ค่าใช้จ่าย" value={B(S.expense + S.channelCost)}
          detail={<>{S.rev ? Math.round((S.expense + S.channelCost) / S.rev * 100) : 0}% of revenue · deposits excluded</>} />
        <Kpi label="Net profit" th="กำไรสุทธิ" value={B(S.net)} valueStyle={tone(S.net)}
          detail={<>margin <b style={tone(S.net)}>{PC(S.margin)}</b></>} />
        <Kpi label="On the books" th="ยอดจองล่วงหน้า" value={B(book.rev)}
          detail={<><b>{N(book.nights)}</b> room-nights from today forward</>} />
        <Kpi label="Receivable" th="ลูกหนี้" value={B(recv)}
          detail="paid to a channel, checked in, not yet banked" />
        {deposits > 0 && <Kpi label="Rental deposit" th="เงินประกันการเช่า" value={B(deposits)}
          detail={<><b>Asset · สินทรัพย์</b> — refundable, never an expense</>} />}
        <Kpi label="Owed to directors" th="ค้างจ่ายกรรมการ" value={B(dirs)}
          detail={dirs ? 'personal money spent on the business' : 'all director advances repaid'} />
        <Kpi label="Occupancy" th="อัตราเข้าพัก" value={PC(S.occ)}
          detail={<><b>{N(S.nights)}</b> of {N(S.cap)} unit-nights</>} />
        <Kpi label="ADR" th="ราคาเฉลี่ย/คืน" value={B(S.adr)} detail={<>RevPAR <b>{B(S.revpar)}</b></>} />
      </section>

      {curM && (() => {
        const c = snap(props, [curM])
        return <Flag icon="◷">
          <b>{monthName(curM, true)} is {Number(data.today.slice(-2))} of {daysIn(curM)} days in</b> and is excluded above.
          Its revenue ({B(c.rev)}) already counts nights booked for the rest of the month while only {B(c.expense)} of
          costs have been entered — its margin is not performance.
          <Bi block en="" th={`${monthName(curM, true)} ยังไม่จบเดือน จึงไม่รวมในตัวเลขด้านบน รายได้นับคืนที่จองไว้ทั้งเดือนแล้ว แต่ค่าใช้จ่ายลงเพียง ${B(c.expense)} อัตรากำไรของเดือนนี้ยังไม่ใช่ผลงาน`} />
        </Flag>
      })()}

      {/* Company overview — a company question, so it ignores the scope tabs. */}
      <section style={card}>
        <div style={eb}><Bi en="Company overview" th="ภาพรวมทั้งบริษัท" /></div>
        <div style={sub}>Both branches side by side on closed months, whichever scope is selected above</div>
        <div style={scrollX}>
          <table className="admin-table--wide" style={table}>
            <thead><tr><th style={th}>Measure</th>
              {data.properties.map(p => <th key={p.id} style={{ ...th, textAlign: 'right' }}>{p.name}</th>)}
              <th style={{ ...th, textAlign: 'right' }}>{BRAND_NAME} Groups</th></tr></thead>
            <tbody>
              {([
                ['Sellable units', (p: PropertyInsights[]) => N(p.reduce((a, x) => a + x.sellable, 0))],
                ['Revenue', (p: PropertyInsights[]) => B(closedOf(p).rev)],
                ['Expenses', (p: PropertyInsights[]) => B(closedOf(p).expense + closedOf(p).channelCost)],
                ['Net profit', (p: PropertyInsights[]) => B(closedOf(p).net)],
                ['Net margin', (p: PropertyInsights[]) => PC(closedOf(p).margin)],
                ['Occupancy', (p: PropertyInsights[]) => PC(closedOf(p).occ)],
                ['ADR', (p: PropertyInsights[]) => B(closedOf(p).adr)],
                ['RevPAR', (p: PropertyInsights[]) => B(closedOf(p).revpar)],
                ['On the books', (p: PropertyInsights[]) => B(aheadOf(p).rev)],
                ['Receivable', (p: PropertyInsights[]) => B(p.reduce((a, x) => a + x.receivable, 0))],
                ['Returning guests', (p: PropertyInsights[]) =>
                  `${p.reduce((a, x) => a + x.returning.returners, 0)} / ${p.reduce((a, x) => a + x.returning.guests, 0)}`],
              ] as const).map(([label, f]) => (
                <tr key={label}>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{label}</td>
                  {data.properties.map(p => <td key={p.id} style={tdR}>{f([p])}</td>)}
                  <td style={{ ...tdR, fontWeight: 600 }}>{f(data.properties)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div style={eb}><Bi en="Rooms performance by month" th="ผลประกอบการห้องพักรายเดือน" /></div>
            <div style={sub}>Room-nights counted on the nights actually slept, not the month the booking was made</div>
          </div>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {METRICS.map(m => (
              <button key={m.k} onClick={() => setMetric(m.k)} aria-pressed={metric === m.k} style={segStyle(metric === m.k)}>
                <Bi en={m.en} th={m.th} />
              </button>
            ))}
          </div>
        </div>
        <Bars months={months} value={mv} fmt={METRICS.find(m => m.k === metric)!.fmt}
          kindOf={kindOf} onPick={m => setFMonth(fMonth === m ? null : m)} picked={fMonth} />
        <Legend items={[
          { c: 'var(--mt-terracotta)', en: 'Closed month', th: 'เดือนที่ปิดงบแล้ว' },
          { c: 'color-mix(in srgb, var(--mt-terracotta) 50%, transparent)', en: 'This month', th: 'เดือนปัจจุบัน' },
          { c: 'repeating-linear-gradient(135deg, var(--mt-terracotta) 0 3px, transparent 3px 6px)', en: 'On the books', th: 'ยอดจองล่วงหน้า' },
        ]} />
      </section>

      <section style={card}>
        <div style={eb}><Bi en="Profit & loss by month" th="กำไรขาดทุนรายเดือน" /></div>
        <div style={sub}>Room revenue against the expenses booked to that month. Future months carry revenue but no costs, so they are left out.</div>
        <PLBars months={months.filter(m => !isFuture(props, m))} props={props}
          onPick={m => setFMonth(fMonth === m ? null : m)} picked={fMonth} isCur={m => isCurrent(props, m)} />
        <Legend items={[
          { c: 'var(--mt-success)', en: 'Revenue', th: 'รายได้' },
          { c: 'var(--mt-danger)', en: 'Expenses', th: 'ค่าใช้จ่าย' },
        ]} />
      </section>

      <section style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div style={eb}><Bi en="Best-selling rooms" th="ห้องที่ขายดี" /></div>
            <div style={sub}>Dorm beds counted together as one product, not bed by bed</div>
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            {(['stayed', 'books'] as const).map(v => (
              <button key={v} onClick={() => setRoomView(v)} aria-pressed={roomView === v} style={segStyle(roomView === v)}>
                <Bi en={v === 'stayed' ? 'Stayed' : 'On the books'} th={v === 'stayed' ? 'เข้าพักแล้ว' : 'จองล่วงหน้า'} />
              </button>
            ))}
          </div>
        </div>
        <div style={scrollX}>
          <table className="admin-table--xwide" style={table}>
            <thead><tr><th style={th}>Room</th>{grp && <th style={th}>Property</th>}
              <th style={{ ...th, textAlign: 'right' }}>Bookings</th>
              <th style={{ ...th, textAlign: 'right' }}>Room-nights</th>
              <th style={{ ...th, textAlign: 'right' }}>Revenue</th>
              <th style={{ ...th, textAlign: 'right' }}>ADR</th>
              <th style={{ ...th, textAlign: 'right' }}>Share</th></tr></thead>
            <tbody>
              {rooms.map(r => (
                <tr key={r.k + r.prop}>
                  <td style={td}>{r.k}{r.units > 1 ? <span style={tagStyle}>{r.units} units</span> : null}</td>
                  {grp && <td style={td}><span style={tagStyle}>{r.prop}</span></td>}
                  <td style={tdR}>{N(r.bk)}</td><td style={tdR}>{N(r.nights)}</td>
                  <td style={tdR}>{B(r.rev)}</td><td style={tdR}>{B(r.adr)}</td>
                  <td style={tdR}>{r.share.toFixed(1)}%</td>
                </tr>
              ))}
              {rooms.length === 0 && <tr><td colSpan={7} style={{ ...td, textAlign: 'center', color: 'var(--mt-muted)' }}>No bookings in this view</td></tr>}
            </tbody>
          </table>
        </div>
        <div style={{ ...sub, marginTop: 8 }}>
          Revenue sits on the whole booking at its check-in date here, so this total does not tie to the monthly split above.
        </div>
      </section>

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(248px,1fr))', gap: 12 }}>
        <Panel title="Booking channel" th="ช่องทางการจอง" note="Bookings by source, for stays that have begun"
          items={merge(props, 'sources')} fmt={N} colour="ink" />
        <Panel title="Guest nationality" th="สัญชาติผู้เข้าพัก" note="Top 5, scroll for the rest"
          items={merge(props, 'nats')} fmt={N} colour="ink" scrollAfter={5} />
        <Panel title="Length of stay" th="จำนวนคืนที่พัก"
          note={`Average ${(props.reduce((a, p) => a + p.avgLos, 0) / (props.length || 1)).toFixed(1)} nights`}
          items={merge(props, 'los', true)} fmt={N} />
        <Panel title="Booking lead time" th="ระยะเวลาจองล่วงหน้า"
          note={`Average ${(props.reduce((a, p) => a + p.avgLead, 0) / (props.length || 1)).toFixed(1)} days of notice`}
          items={merge(props, 'lead', true)} fmt={N} />
      </section>

      <ReturningSection props={props} today={data.today} scope={scope} />

      <section style={card}>
        <div style={eb}><Bi en="Accounting" th="บัญชี" /></div>
        <div style={sub}>What was spent, who paid it, what has landed in the bank, and what is still outstanding</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(248px,1fr))', gap: 12, marginTop: 12 }}>
          <div onClick={e => { const k = (e.target as HTMLElement).closest('[data-k]')?.getAttribute('data-k'); if (k) setFCat(fCat === k ? null : k) }}>
            <Panel title="Expenses by category" th="ค่าใช้จ่ายแยกหมวด"
              note={`${B(cats.total)} across ${cats.items.length} categories`}
              items={cats.items} fmt={B} colour="danger" scrollAfter={5} />
          </div>
          <Panel title="Who paid" th="ใครเป็นคนจ่าย" note="Cash out by funding source"
            items={payers.items} fmt={B} colour="danger" />
          <Panel title="Payouts received" th="เงินที่เข้าบัญชีแล้ว" note="Money actually landed, by channel"
            items={merge(props, 'payouts')} fmt={B} colour="success" />
          <div style={card}>
            <div style={eb}><Bi en="Outstanding" th="ยอดค้าง" /></div>
            <div style={sub}>What the business is owed and what it owes</div>
            <div style={scrollX}>
              <table style={table}><tbody>
                {props.map(p => (
                  <tr key={p.id}><td style={td}>{p.name} receivable <span style={tagStyle}>Asset</span></td>
                    <td style={tdR}>{B(p.receivable)}</td></tr>
                ))}
                {deposits > 0 && <tr><td style={td}>Rental deposit <span style={tagStyle}>Asset</span></td><td style={tdR}>{B(deposits)}</td></tr>}
                {data.directors.map(d => (
                  <tr key={d.k}><td style={td}>Owed to {d.k} <span style={tagStyle}>Liability</span></td><td style={tdR}>{B(d.owed)}</td></tr>
                ))}
                {data.directors.length === 0 && <tr><td style={{ ...td, color: 'var(--mt-muted)' }}>No director advances outstanding</td><td style={tdR}>{B(0)}</td></tr>}
              </tbody></table>
            </div>
          </div>
        </div>
      </section>

      <section style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <div>
            <div style={eb}><Bi en="Expense ledger" th="ทะเบียนค่าใช้จ่าย" /></div>
            <div style={sub}><b style={mono}>{N(rows.length)}</b> of {N(allRows.length)} entries · <b style={mono}>{B(ledgerTotal)}</b></div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {chips.map(([k, label, clear]) => (
              <span key={k} style={{
                display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--fs-caption)', padding: '4px 9px',
                borderRadius: 999, background: 'color-mix(in srgb, var(--mt-terracotta) 13%, transparent)',
                border: '1px solid color-mix(in srgb, var(--mt-terracotta) 38%, transparent)',
              }}>{label}
                <button onClick={clear} aria-label={`Clear ${label}`} style={{
                  font: 'inherit', cursor: 'pointer', background: 'none', border: 0,
                  color: 'var(--mt-terracotta)', fontWeight: 700, padding: 0, lineHeight: 1,
                }}>×</button>
              </span>
            ))}
          </div>
        </div>
        <div style={scrollX}>
          <table className="admin-table--wide" style={table}>
            <thead><tr><th style={th}>Date</th>{grp && <th style={th}>Property</th>}
              <th style={th}>Category</th><th style={th}>Paid by</th>
              <th style={{ ...th, textAlign: 'right' }}>Amount</th><th style={th}>Note</th></tr></thead>
            <tbody>
              {rows.slice(0, 400).map((r, i) => (
                <tr key={r.d + r.cat + i}>
                  <td style={{ ...td, ...mono, whiteSpace: 'nowrap' }}>{r.d}</td>
                  {grp && <td style={td}><span style={tagStyle}>{r.prop}</span></td>}
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{r.cat}</td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{r.by}</td>
                  <td style={tdR}>{B(r.amt)}</td>
                  <td style={{ ...td, color: 'var(--mt-muted)', fontSize: 'var(--fs-caption)', maxWidth: 320 }}>{r.note || r.vendor || '—'}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={6} style={{ ...td, textAlign: 'center', color: 'var(--mt-muted)', padding: 26 }}>Nothing matches these filters</td></tr>}
            </tbody>
          </table>
        </div>
        {rows.length > 400 && <div style={sub}>Showing the most recent 400 of {N(rows.length)} — narrow the filters to see the rest.</div>}
      </section>

      <p style={{ ...sub, marginTop: 0 }}>
        Revenue is allocated per night to the nights actually slept, so a stay crossing two months is split between them.
        Occupancy and RevPAR charge each property&apos;s units only for the months it was open.
        A refundable rental deposit is held out of expenses as a non-current asset.
        Figures live from the records at {data.today}.
      </p>
    </Shell>
  )

}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AdminTopbar breadcrumb={{ current: 'Business review' }} />
      <div className="admin-content">{children}</div>
    </>
  )
}

const segStyle = (on: boolean): React.CSSProperties => ({
  font: 'inherit', fontSize: 'var(--fs-caption)', cursor: 'pointer', padding: '5px 10px', borderRadius: 7,
  border: '1px solid ' + (on ? 'var(--mt-ink)' : 'var(--mt-line)'),
  background: on ? 'var(--mt-ink)' : 'transparent',
  color: on ? 'var(--mt-card)' : 'var(--mt-muted)',
})

const tagStyle: React.CSSProperties = {
  fontSize: 'var(--fs-micro)', padding: '2px 7px', borderRadius: 999, marginLeft: 6,
  border: '1px solid var(--mt-line)', color: 'var(--mt-muted)', whiteSpace: 'nowrap',
}

/** Revenue and expenses side by side, with net profit written above the pair. */
function PLBars({ months, props, onPick, picked, isCur }: {
  months: string[]; props: Parameters<typeof snap>[0]
  onPick: (m: string) => void; picked: string | null; isCur: (m: string) => boolean
}) {
  const snaps = months.map(m => ({ m, s: snap(props, [m]) }))
  const max = Math.max(...snaps.flatMap(x => [x.s.rev, x.s.expense + x.s.channelCost]), 1)
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 5, height: 176, marginTop: 12, overflowX: 'auto' }}>
      {snaps.map(({ m, s }) => {
        const hr = Math.max(s.rev > 0 ? 3 : 1, s.rev / max * CHART_H)
        const cost = s.expense + s.channelCost
        const he = Math.max(cost > 0 ? 3 : 1, cost / max * CHART_H)
        return (
          <button key={m} onClick={() => onPick(m)} aria-pressed={picked === m} style={{
            flex: '1 0 46px', minWidth: 46, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end',
            height: '100%', gap: 4, font: 'inherit', color: 'inherit', background: 'none', border: 0, padding: 0, cursor: 'pointer',
          }} title={`${monthName(m, true)} — revenue ${B(s.rev)}, expenses ${B(cost)}, net ${B(s.net)}`}>
            <span style={{ ...mono, fontSize: 'var(--fs-micro)', textAlign: 'center', ...tone(s.net) }}>{K(s.net)}</span>
            <span style={{ display: 'flex', alignItems: 'flex-end', gap: 2, width: '100%', height: '100%' }}>
              <span style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', height: '100%' }}>
                <span style={{ background: 'var(--mt-success)', height: hr, borderRadius: '2px 2px 0 0' }} /></span>
              <span style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', height: '100%' }}>
                <span style={{ background: 'var(--mt-danger)', opacity: .82, height: he, borderRadius: '2px 2px 0 0' }} /></span>
            </span>
            <span style={{ ...mono, fontSize: 'var(--fs-micro)', color: 'var(--mt-muted)', textAlign: 'center' }}>
              {monthName(m)}{isCur(m) ? ' *' : ''}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * Returning guests.
 *
 * A return is a check-in at least a day after the guest's last check-out. See
 * lib/insights for why the loose reading doubles the number.
 */
function ReturningSection({ props, today, scope }: {
  props: Parameters<typeof snap>[0]; today: string; scope: string
}) {
  // One property answers for itself; the company adds the properties up, and
  // the rates are recomputed from those sums.
  const R = useMemo(() => {
    if (props.length === 1) return props[0].returning
    const g = props.reduce((a, p) => a + p.returning.guests, 0)
    const r = props.reduce((a, p) => a + p.returning.returners, 0)
    const retRev = props.reduce((a, p) => a + p.returning.retRev, 0)
    const totRev = props.reduce((a, p) => a + p.returning.totRev, 0)
    const gaps = props.flatMap(p => p.returning.gapBuckets)
    const gb = new Map<string, number>()
    for (const x of gaps) gb.set(x.k, (gb.get(x.k) ?? 0) + x.v)
    return {
      guests: g, returners: r, pct: g ? r / g * 100 : 0,
      returnStays: props.reduce((a, p) => a + p.returning.returnStays, 0),
      extensions: props.reduce((a, p) => a + p.returning.extensions, 0),
      extGuests: props.reduce((a, p) => a + p.returning.extGuests, 0),
      medianGap: Math.round(props.reduce((a, p) => a + p.returning.medianGap * p.returning.returners, 0) / (r || 1)),
      gapBuckets: [...gb].map(([k, v]) => ({ k, v })),
      retRev, totRev, revPct: totRev ? retRev / totRev * 100 : 0,
      ltvRet: 0, ltvOne: 0,
      byChannel: mergeRates(props.map(p => p.returning.byChannel)),
      byNat: mergeRates(props.map(p => p.returning.byNat)),
      flow: mergeCounts(props.map(p => p.returning.flow)),
      months: [], top: props.flatMap(p => p.returning.top).sort((a, b) => b.visits - a.visits || b.spend - a.spend).slice(0, 15),
    }
  }, [props])

  if (!R.guests) return null

  return (
    <section style={card}>
      <div style={eb}><Bi en="Returning guests" th="ลูกค้าที่กลับมาพัก" /></div>
      <div style={sub}>
        A return is a check-in at least one day after the guest&apos;s previous check-out — extending a stay does not count as coming back
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 10, marginTop: 12 }}>
        <Kpi label="Returning guest rate" th="อัตรากลับมาซ้ำ" value={PC(R.pct)}
          detail={<><b>{N(R.returners)}</b> of {N(R.guests)} guests came back</>} />
        <Kpi label="Return stays" th="ครั้งที่กลับมา" value={N(R.returnStays)} detail="second and later visits" />
        <Kpi label="Revenue from returns" th="รายได้จากลูกค้าเก่า" value={B(R.retRev)}
          detail={<>{PC(R.revPct)} of all guest revenue</>} />
        <Kpi label="Days until they return" th="ระยะห่างก่อนกลับมา" value={`${N(R.medianGap)}`}
          detail="median gap between stays" />
        <Kpi label="Extensions" th="การต่อคืน" value={N(R.extensions)}
          detail={<><b>not</b> counted as returns · {N(R.extGuests)} guests</>} />
      </div>

      <div style={{ marginTop: 12 }}>
        <Flag icon="◷">
          <b>The rate can only see guests who return quickly.</b> Anyone who comes back once a year has not had the
          chance yet, and on a base of {N(R.returners)} returning guests one more moves the rate by about {PC(100 / R.guests)}.
          {scope === 'all' && <> Guest value reverses at company level — almost every returning guest is a hostel
            regular while the house sells whole-property stays — so it is shown per property only.</>}
          <Bi block en="" th={`ฐานลูกค้าเก่ามีแค่ ${R.returners} คน เพิ่มอีกคนเดียวตัวเลขขยับราว ${PC(100 / R.guests)} และเห็นเฉพาะคนที่กลับมาเร็ว`} />
        </Flag>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(248px,1fr))', gap: 12, marginTop: 12 }}>
        <Panel title="Return rate by first channel" th="แยกตามช่องทางครั้งแรก" note="Where we first met them"
          items={R.byChannel.map(c => ({ k: c.k, v: c.pct }))} fmt={v => v.toFixed(1) + '%'} colour="ink"
          rowNote={i => { const c = R.byChannel.find(x => x.k === i.k)!; return `${c.r}/${c.g}` }} />
        <Panel title="Return rate by nationality" th="แยกตามสัญชาติ" note="Nationalities with 5 or more guests"
          items={R.byNat.map(c => ({ k: c.k, v: c.pct }))} fmt={v => v.toFixed(1) + '%'} colour="ink" scrollAfter={5}
          rowNote={i => { const c = R.byNat.find(x => x.k === i.k)!; return `${c.r}/${c.g}` }} />
        <Panel title="How long before they came back" th="กลับมาหลังจากนานเท่าไหร่" items={R.gapBuckets.map(g => ({ k: g.k, v: g.v }))} fmt={N} />
        <div style={card}>
          <div style={eb}><Bi en="Channel they came back through" th="ช่องทางที่กลับมาจอง" /></div>
          <div style={sub}>First stay → return stay. A guest met on an OTA who rebooks direct is commission saved.</div>
          <div style={scrollX}>
            <table style={table}><tbody>
              {R.flow.map(f => (
                <tr key={f.k}><td style={td}>{f.k}
                  {/→ (Direct|Walk-in)$/.test(f.k) && !/^(Direct|Walk-in)/.test(f.k)
                    ? <span style={tagStyle}>commission saved</span> : null}</td>
                  <td style={tdR}>{N(f.v)}</td></tr>
              ))}
              {R.flow.length === 0 && <tr><td style={{ ...td, color: 'var(--mt-muted)' }}>No returns yet</td></tr>}
            </tbody></table>
          </div>
        </div>
        <div style={{ ...card, gridColumn: '1/-1' }}>
          <div style={eb}><Bi en="Guest value, per property" th="มูลค่าลูกค้า รายสาขา" /></div>
          <div style={sub}>Total spent per guest across every stay. Never compare these across properties.</div>
          <div style={scrollX}>
            <table className="admin-table--wide" style={table}>
              <thead><tr><th style={th}>Property</th>
                <th style={{ ...th, textAlign: 'right' }}>Returning guest</th>
                <th style={{ ...th, textAlign: 'right' }}>One-off guest</th>
                <th style={{ ...th, textAlign: 'right' }}>Difference</th></tr></thead>
              <tbody>
                {props.filter(p => p.returning.returners > 0).map(p => {
                  const lift = p.returning.ltvOne ? (p.returning.ltvRet / p.returning.ltvOne - 1) * 100 : 0
                  return <tr key={p.id}><td style={td}>{p.name}</td>
                    <td style={tdR}>{B(p.returning.ltvRet)}</td>
                    <td style={tdR}>{B(p.returning.ltvOne)}</td>
                    <td style={{ ...tdR, ...tone(lift) }}>{PC(lift)}</td></tr>
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div style={{ ...eb, marginTop: 16 }}><Bi en="Who comes back" th="ใครกลับมาบ้าง" /></div>
      <div style={scrollX}>
        <table className="admin-table--xwide" style={table}>
          <thead><tr><th style={th}>Guest</th><th style={th}>Nationality</th>
            <th style={{ ...th, textAlign: 'right' }}>Visits</th>
            <th style={{ ...th, textAlign: 'right' }}>Extensions</th>
            <th style={{ ...th, textAlign: 'right' }}>Total spent</th>
            <th style={th}>First → last</th><th style={th}>Channels</th></tr></thead>
          <tbody>
            {R.top.map((t, i) => (
              <tr key={t.name + i}>
                <td style={td}>{t.name}</td><td style={td}>{t.nat}</td>
                <td style={tdR}>{N(t.visits)}</td><td style={tdR}>{t.ext || '–'}</td>
                <td style={tdR}>{B(t.spend)}</td>
                <td style={{ ...td, ...mono, whiteSpace: 'nowrap' }}>{t.first} → {t.last}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{t.srcs.map(s => <span key={s} style={tagStyle}>{s}</span>)}</td>
              </tr>
            ))}
            {R.top.length === 0 && <tr><td colSpan={7} style={{ ...td, textAlign: 'center', color: 'var(--mt-muted)' }}>No returning guests yet</td></tr>}
          </tbody>
        </table>
      </div>
      <div style={{ ...sub, marginTop: 8 }}>Counted to {today}.</div>
    </section>
  )
}

function mergeRates(lists: { k: string; g: number; r: number; pct: number }[][]) {
  const by = new Map<string, { g: number; r: number }>()
  for (const l of lists) for (const x of l) {
    const o = by.get(x.k) ?? { g: 0, r: 0 }
    o.g += x.g; o.r += x.r; by.set(x.k, o)
  }
  return [...by].map(([k, o]) => ({ k, g: o.g, r: o.r, pct: o.g ? o.r / o.g * 100 : 0 }))
    .sort((a, b) => b.g - a.g)
}
function mergeCounts(lists: { k: string; v: number }[][]) {
  const by = new Map<string, number>()
  for (const l of lists) for (const x of l) by.set(x.k, (by.get(x.k) ?? 0) + x.v)
  return [...by].map(([k, v]) => ({ k, v })).sort((a, b) => b.v - a.v)
}
