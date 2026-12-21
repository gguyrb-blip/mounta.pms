'use client'
// /clean/today — the housekeeping round, in the order it has to be done.
//
// Written for a phone held in one hand in a corridor: big tap targets, no
// horizontal scrolling, and the unit number set large enough to read at arm's
// length. Everything a housekeeper needs to decide what to do next is on the
// card — who is leaving, who is arriving, and whether the bed is theirs to
// strip — so nothing here opens a second screen.
import React, { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { specialRequest } from '@/lib/special-requests'
import { PushSetupSheet } from '@/components/push-setup'
import { StaffAppCard } from '@/components/staff-app-card'
import { LostFoundCard } from './lost-found'

type Group = 'turnover' | 'checkout' | 'stayover' | 'arrival'
type CleanStatus = 'clean' | 'dirty' | 'cleaning' | 'inspection' | 'out_of_order' | 'out_of_service' | 'maintenance'

interface Movement {
  ref: string; guest: string | null; guests: number
  checkIn: string; checkOut: string; status: string
  requests: string[]
  asks: Ask[]
  /** Other beds in the house today on the same OTA reservation. */
  group?: { size: number; units: string[]; index: number } | null
}
interface Ask {
  id: string; kind: 'cleaning' | 'towels' | 'checkout'; at: string
  doneAt: string | null; doneBy: string | null
}
interface Unit {
  key: string; kind: 'bed' | 'room'; bedId: string | null; roomId: string
  propertyId: string; property: string
  label: string; sub: string | null; floor: number | null
  cleanStatus: CleanStatus; cleanUpdatedAt: string | null
  servicedToday: boolean
  group: Group
  leaving: Movement | null; arriving: Movement | null; staying: Movement | null
}
interface RosterEntry {
  propertyId: string; property: string
  housekeeper: string | null; linen: string | null; note: string | null
  /** Assigned to whoever is signed in. */
  isMine: boolean
}
interface Report {
  date: string
  housekeeper: { id: string; name: string }
  properties: { id: string; name: string; slug: string }[]
  roster: RosterEntry[]
  /** 'roster' — today's assignment decided the list. 'account' — nobody was
   *  assigned, so it fell back to every property this account can reach. */
  scopedBy: 'roster' | 'account'
  counts: Record<Group, number>
  units: Unit[]
}

// Headings only. Each card already says who is leaving and who is arriving,
// which is the fact a housekeeper needs; a line of instructions under every
// heading read as being told how to do a job they know better than we do.
const SECTIONS: { group: Group; title: string; tone: 'urgent' | 'plain' | 'keep' }[] = [
  { group: 'turnover', title: 'ออกแล้วมีคนเข้าวันนี้', tone: 'urgent' },
  { group: 'checkout', title: 'เช็คเอาต์', tone: 'plain' },
  { group: 'arrival', title: 'มีแขกเข้า', tone: 'plain' },
  { group: 'stayover', title: 'อยู่ต่อ', tone: 'keep' },
]

/**
 * Is this unit finished for TODAY?
 *
 * Not the same question as "does clean_status say clean", and the difference
 * is what this fixes. clean_status carries no date and only turns dirty when a
 * check-out is processed, so a bed somebody slept in last night still reads
 * `clean` all morning — bed 110 showed "✓ สะอาดแล้ว" on 8 Nov 2026 having last
 * been made up on 1 Nov. The round quietly told the housekeeper to skip it.
 *
 * A unit whose guest leaves today has to be done TODAY, and only the cleaning
 * log can say whether it was. An ARRIVAL into a unit that was already empty is
 * the one case where the flag is trustworthy: the check-out trigger sets
 * `dirty` when the last guest left, so `clean` here can only mean somebody has
 * made it up since. Asking those for a tick today as well would put a ready
 * room back on the list every morning for no work.
 */
const doneToday = (u: Unit) =>
  u.group === 'arrival' ? u.cleanStatus === 'clean' : u.servicedToday

const TONE = {
  urgent: { border: '#D9A59A', bg: '#FDF3F1', chipBg: '#F6E0DA', chipFg: '#8C3A28' },
  plain: { border: 'var(--sann-line)', bg: '#fff', chipBg: '#F1EEE9', chipFg: '#6B635C' },
  keep: { border: '#BBD3BE', bg: '#F4F8F4', chipBg: '#DFEBE0', chipFg: '#3B6B45' },
} as const

const thDate = (iso: string) =>
  new Date(iso + 'T00:00:00+07:00').toLocaleDateString('th-TH',
    { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' })
const dayMonth = (iso: string) =>
  new Date(iso + 'T00:00:00+07:00').toLocaleDateString('th-TH',
    { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' })

export default function CleanTodayPage() {
  const router = useRouter()
  const [pushOpen, setPushOpen] = useState(false)
  const [data, setData] = useState<Report | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState<string | null>(null)

  const load = useCallback(() => {
    fetch('/api/clean/today')
      .then(r => {
        if (r.status === 401) { router.push('/clean'); return null }
        return r.json()
      })
      .then(d => { if (d) { if (d.error) setError(d.error); else { setData(d); setError(null) } } })
      .catch(() => setError('เชื่อมต่อไม่สำเร็จ'))
  }, [router])

  useEffect(() => { load() }, [load])
  // The round takes hours and bookings move while it runs — a card marked done
  // by someone else upstairs should not still be waiting down here.
  useEffect(() => {
    const onVisible = () => { if (!document.hidden) load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [load])

  // The handset is shared. Someone finishing a shift has to be able to hand it
  // over without the next person working under their name — every tap on this
  // page is logged against whoever is signed in.
  async function logout() {
    if (!confirm('ออกจากระบบ?')) return
    try { await fetch('/api/clean/logout', { method: 'POST' }) } catch { /* leave anyway */ }
    router.push('/clean')
  }

  // One way on purpose. Someone who did not service a room leaves it
  // unpressed, so an undo could only ever erase work that happened.
  async function markServiced(u: Unit) {
    setSaving(u.key)
    setData(d => d && ({ ...d, units: d.units.map(x => x.key === u.key ? { ...x, servicedToday: true } : x) }))
    try {
      const r = await fetch('/api/clean/today', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(u.bedId ? { bed_id: u.bedId, serviced: true } : { room_id: u.roomId, serviced: true }),
      })
      if (!r.ok) { setError('บันทึกไม่สำเร็จ กรุณาลองใหม่'); load(); return }
      setError(null)
    } catch { setError('เชื่อมต่อไม่สำเร็จ'); load() } finally { setSaving(null) }
  }

  async function mark(u: Unit, next: CleanStatus) {
    setSaving(u.key)
    // Moves under the hand immediately; the reload behind it is what makes it
    // true. A housekeeper taps and walks off — waiting for a round trip before
    // the card changes reads as a dead button.
    //
    // servicedToday moves with it, because the tick is read from that now: the
    // PATCH writes a cleaning-log row for today, so this is what the next load
    // will say. Marking a unit dirty again clears it, which is the same row
    // the log will show — `dirty` is not work done today.
    const didWork = next === 'clean' || next === 'inspection'
    setData(d => d && ({
      ...d,
      units: d.units.map(x => x.key === u.key ? { ...x, cleanStatus: next, servicedToday: didWork } : x),
    }))
    try {
      const r = await fetch('/api/clean/today', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(u.bedId ? { bed_id: u.bedId, clean_status: next } : { room_id: u.roomId, clean_status: next }),
      })
      if (!r.ok) { setError('บันทึกไม่สำเร็จ กรุณาลองใหม่'); load(); return }
      const j = await r.json().catch(() => ({}))
      setData(d => d && ({
        ...d,
        units: d.units.map(x => x.key === u.key ? { ...x, cleanUpdatedAt: j.clean_updated_at ?? x.cleanUpdatedAt } : x),
      }))
      setError(null)
    } catch { setError('เชื่อมต่อไม่สำเร็จ'); load() } finally { setSaving(null) }
  }

  if (error && !data) return (
    <Shell><div style={{ padding: 40, textAlign: 'center', color: '#8B8178' }}>{error}</div></Shell>
  )
  if (!data) return (
    <Shell><div style={{ padding: 40, textAlign: 'center', color: '#8B8178' }}>กำลังโหลด…</div></Shell>
  )

  const multiProperty = data.properties.length > 1
  // Stayovers are not jobs to tick off, so they do not belong in the tally —
  // counting them would leave the round permanently short of finished.
  const jobs = data.units.filter(u => u.group !== 'stayover')
  const done = jobs.filter(doneToday).length

  return (
    <Shell>
      <div style={{ padding: '18px 16px 8px' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 'var(--fs-title)', fontWeight: 600, color: '#3A322C' }}>งานแม่บ้านวันนี้</div>
          <button onClick={load} style={{
            background: 'none', border: '1px solid var(--sann-line)', borderRadius: 8,
            padding: '5px 11px', fontSize: 'var(--fs-caption)', color: '#8B8178', fontFamily: 'inherit', cursor: 'pointer',
          }}>↻ รีเฟรช</button>
          <button onClick={() => setPushOpen(true)} style={{
            background: 'none', border: '1px solid var(--sann-line)', borderRadius: 8,
            padding: '5px 11px', fontSize: 'var(--fs-caption)', color: '#8B8178', fontFamily: 'inherit', cursor: 'pointer',
          }}>การแจ้งเตือน</button>
        </div>
        {pushOpen && <PushSetupSheet api="/api/clean/push" onClose={() => setPushOpen(false)} />}
        {/* The two facts that decide whether this screen is even the right
            one — which day it is, and who it belongs to — were set in the same
            grey as the small print under them. */}
        <div style={{ fontSize: 'var(--fs-body)', color: '#5F564F', marginTop: 6 }}>{thDate(data.date)}</div>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, marginTop: 2 }}>
          <div style={{ fontSize: 'var(--fs-title)', fontWeight: 800, color: '#3A322C', lineHeight: 1.25 }}>
            {data.housekeeper.name}
          </div>
          <button onClick={logout} style={{
            background: 'none', border: 0, padding: '4px 0', flexShrink: 0,
            fontSize: 'var(--fs-caption)', color: 'var(--sann-terracotta)', fontFamily: 'inherit',
            fontWeight: 600, cursor: 'pointer', textDecoration: 'underline',
          }}>ออกจากระบบ</button>
        </div>

        {/* Above the tally, because a housekeeper who never sets this up never
            hears a guest's request — and below the name, so the screen still
            opens by saying whose round it is. */}
        <div style={{ marginTop: 14 }}><StaffAppCard api="/api/clean/push" /></div>

        {/* Found things go in beside the round, not behind a menu: she is
            holding the charger when she needs this. */}
        <LostFoundCard properties={data.properties} defaultProperty={data.properties[0]?.id ?? null} />

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 7, marginTop: 14 }}>
          <Stat label="ออก→เข้า" value={data.counts.turnover} accent={data.counts.turnover > 0} />
          <Stat label="เช็คเอาต์" value={data.counts.checkout} />
          <Stat label="มีแขกเข้า" value={data.counts.arrival} />
          <Stat label="อยู่ต่อ" value={data.counts.stayover} />
        </div>

        {jobs.length > 0 && (
          <div style={{ fontSize: 'var(--fs-caption)', color: '#8B8178', marginTop: 10 }}>
            ทำความสะอาดแล้ว {done} จาก {jobs.length} จุด
          </div>
        )}

        {/* Said out loud, because a short list is indistinguishable from a
            quiet day: if the calendar put this person on one building, the
            other building's rooms are missing on purpose. */}
        {data.scopedBy === 'account' && (data.roster ?? []).length === 0 && data.properties.length > 1 && (
          <div style={{ fontSize: 'var(--fs-caption)', color: '#8B8178', marginTop: 8, lineHeight: 1.5 }}>
            วันนี้ยังไม่ได้ลงตารางเวร — แสดงงานของทุกสาขาไว้ก่อน
          </div>
        )}

        {/* Who is on which property today, off the calendar staff already
            keep. Two people can be signed in at once and the list below mixes
            both buildings, so the roster is what says which half is yours. */}
        {(data.roster ?? []).length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 12 }}>
            <div style={{ fontSize: 'var(--fs-caption)', letterSpacing: '.1em', color: '#8B8178', fontWeight: 700 }}>แม่บ้านวันนี้</div>
            {data.roster.map(r => (
              // A property assigned to someone else still shows, greyed: two
              // housekeepers on the same day need to know who has the other
              // building before they go looking for them.
              <div key={r.propertyId} style={{
                background: r.isMine ? '#fff' : 'transparent',
                border: `1px solid ${r.isMine ? 'var(--sann-line)' : 'transparent'}`,
                borderRadius: 11, padding: r.isMine ? '9px 12px' : '2px 12px',
                fontSize: 'var(--fs-caption)', lineHeight: 1.55, opacity: r.isMine ? 1 : .6,
              }}>
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 }}>
                  <span style={{ color: '#8B8178' }}>{r.property}</span>
                  {r.housekeeper && <span style={{ fontWeight: r.isMine ? 700 : 400, color: r.isMine ? '#3A322C' : '#8B8178' }}>{r.housekeeper}</span>}
                </div>
                {(r.linen || r.note) && (
                  <div style={{ color: '#5F564F', marginTop: 4 }}>
                    {[r.linen, r.note].filter(Boolean).join(' · ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div style={{ margin: '0 16px 10px', padding: '9px 12px', background: '#FEE2E2', color: '#991B1B', borderRadius: 8, fontSize: 'var(--fs-caption)' }}>
          {error}
        </div>
      )}

      {data.units.length === 0 && (
        <div style={{ margin: '8px 16px 24px', padding: '28px 18px', background: '#fff', border: '1px solid var(--sann-line)', borderRadius: 14, textAlign: 'center', color: '#8B8178', fontSize: 'var(--fs-body)', lineHeight: 1.6 }}>
          วันนี้ไม่มีห้องหรือเตียงที่ต้องจัดการ<br />ไม่มีเช็คอิน เช็คเอาต์ หรือแขกค้างคืน
        </div>
      )}

      {SECTIONS.map(sec => {
        const list = data.units.filter(u => u.group === sec.group)
        if (!list.length) return null
        const tone = TONE[sec.tone]
        return (
          <section key={sec.group} style={{ padding: '6px 16px 18px' }}>
            <div style={{ fontSize: 'var(--fs-body)', fontWeight: 600, color: sec.tone === 'urgent' ? '#8C3A28' : '#3A322C' }}>
              {sec.title} <span style={{ fontWeight: 400, color: '#8B8178' }}>· {list.length}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 9, marginTop: 9 }}>
              {list.map(u => (
                <UnitCard key={u.key} u={u} tone={tone} multiProperty={multiProperty}
                  saving={saving === u.key} onMark={mark} onServiced={markServiced} />
              ))}
            </div>
          </section>
        )
      })}

      <div style={{ padding: '4px 16px 40px', textAlign: 'center' }}>
        <a href="/clean/sop" style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-terracotta)', textDecoration: 'none', fontWeight: 600 }}>
          📖 เปิดคู่มือการทำความสะอาด
        </a>
      </div>
    </Shell>
  )
}

