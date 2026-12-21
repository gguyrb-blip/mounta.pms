'use client'
// Shared pieces for the two Insights screens.
//
// They read one API and must never disagree about a month, so the formatting
// and the scope arithmetic live here rather than being written twice.
import React, { useEffect, useMemo, useState } from 'react'
import type { InsightsData, MonthRow, PropertyInsights } from '@/lib/insights'

export type { InsightsData, MonthRow, PropertyInsights }

/* ── formatting ─────────────────────────────────────────────────────────── */
const sign = (v: number) => v < 0 ? '−' : ''
export const B = (v: number) => sign(v) + '฿' + Math.round(Math.abs(v)).toLocaleString('en-US')
export const K = (v: number) => sign(v) + (Math.abs(v) >= 1000
  ? '฿' + (Math.abs(v) / 1000).toFixed(Math.abs(v) >= 10000 ? 0 : 1) + 'k'
  : '฿' + Math.round(Math.abs(v)))
export const N = (v: number) => sign(v) + Math.round(Math.abs(v)).toLocaleString('en-US')
export const PC = (v: number) => sign(v) + Math.abs(v).toFixed(1) + '%'
export const monthName = (m: string, long = false) =>
  new Date(m + '-01T00:00:00').toLocaleDateString('en-US',
    { month: long ? 'long' : 'short', year: long ? 'numeric' : '2-digit' })
export const daysIn = (m: string) => { const [y, o] = m.split('-').map(Number); return new Date(y, o, 0).getDate() }

/** English with the Thai beneath, so one screen serves whoever opens it. */
export const Bi = ({ en, th, block }: { en: string; th?: string; block?: boolean }) => (
  <>{en}{th ? <span style={{
    color: 'var(--sann-muted)', fontWeight: 400, letterSpacing: 0, textTransform: 'none',
    fontSize: block ? 11 : '.92em', display: block ? 'block' : undefined,
    lineHeight: block ? 1.35 : undefined, marginTop: block ? 1 : undefined,
  }}>{block ? th : ' ' + th}</span> : null}</>
)

