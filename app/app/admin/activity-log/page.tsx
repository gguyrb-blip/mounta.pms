'use client'
// Activity log — who changed what, and from which value to which value.
// Routes record changes through lib/audit; this page reads them back with
// filters that match how staff actually look things up: a period, a kind of
// change, a person, or a reservation number.
import React, { useCallback, useEffect, useState } from 'react'
import { AdminTopbar } from '../admin-shell'
import { SannLoader } from '@/components/sann-loader'
import { ACTION_LABEL } from '@/lib/activity-labels'

interface Change { from: unknown; to: unknown }
interface LogEntry {
  id: string
  staff_id: string | null
  staff_email: string | null
  action: string
  target_type: string | null
  target_id: string | null
  meta: Record<string, unknown> & { changes?: Record<string, Change> }
  ip_address: string | null
  created_at: string
}

// Colour by family, so a screenful of entries reads at a glance.
const FAMILY_COLOR: Record<string, string> = {
  login: '#16A34A', logout: '#94A3B8',
  booking: '#0891B2', guest: '#0891B2',
  room: '#7C3AED', closure: '#B45309', rate: '#CA8A04',
  property: '#0F766E', ical: '#2563EB',
  staff: '#B91C1C', housekeeper: '#65A30D', agent: '#DB2777',
  folio: '#059669', expense: '#EA580C', night_audit: '#4F46E5',
  checkin: '#0D9488', payment: '#C2410C',
}
const familyOf = (action: string) => action.split('.')[0]
const colorOf = (action: string) => FAMILY_COLOR[familyOf(action)] ?? '#64748B'


const CATEGORIES: { value: string; label: string }[] = [
  { value: '', label: 'ทุกประเภท' },
  { value: 'booking', label: 'การจอง' },
  { value: 'room', label: 'ห้องพัก' },
  { value: 'rate', label: 'ราคา' },
  { value: 'closure', label: 'ปิด/เปิดขาย' },
  { value: 'ical', label: 'ปฏิทิน OTA' },
  { value: 'property', label: 'ตั้งค่าที่พัก' },
  { value: 'folio', label: 'Folio / Cashier' },
  { value: 'expense', label: 'รายจ่าย' },
  { value: 'night_audit', label: 'ปิดรอบวัน' },
  { value: 'staff', label: 'พนักงาน' },
  { value: 'housekeeper', label: 'แม่บ้าน' },
  { value: 'agent', label: 'ตัวแทน' },
  { value: 'checkin', label: 'เช็คอินออนไลน์' },
  { value: 'payment', label: 'การชำระเงิน' },
]

const PERIODS = [
  { days: 1, label: 'วันนี้' },
  { days: 7, label: '7 วัน' },
  { days: 30, label: '30 วัน' },
  { days: 90, label: '90 วัน' },
  { days: 0, label: 'ทั้งหมด' },
]

// Bangkok "today" — the log is read by people standing in the hotel.
const bkkToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
const daysAgo = (n: number) => {
  const d = new Date(Date.now() - n * 86_400_000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(d)
}

const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })

function val(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'boolean') return v ? 'ใช่' : 'ไม่'
  if (Array.isArray(v)) return v.length ? v.map(val).join(', ') : '—'
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

const PAGE = 100

