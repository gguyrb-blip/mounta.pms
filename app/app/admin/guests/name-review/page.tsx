'use client'
// Admin → Guests → Name review.
//
// One card per disagreement, with the two names side by side and the card photo
// to settle it. The ID document wins by house rule, so "Use the ID card name"
// is the primary button — but the record is kept on the other side, because the
// card is sometimes the thing that is wrong: the OCR reads an email address off
// a form, or the wrong photo was attached to the booking.
//
// Everything lib/guest-identity could decide on its own has already been done.
// What reaches this page is what it refused, which is why every row here needs
// eyes rather than a "fix all" button — one of these is two different people,
// and a bulk apply would bury that.
import React, { useEffect, useState } from 'react'

interface Item {
  bookingId: string; bookingRef: string; status: string; source: string | null
  checkIn: string; cardName: string; recordName: string
  cardId: string | null; recordId: string | null; idMatch: boolean
  photo: string | null; cardWarning: string | null; sharedBookings: number
}

const card: React.CSSProperties = {
  background: 'var(--sann-card)', border: '1px solid var(--sann-line)',
  borderRadius: 14, padding: 18, display: 'flex', flexDirection: 'column', gap: 14,
}
const btn: React.CSSProperties = {
  padding: '9px 16px', borderRadius: 999, fontSize: 'var(--fs-small)', fontWeight: 600,
  cursor: 'pointer', border: '1px solid var(--sann-line)', background: 'var(--sann-card)',
}

