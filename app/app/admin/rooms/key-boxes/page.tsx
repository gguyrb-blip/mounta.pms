'use client'
// Admin → Rooms → Key boxes.
//
// This screen exists to be carried down a corridor. It draws a month's
// combinations, prints them big enough to read off a phone while turning a
// dial, and only writes them live once somebody says the dials are turned.
import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useAdminProperty, AdminTopbar } from '../../admin-shell'

interface Box { kind: 'bed' | 'room'; id: string; label: string; name: string; current: string | null }
interface Code { kind: string; id: string; label: string; name: string; previous: string | null; code: string }
interface Rotation { id: string; month: string; codes: Code[]; generated_at: string | null; applied_at: string | null }
interface InHouse { ref: string; guest: string | null; box: string | null; out: string }
interface Payload {
  boxes: Box[]
  pending: Rotation | null
  lastApplied: Rotation | null
  history: { month: string; applied_at: string | null }[]
  inHouse: InHouse[]
  thisMonth: string
  suggestedMonth: string
}

const monthName = (m: string) =>
  new Date(m + '-01T00:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
const when = (s: string | null) => s ? new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—'

export default function KeyBoxesPage() {
  const { activeId, activeProperty } = useAdminProperty()
  const [data, setData] = useState<Payload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [reveal, setReveal] = useState(false)
  const [confirmApply, setConfirmApply] = useState(false)

  const load = useCallback(async () => {
    if (!activeId) return
    setLoading(true); setError(null)
    try {
      const r = await fetch(`/api/admin/key-boxes?property_id=${activeId}`)
      const j = await r.json()
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`)
      setData(j)
    } catch (e) { setError(e instanceof Error ? e.message : 'could not load') }
    finally { setLoading(false) }
  }, [activeId])

  useEffect(() => { load() }, [load])
  // A code on screen is a code over a shoulder. It hides again whenever the
  // page reloads or the property changes.
  useEffect(() => { setReveal(false); setConfirmApply(false) }, [activeId, data?.pending?.id])

  async function act(method: 'POST' | 'PUT' | 'DELETE', month: string, label: string) {
    if (!activeId) return
    setBusy(label); setError(null)
    try {
      const url = method === 'DELETE'
        ? `/api/admin/key-boxes?property_id=${activeId}&month=${month}`
        : '/api/admin/key-boxes'
      const r = await fetch(url, {
        method,
        headers: method === 'DELETE' ? undefined : { 'content-type': 'application/json' },
        body: method === 'DELETE' ? undefined : JSON.stringify({ property_id: activeId, month }),
      })
      const j = await r.json().catch(() => null)
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`)
      setConfirmApply(false)
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : 'failed') }
    finally { setBusy(null) }
  }

  const pending = data?.pending ?? null
  const boxes = data?.boxes ?? []

  return (
    <>
      <AdminTopbar breadcrumb={{ property: activeProperty?.name, current: 'Key boxes' }} />
      <div className="admin-content" style={{ maxWidth: 820 }}>

        <div style={card}>
          <div style={eb}>Key box combinations <span style={th}>รหัสกล่องกุญแจ</span></div>
          <div style={sub}>
            One combination per box, drawn at random and changed once a month.
            <br /><span style={th}>รหัสกล่องละหนึ่งชุด สุ่มใหม่ทุกเดือน</span>
          </div>
          <div style={{ ...sub, marginTop: 8 }}>
            <Link href="/admin/rooms" style={{ color: 'var(--sann-terracotta)' }}>← Rooms</Link>
          </div>
        </div>

        {error && (
          <div style={{ ...card, borderColor: 'var(--sann-danger)', fontSize: 'var(--fs-small)' }}>
            <div style={{ fontWeight: 600, color: 'var(--sann-danger)', marginBottom: 6 }}>Could not load the key boxes</div>
            <div style={{ ...fm, fontSize: 'var(--fs-caption)', marginBottom: /does not exist/i.test(error) ? 10 : 0 }}>{error}</div>
            {/does not exist/i.test(error) && (
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.6 }}>
                Migration <b>077_key_box_rotations</b> has not been run yet — open Supabase → SQL Editor and run it.
                <b> Nothing is broken</b>: the boxes still open with the codes they have.
                <span style={{ ...th, display: 'block', marginTop: 4 }}>
                  ยังไม่ได้รัน migration 077 · กล่องยังเปิดด้วยรหัสเดิมได้ตามปกติ
                </span>
              </div>
            )}
          </div>
        )}
        {loading && <div style={{ ...card, color: 'var(--sann-muted)' }}>Loading…</div>}

        {!loading && boxes.length === 0 && (
          <div style={{ ...card, color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>
            {activeProperty?.name ?? 'This property'} has no key boxes. Dorm beds use their bed number; a private
            room needs a box number set in <Link href="/admin/rooms" style={{ color: 'var(--sann-terracotta)' }}>Rooms</Link> first.
          </div>
        )}

        {!loading && boxes.length > 0 && data && (
          <>
            {/* Live codes. */}
            <div style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <div>
                  <div style={eb}>In use now <span style={th}>ใช้อยู่ตอนนี้</span></div>
                  <div style={sub}>
                    {data.lastApplied
                      ? <>Set for {monthName(data.lastApplied.month)} · applied {when(data.lastApplied.applied_at)}</>
                      : <>Never rotated — these are the codes that were entered by hand</>}
                  </div>
                </div>
                <button onClick={() => setReveal(r => !r)} style={ghost}>
                  {reveal ? 'Hide codes' : 'Show codes'} <span style={th}>{reveal ? 'ซ่อน' : 'แสดง'}</span>
                </button>
              </div>
              <div style={grid}>
                {boxes.map(b => (
                  <div key={b.id} style={boxCard}>
                    <div style={boxLabel}>{b.label}</div>
                    <div style={codeText}>{reveal ? (b.current ?? '—') : '••••'}</div>
                    <div style={boxName}>{b.name}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Who would be locked out. */}
            {data.inHouse.length > 0 && (
              <div style={warn}>
                <span style={{ fontSize: 15, lineHeight: 1.3 }}>⚠</span>
                <div>
                  <b>{data.inHouse.length} guest{data.inHouse.length > 1 ? 's are' : ' is'} in house right now</b>, with
                  belongings behind these dials. Changing a combination under them means their old code stops working —
                  tell them, or wait until after they check out. Their Stay Pass always shows the current code, so
                  pointing them back at the link is the quickest fix.
                  <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 3 }}>
                    {data.inHouse.map(g => (
                      <div key={g.ref} style={{ fontSize: 'var(--fs-caption)' }}>
                        <b style={fm}>Box {g.box}</b> · {g.guest ?? g.ref} · out {g.out}
                      </div>
                    ))}
                  </div>
                  <div style={{ ...th, marginTop: 6, display: 'block' }}>
                    มีลูกค้าพักอยู่ {data.inHouse.length} คน ของยังอยู่ในกล่อง ถ้าเปลี่ยนรหัสตอนนี้รหัสเดิมของเขาจะใช้ไม่ได้
                    ให้แจ้งลูกค้า หรือรอจนเช็คเอาท์ก่อน
                  </div>
                </div>
              </div>
            )}

            {/* Draw / carry / apply. */}
            <div style={card}>
              <div style={eb}>Next rotation <span style={th}>ชุดถัดไป</span></div>
              {!pending ? (
                <>
                  <div style={sub}>
                    Draw a new set for {monthName(data.suggestedMonth)}. Nothing changes until you apply it.
                    <br /><span style={th}>สุ่มชุดใหม่สำหรับเดือน {monthName(data.suggestedMonth)} · ยังไม่มีผลจนกว่าจะกดนำไปใช้</span>
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                    <button onClick={() => act('POST', data.suggestedMonth, 'draw')} disabled={busy === 'draw'} style={primary}>
                      {busy === 'draw' ? 'Drawing…' : `Draw codes for ${monthName(data.suggestedMonth)}`}
                    </button>
                    <button onClick={() => act('POST', data.thisMonth, 'draw-now')} disabled={busy === 'draw-now'} style={ghost}>
                      {busy === 'draw-now' ? 'Drawing…' : `This month instead`}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div style={sub}>
                    Drawn for <b>{monthName(pending.month)}</b> on {when(pending.generated_at)} · <b>not applied yet</b>.
                    The boxes still open with the old codes.
                    <br /><span style={th}>ยังไม่ได้นำไปใช้ กล่องยังเปิดด้วยรหัสเดิม</span>
                  </div>

                  <div style={{ ...eb, marginTop: 14 }}>Set these on the boxes <span style={th}>ตั้งรหัสตามนี้</span></div>
                  <div style={grid}>
                    {pending.codes.map(c => (
                      <div key={c.id} style={{ ...boxCard, borderColor: 'var(--sann-terracotta)' }}>
                        <div style={boxLabel}>{c.label}</div>
                        <div style={{ ...codeText, color: 'var(--sann-terracotta)' }}>{c.code}</div>
                        <div style={boxName}>{c.name}</div>
                        <div style={{ ...boxName, opacity: .7 }}>was {c.previous ?? '—'}</div>
                      </div>
                    ))}
                  </div>

                  <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap', alignItems: 'center' }}>
                    {!confirmApply ? (
                      <>
                        <button onClick={() => setConfirmApply(true)} style={primary}>
                          I have set the boxes — apply <span style={th}>ตั้งแล้ว นำไปใช้</span>
                        </button>
                        <button onClick={() => act('POST', pending.month, 'redraw')} disabled={busy === 'redraw'} style={ghost}>
                          {busy === 'redraw' ? 'Drawing…' : 'Draw again'}
                        </button>
                        <button onClick={() => act('DELETE', pending.month, 'discard')} disabled={busy === 'discard'} style={ghost}>
                          {busy === 'discard' ? 'Discarding…' : 'Discard'}
                        </button>
                      </>
                    ) : (
                      <>
                        <span style={{ fontSize: 'var(--fs-small)', flex: '1 1 260px' }}>
                          This replaces the codes every guest sees. Only press it once the dials are actually turned.
                          <span style={{ ...th, display: 'block' }}>กดเมื่อหมุนรหัสที่กล่องจริงเรียบร้อยแล้วเท่านั้น</span>
                        </span>
                        <button onClick={() => act('PUT', pending.month, 'apply')} disabled={busy === 'apply'} style={danger}>
                          {busy === 'apply' ? 'Applying…' : 'Yes, apply now'}
                        </button>
                        <button onClick={() => setConfirmApply(false)} style={ghost}>Cancel</button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>

            {data.history.length > 0 && (
              <div style={card}>
                <div style={eb}>Rotation history <span style={th}>ประวัติการเปลี่ยน</span></div>
                <div style={{ ...sub, marginTop: 6 }}>
                  {data.history.map(h => (
                    <div key={h.month} style={{ fontSize: 'var(--fs-caption)' }}>{monthName(h.month)} · applied {when(h.applied_at)}</div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </>
  )
}

const card: React.CSSProperties = {
  background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 12, padding: 15,
}
const eb: React.CSSProperties = {
  fontSize: 'var(--fs-micro)', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--sann-muted)', fontWeight: 600,
}
const th: React.CSSProperties = {
  color: 'var(--sann-muted)', fontWeight: 400, letterSpacing: 0, textTransform: 'none', fontSize: '.92em',
}
const sub: React.CSSProperties = { color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)', marginTop: 3, lineHeight: 1.55 }
const fm: React.CSSProperties = { fontFamily: 'var(--ff-mono)', fontVariantNumeric: 'tabular-nums' }
const grid: React.CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(104px,1fr))', gap: 8, marginTop: 12,
}
const boxCard: React.CSSProperties = {
  border: '1px solid var(--sann-line)', borderRadius: 10, padding: '10px 8px', textAlign: 'center',
}
const boxLabel: React.CSSProperties = { ...fm, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 600 }
// Big enough to read off a phone at arm's length while turning a dial.
const codeText: React.CSSProperties = { ...fm, fontSize: 'var(--fs-display-sm)', fontWeight: 600, letterSpacing: '.06em', margin: '3px 0 2px' }
const boxName: React.CSSProperties = { fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', lineHeight: 1.3 }
const warn: React.CSSProperties = {
  display: 'flex', gap: 10, alignItems: 'flex-start', borderRadius: 12, padding: '12px 14px',
  fontSize: 'var(--fs-caption)', lineHeight: 1.55,
  background: 'color-mix(in srgb, #a9761c 12%, transparent)',
  border: '1px solid color-mix(in srgb, #a9761c 45%, transparent)',
}
const btn: React.CSSProperties = {
  font: 'inherit', fontWeight: 600, fontSize: 'var(--fs-small)', cursor: 'pointer', padding: '9px 16px', borderRadius: 9,
}
const primary: React.CSSProperties = { ...btn, border: '1px solid var(--sann-terracotta)', background: 'var(--sann-terracotta)', color: '#fff' }
const danger: React.CSSProperties = { ...btn, border: '1px solid var(--sann-danger)', background: 'var(--sann-danger)', color: '#fff' }
const ghost: React.CSSProperties = { ...btn, border: '1px solid var(--sann-line)', background: 'transparent', color: 'var(--sann-ink)' }
