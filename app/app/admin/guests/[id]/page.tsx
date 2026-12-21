'use client'
// One guest: who they are, what they presented, every stay, and what those
// stays say about them.
//
// The favourites panel is counted from the bookings rather than typed by
// anyone — "เตียง 103 · 4 ใน 6 ครั้ง" is a fact the database already held and
// nobody could see. What no count can know goes in the notes beside it.
import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { AdminTopbar } from '../../admin-shell'
import { likelySameGuest } from '@/lib/guest-match'

interface Doc {
  booking_id: string; ref: string | null; taken_on: string | null
  full_name: string | null; nationality: string | null; passport_number: string | null
  date_of_birth: string | null; gender: string | null
  document_type: 'national_id' | 'passport' | null; photo_url: string | null
}
interface Stay {
  id: string; ref: string; ota_ref: string | null; source: string | null
  property: string | null; unit: string; check_in: string; check_out: string
  left_on: string | null; nights: number | null; guests: number; status: string
  total: number; paid: number; payment_status: string | null; requests: string[]
}
interface Profile {
  guest: {
    id: string; full_name: string; nationality: string | null; passport_number: string | null
    phone: string | null; email: string | null; date_of_birth: string | null; gender: string | null
    tm30_consent: boolean; is_vip: boolean; notes: string | null; created_at: string
  }
  documents: Doc[]
  document_numbers: string[]
  stays: Stay[]
  summary: {
    stays: number; upcoming: number; cancelled: number
    first_stay: string | null; last_stay: string | null; last_checkout: string | null
    total_nights: number; total_spent: number
  }
  favourites: {
    unit: { value: string; count: number } | null
    property: { value: string; count: number } | null
    books_via: { value: string; count: number } | null
    usual_nights: number | null
    repeated_requests: { request: string; times: number }[]
  }
}

const fmt = (s: string | null | undefined) => s
  ? new Date(s.length > 10 ? s : s + 'T00:00:00+07:00')
      .toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Bangkok' })
  : '—'
const GENDER: Record<string, string> = { M: 'ชาย', F: 'หญิง' }
const DOC: Record<string, string> = { national_id: 'บัตรประชาชน', passport: 'หนังสือเดินทาง' }
const SOURCE: Record<string, string> = {
  direct: 'จองตรง', walk_in: 'Walk-in', airbnb: 'Airbnb', booking_com: 'Booking.com',
  agoda: 'Agoda', trip_com: 'Trip.com', line_oa: 'LINE', travel_agent: 'Travel agent',
}
const STATUS: Record<string, { label: string; tone: string }> = {
  confirmed: { label: 'ยืนยันแล้ว', tone: '#2F6F4F' },
  checked_in: { label: 'เช็คอินแล้ว', tone: 'var(--sann-terracotta)' },
  checked_out: { label: 'เช็คเอาต์แล้ว', tone: 'var(--sann-muted)' },
  cancelled: { label: 'ยกเลิก', tone: '#A8453B' },
  no_show: { label: 'ไม่มา', tone: '#A8453B' },
  pending: { label: 'รอชำระ', tone: '#B07D3B' },
}

