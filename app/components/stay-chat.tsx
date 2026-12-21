'use client'
// The guest's side of the chat with the desk, on the stay pass.
//
// A floating button (with an unread badge) that opens a full-screen thread.
// Shown only while the chat is open — check-in day to check-out day — which
// the server decides and sends as `closed` on the pass.
//
// While a desk reply is unread and the thread is closed, a bubble above the
// button shows it ("ข้อความใหม่จากเจ้าหน้าที่" + the first lines), the button
// pulses, and the phone buzzes once when it arrives live. Tapping the bubble
// opens the thread; its ✕ hides it until the next message.
//
// Live without polling: the pass listens on this booking's Realtime channel
// (lib/use-chat-ping.ts) and re-reads when the desk writes. A staff reply also
// arrives as a phone notification if the guest turned those on
// (components/stay-app-card.tsx); tapping it opens the pass with ?chat=1,
// which opens this thread straight away.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useChatPing } from '@/lib/use-chat-ping'
import { chatHoursText } from '@/lib/chat-hours'
import { uploadForChat } from '@/lib/chat-upload'
import { AttachButton, Lightbox, LineIcon, MediaView, UploadingBubble, type ChatMedia } from '@/components/chat-media'
import { BRAND_NAME } from '@/lib/brand'

type Lang = 'th' | 'en' | 'zh'
interface Msg { id: string; sender: 'guest' | 'staff' | 'auto'; body: string; at: string; media?: ChatMedia | null; translation?: string | null }
interface Latest { id: string; body: string; at: string }

