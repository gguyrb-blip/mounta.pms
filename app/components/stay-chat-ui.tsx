'use client'
// components/stay-chat-ui — the pieces /stay's guided chat is drawn with.
//
// The guided chat is Sasani walking a guest through check-in or a walk-in
// booking one question at a time: booking number, who is staying, a photo of
// each ID, phone and email, the house rules and a signature, payment — and at
// the end, the Stay Pass. It asks; the guest answers by tapping a reply, typing
// a line, or sending a photo.
//
// No model writes these messages. They are fixed copy, and every step runs the
// same code the form runs (app/stay/page.tsx), so the chat cannot check anyone
// in differently from the screens — it is a second way to fill the same form.
// The only AI involved is the one the form also uses: reading the ID photo.
//
// Only presentation lives here. The steps, and what each answer does, are in
// the page, next to the form they share their state with.
import React, { useEffect, useRef } from 'react'
import { SasaniCat, SASANI_CSS } from '@/components/sasani-chat'
import { segments } from '@/lib/rich-text'

// The cat and the typing dots come from sasani-chat; only the entrance is new.
const CSS = SASANI_CSS + `
.s-in{animation:s-in .25s ease-out backwards}
@keyframes s-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion: reduce){.s-in{animation:none}}
.s-ask:focus-within{border-color:var(--sann-terracotta)}
.s-ask textarea::placeholder,.s-ask input::placeholder{color:var(--sann-muted)}
.s-still *{animation:none!important}
.s-rail::-webkit-scrollbar{display:none}
.s-caret{display:inline-block;width:2px;height:.95em;margin-left:2px;vertical-align:-.1em;background:var(--sann-terracotta);animation:s-blink .9s steps(1) infinite}
@keyframes s-blink{50%{opacity:0}}
.s-rise{animation:s-rise .42s cubic-bezier(.2,.8,.2,1) backwards}
@keyframes s-rise{from{opacity:0;transform:translateY(14px) scale(.98)}to{opacity:1;transform:none}}
.s-pop{animation:s-pop .65s cubic-bezier(.3,.7,.4,1) both}
@keyframes s-pop{0%{opacity:0;transform:translateY(22px) scale(.88)}55%{opacity:1;transform:translateY(-7px) scale(1.04)}78%{transform:translateY(2px) scale(.99)}100%{opacity:1;transform:none}}
@media (prefers-reduced-motion: reduce){.s-caret,.s-rise,.s-pop{animation:none}}
`

/** Split into what a reader sees as one letter — a Thai consonant keeps its
 *  vowel and tone marks, so a typed line never shows a mark floating alone. */
function graphemes(s: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: string }) => { segment: (t: string) => Iterable<{ segment: string }> } }).Segmenter
  if (!Seg) return Array.from(s)
  return Array.from(new Seg('th', { granularity: 'grapheme' }).segment(s), x => x.segment)
}

/** **bold** and line breaks — the only formatting the chat's own copy uses. */
export function Rich({ text }: { text: string }) {
  const lines = text.split('\n')
  return (
    <>
      {lines.map((l, i) => (
        <React.Fragment key={i}>
          {i > 0 && <br />}
          {segments(l).map((sg, k) => sg.bold ? <b key={k}>{sg.text}</b> : <React.Fragment key={k}>{sg.text}</React.Fragment>)}
        </React.Fragment>
      ))}
    </>
  )
}

/**
 * The whole screen: a header with the cat, the conversation, and whatever the
 * current question needs at the bottom (reply buttons, a text box, a camera).
 * Scrolls itself to the newest message whenever `scrollKey` changes.
 */
