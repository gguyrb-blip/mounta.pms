'use client'
import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useAdminProperty, AdminTopbar } from '../admin-shell'
import { roomLabel } from '@/lib/room-label'
import { hkMeta, type CleanStatus } from '@/lib/housekeeping-status'
type BookingStatus = 'checkout_today' | 'checkin_today' | 'occupied' | 'available' | 'turnover'

interface SupplyReport {
  id: string
  housekeeper_name: string | null
  report_date: string
  supplies: Record<string, number>
  otteri_cost: number | null
  notes: string | null
  created_at: string
}

const SUPPLY_LABELS: Record<string, string> = {
  trash_bags: 'ถุงขยะ', tissue_box_refill: 'ทิชชู่กล่อง', tissue_pack_used: 'ทิชชู่ใช้',
  tissue_roll: 'ทิชชู่ม้วน', bed_sheets: 'ผ้าปู', pillowcases: 'ปลอกหมอน',
  bath_towels: 'ผ้าเช็ดตัว', foot_towels: 'ผ้าเช็ดเท้า',
}

interface Room {
  id: string
  room_number: string
  floor: number
  type: string
  status: BookingStatus
  clean_status: CleanStatus
  clean_updated_at: string | null
  /** Cleaned or serviced since midnight. Only this can justify OC. */
  serviced_today?: boolean
  housekeeping_notes: string | null
  guest_name?: string | null
  check_in?: string | null
  check_out?: string | null
  booking_ref?: string | null
  beds?: BedRow[]
}

interface BedRow {
  id: string
  bed_code: string
  position: string | null
  status: BookingStatus
  guest_name?: string | null
  next_guest?: string | null
  booking_ref?: string | null
  clean_status?: CleanStatus
  clean_updated_at?: string | null
  /** Cleaned or serviced since midnight. Only this can justify OC. */
  serviced_today?: boolean
}

const TYPE_LABEL: Record<string, string> = {
  private_queen: 'Private Queen',
  private_twin:  'Private Twin',
  mixed_dorm:    'Mixed Dorm',
  female_dorm:   'Female Dorm',
  male_dorm:     'Male Dorm',
}

const BOOKING_STATUS_COLOR: Record<BookingStatus, string> = {
  checkout_today: '#D97706',
  checkin_today:  '#0EA5E9',
  occupied:       '#B23D1D',
  turnover:       '#7C3AED',
  available:      '#16A34A',
}
// Short form for the bed chips — the room card already carries the long label.
const BED_SHORT: Record<BookingStatus, string> = {
  checkout_today: 'Departure',
  checkin_today:  'Arrival',
  occupied:       'Stayover',
  turnover:       'Turnover',
  available:      'Vacant',
}

const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
  checkout_today: 'Expect Departure',
  checkin_today:  'Expect Arrival',
  occupied:       'Stayover',
  turnover:       'Turnover — out then in',
  available:      'Vacant',
}

// What housekeeping RECORDS. Not the same list as the VD/VC/OD/OC codes on the
// chips: those are this crossed with whether a guest is in the room, and a
// housekeeper must not be able to press "vacant" on an occupied room.
//
// 'inspection' is the moment the room is clean but unchecked (→ VC), and
// 'clean' is after the supervisor passes it (→ VR). The buttons say so in the
// words staff use rather than the column names.
const CLEAN_META: Record<CleanStatus, { label: string; emoji: string; bg: string; fg: string; ring: string }> = {
  dirty:          { label: 'Dirty',        emoji: '🔴', bg: '#FEF2F2', fg: '#B91C1C', ring: '#FCA5A5' },
  cleaning:       { label: 'Cleaning',     emoji: '🟡', bg: '#FEF3C7', fg: '#92400E', ring: '#FCD34D' },
  inspection:     { label: 'Clean',        emoji: '🔵', bg: '#DBEAFE', fg: '#1E40AF', ring: '#93C5FD' },
  clean:          { label: 'Inspected',    emoji: '🟢', bg: '#DCFCE7', fg: '#166534', ring: '#86EFAC' },
  out_of_order:   { label: 'Out of Order', emoji: '🔧', bg: '#F1F5F9', fg: '#334155', ring: '#94A3B8' },
  out_of_service: { label: 'Out of Svc',   emoji: '🚫', bg: '#FAF5FF', fg: '#7E22CE', ring: '#D8B4FE' },
  maintenance:    { label: 'Out of Order', emoji: '🔧', bg: '#F1F5F9', fg: '#334155', ring: '#94A3B8' },
}

