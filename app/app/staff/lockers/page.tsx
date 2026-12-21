'use client'
import React, { useEffect, useState, useCallback } from 'react'
import { BRAND_NAME } from '@/lib/brand'

type LockerStatus = 'available' | 'assigned' | 'maintenance'

interface Locker {
  id: string
  locker_number: string
  floor: number
  location: string
  current_code: string | null
  code_valid_until: string | null
  status: LockerStatus
  bookings?: {
    booking_ref: string
    check_out_date: string
    status: string
    guests?: { full_name: string }
  } | null
}

const STATUS_COLOR: Record<LockerStatus, string> = {
  available:   '#5C7A4F',
  assigned:    '#1774ED',
  maintenance: '#C68F3E',
}
const STATUS_BG: Record<LockerStatus, string> = {
  available:   'rgba(92,122,79,.10)',
  assigned:    'rgba(23,116,237,.10)',
  maintenance: 'rgba(198,143,62,.12)',
}

export default function StaffLockersPage() {
  const [lockers, setLockers] = useState<Locker[]>([])
  const [loading, setLoading] = useState(true)
  const [resetting, setResetting] = useState<string | 'all' | null>(null)
  const [toast, setToast] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    const res = await fetch('/api/admin/lockers')
    const json = await res.json()
    setLockers(json.lockers ?? [])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  function showToast(msg: string) {
    setToast(msg)
    setTimeout(() => setToast(''), 3000)
  }

  async function resetAll() {
    if (!confirm('Generate new codes for all available lockers?')) return
    setResetting('all')
    const res = await fetch('/api/admin/lockers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ all_available: true }),
    })
    const json = await res.json()
    await load()
    setResetting(null)
    showToast(`✓ Reset ${json.updated} locker${json.updated !== 1 ? 's' : ''}`)
  }

  async function resetOne(id: string) {
    setResetting(id)
    await fetch('/api/admin/lockers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [id] }),
    })
    await load()
    setResetting(null)
    showToast('✓ New code generated')
  }

  const available   = lockers.filter(l => l.status === 'available').length
  const assigned    = lockers.filter(l => l.status === 'assigned').length
  const maintenance = lockers.filter(l => l.status === 'maintenance').length

  return (
    <div style={{ minHeight: '100vh', background: '#F1F5FA', fontFamily: 'system-ui, sans-serif', color: '#0D294A' }}>

      {/* Header */}
      <div style={{ background: '#fff', borderBottom: '1px solid #E2E9F2', padding: '18px 32px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ fontWeight: 700, fontSize: 'var(--fs-heading)', letterSpacing: '-.02em' }}>{BRAND_NAME} · Staff</div>
          <div style={{ width: 1, height: 20, background: '#E2E9F2' }} />
          <div style={{ fontSize: 'var(--fs-body)', color: '#8497B0' }}>Locker Management</div>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <button onClick={load} style={{ padding: '8px 16px', borderRadius: 10, border: '1px solid #E2E9F2', background: '#fff', fontSize: 'var(--fs-small)', cursor: 'pointer', color: '#0D294A' }}>
            ↻ Refresh
          </button>
          <button
            onClick={resetAll}
            disabled={resetting === 'all' || available === 0}
            style={{
              padding: '8px 20px', borderRadius: 10, border: 'none',
              background: resetting === 'all' ? '#ccc' : '#1774ED',
              color: '#fff', fontSize: 'var(--fs-small)', fontWeight: 500, cursor: resetting === 'all' || available === 0 ? 'not-allowed' : 'pointer',
              display: 'flex', alignItems: 'center', gap: 6,
            }}
          >
            {resetting === 'all' ? '⟳ Generating…' : `⟳ Reset all available (${available})`}
          </button>
        </div>
      </div>

      {/* Summary bar */}
      <div style={{ padding: '16px 32px', display: 'flex', gap: 12 }}>
        {[
          { label: 'Available', count: available,   color: STATUS_COLOR.available,   bg: STATUS_BG.available },
          { label: 'Assigned',  count: assigned,    color: STATUS_COLOR.assigned,    bg: STATUS_BG.assigned },
          { label: 'Maintenance', count: maintenance, color: STATUS_COLOR.maintenance, bg: STATUS_BG.maintenance },
        ].map(({ label, count, color, bg }) => (
          <div key={label} style={{ padding: '10px 20px', borderRadius: 12, background: bg, border: `1px solid ${color}30`, display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 8, height: 8, borderRadius: '50%', background: color }} />
            <span style={{ fontSize: 'var(--fs-small)', color, fontWeight: 500 }}>{count} {label}</span>
          </div>
        ))}
        <div style={{ marginLeft: 'auto', fontSize: 'var(--fs-caption)', color: '#8497B0', alignSelf: 'center' }}>
          Last refreshed: {new Date().toLocaleTimeString('th-TH')}
        </div>
      </div>

      {/* Grid */}
      <div style={{ padding: '0 32px 40px', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 14 }}>
        {loading
          ? Array.from({ length: 14 }).map((_, i) => (
              <div key={i} style={{ height: 160, borderRadius: 16, background: '#E2E9F2', animation: 'pulse 1.5s ease-in-out infinite' }} />
            ))
          : lockers.map(locker => {
              const color = STATUS_COLOR[locker.status]
              const bg = STATUS_BG[locker.status]
              const isResetting = resetting === locker.id
              const canReset = locker.status !== 'maintenance'

              return (
                <div key={locker.id} style={{
                  background: '#fff', borderRadius: 16, border: `1px solid ${color}30`,
                  padding: 20, display: 'flex', flexDirection: 'column', gap: 12,
                  boxShadow: '0 2px 8px rgba(13,41,74,.06)',
                }}>
                  {/* Top row */}
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                    <div>
                      <div style={{ fontSize: 'var(--fs-title)', fontWeight: 700, fontFamily: 'monospace' }}>#{locker.locker_number}</div>
                      <div style={{ fontSize: 'var(--fs-caption)', color: '#8497B0', marginTop: 2 }}>Floor {locker.floor} · {locker.location ?? 'Hallway'}</div>
                    </div>
                    <div style={{ padding: '4px 10px', borderRadius: 20, background: bg, fontSize: 'var(--fs-caption)', fontWeight: 500, color, textTransform: 'capitalize' }}>
                      {locker.status}
                    </div>
                  </div>

                  {/* Code display */}
                  <div style={{ background: '#1A1110', borderRadius: 10, padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ fontSize: 'var(--fs-micro)', color: 'rgba(255,255,255,.4)', letterSpacing: '.15em', textTransform: 'uppercase' }}>Code</div>
                    <div style={{ fontFamily: 'monospace', fontSize: 'var(--fs-display)', fontWeight: 700, letterSpacing: '.25em', color: locker.current_code ? '#E8C97A' : 'rgba(255,255,255,.2)' }}>
                      {locker.current_code ?? '—'}
                    </div>
                    {locker.code_valid_until && (
                      <div style={{ fontSize: 'var(--fs-micro)', color: 'rgba(255,255,255,.35)' }}>
                        until {new Date(locker.code_valid_until).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} 11:00
                      </div>
                    )}
                  </div>

                  {/* Guest info (if assigned) */}
                  {locker.bookings && (
                    <div style={{ fontSize: 'var(--fs-caption)', color: '#8497B0', padding: '8px 10px', background: '#F4F7FB', borderRadius: 8, border: '1px solid #E2E9F2' }}>
                      <div style={{ fontWeight: 500, color: '#0D294A' }}>{locker.bookings.guests?.full_name ?? '—'}</div>
                      <div>{locker.bookings.booking_ref} · CO {new Date(locker.bookings.check_out_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</div>
                    </div>
                  )}

                  {/* Reset button */}
                  <button
                    onClick={() => resetOne(locker.id)}
                    disabled={isResetting || !canReset}
                    style={{
                      padding: '8px', borderRadius: 8, border: `1px solid ${canReset ? '#E2E9F2' : 'transparent'}`,
                      background: canReset ? '#F4F7FB' : 'transparent',
                      fontSize: 'var(--fs-caption)', cursor: canReset ? 'pointer' : 'not-allowed',
                      color: canReset ? '#0D294A' : '#ccc',
                      transition: 'all .15s',
                    }}
                  >
                    {isResetting ? '⟳ Generating…' : '⟳ Generate new code'}
                  </button>
                </div>
              )
            })
        }
      </div>

      {/* Toast */}
      {toast && (
        <div style={{
          position: 'fixed', bottom: 32, left: '50%', transform: 'translateX(-50%)',
          background: '#5C7A4F', color: '#fff', padding: '12px 24px',
          borderRadius: 12, fontSize: 'var(--fs-body)', fontWeight: 500,
          boxShadow: '0 8px 24px rgba(0,0,0,.15)',
          animation: 'fadeIn .2s ease',
        }}>
          {toast}
        </div>
      )}

      <style>{`
        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:.5} }
        @keyframes fadeIn { from{opacity:0;transform:translateX(-50%) translateY(8px)} to{opacity:1;transform:translateX(-50%) translateY(0)} }
      `}</style>
    </div>
  )
}
