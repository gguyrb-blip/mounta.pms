'use client'
// A sheet of actions: slides up from the bottom on a phone, sits centred on a
// wide screen. The booking page keeps its few everyday buttons in view and puts
// the rest — documents, emails, the rarely-needed undo / cancel / delete — in
// one of these, so the header is not a wall of fifteen buttons.
import React, { useEffect } from 'react'
import { createPortal } from 'react-dom'

export function ActionSheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose])
  return createPortal(
    <div className="action-sheet-backdrop" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="action-sheet" onClick={e => e.stopPropagation()}>
        <div className="action-sheet-head">
          <strong>{title}</strong>
          <button type="button" onClick={onClose} aria-label="ปิด" className="action-sheet-close"><SheetIcon name="x" size={18} /></button>
        </div>
        <div className="action-sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

/** A titled group of rows inside the sheet. */
export function ActionGroup({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <div className="action-group">
      {label && <div className="action-group-label">{label}</div>}
      <div className="action-group-rows">{children}</div>
    </div>
  )
}

/** One row: a button, or a link when `href` is given. */
export function ActionRow({ icon, label, sub, onClick, href, download, danger, disabled }: {
  icon?: React.ReactNode; label: string; sub?: string
  onClick?: () => void; href?: string; download?: boolean
  /** Kept for callers; every link opens in a new tab now. */
  newTab?: boolean
  danger?: boolean; disabled?: boolean
}) {
  const inner = (
    <>
      {icon && <span className="action-row-icon" aria-hidden>{icon}</span>}
      <span className="action-row-text">
        <span className="action-row-label">{label}</span>
        {sub && <span className="action-row-sub">{sub}</span>}
      </span>
      <span className="action-row-chev" aria-hidden><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg></span>
    </>
  )
  const cls = `action-row${danger ? ' is-danger' : ''}`
  if (href) {
    // Always a new tab, downloads included: the installed app has no back
    // button, so a file opened in place strands the user on it.
    return <a className={cls} href={href} {...(download ? { download: '' } : {})} target="_blank" rel="noreferrer" onClick={onClick}>{inner}</a>
  }
  return <button type="button" className={cls} onClick={onClick} disabled={disabled}>{inner}</button>
}

/** Line icons for the sheets — never emoji, which iPhones draw as coloured
 *  tiles (↩ becomes a blue box) that clash with the page. */
export type SheetIconName = 'doc' | 'download' | 'mail' | 'key' | 'card' | 'undo' | 'user-x' | 'moon' | 'refund' | 'x' | 'trash' | 'more' | 'chat' | 'cash'
export function SheetIcon({ name, size = 20 }: { name: SheetIconName; size?: number }) {
  const p: Record<SheetIconName, React.ReactNode> = {
    doc: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></>,
    download: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="m4 7 8 6 8-6" /></>,
    key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 8-8M16 7l2 2M14 9l2 2" /></>,
    card: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 3v2h6V3M9 10h6M9 14h6M9 18h3" /></>,
    undo: <><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></>,
    'user-x': <><circle cx="10" cy="8" r="4" /><path d="M3 21a7 7 0 0 1 12-4.9M17 15l4 4M21 15l-4 4" /></>,
    moon: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />,
    refund: <><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M7 3 4 6l3 3" /></>,
    x: <path d="M6 6l12 12M18 6 6 18" />,
    trash: <><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /><path d="M10 11v6M14 11v6" /></>,
    chat: <path d="M4 5h16v11H9l-5 4z" />,
    cash: <><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M6.5 9.5v5M17.5 9.5v5" /></>,
    more: <><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></>,
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ display: 'block', flexShrink: 0 }}>{p[name]}</svg>
  )
}
