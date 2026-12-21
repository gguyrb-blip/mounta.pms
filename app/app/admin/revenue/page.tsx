'use client'
import React, { useEffect, useState } from 'react'
import { useAdminProperty, PropertySwitcher, AdminTopbar } from '../admin-shell'
import { SannLoader } from '@/components/sann-loader'
import { otaBrand } from '@/lib/ota-brand'

interface RevenueData {
  daily: Record<string, number>
  by_source: Record<string, number>
  mtd_total: number
  lm_total: number
  adr: number
  mtd_count: number
  lm_count: number
}

// From lib/ota-brand, the palette every screen shares.
const sourceColor = (src: string) => otaBrand(src).color

function fmtMoney(n: number) { return '฿ ' + Math.round(n).toLocaleString('en-US') }
function fmtMoneyShort(n: number) {
  if (n >= 1_000_000) return `฿ ${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `฿ ${Math.round(n / 1_000)}k`
  return `฿ ${Math.round(n)}`
}

export default function RevenuePage() {
  const { activeId } = useAdminProperty()
  const [data, setData] = useState<RevenueData | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!activeId) return
    setLoading(true)
    fetch(`/api/admin/revenue?property_id=${activeId}`)
      .then(r => r.json())
      .then(d => { setData(d); setLoading(false) })
      .catch(() => setLoading(false))
  }, [activeId])

  const delta = data && data.lm_total > 0
    ? Math.round(((data.mtd_total - data.lm_total) / data.lm_total) * 100)
    : null

  const sources = data ? Object.entries(data.by_source).sort((a,b) => b[1] - a[1]) : []
  const totalBySource = sources.reduce((s, [, v]) => s + v, 0) || 1
  const maxDaily = data ? Math.max(...Object.values(data.daily), 1) : 1

  return (
    <>
      <AdminTopbar title="Revenue" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>Revenue</h1>
            <div className="sub">Performance · paid amount only</div>
          </div>
          <PropertySwitcher />
        </div>

      {loading || !data ? (
        <SannLoader />
      ) : (
        <>
          {/* Top stats */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 16, marginBottom: 24 }}>
            <div className="admin-card">
              <div className="label">Revenue · MTD</div>
              <div className="value" style={{ fontSize: 'var(--fs-display-md)' }}>{fmtMoney(data.mtd_total)}</div>
              <div className={`delta ${delta !== null && delta > 0 ? 'up' : delta !== null && delta < 0 ? 'down' : ''}`}>
                {delta === null ? '—' : `${delta > 0 ? '▲' : '▼'} ${Math.abs(delta)}% vs LM`}
              </div>
            </div>
            <div className="admin-card">
              <div className="label">Last month</div>
              <div className="value" style={{ fontSize: 'var(--fs-display-md)' }}>{fmtMoney(data.lm_total)}</div>
              <div className="delta">{data.lm_count} bookings</div>
            </div>
            <div className="admin-card">
              <div className="label">Bookings · MTD</div>
              <div className="value">{data.mtd_count}</div>
              <div className="delta">vs {data.lm_count} last month</div>
            </div>
            <div className="admin-card">
              <div className="label">ADR · MTD</div>
              <div className="value" style={{ fontSize: 'var(--fs-display-md)' }}>{fmtMoney(data.adr)}</div>
              <div className="delta">average per night</div>
            </div>
          </div>

          {/* Trend chart */}
          <div className="admin-card" style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500, marginBottom: 20 }}>Daily revenue · last 30 days</div>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 200, padding: '0 4px' }}>
              {Object.entries(data.daily).map(([day, value]) => {
                const heightPct = (value / maxDaily) * 100
                const d = new Date(day)
                const isToday = day === new Date().toISOString().slice(0, 10)
                return (
                  <div key={day} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }} title={`${day}: ${fmtMoney(value)}`}>
                    <div style={{
                      width: '100%',
                      height: `${Math.max(heightPct, 1)}%`,
                      background: isToday ? 'var(--sann-terracotta)' : value > 0 ? 'var(--sann-ink)' : 'var(--sann-line)',
                      borderRadius: '4px 4px 0 0',
                      transition: 'all .2s',
                      opacity: value === 0 ? .25 : 1,
                    }} />
                    <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', fontFamily: 'var(--ff-mono)' }}>
                      {d.getDate()}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* By source */}
          <div className="admin-card">
            <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500, marginBottom: 20 }}>Revenue by source · last 90 days</div>
            {sources.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--sann-muted)' }}>No revenue data yet</div>
            ) : (
              <>
                {/* Stacked bar */}
                <div style={{ display: 'flex', height: 32, borderRadius: 6, overflow: 'hidden', marginBottom: 18 }}>
                  {sources.map(([src, v]) => (
                    <div key={src} style={{
                      width: `${(v / totalBySource) * 100}%`,
                      background: sourceColor(src),
                    }} title={`${src}: ${fmtMoney(v)}`} />
                  ))}
                </div>
                {/* Legend */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
                  {sources.map(([src, v]) => {
                    const pct = Math.round((v / totalBySource) * 100)
                    return (
                      <div key={src} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', background: '#FAF7F3', borderRadius: 8 }}>
                        <div style={{ width: 10, height: 10, borderRadius: 2, background: sourceColor(src) }} />
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 'var(--fs-small)', fontWeight: 500, textTransform: 'capitalize' }}>{src.replace('_',' ')}</div>
                          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{pct}%</div>
                        </div>
                        <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-body)', fontWeight: 500 }}>{fmtMoneyShort(v)}</div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        </>
      )}
      </div>
    </>
  )
}