function fmtDate(s?: string | null) {
  if (!s) return ''
  return new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}
function fmtRelative(iso?: string | null) {
  if (!iso) return ''
  const diff = (Date.now() - new Date(iso).getTime()) / 1000
  if (diff < 60)        return 'just now'
  if (diff < 3600)      return `${Math.round(diff / 60)}m ago`
  if (diff < 86_400)    return `${Math.round(diff / 3600)}h ago`
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

const ORDER: CleanStatus[] = ['dirty', 'cleaning', 'inspection', 'clean', 'out_of_order', 'out_of_service']

export default function HousekeepingPage() {
  const { activeId, activeProperty } = useAdminProperty()
  const [rooms, setRooms] = useState<Room[]>([])
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [savedFlash, setSavedFlash] = useState<Record<string, boolean>>({})
  const [filter, setFilter] = useState<CleanStatus | 'all'>('all')
  const [notesEditId, setNotesEditId] = useState<string | null>(null)
  const [notesDraft, setNotesDraft] = useState('')
  const [reports, setReports] = useState<SupplyReport[]>([])

  function refresh() {
    if (!activeId) return
    setLoading(true)
    fetch(`/api/admin/housekeeping?property_id=${activeId}`)
      .then(r => r.json())
      .then(d => { setRooms(d.rooms ?? []); setLoading(false) })
      .catch(() => setLoading(false))
    fetch(`/api/admin/cleaning-reports?property_id=${activeId}&limit=20`)
      .then(r => r.ok ? r.json() : { reports: [] })
      .then(d => setReports(d.reports ?? []))
      .catch(() => setReports([]))
  }
  useEffect(() => { refresh() }, [activeId]) // eslint-disable-line react-hooks/exhaustive-deps

  const [bedPickerId, setBedPickerId] = useState<string | null>(null)

  // Escape closes the bed picker. It is a dropdown rather than a dialog, so
  // it gets this and not useModal's scroll lock and dialog role.
  useEffect(() => {
    if (!bedPickerId) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setBedPickerId(null) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [bedPickerId])

  /** A dorm is cleaned bed by bed; this is the same call as the room, keyed on
   *  the bed instead. */
  async function updateBed(roomId: string, bedId: string, clean_status: CleanStatus) {
    setSavingId(bedId)
    try {
      const res = await fetch('/api/admin/housekeeping', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bed_id: bedId, clean_status }),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error ?? 'Update failed')
      setRooms(rs => rs.map(r => r.id !== roomId ? r : {
        ...r,
        beds: (r.beds ?? []).map(b => b.id === bedId
          ? { ...b, clean_status, clean_updated_at: new Date().toISOString() } : b),
      }))
      setBedPickerId(null)
    } catch (e) {
      alert((e as Error).message)
    } finally { setSavingId(null) }
  }

  async function updateRoom(roomId: string, clean_status: CleanStatus, notes?: string) {
    setSavingId(roomId)
    try {
      const res = await fetch('/api/admin/housekeeping', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room_id: roomId, clean_status, notes }),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error ?? 'Update failed')
      // Optimistic update
      setRooms(rs => rs.map(r => r.id === roomId
        ? { ...r, clean_status, housekeeping_notes: notes ?? r.housekeeping_notes, clean_updated_at: new Date().toISOString() }
        : r))
      setSavedFlash(prev => ({ ...prev, [roomId]: true }))
      setTimeout(() => setSavedFlash(prev => ({ ...prev, [roomId]: false })), 1400)
    } catch (e) {
      alert((e as Error).message)
    } finally {
      setSavingId(null)
    }
  }

  // Summary by clean_status
  const summary = ORDER.reduce((acc, k) => {
    acc[k] = rooms.filter(r => r.clean_status === k).length
    return acc
  }, {} as Record<CleanStatus, number>)

  const filteredRooms = filter === 'all' ? rooms : rooms.filter(r => r.clean_status === filter)
  const propName = activeProperty?.name?.replace('SANN ', '') ?? '—'

  return (
    <>
      <AdminTopbar title="Housekeeping" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>Housekeeping</h1>
            <div className="sub">Room cleaning status · {propName}</div>
          </div>
          {/* flexWrap, because three buttons held on one line at 375px squeeze
              "↻ Refresh" into a 28px column three lines tall. */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link href="/admin/housekeeping/calendar" className="sann-btn secondary">📅 ปฏิทินแม่บ้าน (ทุกสาขา)</Link>
            <Link href="/clean" className="sann-btn dark" target="_blank">📱 Staff PIN entry (mobile)</Link>
            <button className="sann-btn secondary" onClick={refresh}>↻ Refresh</button>
          </div>
        </div>

        <CheckoutAssignments activeId={activeId} />

        {/* Summary chips (clickable filter) */}
        <div style={{ display: 'flex', gap: 10, marginBottom: 22, flexWrap: 'wrap' }}>
          <FilterChip active={filter === 'all'} onClick={() => setFilter('all')}
            label={`All · ${rooms.length}`} bg="#F3F4F6" fg="#1F2937" ring="#D1D5DB" />
          {ORDER.map(k => {
            const m = CLEAN_META[k]
            return (
              <FilterChip
                key={k}
                active={filter === k}
                onClick={() => setFilter(filter === k ? 'all' : k)}
                label={`${m.emoji} ${m.label} · ${summary[k]}`}
                bg={m.bg} fg={m.fg} ring={m.ring}
              />
            )
          })}
        </div>

        {loading ? (
          <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)' }}>Loading rooms…</div>
        ) : filteredRooms.length === 0 ? (
          <div className="sann-card" style={{ padding: 40, textAlign: 'center', color: 'var(--sann-muted)' }}>
            {rooms.length === 0 ? 'No rooms found for this property.' : `No rooms with status “${filter}” right now`}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {filteredRooms.map(r => {
              const meta = CLEAN_META[r.clean_status]
              return (
                <div key={r.id} className="sann-card" style={{
                  padding: '16px 20px',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 16,
                  flexWrap: 'wrap',
                  borderLeft: `4px solid ${meta.ring}`,
                }}>
                  {/* Room info */}
                  <div style={{ flex: '0 0 170px' }}>
                    <div style={{ fontWeight: 700, fontSize: 'var(--fs-body)', display: 'flex', alignItems: 'center', gap: 7 }}>
                      {roomLabel(r.room_number)}
                      {(() => {
                        // The code is clean status × occupancy, so it is
                        // computed here rather than stored: a room cannot
                        // drift into claiming it is vacant with a guest in it.
                        const hk = hkMeta(r.clean_status,
                          r.status === 'occupied' || r.status === 'checkout_today' || r.status === 'turnover',
                          r.serviced_today)
                        return (
                          <span title={`${hk.name} — ${hk.hint}`} style={{
                            fontSize: 'var(--fs-micro)', fontWeight: 800, padding: '2px 7px', borderRadius: 6,
                            fontFamily: 'var(--ff-mono)', background: hk.bg, color: hk.fg,
                            border: `1px solid ${hk.fg}33`,
                          }}>{hk.code}</span>
                        )
                      })()}
                    </div>
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                      Floor {r.floor} · {TYPE_LABEL[r.type] ?? r.type}
                    </div>
                    {r.clean_updated_at && (
                      <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', marginTop: 4 }}>
                        Updated {fmtRelative(r.clean_updated_at)}
                      </div>
                    )}
                  </div>

                  {/* Booking status */}
                  <div style={{ flex: '0 0 200px' }}>
                    <span style={{
                      display: 'inline-block', padding: '3px 10px', borderRadius: 20, fontSize: 'var(--fs-caption)', fontWeight: 600,
                      background: BOOKING_STATUS_COLOR[r.status] + '20', color: BOOKING_STATUS_COLOR[r.status],
                    }}>
                      {BOOKING_STATUS_LABEL[r.status]}
                    </span>
                    {r.guest_name && (
                      <div style={{ fontSize: 'var(--fs-caption)', marginTop: 4, color: 'var(--sann-ink)' }}>{r.guest_name}</div>
                    )}
                    {(r.check_in && r.check_out) && (
                      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                        {fmtDate(r.check_in)} → {fmtDate(r.check_out)}
                      </div>
                    )}
                  </div>

                  {/* Per-bed strip — a dorm frees one bed at a time, and the
                      room-level badge cannot say which. */}
                  {(r.beds?.length ?? 0) > 0 && (
                    <div style={{ flexBasis: '100%', borderTop: '1px solid var(--sann-line)', paddingTop: 10, marginTop: 2 }}>
                      <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', letterSpacing: '.08em', textTransform: 'uppercase', marginBottom: 7 }}>
                        เตียง · {r.beds!.filter(b => b.status === 'checkout_today' || b.status === 'turnover').length} เช็คเอาต์วันนี้
                        {' · '}{r.beds!.filter(b => !hkMeta(b.clean_status, false).sellable).length} ยังไม่พร้อมขาย
                        <span style={{ textTransform: 'none', letterSpacing: 0, marginLeft: 6 }}>— แตะที่เตียงเพื่อเปลี่ยนสถานะ</span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                        {r.beds!.map(b => {
                          const c = BOOKING_STATUS_COLOR[b.status]
                          const out = b.status === 'checkout_today' || b.status === 'turnover'
                          const cm = CLEAN_META[b.clean_status ?? 'clean']
                          const bhk = hkMeta(b.clean_status, b.status === 'occupied'
                            || b.status === 'checkout_today' || b.status === 'turnover', b.serviced_today)
                          return (
                            <div key={b.bed_code} style={{ position: 'relative' }}>
                            <button
                              onClick={() => setBedPickerId(bedPickerId === b.id ? null : b.id)}
                              disabled={savingId === b.id}
                              title={`${bhk.code} ${bhk.name} · ${BOOKING_STATUS_LABEL[b.status]}${b.guest_name ? ' · ' + b.guest_name : ''}${b.booking_ref ? ' · ' + b.booking_ref : ''} — แตะเพื่อเปลี่ยนสถานะความสะอาด`}
                              style={{
                                minWidth: 62, padding: '6px 9px', borderRadius: 9, textAlign: 'center',
                                cursor: savingId === b.id ? 'progress' : 'pointer', fontFamily: 'inherit',
                                background: b.status === 'available' ? 'var(--sann-bg-2)' : c + '18',
                                border: `1px solid ${b.status === 'available' ? 'var(--sann-line)' : c + '55'}`,
                                boxShadow: bedPickerId === b.id ? `0 0 0 2px ${cm.fg}` : undefined,
                              }}>
                              <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-body)', fontWeight: 700, color: b.status === 'available' ? 'var(--sann-muted)' : c }}>
                                {b.bed_code}
                              </div>
                              <div style={{ fontSize: 'var(--fs-micro)', color: b.status === 'available' ? 'var(--sann-muted)' : c, fontWeight: out ? 700 : 500, whiteSpace: 'nowrap' }}>
                                {out ? '🧹 ' + bhk.code : `${bhk.code} · ${BED_SHORT[b.status]}`}
                              </div>
                              {b.guest_name && (
                                <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', maxWidth: 78, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {b.guest_name}
                                </div>
                              )}
                              {b.next_guest && (
                                <div style={{ fontSize: 'var(--fs-micro)', color: c, maxWidth: 78, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  → {b.next_guest}
                                </div>
                              )}
                              {/* Cleanliness rides along the bottom of the chip:
                                  a bed can be occupied and clean, or free and
                                  waiting to be stripped. */}
                              <div style={{ marginTop: 4, fontSize: 'var(--fs-micro)', fontWeight: 700, color: cm.fg }}>
                                {cm.emoji} {cm.label}
                              </div>
                            </button>
                            {bedPickerId === b.id && (
                              <>
                                <div onClick={() => setBedPickerId(null)} style={{ position: 'fixed', inset: 0, zIndex: 30 }} />
                                <div style={{
                                  position: 'absolute', top: '100%', left: 0, zIndex: 31, marginTop: 4,
                                  background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 10,
                                  boxShadow: '0 10px 26px -12px rgba(0,0,0,.3)', padding: 5, minWidth: 132,
                                }}>
                                  <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', padding: '3px 7px 5px' }}>เตียง {b.bed_code}</div>
                                  {ORDER.map(sv => {
                                    const m2 = CLEAN_META[sv]
                                    const on = (b.clean_status ?? 'clean') === sv
                                    return (
                                      <button key={sv} onClick={() => updateBed(r.id, b.id, sv)}
                                        style={{
                                          display: 'block', width: '100%', textAlign: 'left', padding: '6px 8px',
                                          borderRadius: 7, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                                          fontSize: 'var(--fs-caption)', fontWeight: on ? 700 : 500, color: m2.fg,
                                          background: on ? m2.bg : 'transparent',
                                        }}>
                                        {on ? '✓ ' : ''}{m2.emoji} {m2.label}
                                      </button>
                                    )
                                  })}
                                </div>
                              </>
                            )}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {/* Current clean badge */}
                  <div style={{ flex: '0 0 130px' }}>
                    <span style={{
                      display: 'inline-block', padding: '5px 12px', borderRadius: 20, fontSize: 'var(--fs-caption)', fontWeight: 600,
                      background: meta.bg, color: meta.fg, border: `1px solid ${meta.ring}`,
                    }}>
                      {meta.emoji} {meta.label}
                    </span>
                    {r.housekeeping_notes && (
                      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 4, fontStyle: 'italic' }}>
                        “{r.housekeeping_notes}”
                      </div>
                    )}
                  </div>

                  {/* Status buttons + notes */}
                  <div style={{ marginLeft: 'auto', display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      {savedFlash[r.id] && (
                        <span style={{ fontSize: 'var(--fs-caption)', color: '#16A34A', fontWeight: 600 }}>Saved ✓</span>
                      )}
                      {savingId === r.id && (
                        <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>Saving…</span>
                      )}
                      {ORDER.map(s => {
                        const m = CLEAN_META[s]
                        const active = r.clean_status === s
                        return (
                          <button
                            key={s}
                            disabled={savingId === r.id}
                            onClick={() => updateRoom(r.id, s, r.housekeeping_notes ?? undefined)}
                            title={m.label}
                            style={{
                              padding: '5px 10px',
                              borderRadius: 8,
                              border: active ? `2px solid ${m.fg}` : '1px solid var(--sann-line)',
                              background: active ? m.bg : 'var(--sann-card)',
                              color: active ? m.fg : 'var(--sann-ink)',
                              fontSize: 'var(--fs-caption)',
                              fontWeight: active ? 700 : 500,
                              cursor: savingId === r.id ? 'wait' : 'pointer',
                              transition: 'all .12s',
                            }}
                          >
                            {m.emoji} {m.label}
                          </button>
                        )
                      })}
                    </div>
                    <button
                      onClick={() => {
                        setNotesEditId(r.id)
                        setNotesDraft(r.housekeeping_notes ?? '')
                      }}
                      style={{
                        background: 'transparent', border: 0, color: 'var(--sann-terracotta)',
                        fontSize: 'var(--fs-caption)', cursor: 'pointer', padding: 0,
                      }}
                    >
                      {r.housekeeping_notes ? 'Edit note' : '+ Add note'}
                    </button>
                  </div>

                  {/* Notes editor */}
                  {notesEditId === r.id && (
                    <div style={{ flexBasis: '100%', display: 'flex', gap: 8, marginTop: 8 }}>
                      <input
                        autoFocus
                        type="text"
                        placeholder="e.g. needs new towels"
                        value={notesDraft}
                        onChange={e => setNotesDraft(e.target.value)}
                        style={{
                          flex: 1, padding: '7px 12px', border: '1px solid var(--sann-line)',
                          borderRadius: 6, fontSize: 'var(--fs-small)',
                        }}
                      />
                      <button
                        className="sann-btn"
                        onClick={async () => {
                          await updateRoom(r.id, r.clean_status, notesDraft.trim() || undefined)
                          setNotesEditId(null)
                        }}
                      >
                        Save
                      </button>
                      <button
                        className="sann-btn secondary"
                        onClick={() => setNotesEditId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        <div style={{ marginTop: 16, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
          ✓ Changes are saved automatically to the database. Room auto-marks <b>dirty</b> when guests check out.
        </div>

        {/* ── Supply reports from housekeepers ── */}
        <div style={{ marginTop: 36, marginBottom: 14, display: 'flex', alignItems: 'baseline', gap: 10 }}>
          <h2 style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-title)', margin: 0 }}>รายงานของใช้</h2>
          <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>จากแม่บ้าน · ล่าสุด {reports.length} รอบ</span>
        </div>

        {reports.length === 0 ? (
          <div className="sann-card" style={{ padding: 28, textAlign: 'center', color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>
            ยังไม่มีรายงาน — แม่บ้านกรอกที่หน้า SOP แล้วกด “บันทึกรายงานเข้าระบบ”
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {reports.map(rep => {
              const items = Object.entries(rep.supplies ?? {}).filter(([, v]) => v)
              return (
                <div key={rep.id} className="sann-card" style={{ padding: '14px 18px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ fontWeight: 700, fontSize: 'var(--fs-body)' }}>
                      🧹 {rep.housekeeper_name ?? 'แม่บ้าน'}
                      <span style={{ fontWeight: 400, color: 'var(--sann-muted)', marginLeft: 8, fontSize: 'var(--fs-caption)' }}>
                        {new Date(rep.created_at).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    {rep.otteri_cost != null && (
                      <span style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-small)', fontWeight: 700, color: 'var(--sann-terracotta)' }}>
                        Otteri ฿{Number(rep.otteri_cost).toLocaleString()}
                      </span>
                    )}
                  </div>
                  {items.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                      {items.map(([k, v]) => (
                        <span key={k} style={{
                          fontSize: 'var(--fs-caption)', padding: '4px 10px', borderRadius: 16,
                          background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)',
                        }}>
                          {SUPPLY_LABELS[k] ?? k} <b style={{ fontFamily: 'var(--ff-mono)' }}>{v}</b>
                        </span>
                      ))}
                    </div>
                  )}
                  {rep.notes && (
                    <div style={{ marginTop: 10, fontSize: 'var(--fs-small)', color: 'var(--sann-ink)', background: '#FFF7ED', border: '1px solid #FCD9A8', borderRadius: 8, padding: '8px 12px' }}>
                      ⚠ {rep.notes}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </>
  )
}

function FilterChip({ active, onClick, label, bg, fg, ring }: {
  active: boolean; onClick: () => void; label: string; bg: string; fg: string; ring: string
}) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: '8px 14px',
        background: active ? bg : 'transparent',
        border: active ? `2px solid ${fg}` : `1px solid ${ring}`,
        color: fg,
        borderRadius: 20,
        fontSize: 'var(--fs-caption)',
        fontWeight: 600,
        cursor: 'pointer',
        transition: 'all .12s',
      }}
    >
      {label}
    </button>
  )
}

const dInp: React.CSSProperties = { border: '1px solid var(--sann-line)', borderRadius: 8, padding: '6px 9px', fontSize: 'var(--fs-small)', background: '#fff', color: 'var(--sann-ink)' }
const HK_SRC: Record<string, string> = { airbnb: 'Airbnb', booking_com: 'Booking.com', trip_com: 'Trip.com', agoda: 'Agoda', direct: 'Direct', walk_in: 'Walk-in', travel_agent: 'Agent', line_oa: 'LINE' }
const fmtCO = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short' })

interface CO {
  id: string; booking_ref: string; check_in_date: string; check_out_date: string
  source: string; num_guests: number; guest: string; housekeeper: string
  unit?: string; unit_sub?: string | null; is_bed?: boolean
}

function CheckoutAssignments({ activeId }: { activeId: string | null }) {
  const [from, setFrom] = useState(() => new Date().toISOString().slice(0, 10))
  const [to, setTo] = useState(() => new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10))
  const [rows, setRows] = useState<CO[]>([])
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!activeId) return
    setLoading(true)
    fetch(`/api/admin/housekeeping/checkouts?property_id=${activeId}&from=${from}&to=${to}`)
      .then(r => r.json())
      .then(d => { setRows(d.checkouts ?? []); setLoading(false) })
      .catch(() => setLoading(false))
  }, [activeId, from, to])

  function setHk(id: string, v: string) { setRows(rs => rs.map(r => r.id === id ? { ...r, housekeeper: v } : r)) }
  function saveHk(id: string, v: string) {
    fetch('/api/admin/housekeeping/checkouts', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, housekeeper: v }),
    }).catch(() => {})
  }
  function copyTable() {
    // The pasted table goes into LINE for the housekeeper, so it needs the unit
    // as much as the screen does.
    const header = ['วันเช็กอิน', 'วันเช็กเอาต์', 'ห้อง/เตียง', 'แขก', 'แม่บ้าน'].join('\t')
    const body = rows.map(r => [
      fmtCO(r.check_in_date), fmtCO(r.check_out_date),
      (r.is_bed ? 'เตียง ' : '') + (r.unit ?? '—'), r.guest, r.housekeeper || '-',
    ].join('\t')).join('\n')
    navigator.clipboard.writeText(header + '\n' + body).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600) })
  }

  return (
    <div style={{ background: '#fff', border: '1px solid var(--sann-line)', borderRadius: 14, padding: 18, marginBottom: 22 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 'var(--fs-body)', color: 'var(--sann-ink)' }}>🧹 มอบหมายแม่บ้าน (ตามวันเช็กเอาต์)</div>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>พิมพ์ชื่อแม่บ้านในแต่ละรายการ · บันทึกอัตโนมัติเมื่อออกจากช่อง · กดคัดลอกตารางไปวางใน LINE / ชีตได้</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <input type="date" value={from} onChange={e => setFrom(e.target.value)} style={dInp} />
          <span style={{ color: 'var(--sann-muted)' }}>→</span>
          <input type="date" value={to} onChange={e => setTo(e.target.value)} style={dInp} />
          <button onClick={copyTable} className="sann-btn secondary" disabled={rows.length === 0}>📋 {copied ? 'คัดลอกแล้ว!' : 'คัดลอกตาราง'}</button>
        </div>
      </div>

      {loading ? <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-small)', padding: '12px 0' }}>กำลังโหลด…</div>
        : rows.length === 0 ? <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-small)', padding: '12px 0' }}>ไม่มีเช็กเอาต์ในช่วงวันที่นี้</div>
          : (
            <div style={{ overflowX: 'auto' }}>
              <table className="admin-table--xwide" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-small)' }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)', borderBottom: '1px solid var(--sann-line)' }}>
                    <th style={{ padding: '6px 8px 6px 0' }}>วันเช็กอิน</th>
                    <th style={{ padding: '6px 8px' }}>วันเช็กเอาต์</th>
                    <th style={{ padding: '6px 8px' }}>ห้อง/เตียง</th>
                    <th style={{ padding: '6px 8px' }}>เลขจอง</th>
                    <th style={{ padding: '6px 8px' }}>แขก</th>
                    <th style={{ padding: '6px 8px' }}>ช่องทาง</th>
                    <th style={{ padding: '6px 8px', textAlign: 'center' }}>จำนวน</th>
                    <th style={{ padding: '6px 8px', minWidth: 160 }}>แม่บ้าน</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.id} style={{ borderBottom: '1px solid var(--sann-line)' }}>
                      <td style={{ padding: '7px 8px 7px 0', whiteSpace: 'nowrap', color: 'var(--sann-muted)' }}>{fmtCO(r.check_in_date)}</td>
                      <td style={{ padding: '7px 8px', whiteSpace: 'nowrap', fontWeight: 600 }}>{fmtCO(r.check_out_date)}</td>
                      <td style={{ padding: '7px 8px', whiteSpace: 'nowrap' }}>
                        <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-small)', fontWeight: 700 }}>
                          {r.is_bed ? '🛏 ' : ''}{r.unit ?? '—'}
                        </div>
                        {r.unit_sub && <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }}>{r.unit_sub}</div>}
                      </td>
                      <td style={{ padding: '7px 8px', fontFamily: 'var(--ff-mono)', whiteSpace: 'nowrap' }}>
                        <Link href={`/admin/bookings/${r.id}`} style={{ color: '#B23D1D', textDecoration: 'none' }}>{r.booking_ref}</Link>
                      </td>
                      <td style={{ padding: '7px 8px' }}>{r.guest}</td>
                      <td style={{ padding: '7px 8px', whiteSpace: 'nowrap' }}>{HK_SRC[r.source] ?? r.source}</td>
                      <td style={{ padding: '7px 8px', textAlign: 'center', color: 'var(--sann-muted)' }}>{r.num_guests}</td>
                      <td style={{ padding: '5px 8px' }}>
                        <input value={r.housekeeper} onChange={e => setHk(r.id, e.target.value)} onBlur={e => saveHk(r.id, e.target.value)}
                          placeholder="พิมพ์ชื่อแม่บ้าน…" style={{ ...dInp, width: '100%', minWidth: 140 }} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
    </div>
  )
}
