'use client'
// /admin/chat — the desk's side of the guest chat.
//
// Every property the staff member covers, whichever one the top bar is on —
// each row names its house. Left: every thread with messages in the last 30
// days (newest first, unread
// counted), then everyone in house today with no thread yet, so the desk can
// write first ("your room is ready"). Right: the thread and the reply box.
// On a phone the two are one screen at a time.
//
// Live without polling: the list and the open thread re-read when the server
// pings that a guest wrote (lib/use-chat-ping.ts). A guest line also buzzes
// every staff phone with notifications on, and that notification opens this
// page on the right thread (?b=<booking id>).
//
// A thread is open from the guest's check-in day to their check-out day; a
// closed one can still be read but not written into.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { AdminTopbar, useAdminProperty } from '../admin-shell'
import { useChatPing } from '@/lib/use-chat-ping'
import { chatHoursText } from '@/lib/chat-hours'
import { uploadForChat } from '@/lib/chat-upload'
import { AttachButton, Lightbox, MediaView, UploadingBubble, type ChatMedia } from '@/components/chat-media'
import { QUICK_REPLIES, toQLang, type QLang, type QuickInfo } from '@/lib/quick-replies'

interface Thread {
  bookingId: string; ref: string; guest: string | null; unit: string | null; property?: string | null
  status: string; checkIn: string; checkOut: string; closed: 'ended' | null
  last: { body: string; sender: 'guest' | 'staff' | 'auto'; at: string } | null
  unread: number
}
interface Msg {
  id: string; sender: 'guest' | 'staff' | 'auto'; body: string; at: string; staff: string | null; seen: boolean; media?: ChatMedia | null
  lang?: string | null; translation?: string | null; translationLang?: string | null
}
interface Open { booking: Omit<Thread, 'bookingId' | 'last' | 'unread'> & { id: string }; messages: Msg[]; guestLang?: string; info?: QuickInfo }

const LANG_LABEL: Record<string, string> = { th: 'ไทย', en: 'อังกฤษ', zh: 'จีน', ko: 'เกาหลี', ja: 'ญี่ปุ่น', ru: 'รัสเซีย', ms: 'มาเลย์', fr: 'ฝรั่งเศส', de: 'เยอรมัน', vi: 'เวียดนาม', id: 'อินโดนีเซีย' }
const langName = (l: string | null | undefined) => (l ? LANG_LABEL[l] ?? l.toUpperCase() : '')

/** What the desk's Thai reply is translated into, picked per thread. */
const REPLY_LANGS: [string, string][] = [
  ['en', 'อังกฤษ'], ['zh', 'จีน'], ['ko', 'เกาหลี'], ['ja', 'ญี่ปุ่น'], ['ru', 'รัสเซีย'],
  ['ms', 'มาเลย์'], ['vi', 'เวียดนาม'], ['id', 'อินโดนีเซีย'], ['fr', 'ฝรั่งเศส'], ['de', 'เยอรมัน'],
]
const replyKey = (bookingId: string) => `sann_chat_reply_lang_${bookingId}`

/** "Suksan Buntawee" → "SB", "ZHENG, DEXIN" → "ZD"; one letter for one word. */
const initialsOf = (name: string | null | undefined) => {
  const parts = String(name ?? '').replace(/[,.]/g, ' ').split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase()
}

const bkk = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', ...o })
const shortWhen = (iso: string) => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(iso))
  return day === today ? bkk(iso, { hour: '2-digit', minute: '2-digit' }) : bkk(iso, { day: 'numeric', month: 'short' })
}
const fmtDay = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })

export default function AdminChatPage() {
  const { refreshChatUnread } = useAdminProperty()
  const [threads, setThreads] = useState<Thread[] | null>(null)
  const [channel, setChannel] = useState<string | null>(null)
  const [listErr, setListErr] = useState<string | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [open, setOpen] = useState<Open | null>(null)
  const [text, setText] = useState('')
  const [qLang, setQLang] = useState<QLang>('en')
  // 'auto' = the guest's own language; 'none' = send the Thai as it is.
  // Remembered per booking on this device.
  const [replyLang, setReplyLang] = useState('auto')
  const [langMenu, setLangMenu] = useState(false)
  useEffect(() => {
    if (!sel) return
    let v = 'auto'
    try { v = localStorage.getItem(replyKey(sel)) || 'auto' } catch { /* default */ }
    setReplyLang(v)
  }, [sel])
  const pickReplyLang = (v: string) => {
    setReplyLang(v)
    if (v === 'none') setQLang('th')
    else if (v === 'en' || v === 'zh') setQLang(v)
    try { if (sel) localStorage.setItem(replyKey(sel), v) } catch { /* this visit only */ }
  }
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [upload, setUpload] = useState<{ pct: number; kind: 'image' | 'video' } | null>(null)
  const [viewer, setViewer] = useState<string | null>(null)
  const uploading = upload !== null
  const toEnd = () => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight }
  const listRef = useRef<HTMLDivElement>(null)
  const selRef = useRef(sel)
  selRef.current = sel

  // From a notification: /admin/chat?b=<booking id>
  useEffect(() => {
    const b = new URLSearchParams(window.location.search).get('b')
    if (b) setSel(b)
  }, [])

  const loadList = useCallback(async () => {
    const r = await fetch('/api/admin/chat').catch(() => null)
    const d = r ? await r.json().catch(() => ({})) : {}
    if (!r?.ok) { setListErr(d.error ?? 'โหลดรายการแชทไม่สำเร็จ'); setThreads([]); return }
    setListErr(null); setThreads(d.threads ?? []); setChannel(d.channel ?? null)
  }, [])

  const loadThread = useCallback(async (id: string) => {
    const r = await fetch(`/api/admin/chat/${id}`).catch(() => null)
    const d = r ? await r.json().catch(() => ({})) : {}
    if (!r?.ok) { setErr(d.error ?? 'โหลดแชทไม่สำเร็จ'); return }
    if (selRef.current !== id) return
    setOpen(prev => {
      // Quick replies open in the guest's language, once per thread.
      if (!prev || prev.booking.id !== d.booking?.id) setQLang(toQLang(d.guestLang))
      return d
    })
    setErr(null)
    setThreads(ts => ts?.map(t => (t.bookingId === id ? { ...t, unread: 0 } : t)) ?? ts)
    refreshChatUnread()
  }, [refreshChatUnread])

  useEffect(() => { setThreads(null); void loadList() }, [loadList])
  useEffect(() => {
    setOpen(null); setText(''); setErr(null)
    if (sel) void loadThread(sel)
    try {
      const u = new URL(window.location.href)
      if (sel) u.searchParams.set('b', sel); else u.searchParams.delete('b')
      window.history.replaceState(null, '', u.pathname + u.search)
    } catch { /* URL stays as it was */ }
  }, [sel, loadThread])

  useChatPing(channel, payload => {
    void loadList()
    const s = selRef.current
    if (s && (!payload.booking_id || payload.booking_id === s)) void loadThread(s)
  }, 60_000)

  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [open, uploading])

  async function sendFile(file: File) {
    if (!sel || upload) return
    const id = sel
    setErr(null)
    setUpload({ pct: 0, kind: file.type.startsWith('video/') ? 'video' : 'image' })
    try {
      const att = await uploadForChat(file, `/api/admin/chat/${id}/upload`, {}, pct => setUpload(u => (u ? { ...u, pct } : u)))
      const r = await fetch(`/api/admin/chat/${id}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: '', attachment: att }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error)
      await Promise.all([loadThread(id), loadList()])
    } catch (e) {
      setErr((e instanceof Error && e.message) || 'ส่งไฟล์ไม่สำเร็จ')
    } finally { setUpload(null) }
  }

  async function send() {
    const body = text.trim()
    if (!body || busy || !sel) return
    setBusy(true); setErr(null)
    try {
      const r = await fetch(`/api/admin/chat/${sel}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body, target: replyLang }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) { setErr(d.error ?? 'ส่งไม่สำเร็จ'); return }
      setText('')
      await Promise.all([loadThread(sel), loadList()])
    } catch {
      setErr('เชื่อมต่อไม่สำเร็จ')
    } finally { setBusy(false) }
  }

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!threads || !s) return threads
    return threads.filter(t => [t.guest, t.ref, t.unit, t.property].some(v => String(v ?? '').toLowerCase().includes(s)))
  }, [threads, q])

  // Name the house on each row only when the inbox holds more than one.
  const multi = new Set((threads ?? []).map(t => t.property).filter(Boolean)).size > 1
  const where = (t: Thread) => [multi ? t.property : null, t.unit, t.ref].filter(Boolean).join(' · ')
  const withMsgs = shown?.filter(t => t.last) ?? []
  const quiet = shown?.filter(t => !t.last) ?? []
  const b = open?.booking
  // What the round 🌐 button says: the language the reply will go out in.
  const effective = replyLang === 'auto' ? (open?.guestLang ?? 'en') : replyLang === 'none' ? 'th' : replyLang
  const replyCode = effective === 'th' ? 'TH' : effective.toUpperCase()
  const replyLabel = replyLang === 'auto' ? `อัตโนมัติ (${effective === 'th' ? 'ไม่แปล' : langName(effective)})` : replyLang === 'none' ? 'ไม่แปล' : langName(replyLang)

  const item = (t: Thread) => (
    <button key={t.bookingId} type="button" onClick={() => setSel(t.bookingId)}
      className={`admin-chat-item ${sel === t.bookingId ? 'on' : ''}`} aria-current={sel === t.bookingId ? 'true' : undefined}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span style={{ fontWeight: t.unread ? 700 : 600, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {t.guest ?? t.ref}
        </span>
        {t.last && <span style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', flexShrink: 0 }}>{shortWhen(t.last.at)}</span>}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 2 }}>
        <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {t.last
            ? `${t.last.sender === 'guest' ? '' : t.last.sender === 'auto' ? 'อัตโนมัติ: ' : 'คุณ: '}${t.last.body}`
            : where(t)}
        </span>
        {t.unread > 0 && <span className="admin-nav-count" style={{ marginLeft: 0 }}>{t.unread}</span>}
      </div>
      {t.last && (
        <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', marginTop: 2 }}>
          {where(t)}{t.closed ? ' · ปิดแล้ว' : ''}
        </div>
      )}
    </button>
  )

  return (
    <>
      <AdminTopbar title="Chat" />
      <div className={`admin-chat ${sel ? 'has-sel' : ''}`}>
        <aside className="admin-chat-list">
          <div style={{ padding: 12, borderBottom: '1px solid var(--sann-line)' }}>
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="ค้นหาชื่อ เลขการจอง เตียง หรือที่พัก"
              aria-label="ค้นหาแชท" className="admin-chat-search" />
          </div>
          <div style={{ overflowY: 'auto', flex: 1 }}>
            {threads === null && <div className="admin-chat-empty">กำลังโหลด…</div>}
            {listErr && <div className="admin-chat-empty" style={{ color: 'var(--sann-danger, #A8453B)' }}>{listErr}</div>}
            {threads && !listErr && !shown?.length && (
              <div className="admin-chat-empty">{q ? 'ไม่พบที่ค้นหา' : 'ยังไม่มีแชท และวันนี้ไม่มีแขกเข้าพัก'}</div>
            )}
            {withMsgs.map(item)}
            {quiet.length > 0 && (
              <>
                <div className="admin-chat-group">เข้าพักวันนี้ · ยังไม่มีข้อความ</div>
                {quiet.map(item)}
              </>
            )}
          </div>
        </aside>

        <section className="admin-chat-thread">
          {!sel && (
            <div className="admin-chat-empty" style={{ margin: 'auto' }}>
              เลือกแชททางซ้ายเพื่ออ่านและตอบ<br />
              <span style={{ fontSize: 'var(--fs-caption)' }}>ลูกค้าแชทได้ตั้งแต่วันเช็คอินถึงวันเช็คเอาต์ · นอกเวลา {chatHoursText()} ระบบตอบอัตโนมัติให้</span>
            </div>
          )}
          {sel && (
            <>
              <header className="admin-chat-head">
                <button type="button" className="admin-chat-round admin-chat-back" onClick={() => setSel(null)} aria-label="กลับไปรายการแชท">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M19 12H5M11 18l-6-6 6-6" /></svg>
                </button>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="admin-chat-title">{b?.guest ?? b?.ref ?? '…'}</div>
                  {b && (
                    <div className="admin-chat-sub">
                      {[b.unit, `${fmtDay(b.checkIn)} – ${fmtDay(b.checkOut)}`].filter(Boolean).join(' · ')} ·{' '}
                      <Link href={`/admin/bookings/${b.id}`}>{b.ref}</Link>
                    </div>
                  )}
                </div>
                {b?.closed && <span className="sann-chip">ปิดแล้ว</span>}
                {b && !b.closed && (
                  <div style={{ position: 'relative', flexShrink: 0 }}>
                    <button type="button" className="admin-chat-round admin-chat-langbtn" onClick={() => setLangMenu(o => !o)}
                      aria-haspopup="menu" aria-expanded={langMenu} aria-label={`แปลคำตอบเป็น: ${replyLabel}`} title={`แปลคำตอบเป็น: ${replyLabel}`}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" /></svg>
                      <span className="code">{replyCode}</span>
                    </button>
                    {langMenu && (
                      <>
                        <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setLangMenu(false)} />
                        <div className="admin-chat-langmenu" role="menu" aria-label="แปลคำตอบเป็นภาษา">
                          <div className="hd">แปลคำตอบของเราเป็น</div>
                          {[['auto', `อัตโนมัติ${open?.guestLang ? ` · ${open.guestLang === 'th' ? 'ไม่แปล' : langName(open.guestLang)}` : ''}`], ['none', 'ไม่แปล (ส่งภาษาไทย)'], ...REPLY_LANGS].map(([v, l]) => (
                            <button key={v} type="button" role="menuitemradio" aria-checked={replyLang === v}
                              className={replyLang === v ? 'on' : ''} onClick={() => { pickReplyLang(v); setLangMenu(false) }}>
                              <span>{l}</span>{replyLang === v && <span aria-hidden>✓</span>}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </header>

              <div ref={listRef} className="admin-chat-msgs">
                {!open && !err && <div className="admin-chat-empty">กำลังโหลด…</div>}
                {open?.messages.length === 0 && (
                  <div className="admin-chat-empty">ยังไม่มีข้อความ{b && !b.closed ? ' — พิมพ์ทักลูกค้าได้เลย ลูกค้าจะเห็นในบัตรเข้าพัก และได้รับแจ้งเตือนถ้าเปิดไว้' : ''}</div>
                )}
                {open?.messages.map(m => {
                  const mine = m.sender !== 'guest'
                  const avatar = (
                    <span className={`admin-chat-av ${m.sender}`} aria-hidden>
                      {m.sender === 'auto'
                        ? <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9L12 2.5Zm6.5 12l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6Z" /></svg>
                        : initialsOf(m.sender === 'guest' ? b?.guest : m.staff)}
                    </span>
                  )
                  return (
                    <div key={m.id} className={`admin-chat-row ${mine ? 'mine' : ''}`}>
                      {!mine && avatar}
                      <div className={`admin-chat-bubble ${m.sender}`}>
                        {m.media && <div className="media"><MediaView media={m.media} onOpen={setViewer} onLoad={toEnd} /></div>}
                        {m.body && <div className="body">{m.body}</div>}
                        {/* A guest line in Thai for the desk; a desk line as the
                            guest reads it, so the reply can be checked. */}
                        {m.translation && (
                          <div className="tr">
                            <span className="tr-label">
                              {m.sender === 'guest' ? `แปลจาก${langName(m.lang)}` : `ลูกค้าเห็นเป็นภาษา${langName(m.translationLang)}`}
                            </span>
                            {m.translation}
                          </div>
                        )}
                        <div className="meta">
                          {m.sender === 'auto' ? 'อัตโนมัติ · ' : m.staff ? `${m.staff.split(' ')[0]} · ` : ''}
                          {bkk(m.at, { hour: '2-digit', minute: '2-digit' })}
                          {m.sender === 'staff' && m.seen ? ' · อ่านแล้ว' : ''}
                        </div>
                      </div>
                      {mine && avatar}
                    </div>
                  )
                })}
                {upload && <UploadingBubble pct={upload.pct} kind={upload.kind} label="กำลังส่ง" />}
              </div>
              {viewer && <Lightbox url={viewer} onClose={() => setViewer(null)} />}

              {err && <div className="admin-chat-err">{err}</div>}
              {b && !b.closed ? (
                <div className="admin-chat-dock">
                {open?.info && (
                  <div className="admin-chat-quick" role="toolbar" aria-label="ข้อความตอบเร็ว">
                    <div className="admin-chat-quick-lang" role="group" aria-label="ภาษาของข้อความตอบเร็ว">
                      {(['th', 'en', 'zh'] as QLang[]).map(l => (
                        <button key={l} type="button" aria-pressed={qLang === l} className={qLang === l ? 'on' : ''} onClick={() => setQLang(l)}>
                          {l === 'th' ? 'TH' : l === 'zh' ? '中文' : 'EN'}
                        </button>
                      ))}
                    </div>
                    {QUICK_REPLIES.filter(r => !r.needs || r.needs(open.info!)).map(r => (
                      <button key={r.id} type="button" className="admin-chat-chip" onClick={() => {
                        const line = r.text(qLang, open.info!)
                        setText(t => (t.trim() ? `${t.trimEnd()}\n${line}` : line))
                        requestAnimationFrame(() => boxRef.current?.focus())
                      }}>{r.label}</button>
                    ))}
                  </div>
                )}
                <form className="admin-chat-compose" onSubmit={e => { e.preventDefault(); void send() }}>
                  <AttachButton bare onPick={f => void sendFile(f)} disabled={!!upload} label="ส่งรูปหรือวิดีโอ" />
                  <textarea ref={boxRef} value={text} onChange={e => setText(e.target.value)} rows={1} maxLength={1000}
                    placeholder="พิมพ์ตอบลูกค้า…" title="Enter เพื่อส่ง · Shift+Enter ขึ้นบรรทัดใหม่" aria-label="ข้อความถึงลูกค้า"
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(hover: hover)').matches) {
                        e.preventDefault(); void send()
                      }
                    }} />
                  <button type="submit" className="admin-chat-send" disabled={busy || !text.trim()} aria-label={busy ? 'กำลังส่ง' : 'ส่ง'}>
                    {busy
                      ? <span className="spin" aria-hidden />
                      : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 19V5M6 11l6-6 6 6" /></svg>}
                  </button>
                </form>
                </div>
              ) : b ? (
                <div className="admin-chat-closed">
                  การเข้าพักนี้สิ้นสุดแล้ว อ่านย้อนหลังได้ แต่ส่งข้อความไม่ได้
                </div>
              ) : null}
            </>
          )}
        </section>
      </div>
    </>
  )
}
