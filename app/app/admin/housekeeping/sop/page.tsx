'use client'
import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useAdminProperty } from '../../admin-shell'
import { roomLabel } from '@/lib/room-label'
import { BRAND_PREFIX } from '@/lib/brand'

// ── Types ─────────────────────────────────────────────────────────────
type CleanStatus = 'clean' | 'dirty' | 'cleaning' | 'inspection' | 'maintenance'
type BookingStatus = 'checkout_today' | 'checkin_today' | 'occupied' | 'available' | 'turnover'

interface Room {
  id: string
  room_number: string
  floor: number
  type: string
  status: BookingStatus
  clean_status: CleanStatus
  clean_updated_at: string | null
  housekeeping_notes: string | null
  guest_name?: string | null
  check_in?: string | null
  check_out?: string | null
  booking_ref?: string | null
}

// ── SOP Checklists ────────────────────────────────────────────────────
interface ChecklistItem { id: string; label: string; required?: boolean }

const TURNOVER_CHECKLIST: ChecklistItem[] = [
  { id: 'strip',       label: 'Strip all linen (sheets, pillowcase, duvet cover)', required: true },
  { id: 'bath_clean',  label: 'Clean toilet, sink, shower, mirror',                required: true },
  { id: 'bath_mop',    label: 'Mop bathroom floor',                                required: true },
  { id: 'floor',       label: 'Vacuum / sweep bedroom floor',                      required: true },
  { id: 'dust',        label: 'Wipe surfaces (bedside, desk, lamp, TV)' },
  { id: 'trash',       label: 'Empty trash bins (bedroom + bathroom)',             required: true },
  { id: 'linen_new',   label: 'Replace with fresh linen + make bed',               required: true },
  { id: 'towels',      label: 'Restock fresh towels (2 per guest)',                required: true },
  { id: 'amenities',   label: 'Restock toiletries (soap, shampoo, toilet paper)',  required: true },
  { id: 'water',       label: 'Restock 2 bottles of water + glasses',              required: true },
  { id: 'ac',          label: 'Check AC works + set to 25°C' },
  { id: 'lights',      label: 'Check all lights + lamps work' },
  { id: 'wifi',        label: 'Check WiFi router (no blinking red lights)' },
  { id: 'final',       label: 'Final visual inspection (no hair, no smudges, smells fresh)', required: true },
]

const STAYOVER_CHECKLIST: ChecklistItem[] = [
  { id: 'tidy',        label: 'Light tidy of bedroom + bathroom' },
  { id: 'bed_make',    label: 'Re-make the bed if needed' },
  { id: 'trash',       label: 'Empty trash bins' },
  { id: 'bath_wipe',   label: 'Wipe down bathroom sink + mirror' },
  { id: 'towels',      label: 'Replace used towels if guest requested' },
  { id: 'water',       label: 'Restock water bottles (1-2)' },
  { id: 'amenities',   label: 'Restock toilet paper / tissue if low' },
]

const PREARRIVAL_CHECKLIST: ChecklistItem[] = [
  { id: 'inspect',     label: 'Final inspection (bed perfectly made)' },
  { id: 'temp',        label: 'Turn on AC 30 min before arrival (set to 24°C)' },
  { id: 'lights',      label: 'Turn on welcome lamp' },
  { id: 'door',        label: 'Unlock door + confirm door code works' },
  { id: 'welcome',     label: 'Place welcome card / Wi-Fi info on bed' },
]

// ── Helpers ───────────────────────────────────────────────────────────
const TYPE_LABEL: Record<string, string> = {
  private_queen: 'Queen', private_twin: 'Twin', mixed_dorm: 'Mixed', female_dorm: 'Female', male_dorm: 'Male',
}

function fmtDate(s?: string | null) {
  if (!s) return ''
  return new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

function progressKey(roomId: string, mode: string) {
  const today = new Date().toISOString().slice(0, 10)
  return `sop:${today}:${roomId}:${mode}`
}

function loadProgress(roomId: string, mode: string): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = localStorage.getItem(progressKey(roomId, mode))
    if (!raw) return new Set()
    return new Set(JSON.parse(raw))
  } catch { return new Set() }
}

function saveProgress(roomId: string, mode: string, items: Set<string>) {
  if (typeof window === 'undefined') return
  localStorage.setItem(progressKey(roomId, mode), JSON.stringify(Array.from(items)))
}

type Mode = 'turnover' | 'checkout' | 'stayover' | 'prearrival'