/* ── data ───────────────────────────────────────────────────────────────── */
export function useInsights() {
  const [data, setData] = useState<InsightsData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    let live = true
    setLoading(true); setError(null)
    fetch('/api/admin/insights')
      .then(async r => {
        const j = await r.json().catch(() => null)
        if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`)
        return j as InsightsData
      })
      .then(d => { if (live) { setData(d); setLoading(false) } })
      // An error that is swallowed reads as "the business has no data", which
      // is the single most misleading thing this screen could say.
      .catch(e => { if (live) { setError(String(e.message || e)); setLoading(false) } })
    return () => { live = false }
  }, [nonce])

  return { data, error, loading, reload: () => setNonce(n => n + 1) }
}

/* ── scope arithmetic ───────────────────────────────────────────────────── */
export interface Snap extends Omit<MonthRow, 'm' | 'future' | 'current'> {
  m: string; months: string[]; future: boolean; current: boolean
}

/** Sum a set of months across a set of properties, then derive the rates from
 *  the sums — never by averaging monthly percentages. */
export function snap(props: PropertyInsights[], months: string[]): Snap {
  const want = new Set(months)
  let rev = 0, revAccrual = 0, nights = 0, bookings = 0, cap = 0, expense = 0, channelCost = 0, deposit = 0
  let soldNights = 0, compNights = 0, compValue = 0
  let future = months.length > 0, current = false
  for (const p of props) for (const r of p.months) {
    if (!want.has(r.m)) continue
    rev += r.rev; revAccrual += r.revAccrual; nights += r.nights; bookings += r.bookings
    soldNights += r.soldNights; compNights += r.compNights; compValue += r.compValue
    cap += r.cap; expense += r.expense; channelCost += r.channelCost; deposit += r.deposit
    future = future && r.future; current = current || r.current
  }
  // Channel commission is a cost of the revenue above it, the same way
  // /admin/accounting treats it — see MonthRow.channelCost.
  const net = rev - expense - channelCost
  return {
    m: months[months.length - 1] ?? '', months, rev, revAccrual, nights, bookings, cap,
    soldNights, compNights, compValue,
    expense, channelCost, deposit, net,
    occ: cap ? nights / cap * 100 : 0,
    // Nights SOLD, not nights slept in — the two differ by giveaways and
    // no-shows, and ADR only answers for what was sold.
    adr: soldNights ? rev / soldNights : 0,
    revpar: cap ? rev / cap : 0,
    margin: rev ? net / rev * 100 : 0,
    future, current,
  }
}

/** Every month any property in scope reports, oldest first. */
export const monthsOf = (props: PropertyInsights[]) =>
  [...new Set(props.flatMap(p => p.months.map(m => m.m)))].sort()

export const isFuture = (props: PropertyInsights[], m: string) =>
  props.every(p => p.months.find(x => x.m === m)?.future ?? true)
export const isCurrent = (props: PropertyInsights[], m: string) =>
  props.some(p => p.months.find(x => x.m === m)?.current)

/** Expense rows for a scope, newest first, with the property named. */
export const expensesOf = (props: PropertyInsights[]) =>
  props.flatMap(p => p.expenses.map(e => ({ ...e, prop: p.name })))
    .sort((a, b) => a.d < b.d ? 1 : a.d > b.d ? -1 : 0)

/** Merge a per-property breakdown. `order` keeps a bucket sequence; without
 *  it the result ranks by size. */
export function merge(props: PropertyInsights[], field: 'sources' | 'nats' | 'los' | 'lead' | 'payouts', order?: boolean) {
  const by = new Map<string, number>()
  const seq: string[] = []
  for (const p of props) for (const r of p[field]) {
    by.set(r.k, (by.get(r.k) ?? 0) + r.v)
    if (!seq.includes(r.k)) seq.push(r.k)
  }
  const t = [...by.values()].reduce((a, b) => a + b, 0)
  const out = [...by].map(([k, v]) => ({ k, v, pct: t ? v / t * 100 : 0 }))
  return order ? out.sort((a, b) => seq.indexOf(a.k) - seq.indexOf(b.k)) : out.sort((a, b) => b.v - a.v)
}

/* ── presentational ─────────────────────────────────────────────────────── */
export const card: React.CSSProperties = {
  background: 'var(--sann-card)', border: '1px solid var(--sann-line)',
  borderRadius: 12, padding: 15, minWidth: 0,
}
export const eb: React.CSSProperties = {
  fontSize: 'var(--fs-micro)', letterSpacing: '.1em', textTransform: 'uppercase',
  color: 'var(--sann-muted)', fontWeight: 600,
}
export const mono: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' }
export const sub: React.CSSProperties = { color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)', marginTop: 3, lineHeight: 1.5 }
export const good = { color: 'var(--sann-success)' }
export const bad = { color: 'var(--sann-danger)' }
export const tone = (v: number) => v >= 0 ? good : bad

export function Kpi({ label, th, value, detail, valueStyle }: {
  label: string; th?: string; value: React.ReactNode; detail?: React.ReactNode; valueStyle?: React.CSSProperties
}) {
  return (
    <div style={card}>
      <div style={eb}><Bi en={label} th={th} /></div>
      <div style={{ ...mono, fontSize: 'var(--fs-display-sm)', fontWeight: 600, lineHeight: 1.1, marginTop: 5, ...valueStyle }}>{value}</div>
      {detail ? <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 4, lineHeight: 1.45 }}>{detail}</div> : null}
    </div>
  )
}

export function Flag({ icon, children, ok }: { icon: string; children: React.ReactNode; ok?: boolean }) {
  const hue = ok ? 'var(--sann-success)' : '#a9761c'
  return (
    <div style={{
      display: 'flex', gap: 10, alignItems: 'flex-start',
      background: `color-mix(in srgb, ${hue} 12%, transparent)`,
      border: `1px solid color-mix(in srgb, ${hue} 42%, transparent)`,
      borderRadius: 10, padding: '11px 13px', fontSize: 'var(--fs-caption)', lineHeight: 1.55,
    }}>
      <span style={{ fontSize: 'var(--fs-body)', lineHeight: 1.3 }}>{icon}</span>
      <div style={{ flex: 1, minWidth: 0 }}>{children}</div>
    </div>
  )
}

/** A labelled bar list. `note` lets a row show the fraction behind a rate. */
export function Panel({ title, th, note, items, fmt, colour = 'terracotta', scrollAfter, rowNote }: {
  title: string; th?: string; note?: React.ReactNode
  items: { k: string; v: number; pct?: number }[]
  fmt: (v: number) => string
  colour?: 'terracotta' | 'ink' | 'danger' | 'success'
  scrollAfter?: number
  rowNote?: (i: { k: string; v: number }) => string
}) {
  const max = Math.max(...items.map(i => i.v), 1)
  const fill = colour === 'danger' ? 'var(--sann-danger)'
    : colour === 'success' ? 'var(--sann-success)'
    : colour === 'ink' ? 'var(--sann-ink)' : 'var(--sann-terracotta)'
  const scroll = scrollAfter != null && items.length > scrollAfter
  return (
    <div style={card}>
      <div style={eb}><Bi en={title} th={th} /></div>
      {note ? <div style={sub}>{note}</div> : null}
      <div style={{ marginTop: 8, maxHeight: scroll ? 262 : undefined, overflowY: scroll ? 'auto' : undefined }}>
        {items.length === 0 ? <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-small)', padding: 16 }}>No data</div> : items.map(i => (
          <div key={i.k} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '5px 8px', alignItems: 'center', padding: '5px 4px' }}>
            <span style={{ fontSize: 'var(--fs-caption)', minWidth: 0, overflow: 'hidden', lineHeight: 1.35 }}>{i.k}</span>
            <span style={{ ...mono, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
              {rowNote ? rowNote(i) + ' · ' : ''}{fmt(i.v)}{i.pct != null ? ' · ' + i.pct.toFixed(1) + '%' : ''}
            </span>
            <span style={{ gridColumn: '1/-1', height: 4, borderRadius: 3, background: 'var(--sann-bg)', overflow: 'hidden' }}>
              <span style={{ display: 'block', height: '100%', width: `${i.v / max * 100}%`, background: fill, borderRadius: 3 }} />
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

export const CHART_H = 128

export function Bars({ months, value, fmt, labelOf, kindOf, onPick, picked }: {
  months: string[]
  value: (m: string) => number
  fmt: (v: number) => string
  labelOf?: (m: string) => string
  kindOf?: (m: string) => 'closed' | 'current' | 'future'
  onPick?: (m: string) => void
  picked?: string | null
}) {
  const max = Math.max(...months.map(value), 1)
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 5, height: 176, marginTop: 12, overflowX: 'auto', paddingBottom: 2 }}>
      {months.map(m => {
        const v = value(m)
        const h = Math.max(v > 0 ? 3 : 1, v / max * CHART_H)
        const kind = kindOf?.(m) ?? 'closed'
        const bg = kind === 'future'
          ? 'repeating-linear-gradient(135deg, var(--sann-terracotta) 0 4px, transparent 4px 8px)'
          : 'var(--sann-terracotta)'
        const Tag = onPick ? 'button' : 'div'
        return (
          <Tag key={m} onClick={onPick ? () => onPick(m) : undefined}
            aria-pressed={onPick ? picked === m : undefined}
            style={{
              flex: '1 0 46px', minWidth: 46, display: 'flex', flexDirection: 'column',
              justifyContent: 'flex-end', height: '100%', gap: 4, font: 'inherit', color: 'inherit',
              background: 'none', border: 0, padding: 0, cursor: onPick ? 'pointer' : 'default',
            }}>
            <span style={{ ...mono, fontSize: 'var(--fs-micro)', textAlign: 'center', color: 'var(--sann-muted)' }}>{v ? fmt(v) : '–'}</span>
            <span style={{
              width: '100%', borderRadius: '3px 3px 0 0', background: bg, height: h,
              opacity: kind === 'current' ? .5 : 1,
              border: kind === 'future' ? '1px solid var(--sann-terracotta)' : undefined,
              outline: picked === m ? '2px solid var(--sann-ink)' : undefined, outlineOffset: 1,
            }} />
            <span style={{ ...mono, fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', textAlign: 'center' }}>
              {labelOf?.(m) ?? monthName(m)}
            </span>
          </Tag>
        )
      })}
    </div>
  )
}

export const Legend = ({ items }: { items: { c: string; en: string; th?: string }[] }) => (
  <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 9 }}>
    {items.map(i => (
      <span key={i.en}>
        <i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, verticalAlign: -1, marginRight: 5, background: i.c }} />
        <Bi en={i.en} th={i.th} />
      </span>
    ))}
  </div>
)

export const th: React.CSSProperties = {
  textAlign: 'left', fontSize: 'var(--fs-micro)', letterSpacing: '.07em', textTransform: 'uppercase',
  color: 'var(--sann-muted)', fontWeight: 600, padding: '7px 9px',
  borderBottom: '1px solid var(--sann-line)', whiteSpace: 'nowrap',
}
export const td: React.CSSProperties = { padding: '7px 9px', borderBottom: '1px solid var(--sann-line)', fontSize: 'var(--fs-caption)' }
export const tdR: React.CSSProperties = { ...td, textAlign: 'right', ...mono, whiteSpace: 'nowrap' }
export const table: React.CSSProperties = { borderCollapse: 'collapse', width: '100%' }
export const scrollX: React.CSSProperties = { overflowX: 'auto', marginTop: 10 }

export const Loading = () => (
  <div style={{ ...card, textAlign: 'center', color: 'var(--sann-muted)', padding: 40 }}>Loading…</div>
)

export const ErrorBox = ({ message, onRetry }: { message: string; onRetry: () => void }) => (
  <div style={{
    ...card, border: '1px solid var(--sann-danger)',
    background: 'color-mix(in srgb, var(--sann-danger) 8%, transparent)',
  }}>
    <div style={{ fontWeight: 600, marginBottom: 6 }}>Could not load the figures</div>
    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 10 }}>{message}</div>
    <button onClick={onRetry} style={{
      font: 'inherit', fontSize: 'var(--fs-small)', fontWeight: 600, cursor: 'pointer', padding: '8px 16px',
      borderRadius: 8, border: '1px solid var(--sann-terracotta)',
      background: 'var(--sann-terracotta)', color: '#fff',
    }}>Try again</button>
  </div>
)

/** Scope tabs: the company, then each property. */
export function ScopePills({ data, scope, setScope }: {
  data: InsightsData; scope: string; setScope: (s: string) => void
}) {
  const items = useMemo(() => [{ id: 'all', name: 'SANN Groups' },
    ...data.properties.map(p => ({ id: p.id, name: p.name }))], [data])
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {items.map(i => (
        <button key={i.id} onClick={() => setScope(i.id)} aria-pressed={scope === i.id} style={{
          font: 'inherit', fontWeight: 600, fontSize: 'var(--fs-small)', cursor: 'pointer', padding: '9px 15px',
          borderRadius: 999, border: '1px solid ' + (scope === i.id ? 'var(--sann-terracotta)' : 'var(--sann-line)'),
          background: scope === i.id ? 'var(--sann-terracotta)' : 'var(--sann-card)',
          color: scope === i.id ? '#fff' : 'var(--sann-ink)',
        }}>{i.name}</button>
      ))}
    </div>
  )
}

export const inScope = (data: InsightsData, scope: string) =>
  scope === 'all' ? data.properties : data.properties.filter(p => p.id === scope)