export function ChatFrame({ name, role, live, formLabel, onForm, children, footer, scrollKey, top, progress }: {
  name: string; role: string
  /** A green dot before the role: she is here and answering. */
  live?: boolean
  /** How far along the steps are, drawn as a thin bar under the header. */
  progress?: { step: number; total: number } | null
  /** "Use the form instead" — the same steps, as screens, with nothing lost.
   *  Left out where there is no form to fall back to. */
  formLabel?: string; onForm?: () => void
  children: React.ReactNode
  footer?: React.ReactNode
  scrollKey: unknown
  /** The page's own top bar (address + language switch). */
  top?: React.ReactNode
}) {
  const logRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = logRef.current
    if (!el) return
    // After layout: a card or a form that has just appeared is not measured yet.
    requestAnimationFrame(() => { el.scrollTop = el.scrollHeight })
  }, [scrollKey])
  return (
    <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column', background: 'var(--sann-bg)' }}>
      <style>{CSS}</style>
      {top}
      <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', background: 'var(--sann-card)', borderBottom: '1px solid var(--sann-line)' }}>
        <span style={{ width: 42, height: 42, borderRadius: '50%', background: '#FDF1EA', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
          <SasaniCat size={40} />
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 'var(--fs-heading)', lineHeight: 1.2 }}>{name}</div>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
            {live && <span aria-hidden="true" style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: '#16A34A', marginRight: 6, verticalAlign: 1 }} />}
            {role}
          </div>
        </div>
        {formLabel && onForm && (
          <button type="button" onClick={onForm}
            style={{ flexShrink: 0, padding: '7px 12px', borderRadius: 999, border: '1px solid var(--sann-line)', background: 'var(--sann-card)', color: 'var(--sann-ink)', fontSize: 'var(--fs-caption)', fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit' }}>
            {formLabel}
          </button>
        )}
      </div>
      {progress && progress.total > 0 && (
        <div aria-hidden="true" style={{ flexShrink: 0, display: 'flex', gap: 4, padding: '0 14px 8px', background: 'var(--sann-card)', borderBottom: '1px solid var(--sann-line)', marginTop: -1 }}>
          {Array.from({ length: progress.total }).map((_, i) => (
            <span key={i} style={{ flex: 1, height: 3, borderRadius: 2, background: i < progress.step ? 'var(--sann-terracotta)' : 'var(--sann-line)', transition: 'background .3s' }} />
          ))}
        </div>
      )}
      <div ref={logRef} aria-live="polite"
        style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', padding: '16px 14px 20px', display: 'flex', flexDirection: 'column', gap: 10, background: 'var(--sann-bg-2)' }}>
        {children}
      </div>
      {footer && (
        // 22px under the button at least, as under the form's own buttons (CTA).
        // The safe-area inset only counts once a page opts into viewport-fit=cover,
        // which this app does not — so on an iPhone it reads 0, and the button
        // sat 10px off the bottom edge, against the home indicator.
        <div style={{ flexShrink: 0, background: 'var(--sann-bg)', borderTop: '1px solid var(--sann-line)', padding: '12px 18px max(22px, calc(12px + env(safe-area-inset-bottom, 0px)))' }}>
          {footer}
        </div>
      )}
    </div>
  )
}

/** Sasani's face beside a message — still, so a long chat is not a row of
 *  bobbing cats. The one that moves is the one that is typing. */
function Avatar({ live }: { live?: boolean }) {
  return (
    <span className={live ? undefined : 's-still'} aria-hidden="true"
      style={{ width: 28, height: 28, borderRadius: '50%', background: '#FDF1EA', display: 'grid', placeItems: 'center', flex: 'none' }}>
      <SasaniCat size={26} />
    </span>
  )
}

/**
 * Something Sasani says. `wide` for a card or a form, which needs the room.
 * Every message of hers sits in the same left gutter; `avatar` puts her face
 * in it, on the first message of a run — as a chat app does.
 */
export function Bot({ children, wide, err, animate = true, avatar, bare }: {
  children: React.ReactNode; wide?: boolean; err?: boolean; animate?: boolean
  avatar?: boolean
  /** No bubble: the child draws its own card (a ticket, an ID card). */
  bare?: boolean
}) {
  return (
    <div className={animate ? 's-in' : undefined} style={{ flex: 'none', display: 'flex', alignItems: 'flex-end', gap: 6, alignSelf: 'stretch', minWidth: 0 }}>
      {avatar ? <Avatar /> : <span style={{ width: 28, flex: 'none' }} />}
      {bare ? <div style={{ flex: 1, minWidth: 0 }}>{children}</div> : (
        <div style={{
          maxWidth: wide ? '100%' : '86%', flex: wide ? 1 : undefined, minWidth: 0,
          padding: wide ? 14 : '10px 14px', borderRadius: 18, borderBottomLeftRadius: 6, boxSizing: 'border-box',
          background: err ? '#FBEAE5' : 'var(--sann-card)', border: `1px solid ${err ? '#F2C6B8' : 'var(--sann-line)'}`,
          color: err ? 'var(--sann-terracotta)' : 'var(--sann-ink)', fontSize: 'var(--fs-body)', lineHeight: 1.55, overflowWrap: 'anywhere',
        }}>
          {children}
        </div>
      )}
    </div>
  )
}