function chooseMode(r: Room): Mode {
  if (r.status === 'turnover')       return 'turnover'
  if (r.status === 'checkout_today') return 'checkout'
  if (r.status === 'occupied')       return 'stayover'
  if (r.status === 'checkin_today' && r.clean_status === 'clean') return 'prearrival'
  return 'checkout' // default for dirty rooms
}

function checklistFor(mode: Mode): ChecklistItem[] {
  if (mode === 'turnover')   return TURNOVER_CHECKLIST
  if (mode === 'stayover')   return STAYOVER_CHECKLIST
  if (mode === 'prearrival') return PREARRIVAL_CHECKLIST
  return TURNOVER_CHECKLIST // 'checkout' uses same as turnover
}

const MODE_META: Record<Mode, { label: string; emoji: string; color: string }> = {
  turnover:   { label: 'Turnover (same-day)',      emoji: '🟣', color: '#7C3AED' },
  checkout:   { label: 'Checkout deep clean',       emoji: '🔴', color: '#DC2626' },
  stayover:   { label: 'Stay-over service',         emoji: '🟡', color: '#D97706' },
  prearrival: { label: 'Pre-arrival prep',          emoji: '🟢', color: '#16A34A' },
}

// Priority for sorting
const STATUS_PRIORITY: Record<BookingStatus, number> = {
  turnover: 1, checkout_today: 2, occupied: 3, checkin_today: 4, available: 5,
}

