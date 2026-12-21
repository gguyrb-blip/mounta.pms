'use client'
// components/room-cards — free rooms as cards a guest can swipe through in
// Sasani's chat: the room's own photo, what is in it, the price and the total,
// and one button.
//
// Used by both chats on /stay — the guided walk-in (pick a room) and the
// question chat (when she checks what is free). Self-contained on purpose:
// stay-chat-ui and sasani-chat already import each other one way, and a card
// both of them draw must not close that into a circle.
//
// What a card never shows is how many are left. "3 beds left" tells anyone
// reading the page how full the hostel is, and that is ours to know — the
// walk-in screen stopped showing its bed grid for the same reason.
//
// Photos are the shrunk JPEGs from Admin → Rooms (~100 KB each). A card loads
// its cover only; the rest load when the guest opens the photos.
import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ROOM_AMENITIES } from '@/lib/room-amenities'

export interface RoomCardData {
  key: string
  title: string
  /** One word on the photo: "ห้องน้ำในตัว", "ผู้ชายเท่านั้น". */
  tag?: string | null
  /** Who it sleeps, and the bed if staff wrote one. */
  sub: string
  photos: string[]
  amenities: string[]
  /** The big number — a night, or a bed for a night. */
  price: string
  /** What the number is, and the stay's total. */
  priceNote: string
  button: string
  onChoose: () => void
  disabled?: boolean
}

type L = 'th' | 'en' | 'zh'
const norm = (lang: string): L => {
  const l = String(lang).toLowerCase()
  return l === 'th' ? 'th' : l === 'zh' ? 'zh' : 'en'
}

// The ones a guest decides on come first; four fit on a card.
const PRIORITY = ['aircon', 'wifi', 'private_bathroom', 'shared_bathroom', 'locker', 'fridge', 'tv', 'hot_shower',
  'reading_light', 'power_socket', 'desk', 'wardrobe', 'towel', 'linen', 'window', 'balcony', 'kettle', 'hairdryer']

const ICON: Record<string, string> = {
  aircon: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5',
  wifi: 'M2 9a16 16 0 0 1 20 0M5 12.5a11 11 0 0 1 14 0M8 16a6 6 0 0 1 8 0M12 19.5h.01',
  private_bathroom: 'M5 21V6a3 3 0 0 1 6 0M10 10h8M11 10a3.5 3.5 0 0 1 6 0M12 14v1M14.5 14v1M17 14v1M12 17.5v1M14.5 17.5v1M17 17.5v1',
  shared_bathroom: 'M5 21V6a3 3 0 0 1 6 0M10 10h8M11 10a3.5 3.5 0 0 1 6 0M12 14v1M14.5 14v1M17 14v1M12 17.5v1M14.5 17.5v1M17 17.5v1',
  hot_shower: 'M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 .3 2 1.5 3 2.5 3 0-3-1-5 0-8Z',
  locker: 'M5 11h14v9.5H5zM8 11V8a4 4 0 0 1 8 0v3M12 15v2',
  towel: 'M6 4h12v16H6zM6 9h12M10 13h4',
  linen: 'M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7M3 14h18M3 18v2M21 18v2M6 9V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2',
  fridge: 'M6 3h12v18H6zM6 10h12M9 6v2M9 13v3',
  tv: 'M3 6h18v11H3zM8 21h8',
  desk: 'M3 8h18M5 8v12M19 8v12M5 13h6',
  wardrobe: 'M5 3h14v18H5zM12 3v18M10 11v2M14 11v2',
  reading_light: 'M9 3h6l3 7H6zM12 10v8M8 21h8',
  power_socket: 'M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0zM12 16v5',
  window: 'M4 4h16v16H4zM12 4v16M4 12h16',
  balcony: 'M12 4v2M12 18v2M4 12h2M18 12h2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  kettle: 'M6 9h11l-1 11H7zM17 11h2a2 2 0 0 1 0 4h-2.5M9 9V6a3 3 0 0 1 6 0v3',
  hairdryer: 'M3 9h12a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3M3 12h9',
}