function UnitCard({ u, tone, multiProperty, saving, onMark, onServiced }: {
  u: Unit
  tone: typeof TONE[keyof typeof TONE]
  multiProperty: boolean
  saving: boolean
  onMark: (u: Unit, next: CleanStatus) => void
  onServiced: (u: Unit) => void
}) {
  const isClean = doneToday(u)
  const isNumbered = /^\d+[A-Za-z]?$/.test(u.label)
  // A stayover is not a job to tick off — the guest is still in it, and a
  // "done" state on a room nobody cleaned today would be a lie in the log.
  const tickable = u.group !== 'stayover'

  return (
    <div style={{
      background: tone.bg, border: `1px solid ${tone.border}`, borderRadius: 14,
      padding: '13px 14px', opacity: isClean && tickable ? .72 : 1,
    }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ minWidth: 0 }}>
          {/* A bed always has a number and a room sometimes does. Staff name
              rooms freely, so "111" gets the big treatment and "Family Room
              with Private Bathroom" stays prose — set at 26px it wrapped to
              three lines and swallowed the card. */}
          {isNumbered ? (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 7, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, letterSpacing: '.1em', color: '#8B8178' }}>
                {u.kind === 'bed' ? 'เตียง' : 'ห้อง'}
              </span>
              <span style={{ fontSize: 'var(--fs-display-sm)', fontWeight: 800, lineHeight: 1, color: '#3A322C' }}>{u.label}</span>
            </div>
          ) : (
            <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700, lineHeight: 1.3, color: '#3A322C' }}>
              {u.label === 'WHOLE' ? '🏠 ทั้งหลัง' : u.label}
            </div>
          )}
          <div style={{ fontSize: 'var(--fs-caption)', color: '#8B8178', marginTop: 4, lineHeight: 1.45 }}>
            {[multiProperty ? u.property : null, u.sub, u.floor ? `ชั้น ${u.floor}` : null].filter(Boolean).join(' · ')}
          </div>
        </div>
        {isClean && tickable && (
          <span style={{ fontSize: 'var(--fs-caption)', fontWeight: 600, background: '#DFEBE0', color: '#3B6B45', padding: '3px 9px', borderRadius: 999, whiteSpace: 'nowrap' }}>
            ✓ สะอาดแล้ว
          </span>
        )}
        {!tickable && u.servicedToday && (
          <span style={{ fontSize: 'var(--fs-caption)', fontWeight: 600, background: '#DFEBE0', color: '#3B6B45', padding: '3px 9px', borderRadius: 999, whiteSpace: 'nowrap' }}>
            ✓ เก็บแล้ว
          </span>
        )}
      </div>

      <div style={{ fontSize: 'var(--fs-caption)', color: '#5F564F', lineHeight: 1.7, marginTop: 9 }}>
        {u.leaving && (
          <div>
            <b style={{ color: '#8C3A28' }}>ออก</b> · {u.leaving.guest ?? '—'} · {u.leaving.ref}
            <GroupTag m={u.leaving} />
            <StayDates m={u.leaving} />
            {u.leaving.status === 'checked_out' && <span style={{ color: '#8B8178' }}> · ออกไปแล้ว</span>}
            <GuestNotes m={u.leaving} />
          </div>
        )}
        {u.arriving && (
          <div>
            <b style={{ color: '#3B6B45' }}>เข้า</b> · {u.arriving.guest ?? '—'} · {u.arriving.ref} · {u.arriving.guests} ท่าน
            <GroupTag m={u.arriving} />
            <StayDates m={u.arriving} />
            {u.arriving.status === 'checked_in' && <span style={{ color: '#8B8178' }}> · เข้ามาแล้ว</span>}
            <GuestNotes m={u.arriving} />
          </div>
        )}
        {u.staying && (
          <div>
            {u.staying.guest ?? '—'} · {u.staying.guests} ท่าน
            <GroupTag m={u.staying} />
            <StayDates m={u.staying} />
            <GuestNotes m={u.staying} />
          </div>
        )}
      </div>

      {tickable && (
        <div style={{ display: 'flex', gap: 8, marginTop: 11 }}>
          <button
            onClick={() => onMark(u, isClean ? 'dirty' : 'clean')}
            disabled={saving}
            style={{
              flex: 1, padding: '11px 8px', borderRadius: 10, fontSize: 'var(--fs-body)', fontWeight: 600,
              fontFamily: 'inherit', cursor: saving ? 'progress' : 'pointer',
              border: isClean ? '1px solid var(--sann-line)' : 0,
              background: isClean ? '#fff' : '#3B6B45',
              color: isClean ? '#8B8178' : '#fff',
            }}>
            {saving ? 'กำลังบันทึก…' : isClean ? 'ยกเลิก' : '✓ ทำความสะอาดแล้ว'}
          </button>
          {!isClean && (
            <button
              onClick={() => onMark(u, 'out_of_order')}
              disabled={saving}
              style={{
                padding: '11px 13px', borderRadius: 10, fontSize: 'var(--fs-small)', fontWeight: 600,
                fontFamily: 'inherit', cursor: saving ? 'progress' : 'pointer',
                border: '1px solid var(--sann-line)', background: '#fff', color: '#8C3A28',
              }}>
              แจ้งซ่อม
            </button>
          )}
        </div>
      )}

      {/* A stayover is not cleaned for the next guest — it is tidied around
          the one who is still in it — so this records the visit without
          touching clean_status, which the rest of the system reads as
          "ready to sell". */}
      {!tickable && !u.servicedToday && (
        <button
          onClick={() => onServiced(u)}
          disabled={saving}
          style={{
            width: '100%', marginTop: 11, padding: '11px 8px', borderRadius: 10,
            fontSize: 'var(--fs-body)', fontWeight: 600, fontFamily: 'inherit',
            cursor: saving ? 'progress' : 'pointer', border: 0,
            background: '#3B6B45', color: '#fff',
          }}>
          {saving ? 'กำลังบันทึก…' : '✓ เก็บห้องแล้ว'}
        </button>
      )}

      {(u.cleanStatus === 'out_of_order' || u.cleanStatus === 'maintenance') && (
        <div style={{ marginTop: 9, padding: '7px 10px', background: '#FDF3F1', border: '1px solid #D9A59A', borderRadius: 8, fontSize: 'var(--fs-caption)', color: '#8C3A28' }}>
          🔧 แจ้งซ่อมไว้ — รอทีมงานตรวจสอบ
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div style={{ background: accent ? '#FDF3F1' : '#fff', border: `1px solid ${accent ? '#D9A59A' : 'var(--sann-line)'}`, borderRadius: 11, padding: '9px 8px', textAlign: 'center' }}>
      <div style={{ fontSize: 'var(--fs-title)', fontWeight: 800, lineHeight: 1.1, color: accent && value > 0 ? '#8C3A28' : '#3A322C' }}>{value}</div>
      <div style={{ fontSize: 'var(--fs-micro)', color: '#8B8178', marginTop: 3 }}>{label}</div>
    </div>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ minHeight: '100dvh', background: '#F8F6F2', fontFamily: 'var(--ff-sans, system-ui)' }}>
      <div style={{ maxWidth: 520, margin: '0 auto' }}>{children}</div>
    </div>
  )
}