// ── Page ──────────────────────────────────────────────────────────────
export default function HousekeepingSOPPage() {
  const { activeId, activeProperty } = useAdminProperty()
  const [rooms, setRooms] = useState<Room[]>([])
  const [loading, setLoading] = useState(true)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [progressByRoom, setProgressByRoom] = useState<Record<string, Set<string>>>({})
  const [completingId, setCompletingId] = useState<string | null>(null)

  function refresh() {
    if (!activeId) return
    setLoading(true)
    fetch(`/api/admin/housekeeping?property_id=${activeId}`)
      .then(r => r.json())
      .then(d => {
        setRooms(d.rooms ?? [])
        // Load saved progress for each room
        const init: Record<string, Set<string>> = {}
        ;(d.rooms ?? []).forEach((r: Room) => {
          const mode = chooseMode(r)
          init[r.id] = loadProgress(r.id, mode)
        })
        setProgressByRoom(init)
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }
  useEffect(() => { refresh() }, [activeId]) // eslint-disable-line react-hooks/exhaustive-deps

  function toggleItem(room: Room, itemId: string) {
    const mode = chooseMode(room)
    setProgressByRoom(prev => {
      const set = new Set(prev[room.id] ?? [])
      if (set.has(itemId)) set.delete(itemId)
      else set.add(itemId)
      saveProgress(room.id, mode, set)
      return { ...prev, [room.id]: set }
    })
  }

  async function markRoomClean(room: Room) {
    setCompletingId(room.id)
    try {
      const res = await fetch('/api/admin/housekeeping', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room_id: room.id, clean_status: 'clean' }),
      })
      if (!res.ok) {
        const j = await res.json()
        throw new Error(j.error ?? 'Update failed')
      }
      // Clear progress
      const mode = chooseMode(room)
      saveProgress(room.id, mode, new Set())
      setProgressByRoom(prev => ({ ...prev, [room.id]: new Set() }))
      // Refresh
      refresh()
      setExpandedId(null)
    } catch (e) {
      alert((e as Error).message)
    } finally {
      setCompletingId(null)
    }
  }

  // Filter + sort: prioritize rooms that need work, hide "available + clean" by default
  const todayRooms = useMemo(() => {
    return [...rooms]
      .filter(r => r.status !== 'available' || r.clean_status !== 'clean')
      .sort((a, b) => (STATUS_PRIORITY[a.status] ?? 99) - (STATUS_PRIORITY[b.status] ?? 99))
  }, [rooms])

  // Summary
  const summary = useMemo(() => {
    return {
      total: rooms.length,
      needsWork: todayRooms.length,
      done: rooms.filter(r => r.clean_status === 'clean').length,
    }
  }, [rooms, todayRooms])

  const propName = activeProperty?.name?.replace(BRAND_PREFIX, '') ?? '—'
  const todayLabel = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })

  return (
    <div style={pageStyle}>
      {/* Topbar — mobile-friendly */}
      <div style={topbarStyle}>
        <div>
          <div style={{ fontSize: 'var(--fs-caption)', color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '.06em' }}>{propName}</div>
          <h1 style={{ margin: 0, fontSize: 'var(--fs-title)', fontWeight: 700 }}>🧹 Housekeeping</h1>
          <div style={{ fontSize: 'var(--fs-caption)', color: '#64748B', marginTop: 2 }}>{todayLabel}</div>
        </div>
        <Link href="/admin/housekeeping" style={backLinkStyle}>← Manager view</Link>
      </div>

      {/* Summary bar */}
      <div style={summaryBarStyle}>
        <SummaryCard icon="🔴" label="To do" value={summary.needsWork - summary.done} bg="#FEF2F2" fg="#B91C1C" />
        <SummaryCard icon="🟢" label="Done" value={summary.done} bg="#DCFCE7" fg="#166534" />
        <SummaryCard icon="🛏" label="Total" value={summary.total} bg="#F1F5F9" fg="#1E293B" />
      </div>

      {/* Rooms list */}
      <div style={{ padding: '0 16px 80px' }}>
        {loading ? (
          <div style={{ textAlign: 'center', color: '#94A3B8', padding: 40 }}>Loading rooms…</div>
        ) : todayRooms.length === 0 ? (
          <div style={emptyStateStyle}>
            <div style={{ fontSize: 48 }}>🎉</div>
            <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 600, marginTop: 14 }}>All rooms clean!</div>
            <div style={{ fontSize: 'var(--fs-small)', color: '#64748B', marginTop: 4 }}>No cleaning tasks for today</div>
          </div>
        ) : (
          todayRooms.map(r => {
            const mode = chooseMode(r)
            const checklist = checklistFor(mode)
            const meta = MODE_META[mode]
            const progress = progressByRoom[r.id] ?? new Set()
            const total = checklist.length
            const done = checklist.filter(c => progress.has(c.id)).length
            const requiredDone = checklist.filter(c => c.required && progress.has(c.id)).length
            const requiredTotal = checklist.filter(c => c.required).length
            const allRequiredDone = requiredDone === requiredTotal
            const isExpanded = expandedId === r.id
            const isCompleting = completingId === r.id

            return (
              <div key={r.id} style={{ ...cardStyle, borderLeft: `5px solid ${meta.color}` }}>
                {/* Card header (tap to expand) */}
                <button
                  onClick={() => setExpandedId(isExpanded ? null : r.id)}
                  style={cardHeaderStyle}
                >
                  <div style={{ flex: 1, textAlign: 'left' }}>
                    <div style={{ fontWeight: 700, fontSize: 'var(--fs-heading)' }}>
                      {roomLabel(r.room_number)}
                    </div>
                    <div style={{ fontSize: 'var(--fs-caption)', color: '#64748B', marginTop: 2 }}>
                      F{r.floor} · {TYPE_LABEL[r.type] ?? r.type}
                    </div>
                    <div style={{ marginTop: 8, fontSize: 'var(--fs-caption)', color: meta.color, fontWeight: 600 }}>
                      {meta.emoji} {meta.label}
                    </div>
                    {(r.guest_name || r.check_in) && (
                      <div style={{ fontSize: 'var(--fs-caption)', color: '#64748B', marginTop: 4 }}>
                        {r.guest_name && <>👤 {r.guest_name} · </>}
                        {r.check_in && r.check_out && <>{fmtDate(r.check_in)} → {fmtDate(r.check_out)}</>}
                      </div>
                    )}
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{
                      fontFamily: 'monospace',
                      fontSize: 'var(--fs-heading)',
                      fontWeight: 700,
                      color: done === total ? '#16A34A' : meta.color,
                    }}>
                      {done}/{total}
                    </div>
                    <div style={{ fontSize: 'var(--fs-heading)', color: '#94A3B8', marginTop: 4 }}>
                      {isExpanded ? '▾' : '▸'}
                    </div>
                  </div>
                </button>

                {/* Progress bar */}
                <div style={{ padding: '0 14px 14px' }}>
                  <div style={progressBarBgStyle}>
                    <div style={{
                      ...progressBarFillStyle,
                      width: `${(done / total) * 100}%`,
                      background: done === total ? '#16A34A' : meta.color,
                    }} />
                  </div>
                </div>

                {/* Checklist (when expanded) */}
                {isExpanded && (
                  <div style={{ padding: '0 14px 14px', borderTop: '1px solid #F1F5F9' }}>
                    <div style={{ fontSize: 'var(--fs-caption)', color: '#64748B', margin: '12px 0 10px' }}>
                      {meta.emoji} {meta.label} · <strong>{requiredDone}/{requiredTotal}</strong> required steps
                    </div>
                    {checklist.map(item => {
                      const checked = progress.has(item.id)
                      return (
                        <label key={item.id} style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: 12,
                          padding: '12px 4px',
                          borderBottom: '1px solid #F1F5F9',
                          cursor: 'pointer',
                          userSelect: 'none',
                        }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleItem(r, item.id)}
                            style={{ width: 22, height: 22, accentColor: meta.color, flexShrink: 0, marginTop: 2 }}
                          />
                          <div style={{ flex: 1 }}>
                            <div style={{
                              fontSize: 'var(--fs-body)',
                              color: checked ? '#94A3B8' : '#1E293B',
                              textDecoration: checked ? 'line-through' : 'none',
                              lineHeight: 1.4,
                            }}>
                              {item.label}
                            </div>
                            {item.required && (
                              <div style={{ fontSize: 'var(--fs-micro)', color: '#DC2626', marginTop: 2, fontWeight: 600 }}>
                                REQUIRED
                              </div>
                            )}
                          </div>
                        </label>
                      )
                    })}

                    {/* Complete button */}
                    <button
                      disabled={!allRequiredDone || isCompleting}
                      onClick={() => markRoomClean(r)}
                      style={{
                        width: '100%',
                        marginTop: 14,
                        padding: '14px',
                        background: allRequiredDone ? '#16A34A' : '#E2E8F0',
                        color: allRequiredDone ? '#fff' : '#94A3B8',
                        border: 0,
                        borderRadius: 10,
                        fontSize: 'var(--fs-heading)',
                        fontWeight: 700,
                        cursor: allRequiredDone ? 'pointer' : 'not-allowed',
                        transition: 'background .2s',
                      }}
                    >
                      {isCompleting ? 'Marking…' : allRequiredDone
                        ? '✓ Mark Room as Clean'
                        : `Complete ${requiredTotal - requiredDone} required step${requiredTotal - requiredDone === 1 ? '' : 's'}`
                      }
                    </button>
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* Bottom safe area for mobile */}
      <div style={{ height: 'env(safe-area-inset-bottom)' }} />
    </div>
  )
}