/** What the guest said, or did ("Passport photo sent"). */
export function Me({ children }: { children: React.ReactNode }) {
  return (
    <div style={{
      flex: 'none', alignSelf: 'flex-end', maxWidth: '86%', padding: '10px 14px', borderRadius: 18, borderBottomRightRadius: 6,
      background: 'var(--sann-ink)', color: '#fff', fontSize: 'var(--fs-body)', lineHeight: 1.55, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap',
    }}>
      {children}
    </div>
  )
}

/** She is working on it: her face, moving, and the dots. */
export function Typing({ label }: { label: string }) {
  return (
    <div className="s-in" style={{ flex: 'none', display: 'flex', alignItems: 'flex-end', gap: 6 }}>
      <Avatar live />
      <div style={{ padding: '10px 14px', borderRadius: 18, borderBottomLeftRadius: 6, background: 'var(--sann-card)', border: '1px solid var(--sann-line)' }}>
        <span aria-label={label}><span className="s-dot" /><span className="s-dot" /><span className="s-dot" /></span>
        <span style={{ marginLeft: 6, color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)' }}>{label}</span>
      </div>
    </div>
  )
}

export interface Reply { label: string; onClick: () => void; primary?: boolean; disabled?: boolean; sub?: string }

/** Tap-to-answer buttons, on the guest's side of the conversation. */
export function Replies({ items }: { items: Reply[] }) {
  return (
    <div className="s-in" style={{ flex: 'none', display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end' }}>
      {items.map(r => (
        <button key={r.label} type="button" onClick={r.onClick} disabled={r.disabled}
          style={{
            padding: r.sub ? '9px 14px' : '10px 16px', borderRadius: 16, cursor: r.disabled ? 'default' : 'pointer', fontFamily: 'inherit',
            textAlign: 'left', fontSize: 'var(--fs-body)', fontWeight: 500, opacity: r.disabled ? .45 : 1,
            background: r.primary ? 'var(--sann-terracotta)' : 'var(--sann-card)',
            color: r.primary ? '#fff' : 'var(--sann-ink)',
            border: `1.5px solid ${r.primary ? 'var(--sann-terracotta)' : 'var(--sann-line)'}`,
          }}>
          {r.label}
          {r.sub && <span style={{ display: 'block', fontSize: 'var(--fs-caption)', fontWeight: 400, opacity: .8, marginTop: 1 }}>{r.sub}</span>}
        </button>
      ))}
    </div>
  )
}

/** One line of text, sent with Enter or the button. */
/**
 * The message box, drawn like the ask box on the website: a white pill with a
 * speech-bubble mark, and a round terracotta arrow to send.
 *
 * `hero` is the big version on the /stay landing page — two lines, so a long
 * invitation in Thai is not cut off mid-word, a soft terracotta shadow, and
 * Sasani peeking over the top. In the chat the cat stays in the header: here
 * she would sit on the reply buttons, which line up on the right.
 */
export function Composer({ value, onChange, onSend, onEmpty, placeholder, sendLabel, inputMode, type = 'text', mono, disabled, autoFocus = true, hero }: {
  value: string; onChange: (v: string) => void; onSend: () => void
  /** The arrow pressed with nothing typed (the landing box: open the chat at its welcome). */
  onEmpty?: () => void
  placeholder: string
  /** The arrow's name for screen readers ("Send"). */
  sendLabel: string
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode']
  type?: string; mono?: boolean; disabled?: boolean; autoFocus?: boolean
  hero?: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (!autoFocus) return
    ;(hero ? areaRef.current : inputRef.current)?.focus({ preventScroll: true })
  }, [autoFocus, placeholder, hero])
  const send = () => { if (disabled) return; if (value.trim()) onSend(); else onEmpty?.() }
  // 16px, literally: iOS zooms the page into any smaller input.
  const field: React.CSSProperties = {
    flex: 1, minWidth: 0, border: 0, outline: 'none', background: 'none', padding: '9px 2px', fontSize: 16, lineHeight: 1.45,
    fontFamily: mono ? 'var(--ff-mono)' : 'inherit', color: 'var(--sann-ink)',
  }
  return (
    <form className="s-ask" onSubmit={e => { e.preventDefault(); send() }}
      style={{
        position: 'relative', display: 'flex', alignItems: 'center', gap: 8,
        background: '#fff', border: '1px solid var(--sann-line)', borderRadius: 26, padding: '5px 5px 5px 14px',
        boxShadow: hero ? '0 18px 40px -22px rgba(178,61,29,.45)' : 'none', transition: 'border-color .15s',
      }}>
      {hero && <style>{CSS}</style>}
      {hero && (
        <span aria-hidden="true" style={{ position: 'absolute', right: 50, top: -44, width: 54, height: 54, pointerEvents: 'none' }}>
          <SasaniCat size={54} />
        </span>
      )}
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--sann-terracotta)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
        <path d="M4 5h16v11H9l-5 4z" />
      </svg>
      {hero ? (
        <textarea ref={areaRef} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} rows={2}
          enterKeyHint="send" autoComplete="off" aria-label={placeholder}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }}
          style={{ ...field, resize: 'none' }} />
      ) : (
        <input ref={inputRef} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
          type={type} inputMode={inputMode} enterKeyHint="send" autoComplete="off" aria-label={placeholder} style={field} />
      )}
      <button type="submit" disabled={disabled} aria-label={sendLabel}
        style={{ flexShrink: 0, width: 42, height: 42, borderRadius: '50%', border: 0, background: 'var(--sann-terracotta)', color: '#fff', display: 'grid', placeItems: 'center', cursor: 'pointer', opacity: disabled ? .45 : 1 }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </button>
    </form>
  )
}