// In Thai, and in the housekeeper's terms: what changes about the room, not
// what the desk calls the request. lib/special-requests keeps the colours.
const REQUEST_TH: Record<string, string> = {
  early_checkin: 'เข้าก่อนเวลา — เตรียมห้องให้เสร็จเร็วขึ้น',
  late_checkin: 'เข้าดึก',
  late_checkout: 'ออกช้า — ห้องว่างช้ากว่าปกติ',
  early_checkout: 'ออกก่อนเวลา',
  extra_bed: 'เสริมเตียง — เตรียมเตียงและผ้าเพิ่ม',
  lower_bed: 'ขอเตียงล่าง — ให้นอนเตียงชั้นล่าง',
}

const ASK_TH: Record<Ask['kind'], { label: string; color: string; bg: string }> = {
  cleaning: { label: '🧹 ลูกค้าขอทำความสะอาดห้อง', color: '#8C3A28', bg: '#FBE9E3' },
  towels:   { label: '🛁 ลูกค้าขอเปลี่ยนผ้าเช็ดตัว', color: '#8C3A28', bg: '#FBE9E3' },
  checkout: { label: '🔔 ลูกค้าแจ้งว่าออกแล้ว', color: '#1E4E79', bg: '#E4EEF8' },
}

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('th-TH',
  { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })

/**
 * The booking's special requests and what the guest pressed on their stay
 * pass. Both used to reach the desk only — the room board and the admin bell
 * — while the person who has to act on them is the one holding this page.
 */
function GuestNotes({ m }: { m: Movement }) {
  const requests = m.requests ?? []
  // "I have left" means nothing once the stay is closed — the line above
  // already says ออกไปแล้ว.
  const asks = (m.asks ?? []).filter(a => !(a.kind === 'checkout' && m.status === 'checked_out'))
  if (!requests.length && !asks.length) return null
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, margin: '4px 0 2px' }}>
      {asks.map(a => <AskChip key={a.id} a={a} />)}
      {requests.map(k => {
        const r = specialRequest(k)
        return (
          <span key={k} style={{
            fontSize: 'var(--fs-caption)', fontWeight: 600, lineHeight: 1.5,
            color: r.color, background: r.tint, border: `1px solid ${r.color}33`,
            padding: '1px 9px', borderRadius: 999,
          }}>{REQUEST_TH[k] ?? r.label}</span>
        )
      })}
    </div>
  )
}

/**
 * One guest request, with the button that closes it.
 *
 * Cleaning and towels get "✓ ทำแล้ว"; marking one done also takes it off the
 * admin bell. "I have left" has no button — the desk closes that by checking
 * the stay out.
 */