// ── Subcomponents ─────────────────────────────────────────────────────
function SummaryCard({ icon, label, value, bg, fg }: {
  icon: string; label: string; value: number; bg: string; fg: string
}) {
  return (
    <div style={{
      flex: 1,
      padding: '12px 14px',
      background: bg,
      borderRadius: 12,
      textAlign: 'center',
    }}>
      <div style={{ fontSize: 'var(--fs-title)' }}>{icon}</div>
      <div style={{ fontSize: 'var(--fs-display-sm)', fontWeight: 800, color: fg, fontFamily: 'monospace', marginTop: 2 }}>
        {value}
      </div>
      <div style={{ fontSize: 'var(--fs-micro)', fontWeight: 600, color: fg, opacity: .8, textTransform: 'uppercase', letterSpacing: '.06em' }}>
        {label}
      </div>
    </div>
  )
}

// ── Styles ────────────────────────────────────────────────────────────
const pageStyle: React.CSSProperties = {
  minHeight: '100vh',
  background: '#F8FAFC',
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
  color: '#1E293B',
}

const topbarStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  padding: '16px 16px 12px',
  background: '#fff',
  borderBottom: '1px solid #E2E8F0',
}

const backLinkStyle: React.CSSProperties = {
  padding: '6px 10px',
  fontSize: 'var(--fs-caption)',
  color: '#64748B',
  background: '#F1F5F9',
  borderRadius: 6,
  textDecoration: 'none',
  fontWeight: 600,
}

const summaryBarStyle: React.CSSProperties = {
  display: 'flex',
  gap: 8,
  padding: '12px 16px',
}

const cardStyle: React.CSSProperties = {
  background: '#fff',
  borderRadius: 12,
  marginBottom: 10,
  boxShadow: '0 1px 2px rgba(0,0,0,.04), 0 1px 4px rgba(0,0,0,.04)',
  overflow: 'hidden',
}

const cardHeaderStyle: React.CSSProperties = {
  width: '100%',
  padding: '14px',
  background: 'transparent',
  border: 0,
  display: 'flex',
  alignItems: 'flex-start',
  gap: 12,
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'inherit',
}

const progressBarBgStyle: React.CSSProperties = {
  height: 6,
  background: '#E2E8F0',
  borderRadius: 3,
  overflow: 'hidden',
}

const progressBarFillStyle: React.CSSProperties = {
  height: '100%',
  transition: 'width .3s, background .3s',
}

const emptyStateStyle: React.CSSProperties = {
  textAlign: 'center',
  padding: '60px 20px',
  background: '#fff',
  borderRadius: 12,
  marginTop: 20,
}
