'use client'
// Manager report — one month, closed and explained, with somebody's name on it.
//
// The difference between this and the Business Review is not the numbers: it
// is the three boxes at the foot. A month that moved is a question until a
// person answers it, so this page finds the lines that moved and asks.
import React, { useEffect, useMemo, useState } from 'react'
import { AdminTopbar } from '../../admin-shell'
import {
  B, N, PC, Bi, Kpi, Flag, Loading, ErrorBox,
  card, eb, sub, mono, tone, th, td, tdR, table, scrollX,
  useInsights, inScope, snap, monthsOf, isFuture, isCurrent, monthName, daysIn,
} from '../_shared'

/** A line is worth explaining when it moved by real money or by a lot of what
 *  it was. Both tests, because ฿300 → ฿900 is a tripling nobody needs to write
 *  about, and ฿25,000 → ฿28,000 is 12% that somebody does. */
const BIG_BAHT = 3000
const BIG_PCT = 0.4
const SMALL_BASE = 500

export default function ManagerReportPage() {
  const { data, error, loading, reload } = useInsights()
  const [scope, setScope] = useState('all')
  const [month, setMonth] = useState('')

  const props = useMemo(() => data ? inScope(data, scope) : [], [data, scope])
  const months = useMemo(() => monthsOf(props).filter(m => !isFuture(props, m)), [props])

  useEffect(() => {
    if (months.length && !months.includes(month)) setMonth(months[months.length - 1])
  }, [months, month])

  if (loading) return <Shell><Loading /></Shell>
  if (error || !data) return <Shell><ErrorBox message={error ?? 'no data'} onRetry={reload} /></Shell>
  if (!month || !months.length) return <Shell><div style={card}>No closed month to report on yet.</div></Shell>

  const idx = months.indexOf(month)
  const prevM = idx > 0 ? months[idx - 1] : null
  const now = snap(props, [month])
  const was = prevM ? snap(props, [prevM]) : null
  const year = month.slice(0, 4)
  const ytdMonths = months.filter(m => m.slice(0, 4) === year && m <= month)
  const ytd = snap(props, ytdMonths)
  const partial = isCurrent(props, month)

  // Expenses by category for a month, operating only.
  const catsFor = (m: string) => {
    const by = new Map<string, number>()
    for (const p of props) for (const e of p.expenses) {
      if (e.d.slice(0, 7) !== m || e.catKey === 'deposit') continue
      by.set(e.cat, (by.get(e.cat) ?? 0) + e.amt)
    }
    return by
  }
  const catsForMany = (ms: string[]) => {
    const by = new Map<string, number>()
    for (const m of ms) for (const [k, v] of catsFor(m)) by.set(k, (by.get(k) ?? 0) + v)
    return by
  }
  const cNow = catsFor(month)
  const cWas = prevM ? catsFor(prevM) : null
  const cYtd = catsForMany(ytdMonths)
  const keys = [...new Set([...cYtd.keys(), ...cNow.keys(), ...(cWas ? cWas.keys() : [])])]
    .sort((a, b) => (cNow.get(b) ?? 0) - (cNow.get(a) ?? 0) || (cYtd.get(b) ?? 0) - (cYtd.get(a) ?? 0))

  const exceptions = (() => {
    if (!was || !cWas) return []
    const out: { label: string; v: number; w: number; d: number; pct: number | null }[] = []
    const check = (label: string, v: number, w: number) => {
      const d = v - w
      if (Math.abs(d) >= BIG_BAHT || (w >= SMALL_BASE && Math.abs(d / w) >= BIG_PCT)) {
        out.push({ label, v, w, d, pct: w ? d / Math.abs(w) * 100 : null })
      }
    }
    check('Room revenue', now.rev, was.rev)
    for (const k of keys) check(k, cNow.get(k) ?? 0, cWas.get(k) ?? 0)
    return out.sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
  })()

  const ahead = monthsOf(props).filter(m => m > month)

  return (
    <Shell>
      <div style={{ ...card, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={{ ...eb, alignSelf: 'center' }} htmlFor="mo"><Bi en="Month" th="เดือน" /></label>
        <select id="mo" value={month} onChange={e => setMonth(e.target.value)} style={selStyle}>
          {months.slice().reverse().map(m => (
            <option key={m} value={m}>{monthName(m, true)}{isCurrent(props, m) ? ' — month to date' : ''}</option>
          ))}
        </select>
        <label style={{ ...eb, alignSelf: 'center' }} htmlFor="sc"><Bi en="Scope" th="ขอบเขต" /></label>
        <select id="sc" value={scope} onChange={e => setScope(e.target.value)} style={selStyle}>
          <option value="all">SANN Groups</option>
          {data.properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {partial && (
          <Flag icon="◷">
            <b>{monthName(month, true)} is only {Number(data.today.slice(-2))} of {daysIn(month)} days in — this is a draft,
              not a closed month.</b> Its revenue already counts nights booked for the rest of the month while costs are
            entered as they are paid, so the margin below is not performance. Do not sign it off.
            <Bi block en="" th="เดือนนี้ยังไม่จบ ตัวเลขเป็นฉบับร่าง อย่าเพิ่งเซ็นรับรอง" />
          </Flag>
        )}
        {ytd.deposit > 0 && (
          <Flag icon="▣" ok>
            <b>{now.deposit > 0 ? `${B(now.deposit)} of refundable deposit was paid this month` : `${B(ytd.deposit)} of refundable deposit has been paid this year`} and is
              not in the P&amp;L.</b> It is a non-current asset held by the landlord, returned at the end of the lease.
            {now.deposit > 0
              ? <> Cash out this month was therefore {B(now.expense + now.deposit)}, of which {B(now.expense)} was a cost of trading.</>
              : <> Year to date, cash out was {B(ytd.expense + ytd.deposit)} against operating costs of {B(ytd.expense)}.</>}
            <Bi block en="" th="เงินประกันเป็นสินทรัพย์ไม่หมุนเวียน ไม่นับเป็นค่าใช้จ่าย" />
          </Flag>
        )}
      </div>

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(154px,1fr))', gap: 10 }}>
        {([
          ['Revenue', 'รายได้', B(now.rev), now.rev - (was?.rev ?? NaN), B, false],
          ['Expenses', 'ค่าใช้จ่าย', B(now.expense + now.channelCost),
            (now.expense + now.channelCost) - ((was?.expense ?? NaN) + (was?.channelCost ?? 0)), B, true],
          ['Net profit', 'กำไรสุทธิ', B(now.net), now.net - (was?.net ?? NaN), B, false],
          ['Net margin', 'อัตรากำไร', PC(now.margin), now.margin - (was?.margin ?? NaN), PC, false],
          ['Occupancy', 'อัตราเข้าพัก', PC(now.occ), now.occ - (was?.occ ?? NaN), PC, false],
          ['ADR', 'ราคาเฉลี่ย/คืน', B(now.adr), now.adr - (was?.adr ?? NaN), B, false],
        ] as const).map(([label, thai, value, delta, fmt, inverted]) => (
          <Kpi key={label} label={label} th={thai} value={value}
            valueStyle={label === 'Net profit' || label === 'Net margin' ? tone(now.net) : undefined}
            detail={Number.isNaN(delta) ? 'no earlier month to compare'
              : <><span style={tone(inverted ? -delta : delta)}>{delta > 0 ? '+' : ''}{fmt(delta)}</span> vs {monthName(prevM!, true)}</>} />
        ))}
      </section>

      <section style={card}>
        <div style={eb}><Bi en="Performance against last month" th="ผลประกอบการเทียบเดือนก่อน" /></div>
        <div style={scrollX}>
          <table className="admin-table--wide" style={table}>
            <thead><tr><th style={th}>Measure</th>
              <th style={{ ...th, textAlign: 'right' }}>{monthName(month, true)}</th>
              <th style={{ ...th, textAlign: 'right' }}>{prevM ? monthName(prevM, true) : '—'}</th>
              <th style={{ ...th, textAlign: 'right' }}>Change</th>
              <th style={{ ...th, textAlign: 'right' }}>%</th>
              <th style={{ ...th, textAlign: 'right' }}>YTD {year}</th></tr></thead>
            <tbody>
              {([
                ['Revenue', 'รายได้', 'rev', B, false],
                ['Expenses', 'ค่าใช้จ่าย', 'expense', B, true],
                ['Net profit', 'กำไรสุทธิ', 'net', B, false],
                ['Net margin', 'อัตรากำไร', 'margin', PC, false],
                ['Room-nights sold', 'จำนวนคืนที่ขายได้', 'nights', N, false],
                ['Occupancy', 'อัตราเข้าพัก', 'occ', PC, false],
                ['ADR', 'ราคาเฉลี่ยต่อคืน', 'adr', B, false],
                ['RevPAR', 'รายได้ต่อยูนิต', 'revpar', B, false],
                ['Bookings', 'จำนวนการจอง', 'bookings', N, false],
              ] as const).map(([label, thai, key, fmt, inverted]) => {
                const v = now[key] as number, w = was ? was[key] as number : null
                return (
                  <tr key={key}>
                    <td style={td}><Bi en={label} th={thai} block /></td>
                    <td style={tdR}>{fmt(v)}</td>
                    <td style={{ ...tdR, color: 'var(--sann-muted)' }}>{w == null ? '—' : fmt(w)}</td>
                    <Chg v={v} w={w} fmt={fmt} inverted={inverted} />
                    <td style={tdR}>{fmt(ytd[key] as number)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p style={{ ...sub, marginTop: 9 }}>
          YTD covers {monthName(ytdMonths[0], true)} to {monthName(month, true)}
          {partial ? ', including the month to date' : ''}.
        </p>
      </section>

      <section style={card}>
        <div style={eb}><Bi en="Profit & loss" th="งบกำไรขาดทุน" /></div>
        <div style={sub}>Refundable deposits are excluded — they are assets, not costs</div>
        <div style={scrollX}>
          <table className="admin-table--xwide" style={table}>
            <thead><tr><th style={th}>Line</th>
              <th style={{ ...th, textAlign: 'right' }}>{monthName(month, true)}</th>
              <th style={{ ...th, textAlign: 'right' }}>{prevM ? monthName(prevM, true) : '—'}</th>
              <th style={{ ...th, textAlign: 'right' }}>Change</th>
              <th style={{ ...th, textAlign: 'right' }}>% of rev</th>
              <th style={{ ...th, textAlign: 'right' }}>YTD {year}</th>
              <th style={{ ...th, textAlign: 'right' }}>YTD % of rev</th></tr></thead>
            <tbody>
              <tr><td colSpan={7} style={{ ...th, borderBottom: 0, paddingTop: 14 }}>Revenue</td></tr>
              <tr>
                <td style={td}><Bi en="Room revenue" th="รายได้ค่าห้อง" block /></td>
                <td style={tdR}>{B(now.rev)}</td>
                <td style={{ ...tdR, color: 'var(--sann-muted)' }}>{was ? B(was.rev) : '—'}</td>
                <Chg v={now.rev} w={was ? was.rev : null} fmt={B} />
                <td style={{ ...tdR, color: 'var(--sann-muted)' }}>100.0%</td>
                <td style={tdR}>{B(ytd.rev)}</td>
                <td style={{ ...tdR, color: 'var(--sann-muted)' }}>100.0%</td>
              </tr>
              <tr><td colSpan={7} style={{ ...th, borderBottom: 0, paddingTop: 14 }}>Operating expenses</td></tr>
              {keys.map(k => {
                const v = cNow.get(k) ?? 0, w = cWas ? (cWas.get(k) ?? 0) : null, y = cYtd.get(k) ?? 0
                return (
                  <tr key={k}>
                    <td style={td}>{k}</td>
                    <td style={tdR}>{B(v)}</td>
                    <td style={{ ...tdR, color: 'var(--sann-muted)' }}>{w == null ? '—' : B(w)}</td>
                    <Chg v={v} w={w} fmt={B} inverted />
                    <td style={{ ...tdR, color: 'var(--sann-muted)' }}>{now.rev ? PC(v / now.rev * 100) : '—'}</td>
                    <td style={tdR}>{B(y)}</td>
                    <td style={{ ...tdR, color: 'var(--sann-muted)' }}>{ytd.rev ? PC(y / ytd.rev * 100) : '—'}</td>
                  </tr>
                )
              })}
              {/* Revenue above is the full selling price, so what the channel
                  and the gateway kept has to come off — it is a cost of that
                  revenue, and /admin/accounting has always charged it. */}
              {(now.channelCost > 0 || ytd.channelCost > 0) && (
                <tr>
                  <td style={td}>Channel commission &amp; payment fees</td>
                  <td style={tdR}>{B(now.channelCost)}</td>
                  <td style={{ ...tdR, color: 'var(--sann-muted)' }}>{was ? B(was.channelCost) : '—'}</td>
                  <Chg v={now.channelCost} w={was ? was.channelCost : null} fmt={B} inverted />
                  <td style={{ ...tdR, color: 'var(--sann-muted)' }}>{now.rev ? PC(now.channelCost / now.rev * 100) : '—'}</td>
                  <td style={tdR}>{B(ytd.channelCost)}</td>
                  <td style={{ ...tdR, color: 'var(--sann-muted)' }}>{ytd.rev ? PC(ytd.channelCost / ytd.rev * 100) : '—'}</td>
                </tr>
              )}
              <tr style={{ fontWeight: 600 }}>
                <td style={{ ...td, borderTop: '1px solid var(--sann-line)' }}>Total expenses</td>
                <td style={{ ...tdR, borderTop: '1px solid var(--sann-line)' }}>{B(now.expense + now.channelCost)}</td>
                <td style={{ ...tdR, borderTop: '1px solid var(--sann-line)', color: 'var(--sann-muted)' }}>{was ? B(was.expense + was.channelCost) : '—'}</td>
                <Chg v={now.expense + now.channelCost} w={was ? was.expense + was.channelCost : null} fmt={B} inverted top />
                <td style={{ ...tdR, borderTop: '1px solid var(--sann-line)', color: 'var(--sann-muted)' }}>{now.rev ? PC((now.expense + now.channelCost) / now.rev * 100) : '—'}</td>
                <td style={{ ...tdR, borderTop: '1px solid var(--sann-line)' }}>{B(ytd.expense + ytd.channelCost)}</td>
                <td style={{ ...tdR, borderTop: '1px solid var(--sann-line)', color: 'var(--sann-muted)' }}>{ytd.rev ? PC((ytd.expense + ytd.channelCost) / ytd.rev * 100) : '—'}</td>
              </tr>
              <tr style={{ fontWeight: 600 }}>
                <td style={td}>Net profit</td>
                <td style={{ ...tdR, ...tone(now.net) }}>{B(now.net)}</td>
                <td style={{ ...tdR, color: 'var(--sann-muted)' }}>{was ? B(was.net) : '—'}</td>
                <Chg v={now.net} w={was ? was.net : null} fmt={B} />
                <td style={{ ...tdR, color: 'var(--sann-muted)' }}>{PC(now.margin)}</td>
                <td style={{ ...tdR, ...tone(ytd.net) }}>{B(ytd.net)}</td>
                <td style={{ ...tdR, color: 'var(--sann-muted)' }}>{PC(ytd.margin)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p style={{ ...sub, marginTop: 9 }}>
          Revenue here is allocated per night to the nights slept. <b>Accounting</b> recognises a stay at check-out
          instead, which puts {B(now.revAccrual)} in this month — both are correct, they answer different questions.
        </p>
      </section>

      <section style={card}>
        <div style={eb}><Bi en="What needs explaining" th="รายการที่ต้องอธิบาย" /></div>
        <div style={sub}>
          Lines that moved more than {B(BIG_BAHT)} or {Math.round(BIG_PCT * 100)}% against last month, found automatically
        </div>
        {!was ? <div style={{ ...sub, padding: '8px 0' }}>No earlier month to compare against</div>
          : exceptions.length === 0 ? <div style={{ ...sub, padding: '8px 0' }}>Nothing moved enough to need explaining</div>
          : <>
            <div style={scrollX}>
              <table className="admin-table--wide" style={table}>
                <thead><tr><th style={th}>Line</th>
                  <th style={{ ...th, textAlign: 'right' }}>{monthName(prevM!, true)}</th>
                  <th style={{ ...th, textAlign: 'right' }}>{monthName(month, true)}</th>
                  <th style={{ ...th, textAlign: 'right' }}>Change</th></tr></thead>
                <tbody>
                  {exceptions.map(x => (
                    <tr key={x.label}>
                      <td style={td}>{x.label}</td>
                      <td style={{ ...tdR, color: 'var(--sann-muted)' }}>{B(x.w)}</td>
                      <td style={tdR}>{B(x.v)}</td>
                      <td style={{ ...tdR, ...tone(x.d) }}>
                        {x.d > 0 ? '+' : ''}{B(x.d)}
                        {x.pct != null && <span style={{ color: 'var(--sann-muted)' }}> ({x.pct > 0 ? '+' : ''}{PC(x.pct)})</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p style={{ ...sub, marginTop: 9 }}>
              A line here is not a problem — it is a question. Answer each one in the commentary below.
            </p>
          </>}
      </section>

      <section style={card}>
        <div style={eb}><Bi en="On the books from here" th="ยอดจองล่วงหน้านับจากนี้" /></div>
        <div style={sub}>Revenue already booked for the months ahead, as at {data.today}</div>
        <div style={scrollX}>
          <table className="admin-table--wide" style={table}>
            <thead><tr><th style={th}>Month</th>
              <th style={{ ...th, textAlign: 'right' }}>Revenue on the books</th>
              <th style={{ ...th, textAlign: 'right' }}>Room-nights</th>
              <th style={{ ...th, textAlign: 'right' }}>Occupancy so far</th></tr></thead>
            <tbody>
              {ahead.map(m => { const s = snap(props, [m])
                return <tr key={m}>
                  <td style={td}>{monthName(m, true)}{isCurrent(props, m) ? <span style={{ color: 'var(--sann-muted)' }}> · month to date</span> : ''}</td>
                  <td style={tdR}>{B(s.rev)}</td><td style={tdR}>{N(s.nights)}</td>
                  <td style={{ ...tdR, color: 'var(--sann-muted)' }}>{PC(s.occ)}</td>
                </tr> })}
              <tr style={{ fontWeight: 600 }}>
                <td style={{ ...td, borderTop: '1px solid var(--sann-line)' }}>Total ahead</td>
                <td style={{ ...tdR, borderTop: '1px solid var(--sann-line)' }}>{B(snap(props, ahead).rev)}</td>
                <td style={{ ...tdR, borderTop: '1px solid var(--sann-line)' }}>{N(snap(props, ahead).nights)}</td>
                <td style={{ borderTop: '1px solid var(--sann-line)' }} />
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <Commentary scope={scope} month={month} today={data.today} />
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AdminTopbar breadcrumb={{ current: 'Manager report' }} />
      <div className="admin-content" style={{ maxWidth: 1000 }}>{children}</div>
    </>
  )
}

const selStyle: React.CSSProperties = {
  font: 'inherit', fontSize: 'var(--fs-small)', fontWeight: 600, padding: '9px 12px', borderRadius: 9,
  border: '1px solid var(--sann-line)', background: 'var(--sann-card)', color: 'var(--sann-ink)', maxWidth: '100%',
}

/** Two cells: the change, then the change as a share of what it was. */
function Chg({ v, w, fmt, inverted, top }: {
  v: number; w: number | null; fmt: (n: number) => string; inverted?: boolean; top?: boolean
}) {
  const border = top ? { borderTop: '1px solid var(--sann-line)' } : {}
  if (w == null) return <><td style={{ ...tdR, ...border, color: 'var(--sann-muted)' }}>—</td><td style={{ ...tdR, ...border, color: 'var(--sann-muted)' }}>—</td></>
  const d = v - w
  const colour = d === 0 ? { color: 'var(--sann-muted)' } : tone(inverted ? -d : d)
  return (
    <>
      <td style={{ ...tdR, ...border, ...colour }}>{d > 0 ? '+' : ''}{fmt(d)}</td>
      <td style={{ ...tdR, ...border, ...colour }}>{w ? `${d > 0 ? '+' : ''}${PC(d / Math.abs(w) * 100)}` : '—'}</td>
    </>
  )
}

const FIELDS = [
  { k: 'happened', en: 'What happened', th: 'สิ่งที่เกิดขึ้น',
    hint: 'The month in a few sentences — what moved, and by how much.' },
  { k: 'why', en: 'Why it happened', th: 'สาเหตุ',
    hint: 'Answer every line in the list above. A number without a cause cannot be acted on.' },
  { k: 'actions', en: 'What we will do', th: 'สิ่งที่จะทำต่อ',
    hint: 'Decisions and owners for next month, not intentions.' },
] as const

/** The part the numbers cannot write. Saved per month per scope. */
function Commentary({ scope, month, today }: { scope: string; month: string; today: string }) {
  const [form, setForm] = useState({ happened: '', why: '', actions: '', prepared_by: '', prepared_on: '' })
  const [status, setStatus] = useState<{ text: string; kind: 'idle' | 'ok' | 'err' }>({ text: '', kind: 'idle' })
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    let live = true
    setStatus({ text: 'Loading…', kind: 'idle' })
    setForm({ happened: '', why: '', actions: '', prepared_by: '', prepared_on: '' })
    setDirty(false)
    fetch(`/api/admin/insights/commentary?scope=${encodeURIComponent(scope)}&month=${month}`)
      .then(r => r.json())
      .then(j => {
        if (!live) return
        const c = j?.commentary
        if (c) {
          setForm({
            happened: c.happened ?? '', why: c.why ?? '', actions: c.actions ?? '',
            prepared_by: c.prepared_by ?? '', prepared_on: c.prepared_on ?? '',
          })
          setStatus({ text: `Saved${c.updated_at ? ' · ' + String(c.updated_at).slice(0, 16).replace('T', ' ') : ''}`, kind: 'ok' })
        } else setStatus({ text: 'Nothing written for this month yet', kind: 'idle' })
      })
      .catch(() => { if (live) setStatus({ text: 'Could not load the commentary', kind: 'err' }) })
    return () => { live = false }
  }, [scope, month])

  // Leaving with unsaved words loses them, and they are the only part of this
  // page that cannot be recomputed.
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [dirty])

  async function save() {
    setSaving(true); setStatus({ text: 'Saving…', kind: 'idle' })
    try {
      const r = await fetch('/api/admin/insights/commentary', {
        method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ scope, month, ...form, prepared_on: form.prepared_on || today }),
      })
      const j = await r.json().catch(() => null)
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`)
      setDirty(false)
      setStatus({ text: 'Saved', kind: 'ok' })
    } catch (e) {
      setStatus({ text: `Could not save — ${e instanceof Error ? e.message : 'unknown error'}`, kind: 'err' })
    } finally { setSaving(false) }
  }

  const set = (k: string, v: string) => { setForm(f => ({ ...f, [k]: v })); setDirty(true); setStatus(s => s.kind === 'ok' ? { text: '', kind: 'idle' } : s) }

  return (
    <section style={card}>
      <div style={eb}><Bi en="Manager commentary" th="คำอธิบายของผู้จัดการ" /></div>
      <div style={sub}>The part the numbers cannot write. Saved against this month and scope.</div>
      {FIELDS.map(f => (
        <div key={f.k}>
          <label htmlFor={f.k} style={{ display: 'block', fontSize: 'var(--fs-caption)', fontWeight: 600, margin: '14px 0 5px' }}>
            <Bi en={f.en} th={f.th} />
            <span style={{ display: 'block', fontWeight: 400, color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)', marginTop: 2 }}>{f.hint}</span>
          </label>
          <textarea id={f.k} value={form[f.k]} onChange={e => set(f.k, e.target.value)} placeholder="—" style={taStyle} />
        </div>
      ))}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 12, marginTop: 14 }}>
        <div>
          <label htmlFor="by" style={{ display: 'block', fontSize: 'var(--fs-caption)', fontWeight: 600, marginBottom: 5 }}><Bi en="Prepared by" th="ผู้จัดทำ" /></label>
          <input id="by" type="text" value={form.prepared_by} onChange={e => set('prepared_by', e.target.value)} placeholder="—" style={inStyle} />
        </div>
        <div>
          <label htmlFor="on" style={{ display: 'block', fontSize: 'var(--fs-caption)', fontWeight: 600, marginBottom: 5 }}><Bi en="Date" th="วันที่" /></label>
          <input id="on" type="date" value={form.prepared_on} onChange={e => set('prepared_on', e.target.value)} style={inStyle} />
        </div>
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 12, flexWrap: 'wrap' }}>
        <button onClick={save} disabled={saving} style={{
          font: 'inherit', fontWeight: 600, fontSize: 'var(--fs-small)', cursor: saving ? 'default' : 'pointer',
          padding: '9px 18px', borderRadius: 9, border: '1px solid var(--sann-terracotta)',
          background: 'var(--sann-terracotta)', color: '#fff', opacity: saving ? .5 : 1,
        }}><Bi en="Save" th="บันทึก" /></button>
        <span style={{
          ...mono, fontSize: 'var(--fs-caption)',
          color: status.kind === 'ok' ? 'var(--sann-success)' : status.kind === 'err' ? 'var(--sann-danger)' : 'var(--sann-muted)',
        }}>{status.text}{dirty ? ' · unsaved changes' : ''}</span>
      </div>
    </section>
  )
}

const taStyle: React.CSSProperties = {
  font: 'inherit', fontSize: 'var(--fs-small)', width: '100%', padding: '10px 12px', borderRadius: 9,
  border: '1px solid var(--sann-line)', background: 'var(--sann-bg)', color: 'var(--sann-ink)',
  resize: 'vertical', lineHeight: 1.6, minHeight: 92,
}
const inStyle: React.CSSProperties = { ...taStyle, minHeight: 0, resize: 'none' }
