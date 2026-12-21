'use client'
// Photos and videos in a chat bubble, the full-screen photo viewer, the attach
// button and the "sending 45%" placeholder — shared by the guest's chat on the
// stay pass and the desk's /admin/chat, so both look and behave the same.
import React, { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

export interface ChatMedia { kind: 'image' | 'video'; url: string; type: string }

/** Line icons for the guest side, in place of emoji (owner's request): an
 *  emoji renders in each phone's own colour style and clashes with the page. */
export function LineIcon({ name, size = 18, style }: { name: 'photo' | 'video' | 'bell' | 'bell-off' | 'phone' | 'check'; size?: number; style?: React.CSSProperties }) {
  const p: Record<string, React.ReactNode> = {
    photo: <><rect x="3" y="5" width="18" height="14" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="m21 16-5-5-8 8" /></>,
    video: <><rect x="3" y="6" width="13" height="12" rx="2.5" /><path d="m16 10 5-3v10l-5-3" /></>,
    bell: <path d="M12 3a6 6 0 0 0-6 6v3.5L4.5 15v1h15v-1L18 12.5V9a6 6 0 0 0-6-6Zm-2 16a2 2 0 0 0 4 0" />,
    'bell-off': <><path d="M8.5 4.2A6 6 0 0 1 18 9v3.5l1.5 2.5v1H8M6 9v3.5L4.5 15v1H8M10 19a2 2 0 0 0 4 0" /><path d="M3 3l18 18" /></>,
    phone: <><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M12 9v6M9 12h6" /></>,
    check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden style={{ display: 'inline-block', verticalAlign: '-0.2em', flexShrink: 0, ...style }}>{p[name]}</svg>
  )
}

/** `onLoad` lets the thread re-scroll to the newest line once a picture has
 *  its real height — it is laid out at zero until then. */
export function MediaView({ media, onOpen, onLoad }: { media: ChatMedia; onOpen: (url: string) => void; onLoad?: () => void }) {
  const box: React.CSSProperties = { display: 'block', maxWidth: '100%', width: 240, borderRadius: 12, background: 'rgba(0,0,0,.06)' }
  if (media.kind === 'video') {
    return (
      // iPhone videos arrive as .mov (HEVC): they play on iPhones and Macs;
      // the download link covers a desktop browser that will not play one.
      <div>
        <video src={media.url} controls playsInline preload="metadata" onLoadedMetadata={onLoad} style={{ ...box, maxHeight: 340 }} />
        <a href={media.url} target="_blank" rel="noreferrer" style={{ display: 'inline-block', marginTop: 4, fontSize: 'var(--fs-micro)', color: 'inherit', opacity: 0.75 }}>⤓ เปิด / Open</a>
      </div>
    )
  }
  return (
    <button type="button" onClick={() => onOpen(media.url)} aria-label="ดูรูปเต็ม / View photo"
      style={{ padding: 0, border: 0, background: 'transparent', cursor: 'zoom-in', display: 'block' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={media.url} alt="" onLoad={onLoad} style={{ ...box, maxHeight: 320, objectFit: 'cover' }} />
    </button>
  )
}

export function Lightbox({ url, onClose }: { url: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="รูปภาพ / Photo" onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 2000, background: 'rgba(0,0,0,.92)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" style={{ maxWidth: '100vw', maxHeight: '100dvh', objectFit: 'contain' }} />
      <button type="button" onClick={onClose} aria-label="ปิด / Close"
        style={{ position: 'absolute', top: 'calc(12px + env(safe-area-inset-top))', right: 12, width: 44, height: 44, borderRadius: 999, border: 0, background: 'rgba(255,255,255,.18)', color: '#fff', fontSize: 18, cursor: 'pointer' }}>✕</button>
      <a href={url} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}
        style={{ position: 'absolute', bottom: 'calc(16px + env(safe-area-inset-bottom))', left: '50%', transform: 'translateX(-50%)', color: '#fff', fontSize: 14, padding: '10px 16px', borderRadius: 999, background: 'rgba(255,255,255,.18)', textDecoration: 'none' }}>
        ⤓ บันทึก / Save
      </a>
    </div>,
    document.body,
  )
}

/** A round button that opens the photo/video picker (camera roll or camera). */
/** `bare` drops the outline, for a button that sits inside a pill-shaped box. */
export function AttachButton({ onPick, disabled, label, bare }: { onPick: (f: File) => void; disabled?: boolean; label: string; bare?: boolean }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <input ref={ref} type="file" accept="image/*,video/*" hidden
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f) }} />
      <button type="button" onClick={() => ref.current?.click()} disabled={disabled} aria-label={label} title={label}
        style={{
          flexShrink: 0, width: 44, height: 44, borderRadius: 999, border: bare ? 0 : '1px solid var(--sann-line, #E7DDD3)',
          background: 'transparent', color: 'var(--sann-ink, #3A2A22)', cursor: disabled ? 'default' : 'pointer',
          opacity: disabled ? 0.5 : 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        }}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <rect x="3" y="5" width="18" height="14" rx="3" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="m21 16-5-5-8 8" />
        </svg>
      </button>
    </>
  )
}

/** Where the file will appear, while it is still on its way. */
export function UploadingBubble({ pct, kind, label }: { pct: number; kind: 'image' | 'video'; label: string }) {
  return (
    <div style={{ alignSelf: 'flex-end', width: 200, padding: '12px 14px', borderRadius: 16, borderBottomRightRadius: 4, background: 'var(--sann-card, #fff)', border: '1px dashed var(--sann-line, #E7DDD3)' }}>
      <div style={{ fontSize: 'var(--fs-small)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}><LineIcon name={kind === 'video' ? 'video' : 'photo'} size={16} /> {label} {pct}%</div>
      <div style={{ height: 6, borderRadius: 999, background: 'var(--sann-bg-2, #F3EDE4)', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${pct}%`, background: 'var(--sann-terracotta, #B23D1D)', transition: 'width .2s' }} />
      </div>
    </div>
  )
}