/**
 * Send a photo. accept="image/*" and no `capture`: that pair is what makes a
 * phone offer both the camera and the photo library (see PassportTile).
 */
export function PhotoButton({ label, onPick, disabled }: { label: string; onPick: (f: File) => void; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <input ref={ref} type="file" accept="image/*" style={{ display: 'none' }}
        onChange={e => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = '' }} />
      <button type="button" onClick={() => ref.current?.click()} disabled={disabled}
        style={{ width: '100%', height: 48, borderRadius: 999, border: 0, background: 'var(--sann-terracotta)', color: '#fff', fontWeight: 600, fontSize: 'var(--fs-body)', cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: disabled ? .5 : 1 }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 8.5a2 2 0 0 1 2-2h1.5l1.1-1.7a1 1 0 0 1 .84-.45h7.12a1 1 0 0 1 .84.45L17.5 6.5H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8.5Z" /><circle cx="12" cy="13" r="3.2" />
        </svg>
        {label}
      </button>
    </>
  )
}

/** A big action at the foot of the chat (Pay, Open my Stay Pass). */
export function ActionButton({ children, onClick, href, newTab, disabled }: {
  children: React.ReactNode; onClick?: () => void; href?: string
  /** Open the link in a new tab, leaving the chat where it is. */
  newTab?: boolean
  disabled?: boolean
}) {
  const style: React.CSSProperties = {
    width: '100%', height: 50, borderRadius: 999, border: 0, background: 'var(--sann-terracotta)', color: '#fff', fontWeight: 600,
    fontSize: 'var(--fs-body)', cursor: disabled ? 'default' : 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center',
    justifyContent: 'center', gap: 8, textDecoration: 'none', opacity: disabled ? .5 : 1, boxSizing: 'border-box',
  }
  if (href) return <a href={href} style={style} {...(newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{children}</a>
  return <button type="button" onClick={onClick} disabled={disabled} style={style}>{children}</button>
}

// ── Cards the chat draws ─────────────────────────────────────────────────────

const card: React.CSSProperties = { background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 16, overflow: 'hidden' }
const kSt: React.CSSProperties = { fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }
const vSt: React.CSSProperties = { fontSize: 'var(--fs-body)', fontWeight: 600, color: 'var(--sann-ink)' }

const TILE_ICON: Record<'key' | 'bed' | 'chat', string> = {
  key: 'M14.5 4a5.5 5.5 0 1 1-4.9 8L3 18.6V21h3v-2h2v-2h2l1.5-1.5A5.5 5.5 0 0 1 14.5 4ZM16 7.5h.01',
  bed: 'M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7M3 14h18M3 18v2M21 18v2M6 9V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2',
  chat: 'M4 5h16v11H9l-5 4z',
}

/**
 * The first thing the chat shows: Sasani, big, and what she can do.
 *
 * It comes alive rather than appearing whole — the owner's ask: three typing
 * dots, her greeting typed out letter by letter, the line under it typed
 * faster, and the tiles bouncing in one at a time while it types (the owner's
 * pick of two mock-ups). The check-in tile is the one to tap and says so by its
 * terracotta border alone — the pulsing ring and a "tap now" badge were tried
 * in the mock-up and dropped. The space for the full text is held from the
 * start (the untyped rest is laid out invisibly), so nothing below it jumps as
 * letters arrive. It plays once per page load: back on the welcome later, the
 * guest gets it whole. A screen reader gets the whole text at once; a phone set
 * to reduce motion gets the card as it always was.
 */
/** The welcome has played on this page load; later visits show it whole. */
let welcomePlayed = false
/** Between one tile bouncing in and the next. */
const TILE_GAP_MS = 300

export function Welcome({ title, sub, options, chips }: {
  title: string; sub: string
  /** Small facts under the tiles — why the chat is worth using. */
  chips?: string[]
  options: { icon: 'key' | 'bed' | 'chat'; title: string; sub: string; onClick: () => void }[]
}) {
  const [phase, setPhase] = React.useState<'dots' | 'title' | 'sub' | 'done'>('dots')
  const [n, setN] = React.useState(0)
  const tG = React.useMemo(() => graphemes(title), [title])
  const sG = React.useMemo(() => graphemes(sub), [sub])
  useEffect(() => {
    if (welcomePlayed || (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)) { setPhase('done'); return }
    // Marked played only once it has finished: an effect that starts twice
    // (React's dev double-run, or a remount mid-way) still plays it whole.
    let alive = true
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
    ;(async () => {
      setPhase('dots'); setN(0)
      await wait(450)
      if (!alive) return
      setPhase('title')
      for (let i = 1; i <= tG.length && alive; i++) { setN(i); await wait(55) }
      if (!alive) return
      setPhase('sub'); setN(0)
      for (let i = 1; i <= sG.length && alive; i++) { setN(i); await wait(16) }
      if (alive) { setPhase('done'); welcomePlayed = true }
    })()
    return () => { alive = false }
  }, [tG, sG])

  /** Typed so far, then the rest laid out but unseen — the line never reflows. */
  const typed = (g: string[], k: number, caret: boolean) => (
    <span aria-hidden="true">
      {g.slice(0, k).join('')}
      {caret && <i className="s-caret" />}
      <span style={{ visibility: 'hidden' }}>{g.slice(k).join('')}</span>
    </span>
  )
  const titleShown = phase === 'dots' ? null : phase === 'title' ? typed(tG, n, true) : <span aria-hidden="true">{title}</span>
  const subShown = phase === 'sub' ? typed(sG, n, true) : phase === 'done' ? <span aria-hidden="true">{sub}</span> : typed(sG, 0, false)
  // The tiles start rising once her name is typed, under the line still typing.
  const tilesOn = phase === 'sub' || phase === 'done'

  return (
    <div className="s-in" style={{ flex: 'none', ...card, padding: '18px 14px 14px', borderRadius: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'center' }}><SasaniCat size={78} /></div>
      <span className="sr-only">{title} {sub}</span>
      <div style={{ textAlign: 'center', fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-sm)', lineHeight: 1.15, marginTop: 4, minHeight: '1.15em' }}>
        {phase === 'dots'
          ? <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', height: '1.15em' }}><span className="s-dot" /><span className="s-dot" /><span className="s-dot" /></span>
          : titleShown}
      </div>
      <div style={{ textAlign: 'center', ...kSt, fontSize: 'var(--fs-small)', margin: '4px 0 14px' }}>{subShown}</div>
      <div style={{ display: 'grid', gap: 8 }}>
        {options.map((o, i) => (
          <button key={o.title} type="button" onClick={o.onClick}
            className={tilesOn ? 's-pop' : undefined}
            style={{
              display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left', padding: '12px 14px', borderRadius: 14,
              // The first tile is the one to tap: ringed in the house colour.
              border: i === 0 ? '1.5px solid var(--sann-terracotta)' : '1px solid var(--sann-line)',
              background: i === 0 ? '#FFF8F4' : 'var(--sann-bg)',
              cursor: 'pointer', fontFamily: 'inherit', color: 'var(--sann-ink)',
              visibility: tilesOn ? 'visible' : 'hidden',
              // One at a time, a beat apart.
              animationDelay: tilesOn ? `${i * TILE_GAP_MS}ms` : undefined,
            }}>
            <span style={{ width: 38, height: 38, borderRadius: 11, background: '#FBEDE6', display: 'grid', placeItems: 'center', flex: 'none' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--sann-terracotta)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={TILE_ICON[o.icon]} /></svg>
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', ...vSt }}>{o.title}</span>
              <span style={{ display: 'block', ...kSt, marginTop: 1 }}>{o.sub}</span>
            </span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--sann-muted)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none' }}><path d="M9 6l6 6-6 6" /></svg>
          </button>
        ))}
      </div>
      {chips && chips.length > 0 && (
        <div className={tilesOn ? 's-rise' : undefined}
          style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 12, visibility: tilesOn ? 'visible' : 'hidden', animationDelay: tilesOn ? `${options.length * TILE_GAP_MS + 150}ms` : undefined }}>
          {chips.map(c => (
            <span key={c} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 999, background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', ...kSt, whiteSpace: 'nowrap' }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--sann-terracotta)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
              {c}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * Pick the dates without a calendar: a strip of the next two weeks, and how
 * many nights. Bound to the page's own from/nights, so what it shows is what
 * the booking will be.
 */
export function DatePickCard({ title, days, selected, onSelect, nights, onNights, nightsLabel, checkout, confirmLabel, onConfirm, nightsName }: {
  title: string
  days: { iso: string; top: string; num: string; bottom: string }[]
  selected: string | null; onSelect: (iso: string) => void
  nights: number; onNights: (n: number) => void
  nightsLabel: string; nightsName: string
  checkout: string
  confirmLabel: string; onConfirm: () => void
}) {
  const stepBtn: React.CSSProperties = { width: 36, height: 36, borderRadius: '50%', border: '1px solid var(--sann-line)', background: 'var(--sann-card)', color: 'var(--sann-ink)', fontSize: 18, lineHeight: 1, cursor: 'pointer', fontFamily: 'inherit' }
  return (
    <div style={{ ...card, padding: 12, display: 'grid', gap: 10 }}>
      <div style={{ ...kSt, fontWeight: 600 }}>{title}</div>
      <div className="s-rail" style={{ display: 'flex', gap: 6, overflowX: 'auto', scrollbarWidth: 'none', paddingBottom: 2 }}>
        {days.map(d => {
          const on = d.iso === selected
          return (
            <button key={d.iso} type="button" onClick={() => onSelect(d.iso)} aria-pressed={on}
              style={{ flex: 'none', width: 52, padding: '6px 0', borderRadius: 12, textAlign: 'center', cursor: 'pointer', fontFamily: 'inherit',
                border: `1px solid ${on ? 'var(--sann-terracotta)' : 'var(--sann-line)'}`, background: on ? 'var(--sann-terracotta)' : 'var(--sann-bg)', color: on ? '#fff' : 'var(--sann-muted)' }}>
              <span style={{ display: 'block', fontSize: 'var(--fs-micro)', whiteSpace: 'nowrap' }}>{d.top}</span>
              <span style={{ display: 'block', fontSize: 'var(--fs-title)', fontWeight: 600, color: on ? '#fff' : 'var(--sann-ink)', lineHeight: 1.25 }}>{d.num}</span>
              <span style={{ display: 'block', fontSize: 'var(--fs-micro)' }}>{d.bottom}</span>
            </button>
          )
        })}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', borderRadius: 12, background: 'var(--sann-bg)', border: '1px solid var(--sann-line)' }}>
        <div><div style={kSt}>{nightsName}</div><div style={vSt}>{nightsLabel}</div></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" style={{ ...stepBtn, opacity: nights <= 1 ? .4 : 1 }} disabled={nights <= 1} onClick={() => onNights(nights - 1)} aria-label="−">−</button>
          <button type="button" style={{ ...stepBtn, opacity: nights >= 30 ? .4 : 1 }} disabled={nights >= 30} onClick={() => onNights(nights + 1)} aria-label="+">+</button>
        </div>
      </div>
      <div style={{ ...kSt, textAlign: 'center' }}>{checkout}</div>
      <button type="button" onClick={onConfirm} disabled={!selected}
        style={{ height: 44, borderRadius: 999, border: 0, background: 'var(--sann-terracotta)', color: '#fff', fontWeight: 600, fontSize: 'var(--fs-small)', cursor: 'pointer', fontFamily: 'inherit', opacity: selected ? 1 : .5 }}>
        {confirmLabel}
      </button>
    </div>
  )
}

/**
 * A stay as a ticket: in on the left, out on the right, the nights between,
 * and below the tear line what it is and what it costs.
 */
export function Ticket({ head, inLabel, inDate, inTime, outLabel, outDate, outTime, nights, rows }: {
  head?: React.ReactNode
  inLabel: string; inDate: string; inTime: string
  outLabel: string; outDate: string; outTime: string
  nights: string
  rows: { k: string; v: string; mono?: boolean; accent?: boolean }[]
}) {
  return (
    <div style={card}>
      {head && <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--sann-line)' }}>{head}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 6, padding: '12px 14px' }}>
        <div><div style={kSt}>{inLabel}</div><div style={vSt}>{inDate}</div><div style={kSt}>{inTime}</div></div>
        <div style={{ textAlign: 'center', color: 'var(--sann-terracotta)', fontSize: 'var(--fs-caption)', fontWeight: 600 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'block', margin: '0 auto 2px' }}><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" /></svg>
          {nights}
        </div>
        <div style={{ textAlign: 'right' }}><div style={kSt}>{outLabel}</div><div style={vSt}>{outDate}</div><div style={kSt}>{outTime}</div></div>
      </div>
      <div style={{ borderTop: '1.5px dashed var(--sann-line)', padding: '10px 14px', display: 'grid', gap: 6 }}>
        {rows.map((r, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
            <span style={{ ...kSt, fontSize: 'var(--fs-small)', minWidth: 0 }}>{r.k}</span>
            <span style={{ flexShrink: 0, whiteSpace: 'nowrap', fontFamily: r.mono ? 'var(--ff-mono)' : undefined, fontWeight: r.accent ? 700 : 500,
              fontSize: r.accent ? 'var(--fs-heading)' : 'var(--fs-small)', color: r.accent ? 'var(--sann-terracotta)' : 'var(--sann-ink)' }}>{r.v}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** What the reader took off a document, drawn as the document. */
export function IdCard({ band, passport, preview, name, line1, line2 }: {
  band: string; passport: boolean; preview: string | null
  name: string; line1: string; line2: string
}) {
  return (
    <div style={card}>
      <div style={{ background: passport ? '#1F3A5F' : '#0F5E73', color: '#fff', padding: '7px 12px', fontSize: 'var(--fs-caption)', fontWeight: 600, letterSpacing: '.04em', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>{band}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8.5 12l2.5 2.5 4.5-5" /></svg>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '64px 1fr', gap: 12, padding: '12px' }}>
        <div style={{ height: 80, borderRadius: 8, overflow: 'hidden', background: '#D9CBBB' }}>
          {preview && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          )}
        </div>
        <div style={{ display: 'grid', gap: 4, alignContent: 'center', minWidth: 0 }}>
          <div style={{ ...vSt, fontSize: 'var(--fs-heading)', overflowWrap: 'anywhere' }}>{name}</div>
          <div style={kSt}>{line1}</div>
          <div style={kSt}>{line2}</div>
        </div>
      </div>
    </div>
  )
}

/** The end of a check-in: a small Stay Pass, codes hidden until it is opened. */
export function PassCard({ href, title, sub, tiles, eyebrow }: {
  href: string; title: string; sub: string; eyebrow: string
  tiles: { k: string; v: string; mono?: boolean }[]
}) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
      style={{ display: 'block', background: '#2A2420', color: '#fff', borderRadius: 18, padding: 16, textDecoration: 'none' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 'var(--fs-micro)', letterSpacing: '.16em', opacity: .7 }}>{eyebrow}</span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#E2A93B" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={TILE_ICON.key} /></svg>
      </div>
      <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-sm)', lineHeight: 1.15, marginTop: 6 }}>{title}</div>
      <div style={{ fontSize: 'var(--fs-caption)', opacity: .75, marginTop: 3 }}>{sub}</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        {tiles.map(t => (
          <div key={t.k} style={{ flex: 1, background: 'rgba(255,255,255,.08)', borderRadius: 10, padding: '8px 10px', minWidth: 0 }}>
            <div style={{ fontSize: 'var(--fs-micro)', opacity: .7 }}>{t.k}</div>
            <div style={{ fontSize: t.mono ? 'var(--fs-heading)' : 'var(--fs-small)', fontFamily: t.mono ? 'var(--ff-mono)' : undefined, letterSpacing: t.mono ? '.18em' : undefined, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden' }}>{t.v}</div>
          </div>
        ))}
      </div>
    </a>
  )
}