export default function GuestProfilePage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [data, setData] = useState<Profile | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notes, setNotes] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(() => {
    fetch(`/api/admin/guests/${id}`)
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) { setError(d.error ?? 'เปิดข้อมูลลูกค้าไม่สำเร็จ'); return }
        setData(d); setNotes(d.guest.notes ?? ''); setDirty(false)
      })
      .catch(() => setError('เชื่อมต่อไม่สำเร็จ'))
  }, [id])
  useEffect(() => { load() }, [load])

  async function patch(body: Record<string, unknown>) {
    setSaving(true)
    try {
      const r = await fetch(`/api/admin/guests/${id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
      if (r.ok) load()
    } finally { setSaving(false) }
  }

  if (error) return <><AdminTopbar title="Guest" /><div className="admin-content"><p style={{ color: 'var(--sann-muted)' }}>{error}</p></div></>
  if (!data) return <><AdminTopbar title="Guest" /><div className="admin-content"><p style={{ color: 'var(--sann-muted)' }}>กำลังโหลด…</p></div></>

  const g = data.guest
  const s = data.summary
  const f = data.favourites
  const twoDocs = data.document_numbers.length > 1

  return (
    <>
      <AdminTopbar title="Guest" />
      <div className="admin-content">
        <button onClick={() => router.push('/admin/guests')} style={backBtn}>← กลับไปรายชื่อลูกค้า</button>

        {/* ── Identity ─────────────────────────────────────────────── */}
        <div className="sann-card" style={{ padding: 20, marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div>
              <h1 style={{ fontSize: 'var(--fs-display-sm)', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                {g.is_vip && <span style={{ color: 'var(--sann-terracotta)' }}>★</span>}
                {g.full_name}
              </h1>
              <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-small)', marginTop: 4 }}>
                ลูกค้าตั้งแต่ {fmt(g.created_at)}
                {s.stays > 0 && ` · เข้าพัก ${s.stays} ครั้ง · ${s.total_nights} คืน`}
              </div>
            </div>
            <button onClick={() => patch({ is_vip: !g.is_vip })} disabled={saving} style={{
              ...pill,
              background: g.is_vip ? 'var(--sann-terracotta)' : 'var(--sann-card)',
              border: `1px solid ${g.is_vip ? 'var(--sann-terracotta)' : 'var(--sann-line)'}`,
              color: g.is_vip ? '#fff' : 'var(--sann-ink)',
            }}>{g.is_vip ? '★ ลูกค้าคนสำคัญ' : '☆ ตั้งเป็นลูกค้าคนสำคัญ'}</button>
          </div>

          <div style={grid}>
            <Cell label="สัญชาติ" value={g.nationality} />
            <Cell label="เพศ" value={g.gender ? GENDER[g.gender] ?? g.gender : null} />
            <Cell label="วันเกิด" value={g.date_of_birth ? fmt(g.date_of_birth) : null} />
            <Cell label="เลขเอกสาร" value={g.passport_number} mono />
            <Cell label="โทรศัพท์" value={g.phone} mono />
            <Cell label="อีเมล" value={g.email} />
          </div>

          {twoDocs && (
            <div style={notice}>
              ⚠ ลูกค้าคนนี้เคยลงทะเบียนด้วยเอกสารมากกว่า 1 ใบ — {data.document_numbers.join(' · ')}
              <div style={{ fontSize: 'var(--fs-caption)', marginTop: 3, opacity: .85 }}>
                ปกติคือบัตรประชาชนครั้งหนึ่ง หนังสือเดินทางอีกครั้งหนึ่ง ทะเบียนแต่ละรอบเก็บเลขที่ยื่นจริงไว้ตามเดิม
              </div>
            </div>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16, alignItems: 'start' }}>
          {/* ── Favourites ─────────────────────────────────────────── */}
          <div className="sann-card" style={{ padding: 20 }}>
            <h2 style={h2}>Guest favourites</h2>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 12 }}>
              นับจากประวัติการเข้าพักจริง ไม่ได้กรอกไว้
            </div>
            {s.stays === 0 ? (
              <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>ยังไม่เคยเข้าพัก</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <Fav label="เตียง / ห้องที่ชอบ" value={f.unit ? f.unit.value : null}
                  note={f.unit ? `${f.unit.count} ใน ${s.stays} ครั้ง` : 'ยังไม่ซ้ำห้องเดิม'} />
                <Fav label="สาขาที่พักประจำ" value={f.property?.value ?? null}
                  note={f.property ? `${f.property.count} ครั้ง` : null} />
                <Fav label="ช่องทางที่จองบ่อย" value={f.books_via ? SOURCE[f.books_via.value] ?? f.books_via.value : null}
                  note={f.books_via ? `${f.books_via.count} ครั้ง` : null} />
                <Fav label="พักครั้งละ" value={f.usual_nights ? `${f.usual_nights} คืน` : null} note={null} />
                {f.repeated_requests.length > 0 && (
                  <Fav label="ขอประจำ" value={f.repeated_requests.map(r => `${r.request} (${r.times})`).join(', ')} note={null} />
                )}
              </div>
            )}

            <div style={{ borderTop: '1px solid var(--sann-line)', marginTop: 16, paddingTop: 14 }}>
              <label style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.04em' }}>
                บันทึกของพนักงาน
              </label>
              <textarea
                value={notes}
                onChange={e => { setNotes(e.target.value); setDirty(true) }}
                placeholder="เช่น ขอเตียงล่างเสมอ · ไม่เอาห้องติดบันได · มาคู่กับแฟนเสมอ"
                rows={3}
                style={{
                  width: '100%', marginTop: 6, padding: '10px 12px', fontSize: 'var(--fs-small)', lineHeight: 1.6,
                  borderRadius: 8, border: '1px solid var(--sann-line)', background: 'var(--sann-bg)',
                  color: 'var(--sann-ink)', fontFamily: 'inherit', resize: 'vertical', outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
              {dirty && (
                <button onClick={() => patch({ notes })} disabled={saving}
                  style={{ ...pill, marginTop: 8, background: 'var(--sann-terracotta)', border: 0, color: '#fff' }}>
                  {saving ? 'กำลังบันทึก…' : 'บันทึก'}
                </button>
              )}
            </div>
          </div>

          {/* ── Documents ──────────────────────────────────────────── */}
          <div className="sann-card" style={{ padding: 20 }}>
            <h2 style={h2}>บัตรประชาชน / หนังสือเดินทาง</h2>
            {data.documents.length === 0 ? (
              <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>ยังไม่มีเอกสารในระบบ</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {data.documents.map((d, i) => (
                  <div key={`${d.booking_id}-${i}`} style={{
                    display: 'flex', gap: 12, padding: 10, borderRadius: 10,
                    background: 'var(--sann-bg)', border: '1px solid var(--sann-line)',
                  }}>
                    {d.photo_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <a href={d.photo_url} target="_blank" rel="noreferrer">
                        <img src={d.photo_url} alt="" style={{ width: 74, height: 54, objectFit: 'cover', borderRadius: 6, display: 'block' }} />
                      </a>
                    ) : (
                      <div style={{ width: 74, height: 54, borderRadius: 6, background: 'var(--sann-line-2, #eee)', display: 'grid', placeItems: 'center', fontSize: 10, color: 'var(--sann-muted)' }}>ไม่มีรูป</div>
                    )}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 'var(--fs-small)' }}>{d.full_name ?? '—'}</div>
                      <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)' }}>{d.passport_number ?? '—'}</div>
                      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                        {d.document_type ? DOC[d.document_type] : '—'}
                        {d.nationality ? ` · ${d.nationality}` : ''}
                        {d.gender ? ` · ${GENDER[d.gender] ?? d.gender}` : ''}
                        {d.date_of_birth ? ` · เกิด ${fmt(d.date_of_birth)}` : ''}
                      </div>
                      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>
                        ยื่นเมื่อ {fmt(d.taken_on)}
                        {d.ref && <> · <Link href={`/admin/bookings/${d.booking_id}`} style={{ color: 'var(--sann-terracotta)', textDecoration: 'none', fontFamily: 'var(--ff-mono)' }}>{d.ref}</Link></>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* ── Stay history ─────────────────────────────────────────── */}
        <div className="sann-card" style={{ padding: 20, marginTop: 16 }}>
          <h2 style={h2}>ประวัติการเข้าพัก</h2>
          {s.stays > 0 && (
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 12 }}>
              ครั้งแรก {fmt(s.first_stay)} · ล่าสุดเช็คเอาต์ {fmt(s.last_checkout)} · รวม ฿{s.total_spent.toLocaleString()}
              {s.upcoming > 0 && ` · มีจองล่วงหน้า ${s.upcoming}`}
              {s.cancelled > 0 && ` · ยกเลิก ${s.cancelled}`}
            </div>
          )}
          {data.stays.length === 0 ? (
            <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>ยังไม่มีประวัติ</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', minWidth: 720, borderCollapse: 'collapse', fontSize: 'var(--fs-small)' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--sann-line)' }}>
                    {['การจอง', 'สาขา', 'ห้อง / เตียง', 'เข้า', 'ออก', 'คืน', 'ช่องทาง', 'ยอด', 'สถานะ'].map(h => (
                      <th key={h} style={th}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.stays.map((st, i) => {
                    const tone = STATUS[st.status] ?? { label: st.status, tone: 'var(--sann-muted)' }
                    return (
                      <tr key={st.id} style={{ borderBottom: i < data.stays.length - 1 ? '1px solid var(--sann-line)' : 'none' }}>
                        <td style={td}>
                          <Link href={`/admin/bookings/${st.id}`} style={{ color: 'var(--sann-terracotta)', textDecoration: 'none', fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)' }}>{st.ref}</Link>
                        </td>
                        <td style={{ ...td, color: 'var(--sann-muted)' }}>{st.property ?? '—'}</td>
                        <td style={{ ...td, fontWeight: 600 }}>{st.unit}</td>
                        <td style={td}>{fmt(st.check_in)}</td>
                        <td style={td}>{fmt(st.left_on ?? st.check_out)}</td>
                        <td style={td}>{st.nights ?? '—'}</td>
                        <td style={{ ...td, color: 'var(--sann-muted)' }}>{SOURCE[st.source ?? ''] ?? st.source ?? '—'}</td>
                        <td style={{ ...td, fontFamily: 'var(--ff-mono)' }}>฿{st.total.toLocaleString()}</td>
                        <td style={{ ...td, color: tone.tone, whiteSpace: 'nowrap' }}>{tone.label}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <MergePanel guest={g} onMerged={load} />
      </div>
    </>
  )
}

interface DupHit {
  id: string; full_name: string; phone: string | null; email: string | null
  nationality: string | null; passport_number: string | null; date_of_birth: string | null
  stays: number; lastStay: string | null; recent: { ref: string }[]
}

/**
 * Fold a duplicate record of this same person into this one.
 *
 * Starts already searched on this guest's name, because that is how the
 * duplicates are found — the same person keyed twice — and the desk should
 * see them without typing. Nothing is merged without a confirm that says what
 * moves and that it cannot be undone.
 */
function MergePanel({ guest, onMerged }: {
  guest: Profile['guest']; onMerged: () => void
}) {
  const guestId = guest.id, guestName = guest.full_name
  const [q, setQ] = useState(guestName)
  const [hits, setHits] = useState<(DupHit & { why: string | null })[] | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    const needle = q.trim()
    if (needle.length < 2) { setHits(null); return }
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/admin/guests/search?q=${encodeURIComponent(needle)}`)
        const j = await r.json()
        // Likely the same person first — those are what this panel is for.
        const rows = ((j.guests ?? []) as DupHit[]).filter(h => h.id !== guestId)
          .map(h => ({ ...h, why: likelySameGuest(guest, h) }))
        rows.sort((a, b) => Number(!!b.why) - Number(!!a.why))
        setHits(rows)
      } catch { setHits([]) }
    }, 300)
    return () => clearTimeout(t)
  }, [q, guest, guestId])

  async function merge(h: DupHit) {
    if (!confirm(
      `รวม "${h.full_name}" เข้ากับ "${guestName}"?\n\n` +
      `• การจองของรายชื่อนั้น ${h.stays} รายการ จะย้ายมาอยู่ที่นี่ พร้อมข้อมูลพาสปอร์ต\n` +
      '• ช่องที่ที่นี่ยังว่าง (โทร อีเมล พาสปอร์ต ฯลฯ) จะเติมจากรายชื่อนั้น — ของที่มีอยู่แล้วไม่ถูกทับ\n' +
      '• รายชื่อนั้นจะถูกลบ\n\n' +
      'ย้อนกลับไม่ได้ — ตรวจให้แน่ใจว่าเป็นคนเดียวกันจริง'
    )) return
    setBusyId(h.id); setMsg(null)
    try {
      const r = await fetch(`/api/admin/guests/${guestId}/merge`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: h.id }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setMsg('✗ ' + (j.error || 'รวมไม่สำเร็จ')); return }
      setMsg(j.warning ? '⚠ ' + j.warning : `✓ รวมแล้ว · ย้ายการจอง ${j.moved} รายการ`)
      setHits(hs => (hs ?? []).filter(x => x.id !== h.id))
      onMerged()
    } catch { setMsg('✗ เชื่อมต่อไม่สำเร็จ') } finally { setBusyId(null) }
  }

  return (
    <div className="sann-card" style={{ padding: 20, marginTop: 16 }}>
      <h2 style={h2}>รวมรายชื่อซ้ำ</h2>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 10, lineHeight: 1.6 }}>
        คนเดียวกันที่ถูกบันทึกไว้หลายรายการ — กดรวมเพื่อย้ายการจองและข้อมูลพาสปอร์ตมาไว้ที่นี่
        ตรวจเลขพาสปอร์ต วันเกิด หรือเบอร์โทรก่อน ชื่อซ้ำอาจเป็นคนละคน
      </div>
      <input value={q} onChange={e => setQ(e.target.value)}
        placeholder="ค้นชื่อ / โทร / อีเมล / เลขพาสปอร์ต"
        style={{ width: '100%', padding: '9px 12px', border: '1px solid var(--sann-line)', borderRadius: 8, fontFamily: 'inherit', fontSize: 'var(--fs-small)', background: 'var(--sann-bg)', color: 'var(--sann-ink)' }} />
      {msg && <div style={{ marginTop: 8, fontSize: 'var(--fs-caption)' }}>{msg}</div>}
      {hits && (
        hits.length === 0 ? (
          <div style={{ marginTop: 10, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>ไม่พบรายชื่ออื่นที่ตรงกัน</div>
        ) : (
          <div style={{ marginTop: 10, border: '1px solid var(--sann-line)', borderRadius: 9 }}>
            {hits.map((h, i) => (
              <div key={h.id} style={{
                display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap',
                padding: '10px 12px', borderTop: i ? '1px solid var(--sann-line)' : 'none',
              }}>
                <div style={{ minWidth: 0, flex: '1 1 220px' }}>
                  <Link href={`/admin/guests/${h.id}`} style={{ fontWeight: 600, fontSize: 'var(--fs-small)', color: 'var(--sann-ink)' }}>{h.full_name}</Link>
                  {h.why && (
                    <span style={{ marginLeft: 8, fontSize: 'var(--fs-caption)', fontWeight: 700, color: '#8A5A12', background: '#FDF3E3', padding: '1px 8px', borderRadius: 999 }}>
                      น่าจะคนเดียวกัน · {h.why}
                    </span>
                  )}
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2, lineHeight: 1.5 }}>
                    {[h.passport_number && `พาสปอร์ต ${h.passport_number}`, h.date_of_birth && `เกิด ${fmt(h.date_of_birth)}`,
                      h.phone, h.email, h.nationality].filter(Boolean).join(' · ') || 'ไม่มีข้อมูลติดต่อ'}
                  </div>
                  <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', marginTop: 2 }}>
                    {h.stays > 0 ? `เคยพัก ${h.stays} ครั้ง${h.recent?.length ? ` · ${h.recent.map(r => r.ref).join(', ')}` : ''}` : 'ยังไม่เคยเข้าพัก'}
                  </div>
                </div>
                <button onClick={() => merge(h)} disabled={!!busyId} className="sann-btn secondary"
                  style={{ padding: '6px 12px', whiteSpace: 'nowrap' }}>
                  {busyId === h.id ? '⏳ กำลังรวม…' : 'รวมเข้ามาที่นี่'}
                </button>
              </div>
            ))}
          </div>
        )
      )}
    </div>
  )
}

