'use client'
// The 15:00 check-out reminder.
//
// Check-out is the only daily task whose deadline belongs to somebody else:
// the next guest arrives at 15:00 and the room has to be empty and made up by
// then. A departure nobody pressed looks identical to one that is simply not
// due yet — the card reads Expect Departure all day — so the room stays out of
// housekeeping's queue until an arriving guest is standing at the desk.
//
// Hence a dialog rather than a badge. It is the one moment in the day worth
// interrupting for, and only from 15:00, because before then nothing is late.
//
// It must not become wallpaper. Dismissal is remembered per property-day and
// per hour, so closing it silences it for the rest of that hour and it returns
// at the top of the next one while the rooms are still open. Solve them all
// and it stops on its own.
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

/** When the next guest can arrive, and therefore when a departure is late. */
const ALERT_FROM_HOUR = 15

interface Pending {
  id: string
  ref: string
  guest: string
  property: string
  property_id: string
  unit: string
  check_out: string
  days_late: number
  balance: number
}

const bkkParts = () => {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok', hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
  }).formatToParts(new Date())
  const g = (t: string) => f.find(p => p.type === t)?.value ?? ''
  return { date: `${g('year')}-${g('month')}-${g('day')}`, hour: Number(g('hour')) }
}

export default function PendingCheckoutAlert() {
  const router = useRouter()
  const [rows, setRows] = useState<Pending[]>([])
  const [open, setOpen] = useState(false)

  const check = useCallback(async () => {
    const { date, hour } = bkkParts()
    if (hour < ALERT_FROM_HOUR) { setOpen(false); return }
    try {
      const r = await fetch('/api/admin/pending-checkouts')
      if (!r.ok) return
      const j = await r.json()
      const list: Pending[] = j.bookings ?? []
      setRows(list)
      if (!list.length) { setOpen(false); return }
      // Keyed on the hour as well as the day: a dismissal is "not now", not
      // "not today", and the rooms are still open at the top of the next hour.
      const key = `pending_checkout_dismissed_${date}_${hour}`
      if (localStorage.getItem(key) !== '1') setOpen(true)
    } catch { /* a reminder that cannot load is not worth an error */ }
  }, [])

  useEffect(() => {
    void check()
    // Re-checks so the dialog can appear on a screen that was left open across
    // 15:00, and disappear once the last room is closed from somewhere else.
    // Skipped while the tab is in the background: an admin screen left open on
    // a desk all night was asking the server every five minutes for nobody.
    const t = setInterval(() => { if (!document.hidden) void check() }, 5 * 60 * 1000)
    return () => clearInterval(t)
  }, [check])

  /**
   * Close, and remember it for the rest of this hour.
   *
   * Every way out of the dialog goes through here, including the ones that
   * navigate. Closing without recording it meant the five-minute re-check
   * reopened the dialog a few minutes later — on top of the very screen it had
   * just sent the user to, while they were working the list it was nagging
   * about.
   */
  function dismiss(go?: string) {
    const { date, hour } = bkkParts()
    try { localStorage.setItem(`pending_checkout_dismissed_${date}_${hour}`, '1') } catch { /* private mode */ }
    setOpen(false)
    if (go) router.push(go)
  }

  if (!open || !rows.length) return null

  const overdue = rows.filter(r => r.days_late > 0).length
  const owing = rows.filter(r => r.balance > 0.005)

  return (
    <div
      role="dialog" aria-modal="true" aria-label="Pending check-outs"
      onClick={() => dismiss()}
      style={{
        position: 'fixed', inset: 0, zIndex: 200, display: 'flex',
        alignItems: 'center', justifyContent: 'center', padding: 16,
        background: 'rgba(28,22,18,.55)', backdropFilter: 'blur(2px)',
      }}>
      <div onClick={e => e.stopPropagation()} style={{
        width: '100%', maxWidth: 460, maxHeight: '85vh', overflowY: 'auto',
        background: 'var(--sann-card, #fff)', borderRadius: 16,
        border: '1px solid var(--sann-line, #E5DED4)',
        boxShadow: '0 24px 60px rgba(0,0,0,.28)',
      }}>
        <div style={{ padding: '18px 20px 14px', borderBottom: '1px solid var(--sann-line, #E5DED4)' }}>
          <div style={{ fontSize: 'var(--fs-body)', fontWeight: 700, color: '#B45309', display: 'flex', alignItems: 'center', gap: 8 }}>
            ⏰ ยังมีห้องค้าง Check out
          </div>
          <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted, #8B8178)', marginTop: 6, lineHeight: 1.6 }}>
            ตอนนี้เลย 15:00 น. แล้ว — เวลาที่แขกใหม่เข้าพักได้
            <br />
            ยังมี <b style={{ color: 'var(--sann-ink, #2B2118)' }}>{rows.length} ห้อง</b> ที่ยังไม่ได้กดเช็คเอาต์
            {overdue > 0 && <> · <b style={{ color: '#B91C1C' }}>{overdue} ห้องเลยกำหนดมาแล้ว</b></>}
          </div>
        </div>

        <ul style={{ listStyle: 'none', margin: 0, padding: 8 }}>
          {rows.map(r => (
            <li key={r.id}>
              <button
                onClick={() => dismiss(`/admin/bookings/${r.id}`)}
                style={{
                  display: 'flex', gap: 10, alignItems: 'center', width: '100%',
                  padding: '10px 12px', border: 0, borderRadius: 10, cursor: 'pointer',
                  background: 'transparent', textAlign: 'left', font: 'inherit',
                }}>
                <span style={{
                  minWidth: 44, fontWeight: 700, fontSize: 'var(--fs-body)',
                  color: r.days_late > 0 ? '#B91C1C' : 'var(--sann-ink, #2B2118)',
                }}>{r.unit}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 'var(--fs-small)', color: 'var(--sann-ink, #2B2118)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {r.guest}
                  </span>
                  <span style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted, #8B8178)', marginTop: 2 }}>
                    {r.ref} · ออก {r.check_out}
                    {r.days_late > 0 && <span style={{ color: '#B91C1C', fontWeight: 700 }}> · เลย {r.days_late} วัน</span>}
                  </span>
                </span>
                {/* Why it is probably still open: the folio gate refuses a
                    check-out with money outstanding, so this row needs the
                    cashier before anyone can press the button. */}
                {r.balance > 0.005 && (
                  <span style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: '#B91C1C', whiteSpace: 'nowrap' }}>
                    ค้าง ฿{r.balance.toLocaleString()}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>

        {owing.length > 0 && (
          <div style={{ margin: '0 12px 10px', padding: '9px 12px', borderRadius: 10, background: '#FEF2F2', border: '1px solid #FECACA', fontSize: 'var(--fs-caption)', color: '#991B1B', lineHeight: 1.6 }}>
            {owing.length} ห้องมียอดค้างชำระ — ระบบจะไม่ให้เช็คเอาต์จนกว่าจะตัดจ่ายใน Cashier ให้ครบก่อน
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, padding: '12px 16px 16px', borderTop: '1px solid var(--sann-line, #E5DED4)' }}>
          <button onClick={() => dismiss('/admin/room-board')}
            className="sann-btn"
            style={{ flex: 1, padding: '10px 14px', borderRadius: 10, fontSize: 'var(--fs-small)', fontWeight: 600, cursor: 'pointer' }}>
            ไปที่ Room Board
          </button>
          <button onClick={() => dismiss()} className="sann-btn secondary"
            style={{ padding: '10px 16px', borderRadius: 10, fontSize: 'var(--fs-small)', cursor: 'pointer' }}>
            ไว้ก่อน
          </button>
        </div>
      </div>
    </div>
  )
}