function AskChip({ a }: { a: Ask }) {
  const [done, setDone] = useState<{ at: string; by: string | null } | null>(
    a.doneAt ? { at: a.doneAt, by: a.doneBy } : null)
  const [busy, setBusy] = useState(false)
  const t = ASK_TH[a.kind]
  const closable = a.kind !== 'checkout'

  async function markDone() {
    if (!confirm(`${t.label.replace(/^\S+ /, '')} — ทำเสร็จแล้ว?`)) return
    setBusy(true)
    try {
      const r = await fetch('/api/clean/asks', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: a.id }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { alert(j.error || 'บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง'); return }
      setDone({ at: j.doneAt, by: j.doneBy ?? null })
    } catch {
      alert('เชื่อมต่อไม่สำเร็จ ลองใหม่อีกครั้ง')
    } finally { setBusy(false) }
  }

  if (done) {
    return (
      <span style={{
        fontSize: 'var(--fs-caption)', fontWeight: 600, lineHeight: 1.5,
        color: '#3B6B45', background: '#DFEBE0', padding: '2px 9px', borderRadius: 999,
      }}>✓ {t.label.replace(/^\S+ ลูกค้าขอ/, '')} · ทำแล้ว {hhmm(done.at)} น.{done.by ? ` · ${done.by}` : ''}</span>
    )
  }
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <span style={{
        fontSize: 'var(--fs-caption)', fontWeight: 700, lineHeight: 1.5,
        color: t.color, background: t.bg, padding: '2px 9px', borderRadius: 999,
      }}>{t.label} · {hhmm(a.at)} น.</span>
      {closable && (
        <button onClick={markDone} disabled={busy} style={{
          fontSize: 'var(--fs-caption)', fontWeight: 700, fontFamily: 'inherit',
          color: '#fff', background: '#3B6B45', border: 0, borderRadius: 999,
          padding: '6px 14px', minHeight: 32, cursor: 'pointer', opacity: busy ? .6 : 1,
        }}>{busy ? '⏳' : '✓ ทำแล้ว'}</button>
      )}
    </span>
  )
}