function AmenityIcon({ k, label }: { k: string; label: string }) {
  return (
    <span title={label} aria-label={label} role="img" style={{ display: 'inline-grid', placeItems: 'center' }}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={ICON[k] ?? 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z'} />
      </svg>
    </span>
  )
}

/** All of a room's photos, full screen, swiped sideways. */
function PhotoViewer({ photos, title, start, onClose, closeLabel }: {
  photos: string[]; title: string; start: number; onClose: () => void; closeLabel: string
}) {
  const rail = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(start)
  useEffect(() => {
    const el = rail.current
    if (el) el.scrollLeft = start * el.clientWidth
  }, [start])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div role="dialog" aria-modal="true" aria-label={title}
      style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'rgba(20,14,10,.94)', display: 'flex', flexDirection: 'column', color: '#fff' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px' }}>
        <div style={{ flex: 1, minWidth: 0, fontWeight: 600, fontSize: 'var(--fs-body)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</div>
        <span style={{ fontSize: 'var(--fs-caption)', opacity: .8, fontFamily: 'var(--ff-mono)' }}>{at + 1}/{photos.length}</span>
        <button type="button" onClick={onClose} aria-label={closeLabel}
          style={{ width: 38, height: 38, borderRadius: '50%', border: '1px solid rgba(255,255,255,.3)', background: 'transparent', color: '#fff', fontSize: 18, cursor: 'pointer' }}>✕</button>
      </div>
      <div ref={rail} onScroll={e => { const el = e.currentTarget; setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))) }}
        style={{ flex: 1, minHeight: 0, display: 'flex', overflowX: 'auto', scrollSnapType: 'x mandatory', scrollbarWidth: 'none' }}>
        {photos.map((src, n) => (
          <div key={src + n} style={{ flex: 'none', width: '100%', height: '100%', scrollSnapAlign: 'center', display: 'grid', placeItems: 'center', padding: '0 8px', boxSizing: 'border-box' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="" loading="lazy" decoding="async" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 8 }} />
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 5, justifyContent: 'center', padding: '14px 0 calc(18px + env(safe-area-inset-bottom, 0px))' }}>
        {photos.map((_, n) => (
          <span key={n} style={{ width: n === at ? 16 : 6, height: 6, borderRadius: 3, background: n === at ? '#fff' : 'rgba(255,255,255,.4)', transition: 'width .2s' }} />
        ))}
      </div>
    </div>
  )
}

function RoomCard({ r, l, onPhotos }: { r: RoomCardData; l: L; onPhotos: () => void }) {
  const known = r.amenities.filter(k => ICON[k])
  const ordered = [...PRIORITY.filter(k => known.includes(k)), ...known.filter(k => !PRIORITY.includes(k))]
  const shown = ordered.slice(0, 4)
  const more = ordered.length - shown.length
  const label = (k: string) => {
    const a = ROOM_AMENITIES.find(x => x.key === k)
    return a ? (l === 'th' ? a.th : a.en) : k
  }
  return (
    <div style={{
      flex: 'none', width: 'min(252px, 78%)', scrollSnapAlign: 'start', background: 'var(--sann-card)',
      border: '1px solid var(--sann-line)', borderRadius: 18, overflow: 'hidden', display: 'flex', flexDirection: 'column',
    }}>
      <button type="button" onClick={onPhotos} disabled={!r.photos.length}
        aria-label={r.photos.length ? `${r.title} · ${r.photos.length}` : r.title}
        style={{ position: 'relative', height: 146, padding: 0, border: 0, background: '#D9CBBB', cursor: r.photos.length ? 'zoom-in' : 'default', display: 'block', width: '100%' }}>
        {r.photos[0] && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={r.photos[0]} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        )}
        {r.tag && (
          <span style={{ position: 'absolute', top: 9, left: 9, fontSize: 'var(--fs-caption)', fontWeight: 600, padding: '3px 9px', borderRadius: 999, background: 'rgba(255,255,255,.94)', color: 'var(--sann-ink)' }}>{r.tag}</span>
        )}
        {r.photos.length > 1 && (
          <span style={{ position: 'absolute', top: 9, right: 9, display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 'var(--fs-caption)', padding: '3px 8px', borderRadius: 999, background: 'rgba(27,23,20,.6)', color: '#fff' }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16v12H4zM4 15l4-4 4 4 3-3 5 5" /></svg>
            1/{r.photos.length}
          </span>
        )}
      </button>
      <div style={{ padding: '11px 13px 13px', display: 'flex', flexDirection: 'column', flex: 1 }}>
        <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 600, lineHeight: 1.3, color: 'var(--sann-ink)' }}>{r.title}</div>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3, lineHeight: 1.45 }}>{r.sub}</div>
        {shown.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 11, marginTop: 9, color: 'var(--sann-muted)' }}>
            {shown.map(k => <AmenityIcon key={k} k={k} label={label(k)} />)}
            {more > 0 && <span style={{ fontSize: 'var(--fs-caption)' }} title={ordered.slice(4).map(label).join(' · ')}>+{more}</span>}
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginTop: 'auto', paddingTop: 11 }}>
          <span style={{ fontSize: 'var(--fs-title)', fontWeight: 700, color: 'var(--sann-terracotta)', fontFamily: 'var(--ff-mono)', whiteSpace: 'nowrap' }}>{r.price}</span>
          <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', textAlign: 'right', lineHeight: 1.35 }}>{r.priceNote}</span>
        </div>
        <button type="button" onClick={r.onChoose} disabled={r.disabled}
          style={{ marginTop: 10, height: 42, borderRadius: 999, border: 0, background: 'var(--sann-terracotta)', color: '#fff', fontWeight: 600, fontSize: 'var(--fs-small)', cursor: r.disabled ? 'default' : 'pointer', fontFamily: 'inherit', opacity: r.disabled ? .5 : 1 }}>
          {r.button}
        </button>
      </div>
    </div>
  )
}