export default function NameReviewPage() {
  const [items, setItems] = useState<Item[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [done, setDone] = useState<Record<string, string>>({})
  const [toast, setToast] = useState('')

  const load = () => {
    setLoading(true)
    fetch('/api/admin/guests/name-review')
      .then(r => r.json())
      .then(d => setItems(d.items ?? []))
      .catch(() => setItems([]))
      .finally(() => setLoading(false))
  }
  useEffect(load, [])

  async function settle(it: Item, action: 'use_card' | 'keep_record') {
    setBusy(it.bookingId)
    try {
      const r = await fetch('/api/admin/guests/name-review', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId: it.bookingId, action }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setToast('✗ ' + (j.error || 'ไม่สำเร็จ')); return }
      setDone(d => ({ ...d, [it.bookingId]: action }))
      setToast(action === 'use_card' ? `✓ ${it.bookingRef} → ${it.cardName}` : `✓ ${it.bookingRef} · คงชื่อเดิมไว้`)
    } finally {
      setBusy(null)
      setTimeout(() => setToast(''), 3500)
    }
  }

  const left = items.filter(i => !done[i.bookingId])

  return (
    <div style={{ padding: 24, maxWidth: 860, margin: '0 auto' }}>
      <h1 style={{ fontSize: 'var(--fs-title)', fontWeight: 700, margin: 0 }}>ตรวจชื่อที่ไม่ตรงกับบัตร</h1>
      <p style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)', lineHeight: 1.7, margin: '8px 0 20px' }}>
        ชื่อในบัตร/พาสปอร์ตไม่ตรงกับชื่อใน Guest information และระบบตัดสินเองไม่ได้ —
        รายการที่ตัดสินได้แล้วถูกแก้ไปโดยอัตโนมัติ เหลือเฉพาะที่ต้องใช้สายตา
        <br />
        <strong>หลักคือยึดชื่อตามบัตร</strong> เว้นแต่บัตรจะเป็นฝ่ายผิดเอง เช่น อ่านผิดหรือแนบรูปผิดใบ
      </p>

      {toast && (
        <div style={{ position: 'sticky', top: 12, zIndex: 5, marginBottom: 14, padding: '10px 14px', borderRadius: 10, background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', fontSize: 'var(--fs-small)' }}>
          {toast}
        </div>
      )}

      {loading ? <div style={{ color: 'var(--sann-muted)' }}>กำลังโหลด…</div>
        : !left.length ? (
          <div style={{ ...card, alignItems: 'center', textAlign: 'center', color: 'var(--sann-muted)' }}>
            <div style={{ fontSize: 30 }}>✓</div>
            <div>ไม่มีรายการค้างแล้ว</div>
          </div>
        ) : (
          <>
            <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)', marginBottom: 12 }}>
              เหลือ {left.length} รายการ
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {left.map(it => (
                <div key={it.bookingId} style={card}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>
                      <a href={`/admin/bookings/${it.bookingId}`} style={{ color: 'var(--sann-terracotta)', fontWeight: 600 }}>{it.bookingRef}</a>
                      {' · '}{it.status}{it.source ? ` · ${it.source}` : ''}{' · '}เข้าพัก {it.checkIn}
                    </div>
                    <div style={{ fontSize: 'var(--fs-caption)', color: it.idMatch ? 'var(--sann-success)' : 'var(--sann-muted)' }}>
                      {it.idMatch ? 'เลขบัตรตรงกัน' : 'เลขบัตรไม่ตรง/ไม่มี'}
                    </div>
                  </div>

                  {it.cardWarning && (
                    <div style={{ fontSize: 'var(--fs-caption)', color: '#B45309', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 8, padding: '8px 12px' }}>
                      ⚠ ชื่อในบัตรน่าสงสัย: {it.cardWarning} — ควรเลือก “คงชื่อเดิม” แล้วไปแก้ที่บัตรแทน
                    </div>
                  )}
                  {it.sharedBookings > 1 && (
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                      ℹ ผู้เข้าพักรายนี้ผูกกับ {it.sharedBookings} การจอง — การแก้ชื่อจะมีผลกับทุกใบ
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <div style={{ background: 'var(--sann-bg-2)', borderRadius: 10, padding: 12 }}>
                      <div style={{ fontSize: 'var(--fs-caption)', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--sann-muted)' }}>ชื่อตามบัตร</div>
                      <div style={{ fontSize: 'var(--fs-body)', fontWeight: 600, marginTop: 4 }}>{it.cardName}</div>
                      {it.cardId && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontFamily: 'var(--ff-mono)', marginTop: 2 }}>{it.cardId}</div>}
                    </div>
                    <div style={{ background: 'var(--sann-bg-2)', borderRadius: 10, padding: 12 }}>
                      <div style={{ fontSize: 'var(--fs-caption)', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--sann-muted)' }}>ชื่อในระบบตอนนี้</div>
                      <div style={{ fontSize: 'var(--fs-body)', fontWeight: 600, marginTop: 4 }}>{it.recordName}</div>
                      {it.recordId && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontFamily: 'var(--ff-mono)', marginTop: 2 }}>{it.recordId}</div>}
                    </div>
                  </div>

                  {/* The photo is what actually settles it, so it is on the page
                      rather than one click away on the booking. */}
                  {it.photo && (
                    <details>
                      <summary style={{ cursor: 'pointer', fontSize: 'var(--fs-caption)', color: 'var(--sann-terracotta)', fontWeight: 600 }}>
                        ดูรูปบัตร ▾
                      </summary>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={it.photo} alt="ID document"
                        style={{ marginTop: 10, maxWidth: '100%', borderRadius: 10, border: '1px solid var(--sann-line)' }} />
                    </details>
                  )}

                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <button disabled={busy === it.bookingId}
                      onClick={() => settle(it, 'use_card')}
                      style={{ ...btn, background: 'var(--sann-terracotta)', color: '#fff', borderColor: 'transparent' }}>
                      {busy === it.bookingId ? '…' : 'ใช้ชื่อตามบัตร'}
                    </button>
                    <button disabled={busy === it.bookingId}
                      onClick={() => settle(it, 'keep_record')} style={btn}>
                      คงชื่อเดิม
                    </button>
                    <a href={`/admin/bookings/${it.bookingId}`} target="_blank" rel="noreferrer"
                      style={{ ...btn, textDecoration: 'none', color: 'var(--sann-ink)', display: 'inline-block' }}>
                      เปิดการจอง ↗
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
    </div>
  )
}