/**
 * The other beds this party has in the house today.
 *
 * A dorm party booked through Trip.com arrives as separate bookings, one per
 * bed, and the round showed them as unrelated strangers in three different
 * rooms. They share towels, they leave together, and a housekeeper who knows
 * that carries linen once instead of three times.
 */
function GroupTag({ m }: { m: Movement }) {
  if (!m.group) return null
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5, marginLeft: 6,
      fontSize: 'var(--fs-micro)', padding: '1px 7px', borderRadius: 5,
      background: '#F6E9D4', color: '#845D1E', fontWeight: 700, whiteSpace: 'nowrap',
    }}><span aria-hidden>👥</span>มาด้วยกัน {m.group.size} · {m.group.units.join(' · ')}</span>
  )
}

/**
 * Check-in → check-out on its own line, so every guest on a card reads the
 * same way: a stayover's "until when" and an arrival's "how long" are the
 * same two dates.
 */
function StayDates({ m }: { m: Movement }) {
  const nights = Math.round((Date.parse(m.checkOut) - Date.parse(m.checkIn)) / 86_400_000)
  return (
    <div style={{ color: '#8B8178' }}>
      เช็คอิน {dayMonth(m.checkIn)} → เช็คเอาต์ {dayMonth(m.checkOut)}
      {nights > 0 ? ` · ${nights} คืน` : ''}
    </div>
  )
}