export default function ActivityLogPage() {
  const [entries, setEntries] = useState<LogEntry[]>([])
  const [staffList, setStaffList] = useState<{ id: string; email: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [more, setMore] = useState(false)
  const [err, setErr] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  const [period, setPeriod] = useState(7)
  const [category, setCategory] = useState('')
  const [staffId, setStaffId] = useState('')
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')   // debounced copy actually sent

  useEffect(() => {
    const t = setTimeout(() => setSearch(q.trim()), 350)
    return () => clearTimeout(t)
  }, [q])

  const buildQuery = useCallback((offset: number) => {
    const sp = new URLSearchParams({ limit: String(PAGE), offset: String(offset) })
    if (period > 0) { sp.set('from', daysAgo(period - 1)); sp.set('to', bkkToday()) }
    if (category) sp.set('category', category)
    if (staffId) sp.set('staff_id', staffId)
    if (search) sp.set('q', search)
    return sp.toString()
  }, [period, category, staffId, search])

  useEffect(() => {
    let cancelled = false
    setLoading(true); setErr('')
    fetch(`/api/admin/activity-log?${buildQuery(0)}`)
      .then(r => r.json())
      .then(d => {
        if (cancelled) return
        if (d.error) { setErr(d.error); setEntries([]); return }
        setEntries(d.entries ?? [])
        setMore(!!d.hasMore)
        if (d.staff?.length) setStaffList(d.staff)
      })
      .catch(() => !cancelled && setErr('โหลดข้อมูลไม่สำเร็จ'))
      .finally(() => !cancelled && setLoading(false))
    return () => { cancelled = true }
  }, [buildQuery])

  async function loadMore() {
    const r = await fetch(`/api/admin/activity-log?${buildQuery(entries.length)}`)
    const d = await r.json()
    if (d.error) { setErr(d.error); return }
    setEntries(prev => [...prev, ...(d.entries ?? [])])
    setMore(!!d.hasMore)
  }

  function toggle(id: string) {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  // CSV of exactly what is on screen — the filters are the export's scope.
  function exportCsv() {
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`
    const rows = [
      ['เวลา', 'ผู้ใช้', 'การกระทำ', 'action', 'เป้าหมาย', 'รายละเอียด'].map(esc).join(','),
      ...entries.map(e => [
        fmtWhen(e.created_at),
        e.staff_email ?? '',
        ACTION_LABEL[e.action] ?? e.action,
        e.action,
        `${e.target_type ?? ''} ${e.target_id ?? ''}`.trim(),
        summarise(e),
      ].map(v => esc(String(v))).join(',')),
    ].join('\n')
    const url = URL.createObjectURL(new Blob(['﻿' + rows], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `activity-log-${bkkToday()}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <>
      <AdminTopbar title="Activity log" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>Activity log</h1>
            <div className="sub">บันทึกทุกการเปลี่ยนแปลงในระบบหลังบ้าน — ใคร ทำอะไร เปลี่ยนจากอะไรเป็นอะไร</div>
          </div>
          <button className="sann-btn secondary" onClick={exportCsv} disabled={!entries.length}
            style={{ fontSize: 'var(--fs-small)' }}>
            ⬇ Export CSV
          </button>
        </div>

        {/* Filters */}
        <div className="admin-card" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
          <div style={{ display: 'flex', gap: 4 }}>
            {PERIODS.map(p => (
              <button key={p.days} onClick={() => setPeriod(p.days)}
                style={{
                  padding: '6px 11px', borderRadius: 8, fontSize: 'var(--fs-caption)', cursor: 'pointer', fontFamily: 'inherit',
                  border: period === p.days ? '1.5px solid var(--sann-terracotta)' : '1px solid var(--sann-line)',
                  background: period === p.days ? '#FEF3F0' : 'var(--sann-bg)',
                  color: 'var(--sann-ink)',
                }}>{p.label}</button>
            ))}
          </div>
          <select value={category} onChange={e => setCategory(e.target.value)} style={sel}>
            {CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
          <select value={staffId} onChange={e => setStaffId(e.target.value)} style={sel}>
            <option value="">ทุกคน</option>
            {staffList.map(s => <option key={s.id} value={s.id}>{s.email}</option>)}
          </select>
          <input value={q} onChange={e => setQ(e.target.value)}
            placeholder="ค้นหา… เลขการจอง / ชื่อห้อง / อีเมล"
            style={{ ...sel, flex: 1, minWidth: 220 }} />
        </div>

        {err && (
          <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', borderRadius: 10, padding: '11px 14px', fontSize: 'var(--fs-small)', marginBottom: 14 }}>
            {err}
          </div>
        )}

        {loading ? (
          <SannLoader />
        ) : (
          <>
            <div className="admin-card" style={{ padding: 0, overflow: 'auto' }}>
              {/* --wide rather than --cards: the rows here expand into a
                  colSpan detail row, which the card layout would detach from
                  the entry it belongs to. */}
              <table className="admin-table--wide" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-small)' }}>
                <thead>
                  <tr style={{ background: 'var(--sann-bg-2)', textAlign: 'left' }}>
                    <th style={th}>เวลา</th>
                    <th style={th}>ผู้ใช้</th>
                    <th style={th}>การกระทำ</th>
                    <th style={th}>รายละเอียด</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map(e => {
                    const color = colorOf(e.action)
                    const open = expanded.has(e.id)
                    const changes = e.meta?.changes ?? null
                    const hasDetail = !!changes || Object.keys(e.meta ?? {}).length > 0
                    return (
                      <React.Fragment key={e.id}>
                        <tr onClick={() => hasDetail && toggle(e.id)}
                          style={{ borderTop: '1px solid var(--sann-line)', cursor: hasDetail ? 'pointer' : 'default' }}>
                          <td style={{ ...td, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', whiteSpace: 'nowrap' }}>
                            {fmtWhen(e.created_at)}
                          </td>
                          <td style={{ ...td, fontSize: 'var(--fs-caption)' }}>
                            {e.staff_email || <span style={{ color: 'var(--sann-muted)' }}>ระบบ</span>}
                          </td>
                          <td style={td}>
                            <span style={{
                              padding: '3px 8px', borderRadius: 5, background: color + '1f',
                              color, fontSize: 'var(--fs-caption)', fontWeight: 700, whiteSpace: 'nowrap',
                            }}>
                              {ACTION_LABEL[e.action] ?? e.action}
                            </span>
                          </td>
                          <td style={{ ...td, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                            {summarise(e)}
                            {hasDetail && <span style={{ marginLeft: 8, opacity: .55 }}>{open ? '▲' : '▼'}</span>}
                          </td>
                        </tr>
                        {open && (
                          <tr style={{ background: 'var(--sann-bg-2)' }}>
                            <td colSpan={4} style={{ padding: '12px 16px 16px' }}>
                              {changes && Object.keys(changes).length > 0 && (
                                <table style={{ borderCollapse: 'collapse', fontSize: 'var(--fs-caption)', marginBottom: 10 }}>
                                  <tbody>
                                    {Object.entries(changes).map(([field, c]) => (
                                      <tr key={field}>
                                        <td style={{ padding: '3px 14px 3px 0', color: 'var(--sann-muted)', whiteSpace: 'nowrap' }}>{field}</td>
                                        <td style={{ padding: '3px 8px 3px 0', color: '#B91C1C', textDecoration: 'line-through' }}>{val(c.from)}</td>
                                        <td style={{ padding: '3px 8px', color: 'var(--sann-muted)' }}>→</td>
                                        <td style={{ padding: '3px 0', color: '#166534', fontWeight: 600 }}>{val(c.to)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                              <div style={{ fontSize: 'var(--fs-caption)', fontFamily: 'var(--ff-mono)', color: 'var(--sann-muted)', wordBreak: 'break-all' }}>
                                {e.action}
                                {e.target_type && ` · ${e.target_type}:${e.target_id}`}
                                {e.ip_address && ` · IP ${e.ip_address}`}
                              </div>
                              {Object.keys(rest(e.meta)).length > 0 && (
                                <div style={{ fontSize: 'var(--fs-caption)', fontFamily: 'var(--ff-mono)', color: 'var(--sann-muted)', marginTop: 6, wordBreak: 'break-all' }}>
                                  {JSON.stringify(rest(e.meta))}
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    )
                  })}
                  {entries.length === 0 && (
                    <tr><td colSpan={4} style={{ ...td, textAlign: 'center', color: 'var(--sann-muted)', padding: 40 }}>
                      ไม่พบรายการในช่วงเวลา/ตัวกรองนี้
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12 }}>
              {more && <button className="sann-btn secondary" onClick={loadMore}>โหลดเพิ่ม</button>}
              <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                แสดง {entries.length} รายการ{more ? ' (ยังมีอีก)' : ''}
              </span>
            </div>
          </>
        )}
      </div>
    </>
  )
}

/** meta minus the keys already rendered elsewhere. */
function rest(meta: Record<string, unknown> | null | undefined) {
  const { changes, ...others } = meta ?? {}
  void changes
  return others
}

/** One line describing the entry, without opening it. */
function summarise(e: LogEntry): string {
  const m = e.meta ?? {}
  const bits: string[] = []
  if (typeof m.booking_ref === 'string') bits.push(m.booking_ref)
  // Website/agent-portal bookings were already logging these before the admin
  // routes did, so the summary reads them too.
  if (typeof m.guest_name === 'string') bits.push(m.guest_name)
  if (typeof m.name === 'string') bits.push(m.name)
  if (Array.isArray(m.refs)) bits.push((m.refs as string[]).join(', '))
  if (typeof m.from === 'string' && typeof m.to === 'string') bits.push(`${m.from} → ${m.to}`)
  const changes = m.changes as Record<string, Change> | undefined
  if (changes) {
    const keys = Object.keys(changes)
    bits.push(keys.length <= 3 ? keys.join(', ') : `${keys.length} ฟิลด์`)
  }
  if (typeof m.nights === 'number') bits.push(`${m.nights} คืน`)
  if (typeof m.price === 'number') bits.push(`฿${m.price.toLocaleString()}`)
  if (typeof m.amount === 'number') bits.push(`฿${m.amount.toLocaleString()}`)
  return bits.join(' · ')
}

const th: React.CSSProperties = { padding: '12px 14px', fontSize: 'var(--fs-caption)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--sann-muted)' }
const td: React.CSSProperties = { padding: '11px 14px', verticalAlign: 'middle' }
const sel: React.CSSProperties = {
  padding: '7px 11px', border: '1px solid var(--sann-line)', borderRadius: 8,
  fontSize: 'var(--fs-caption)', fontFamily: 'inherit', background: 'var(--sann-bg)', color: 'var(--sann-ink)',
}