export function StayChat({ token, lang, channel, initialUnread, initialLatest = null, t }: {
  token: string
  lang: Lang
  channel: string
  initialUnread: number
  initialLatest?: Latest | null
  t: (th: string, en: string, zh?: string) => string
}) {
  const [latest, setLatest] = useState<Latest | null>(initialLatest)
  const [hiddenId, setHiddenId] = useState<string | null>(null)
  useEffect(() => { setLatest(initialLatest) }, [initialLatest?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState(false)
  const [unread, setUnread] = useState(initialUnread)
  const [msgs, setMsgs] = useState<Msg[] | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [upload, setUpload] = useState<{ pct: number; kind: 'image' | 'video' } | null>(null)
  const [viewer, setViewer] = useState<string | null>(null)
  const uploading = upload !== null
  const toEnd = () => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight }
  const listRef = useRef<HTMLDivElement>(null)
  const openRef = useRef(open)
  openRef.current = open
  // The page hands a fresh t() every render; read it through a ref so the
  // loaders below stay stable and the open thread is not re-fetched in a loop.
  const tRef = useRef(t)
  tRef.current = t

  useEffect(() => { setUnread(initialUnread) }, [initialUnread])

  // From a notification tap: /stay/pass/<token>?chat=1
  useEffect(() => {
    try {
      const u = new URL(window.location.href)
      if (u.searchParams.get('chat') === '1') {
        setOpen(true)
        u.searchParams.delete('chat')
        window.history.replaceState(null, '', u.pathname + (u.search || ''))
      }
    } catch { /* leave the URL alone */ }
  }, [])

  const load = useCallback(async () => {
    const r = await fetch(`/api/stay/chat?token=${encodeURIComponent(token)}`).catch(() => null)
    if (!r?.ok) { setErr(tRef.current('โหลดแชทไม่สำเร็จ', 'Could not load the chat', '无法加载聊天')); return }
    const d = await r.json()
    setMsgs(d.messages ?? []); setUnread(0); setLatest(null); setErr(null)
  }, [token])

  const peek = useCallback(async () => {
    const r = await fetch(`/api/stay/chat?token=${encodeURIComponent(token)}&peek=1`).catch(() => null)
    if (!r?.ok) return
    const d = await r.json()
    setUnread(prev => {
      // A new reply while the guest is looking at the pass: one short buzz.
      if ((d.unread ?? 0) > prev) { try { navigator.vibrate?.(120) } catch { /* not supported */ } }
      return d.unread ?? 0
    })
    setLatest(d.latest ?? null)
  }, [token])

  useEffect(() => { if (open) void load() }, [open, load])

  useChatPing(channel, () => { if (openRef.current) void load(); else void peek() })

  // Newest at the bottom, and kept in view as lines arrive.
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [msgs, open, uploading])

  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    // Escape closes the photo viewer first, then the chat.
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[aria-label="รูปภาพ / Photo"]')) setOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = prev; document.removeEventListener('keydown', onKey) }
  }, [open])

  /** A photo or video: straight to Storage, then a line that carries it. */
  async function sendFile(file: File) {
    if (upload) return
    setErr(null)
    setUpload({ pct: 0, kind: file.type.startsWith('video/') ? 'video' : 'image' })
    try {
      const att = await uploadForChat(file, '/api/stay/chat/upload', { token, lang }, pct => setUpload(u => (u ? { ...u, pct } : u)))
      const r = await fetch('/api/stay/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, body: '', lang, attachment: att }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error)
      await load()
    } catch (e) {
      setErr((e instanceof Error && e.message) || t('ส่งไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง', 'Could not send the file — please try again', '文件发送失败，请重试'))
    } finally { setUpload(null) }
  }

  async function send() {
    const body = text.trim()
    if (!body || busy) return
    setBusy(true); setErr(null)
    try {
      const r = await fetch('/api/stay/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, body, lang }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) { setErr(d.error ?? t('ส่งไม่สำเร็จ', 'Could not send', '发送失败')); return }
      setText('')
      await load()
    } catch {
      setErr(t('เชื่อมต่อไม่สำเร็จ', 'Could not reach the server', '无法连接服务器'))
    } finally { setBusy(false) }
  }

  const time = (iso: string) => new Date(iso).toLocaleTimeString(
    lang === 'th' ? 'th-TH' : lang === 'zh' ? 'zh-CN' : 'en-GB',
    { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })
  const day = (iso: string) => new Date(iso).toLocaleDateString(
    lang === 'th' ? 'th-TH' : lang === 'zh' ? 'zh-CN' : 'en-GB',
    { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short' })

  const fab = (
    <button type="button" onClick={() => setOpen(true)} aria-label={t('แชทกับเจ้าหน้าที่', 'Chat with our team', '联系工作人员')}
      style={{
        position: 'fixed', right: 16, bottom: 'calc(16px + env(safe-area-inset-bottom))', zIndex: 60,
        display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 52, padding: '0 20px 0 16px',
        borderRadius: 999, border: 0, cursor: 'pointer', fontFamily: 'inherit',
        background: 'var(--mt-terracotta, #1774ED)', color: '#fff', fontSize: 'var(--fs-body)', fontWeight: 600,
        boxShadow: '0 8px 24px rgba(58,42,34,.28)', overflow: 'visible',
        animation: unread > 0 ? 'mtPulse 1.8s ease-out infinite' : undefined,
      }}>
      <ChatGlyph />
      {t('แชทกับเจ้าหน้าที่', 'Chat with us', '联系我们')}
      {/* The count sits on the corner, red, like an app icon's — the owner
          wanted it to be the first thing seen, not a chip inside the label. */}
      {unread > 0 && (
        <span aria-label={t(`${unread} ข้อความใหม่`, `${unread} new`, `${unread} 条新消息`)} style={{
          position: 'absolute', top: -8, right: -6, minWidth: 28, height: 28, padding: '0 8px', boxSizing: 'border-box',
          borderRadius: 999, background: '#E5332A', color: '#fff', border: '2.5px solid #fff',
          fontSize: 15, fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 2px 6px rgba(0,0,0,.25)',
        }}>{unread > 99 ? '99+' : unread}</span>
      )}
    </button>
  )

  const showBubble = !open && unread > 0 && !!latest && latest.id !== hiddenId
  const bubble = showBubble && (
    <div role="status" style={{
      position: 'fixed', right: 16, left: 16, bottom: 'calc(80px + env(safe-area-inset-bottom))', zIndex: 61,
      display: 'flex', justifyContent: 'flex-end', pointerEvents: 'none',
    }}>
      <div style={{
        pointerEvents: 'auto', position: 'relative', maxWidth: 340, width: '100%',
        background: 'var(--mt-card, #fff)', border: '2px solid var(--mt-terracotta, #1774ED)', borderRadius: 18,
        boxShadow: '0 10px 30px rgba(58,42,34,.28)', animation: 'mtPop .28s cubic-bezier(.2,.8,.2,1)',
      }}>
        <style>{'@keyframes mtPop{from{transform:translateY(12px) scale(.96);opacity:0}to{transform:none;opacity:1}}@keyframes mtPulse{0%{box-shadow:0 0 0 0 rgba(23,116,237,.45)}70%{box-shadow:0 0 0 14px rgba(23,116,237,0)}100%{box-shadow:0 0 0 0 rgba(23,116,237,0)}}'}</style>
        <button type="button" onClick={() => setOpen(true)}
          style={{ display: 'flex', gap: 12, alignItems: 'flex-start', width: '100%', textAlign: 'left', padding: '14px 44px 14px 14px', border: 0, background: 'transparent', cursor: 'pointer', fontFamily: 'inherit', color: 'inherit' }}>
          <span aria-hidden style={{
            flexShrink: 0, minWidth: 48, height: 48, padding: '0 10px', boxSizing: 'border-box', borderRadius: 999,
            background: '#E5332A', color: '#fff', fontSize: 24, fontWeight: 800, lineHeight: 1,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 3px 10px rgba(229,51,42,.35)',
          }}>{unread > 99 ? '99+' : unread}</span>
          <span style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 'var(--fs-body)', fontWeight: 800, color: 'var(--mt-terracotta, #1774ED)', lineHeight: 1.3 }}>
            {t(`ข้อความใหม่ ${unread} ข้อความ`, unread > 1 ? `${unread} new messages` : '1 new message', `${unread} 条新消息`)}
          </div>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted, #5B6B82)', marginTop: 1 }}>
            {t(`จากเจ้าหน้าที่ ${BRAND_NAME}`, `from the ${BRAND_NAME} team`, `来自 ${BRAND_NAME} 工作人员`)}
          </div>
          <div style={{
            marginTop: 6, fontSize: 'var(--fs-body)', lineHeight: 1.45, color: 'var(--mt-ink, #0D294A)',
            display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere',
          }}>{latest!.body}</div>
          <div style={{ marginTop: 6, fontSize: 'var(--fs-caption)', fontWeight: 600, color: 'var(--mt-terracotta, #1774ED)' }}>
            {t('แตะเพื่ออ่านและตอบกลับ', 'Tap to read and reply', '点击查看并回复')} →
          </div>
          </span>
        </button>
        <button type="button" onClick={() => setHiddenId(latest!.id)} aria-label={t('ซ่อน', 'Hide', '隐藏')}
          style={{ position: 'absolute', top: 6, right: 6, width: 36, height: 36, borderRadius: 999, border: 0, background: 'transparent', cursor: 'pointer', fontSize: 14, color: 'var(--mt-muted, #5B6B82)' }}>✕</button>
      </div>
    </div>
  )

  if (!open) return <>{bubble}{fab}</>

  let lastDay = ''
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={t('แชทกับเจ้าหน้าที่', 'Chat with our team', '联系工作人员')}
      style={{
        position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', flexDirection: 'column',
        background: 'var(--mt-bg, #F4F7FB)', color: 'var(--mt-ink, #0D294A)',
      }}>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px',
        paddingTop: 'calc(12px + env(safe-area-inset-top))',
        background: 'var(--mt-card, #fff)', borderBottom: '1px solid var(--mt-line, #E2E9F2)',
      }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 'var(--fs-body)', fontWeight: 700 }}>{t(`แชทกับเจ้าหน้าที่ ${BRAND_NAME}`, `Chat with the ${BRAND_NAME} team`, `联系 ${BRAND_NAME} 工作人员`)}</div>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted, #5B6B82)' }}>
            {t(`ตอบในเวลาทำการ ${chatHoursText()} น.`, `We reply during desk hours, ${chatHoursText()}`, `工作时间 ${chatHoursText()} 内回复`)}
          </div>
        </div>
        <button type="button" onClick={() => setOpen(false)} aria-label={t('ปิด', 'Close', '关闭')}
          style={{ width: 44, height: 44, borderRadius: 999, border: '1px solid var(--mt-line, #E2E9F2)', background: 'transparent', cursor: 'pointer', fontSize: 18, color: 'inherit' }}>
          ✕
        </button>
      </div>

      <div ref={listRef} style={{ flex: 1, overflowY: 'auto', padding: '16px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {msgs === null && !err && (
          <div style={{ textAlign: 'center', color: 'var(--mt-muted, #5B6B82)', fontSize: 'var(--fs-small)', marginTop: 24 }}>{t('กำลังโหลด…', 'Loading…', '加载中…')}</div>
        )}
        {msgs?.length === 0 && (
          <div style={{ textAlign: 'center', color: 'var(--mt-muted, #5B6B82)', fontSize: 'var(--fs-small)', lineHeight: 1.7, margin: '24px 12px' }}>
            {t('มีอะไรให้ช่วย พิมพ์บอกเราได้เลยครับ เช่น ขอผ้าห่มเพิ่ม หรือสอบถามการเดินทาง ส่งรูปหรือวิดีโอได้ด้วยปุ่ม',
               'Anything you need? Type it here — an extra blanket, directions, anything. Photos and videos too, with the',
               '需要什么帮助？请在这里留言，例如加一条毯子或询问交通。也可以用')}
            {' '}<LineIcon name="photo" size={20} />{' '}
            {t('', 'button.', '按钮发送照片或视频。')}
          </div>
        )}
        {msgs?.map(m => {
          const d = day(m.at)
          const showDay = d !== lastDay
          lastDay = d
          const mine = m.sender === 'guest'
          return (
            <React.Fragment key={m.id}>
              {showDay && <div style={{ alignSelf: 'center', fontSize: 'var(--fs-micro)', color: 'var(--mt-muted, #5B6B82)', margin: '6px 0' }}>{d}</div>}
              <div style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '82%' }}>
                {m.sender === 'auto' && (
                  <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--mt-muted, #5B6B82)', marginBottom: 3 }}>{t('ข้อความอัตโนมัติ', 'Automatic reply', '自动回复')}</div>
                )}
                <div style={{
                  padding: m.media ? 4 : '10px 13px', borderRadius: 16, fontSize: 'var(--fs-body)', lineHeight: 1.5,
                  whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
                  background: mine ? 'var(--mt-terracotta, #1774ED)' : 'var(--mt-card, #fff)',
                  color: mine ? '#fff' : m.sender === 'auto' ? 'var(--mt-muted, #5B6B82)' : 'inherit',
                  border: mine ? 0 : '1px solid var(--mt-line, #E2E9F2)',
                  borderBottomRightRadius: mine ? 4 : 16, borderBottomLeftRadius: mine ? 16 : 4,
                }}>
                  {m.media && <MediaView media={m.media} onOpen={setViewer} onLoad={toEnd} />}
                  {/* A desk reply in the guest's own language, the original under it. */}
                  {m.body && m.translation ? (
                    <div style={m.media ? { padding: '6px 9px 4px' } : undefined}>
                      {m.translation}
                      <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--mt-line, #E2E9F2)', fontSize: 'var(--fs-small)', opacity: 0.7 }}>
                        <span style={{ fontSize: 'var(--fs-micro)' }}>{t('ต้นฉบับ', 'Original', '原文')} · </span>{m.body}
                      </div>
                    </div>
                  ) : m.body && <div style={m.media ? { padding: '6px 9px 4px' } : undefined}>{m.body}</div>}
                </div>
                <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--mt-muted, #5B6B82)', marginTop: 3, textAlign: mine ? 'right' : 'left' }}>{time(m.at)}</div>
              </div>
            </React.Fragment>
          )
        })}
        {upload && <UploadingBubble pct={upload.pct} kind={upload.kind} label={t('กำลังส่ง', 'Sending', '发送中')} />}
      </div>
      {viewer && <Lightbox url={viewer} onClose={() => setViewer(null)} />}

      {err && (
        <div style={{ margin: '0 14px 8px', padding: '9px 12px', borderRadius: 10, background: '#FEF2F2', color: '#B91C1C', border: '1px solid #FECACA', fontSize: 'var(--fs-small)' }}>{err}</div>
      )}
      <form onSubmit={e => { e.preventDefault(); void send() }}
        style={{
          display: 'flex', alignItems: 'flex-end', gap: 8, padding: '10px 12px',
          paddingBottom: 'calc(10px + env(safe-area-inset-bottom))',
          background: 'var(--mt-card, #fff)', borderTop: '1px solid var(--mt-line, #E2E9F2)',
        }}>
        <AttachButton onPick={f => void sendFile(f)} disabled={!!upload}
          label={t('ส่งรูปหรือวิดีโอ', 'Send a photo or video', '发送照片或视频')} />
        <textarea value={text} onChange={e => setText(e.target.value)} rows={1} maxLength={1000}
          placeholder={t('พิมพ์ข้อความ…', 'Type a message…', '输入消息…')}
          aria-label={t('ข้อความ', 'Message', '消息')}
          style={{
            flex: 1, resize: 'none', maxHeight: 120, minHeight: 44, padding: '11px 14px', borderRadius: 22,
            border: '1px solid var(--mt-line, #E2E9F2)', background: 'var(--mt-bg, #F4F7FB)',
            font: 'inherit', fontSize: 16, color: 'inherit', lineHeight: 1.4, fieldSizing: 'content',
          } as React.CSSProperties} />
        <button type="submit" disabled={busy || !text.trim()}
          style={{
            minHeight: 44, padding: '0 18px', borderRadius: 22, border: 0, fontFamily: 'inherit',
            fontSize: 'var(--fs-body)', fontWeight: 600, cursor: busy || !text.trim() ? 'default' : 'pointer',
            background: 'var(--mt-terracotta, #1774ED)', color: '#fff', opacity: busy || !text.trim() ? 0.5 : 1,
          }}>
          {busy ? '…' : t('ส่ง', 'Send', '发送')}
        </button>
      </form>
    </div>,
    document.body,
  )
}

function ChatGlyph() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 5.5h16v10H9l-5 4v-14Z" />
    </svg>
  )
}