/** The cards, side by side; the next one peeks in so the guest knows to swipe. */
export function RoomCards({ rooms, lang }: { rooms: RoomCardData[]; lang: string }) {
  const l = norm(lang)
  const [view, setView] = useState<{ card: number; at: number } | null>(null)
  const open = view ? rooms[view.card] : null
  return (
    <>
      <div style={{ flex: 'none', display: 'flex', gap: 10, overflowX: 'auto', scrollSnapType: 'x mandatory', padding: '2px 2px 6px', scrollbarWidth: 'none', alignItems: 'stretch' }}>
        {rooms.map((r, i) => <RoomCard key={r.key} r={r} l={l} onPhotos={() => setView({ card: i, at: 0 })} />)}
      </div>
      {/* Into <body>: a card sits inside chat bubbles that animate in, and an
          ancestor with any transform turns position:fixed into "fixed to that
          bubble" — the viewer came up the size of the card row. */}
      {open && view && typeof document !== 'undefined' && createPortal(
        <PhotoViewer photos={open.photos} title={open.title} start={view.at} onClose={() => setView(null)}
          closeLabel={l === 'th' ? 'ปิด' : l === 'zh' ? '关闭' : 'Close'} />,
        document.body,
      )}
    </>
  )
}

// ── From what Sasani found to cards ──────────────────────────────────────────

const THB = (n: number) => '฿' + Math.round(n).toLocaleString('en-US')
const COPY = {
  male:    { th: 'ผู้ชายเท่านั้น', en: 'Men only', zh: '仅限男性' },
  bath:    { th: 'ห้องน้ำในตัว', en: 'Private bathroom', zh: '独立卫浴' },
  dorm:    { th: 'ห้องรวม · ราคาต่อเตียง', en: 'Shared dorm · priced per bed', zh: '多人间 · 按床位计价' },
  sleeps:  { th: (n: number) => `พักได้ ${n} ท่าน`, en: (n: number) => `Sleeps ${n}`, zh: (n: number) => `可住 ${n} 人` },
  perBed:  { th: 'ต่อเตียง/คืน', en: 'per bed / night', zh: '每床每晚' },
  perRoom: { th: 'ต่อคืน', en: 'per night', zh: '每晚' },
  total:   { th: (n: number, s: string) => `รวม ${n} คืน ${s}`, en: (n: number, s: string) => `${s} for ${n} night${n > 1 ? 's' : ''}`, zh: (n: number, s: string) => `${n} 晚共 ${s}` },
}

/** One card per room Sasani's availability check found (lib/sasani SasaniRooms). */
export function cardsFromSasani(found: {
  nights: number
  rooms: { unit: string; name: string; kind: 'dorm' | 'room' | 'whole'; sleeps: number; bedInfo: string | null; rate: number; total: number; photos: string[]; amenities: string[]; maleOnly: boolean }[]
}, lang: string, button: string, onChoose: (unit: string, name: string) => void): RoomCardData[] {
  const l = norm(lang)
  return found.rooms.map(r => ({
    key: r.unit,
    title: r.name,
    tag: r.maleOnly ? COPY.male[l] : r.amenities.includes('private_bathroom') ? COPY.bath[l] : null,
    sub: [r.kind === 'dorm' ? COPY.dorm[l] : COPY.sleeps[l](r.sleeps), r.bedInfo].filter(Boolean).join(' · '),
    photos: r.photos, amenities: r.amenities,
    price: THB(r.rate),
    priceNote: `${r.kind === 'dorm' ? COPY.perBed[l] : COPY.perRoom[l]} · ${COPY.total[l](found.nights, THB(r.total))}`,
    button, onChoose: () => onChoose(r.unit, r.name),
  }))
}