function Cell({ label, value, mono }: { label: string; value: string | null; mono?: boolean }) {
  return (
    <div>
      <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.04em' }}>{label}</div>
      <div style={{ fontSize: 'var(--fs-body)', marginTop: 2, fontFamily: mono ? 'var(--ff-mono)' : 'inherit', wordBreak: 'break-word' }}>{value || '—'}</div>
    </div>
  )
}

function Fav({ label, value, note }: { label: string; value: string | null; note: string | null }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}>
      <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', whiteSpace: 'nowrap' }}>{label}</span>
      <span style={{ textAlign: 'right' }}>
        <span style={{ fontSize: 'var(--fs-small)', fontWeight: 600 }}>{value || '—'}</span>
        {note && <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', display: 'block' }}>{note}</span>}
      </span>
    </div>
  )
}

const h2: React.CSSProperties = { fontSize: 'var(--fs-body)', margin: '0 0 2px' }
const grid: React.CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
  gap: 14, marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--sann-line)',
}
const th: React.CSSProperties = {
  padding: '9px 12px', textAlign: 'left', fontWeight: 600, color: 'var(--sann-muted)',
  fontSize: 'var(--fs-caption)', letterSpacing: '.04em', textTransform: 'uppercase', whiteSpace: 'nowrap',
}
const td: React.CSSProperties = { padding: '10px 12px', whiteSpace: 'nowrap' }
const pill: React.CSSProperties = {
  padding: '8px 14px', borderRadius: 999, fontSize: 'var(--fs-caption)', cursor: 'pointer', fontFamily: 'inherit',
}
const backBtn: React.CSSProperties = {
  background: 'none', border: 0, color: 'var(--sann-muted)', fontSize: 'var(--fs-small)',
  cursor: 'pointer', padding: '4px 0', marginBottom: 12, fontFamily: 'inherit',
}
const notice: React.CSSProperties = {
  marginTop: 14, padding: '10px 13px', borderRadius: 10, fontSize: 'var(--fs-caption)', lineHeight: 1.6,
  background: '#FEF8F0', border: '1px solid #EEDCC4', color: '#7A5520',
}
