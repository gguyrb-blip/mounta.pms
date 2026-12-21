'use client'
import React, { useEffect, useState } from 'react'
import { otaBrand } from '@/lib/ota-brand'

interface Daily { date: string; pct: number }
interface Monthly { month: string; roomNights: number; revenue: number; occupancyPct: number }
interface SourceRow { source: string; revenue: number; roomNights: number }
interface Arrival { booking_ref: string; guest: string | null; check_in: string; check_out: string; nights: number | null; source: string; total: number }
interface ForecastData {
  days: number; room_count: number; horizon: string
  summary: { bookings: number; room_nights: number; available_nights: number; occupancy_pct: number; on_books_revenue: number; adr: number }
  daily: Daily[]; monthly: Monthly[]; by_source: SourceRow[]; arrivals: Arrival[]
}

// Channel names and colours come from lib/ota-brand, the palette every screen
// shares. 'other' is this page's own bucket for anything unattributed.
const src = (s: string): { l: string; c: string } => {
  if (s === 'other') return { l: 'Other', c: '#64748B' }
  const b = otaBrand(s)
  return { l: b.label, c: b.color }
}
const THB = (n: number) => '฿' + Math.round(n).toLocaleString('th-TH')
const fmtMonth = (ym: string) => new Date(ym + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
const fmtDay = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

const PRESETS = [{ d: 30, l: 'Next 30 days' }, { d: 60, l: 'Next 60 days' }, { d: 90, l: 'Next 90 days' }]

export default function ForecastView({ propertyId }: { propertyId: string | null }) {
  const [days, setDays] = useState(90)
  const [data, setData] = useState<ForecastData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [sendMsg, setSendMsg] = useState<string | null>(null)

  async function sendNow() {
    setSending(true); setSendMsg(null)
    try {
      const r = await fetch('/api/cron/daily-report', { method: 'POST' })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'failed')
      setSendMsg(j.ok ? `✓ ส่งแล้ว ${j.sent}/3 ฉบับ` : (j.error || 'ส่งไม่สำเร็จ'))
    } catch (e) {
      setSendMsg(e instanceof Error ? e.message : 'error')
    } finally { setSending(false) }
  }

  useEffect(() => {
    if (!propertyId) return
    setLoading(true); setError(null)
    fetch(`/api/admin/forecast?property_id=${propertyId}&days=${days}`)
      .then(r => r.json())
      .then(d => { if (d.error) throw new Error(d.error); setData(d) })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }, [propertyId, days])

  const lbl: React.CSSProperties = { fontSize: 'var(--fs-small)', fontWeight: 700, color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }

  return (
    <>
      <div className="admin-card" style={{ padding: '14px 18px', marginBottom: 18, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={lbl}>Horizon</span>
        <div className="admin-segmented">
          {PRESETS.map(p => (
            <button key={p.d} className={days === p.d ? 'active' : ''} aria-pressed={days === p.d} onClick={() => setDays(p.d)}>{p.l}</button>
          ))}
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          {data && <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>through {fmtDay(data.horizon)} · on the books</span>}
          {sendMsg && <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-terracotta)', fontWeight: 600 }}>{sendMsg}</span>}
          <button className="sann-btn dark" style={{ padding: '9px 16px', fontSize: 'var(--fs-small)' }} onClick={sendNow} disabled={sending}
            title="Email the daily report to shareholders now (Naphatphon, Chanyada, Phuwanate)">
            {sending ? 'Sending…' : '✉ Email report now'}
          </button>
        </div>
      </div>

      {error && <div style={{ padding: 14, background: '#FEF2F2', color: '#B91C1C', borderRadius: 8, marginBottom: 16, fontSize: 'var(--fs-small)' }}>{error}</div>}
      {loading && !data && <div style={{ color: 'var(--sann-muted)' }}>Loading…</div>}

      {data && (
        <>
          {/* KPI cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 22 }}>
            <Kpi label="Revenue on the books" value={THB(data.summary.on_books_revenue)} sub={`next ${data.days} days`} />
            <Kpi label="Forecast occupancy" value={data.summary.occupancy_pct.toFixed(1) + '%'} sub={`${data.summary.room_nights} of ${data.summary.available_nights} unit-nights`} />
            <Kpi label="Avg nightly (booked)" value={THB(data.summary.adr)} sub="per booked night" />
            <Kpi label="Upcoming bookings" value={String(data.summary.bookings)} sub="confirmed + pending" />
          </div>

          {/* Daily occupancy */}
          <div className="admin-card" style={{ padding: 22, marginBottom: 18 }}>
            <div style={lbl}>Occupancy outlook</div>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3, marginBottom: 14 }}>Booked nights per day · next {data.days} days</div>
            {data.summary.room_nights === 0 ? (
              <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>No upcoming bookings in this window yet.</div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 1, height: 90 }}>
                {data.daily.map((d, i) => (
                  <div key={i} title={`${fmtDay(d.date)} · ${d.pct.toFixed(0)}%`} style={{
                    flex: 1, height: `${Math.max(d.pct, 2)}%`,
                    background: d.pct > 0 ? 'var(--sann-terracotta)' : 'var(--sann-line)',
                    opacity: d.pct > 0 ? 0.35 + (d.pct / 100) * 0.65 : 1,
                    borderRadius: 1, minHeight: 2,
                  }} />
                ))}
              </div>
            )}
          </div>

          {/* Monthly + by source */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14, marginBottom: 18 }}>
            <div className="admin-card" style={{ padding: 22 }}>
              <div style={lbl}>By month</div>
              <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
                {data.monthly.length === 0 && <div style={{ color: 'var(--sann-muted)', fontSize: 13 }}>—</div>}
                {data.monthly.map(m => (
                  <div key={m.month}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-small)', marginBottom: 5 }}>
                      <span style={{ fontWeight: 600 }}>{fmtMonth(m.month)}</span>
                      <span style={{ color: 'var(--sann-muted)' }}>{m.occupancyPct.toFixed(0)}% · {THB(m.revenue)}</span>
                    </div>
                    <div style={{ height: 8, background: 'var(--sann-line)', borderRadius: 99, overflow: 'hidden' }}>
                      <div style={{ width: `${m.occupancyPct}%`, height: '100%', background: 'var(--sann-terracotta)' }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="admin-card" style={{ padding: 22 }}>
              <div style={lbl}>Revenue by source</div>
              <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
                {data.by_source.length === 0 && <div style={{ color: 'var(--sann-muted)', fontSize: 13 }}>—</div>}
                {data.by_source.map(s => (
                  <div key={s.source} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 'var(--fs-small)' }}>
                    <span style={{ width: 10, height: 10, borderRadius: 3, background: src(s.source).c, flexShrink: 0 }} />
                    <span style={{ flex: 1 }}>{src(s.source).l}</span>
                    <span style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)' }}>{s.roomNights} nts</span>
                    <span style={{ fontWeight: 600, fontFamily: 'var(--ff-mono)' }}>{THB(s.revenue)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Upcoming arrivals */}
          <div className="admin-card" style={{ padding: 22 }}>
            <div style={lbl}>Upcoming arrivals</div>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3, marginBottom: 14 }}>Next check-ins</div>
            {data.arrivals.length === 0 ? (
              <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>No upcoming arrivals.</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="admin-table--wide" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-small)' }}>
                  <thead>
                    <tr style={{ textAlign: 'left', color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)', textTransform: 'uppercase', letterSpacing: '.05em' }}>
                      <th style={th}>Booking</th><th style={th}>Guest</th><th style={th}>Check-in → out</th><th style={th}>Nights</th><th style={th}>Source</th><th style={{ ...th, textAlign: 'right' }}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.arrivals.map(a => (
                      <tr key={a.booking_ref} style={{ borderTop: '1px solid var(--sann-line)' }}>
                        <td style={{ ...td, fontFamily: 'var(--ff-mono)', color: 'var(--sann-terracotta)' }}>{a.booking_ref}</td>
                        <td style={td}>{a.guest || '—'}</td>
                        <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDay(a.check_in)} → {fmtDay(a.check_out)}</td>
                        <td style={td}>{a.nights ?? '—'}</td>
                        <td style={td}><span style={{ fontSize: 'var(--fs-caption)', padding: '2px 8px', borderRadius: 6, background: src(a.source).c + '1A', color: src(a.source).c, fontWeight: 600 }}>{src(a.source).l}</span></td>
                        <td style={{ ...td, textAlign: 'right', fontFamily: 'var(--ff-mono)', fontWeight: 600 }}>{THB(a.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </>
  )
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="admin-card" style={{ padding: '18px 20px' }}>
      <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>{label}</div>
      <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-md)', marginTop: 6, color: 'var(--sann-ink)' }}>{value}</div>
      {sub && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3 }}>{sub}</div>}
    </div>
  )
}

const th: React.CSSProperties = { padding: '6px 10px 10px 0', fontWeight: 700, whiteSpace: 'nowrap' }
const td: React.CSSProperties = { padding: '10px 10px 10px 0' }
