'use client'
// components/sasani-chat — ซาซานิ on /stay: the key-cat who checks free beds
// and rooms, quotes the price and books, in a chat.
//
// The conversation is held by the page (useSasani), not by this component:
// /stay draws each screen as a separate tree, so a component that owned the
// chat would forget it every time the guest moved between screens.
//
// What reaches the server is only what was said — the guest's words and hers.
// A booking she made is told back to her as a line of text in the next request,
// so she knows not to make it twice (the server also refuses a second one in
// the same reply, and caps bookings per device).
//
// Hidden unless /api/stay/sasani says she is on: switched on in Admin →
// Settings, migration 092 run, and a Claude key on the server.
import React, { useEffect, useRef, useState } from 'react'
import { segments } from '@/lib/rich-text'
import { useTyping, typingBudget, markFresh, type TypeToken } from '@/lib/typing'
import type { SasaniCard, SasaniEvent, SasaniRooms } from '@/lib/sasani'
import { RoomCards, cardsFromSasani } from '@/components/room-cards'

type L = 'th' | 'en' | 'zh'
const norm = (lang: string): L => {
  const l = String(lang).toLowerCase()
  return l === 'th' ? 'th' : l === 'zh' ? 'zh' : 'en'
}

type Item =
  | { kind: 'me'; text: string }
  | { kind: 'bot'; text: string }
  | { kind: 'card'; card: SasaniCard }
  | { kind: 'rooms'; rooms: SasaniRooms }
  | { kind: 'err'; code: ErrCode }
type ErrCode = 'busy' | 'slow_down' | 'off' | 'refused' | 'error'

// ── Copy ─────────────────────────────────────────────────────────────────────
// Her own dictionary, in all three languages, like components/id-scan: /stay
// and the Stay Pass call their translators with different argument orders.

const COPY = {
  name:     { th: 'ซาซานิ', en: 'Sasani', zh: 'Sasani' },
  role:     { th: 'ผู้ช่วยจองห้อง · AI', en: 'Booking assistant · AI', zh: '预订助手 · AI' },
  hi: {
    th: 'สวัสดีค่ะ **ซาซานิ**เองค่ะ เช็คเตียงและห้องว่าง เสนอราคา และจองให้ในแชทนี้ได้เลยค่ะ อยากเข้าพักวันไหน กี่ท่านคะ?',
    en: 'Hi! I’m **Sasani**. I can check free beds and rooms, quote the price and book your stay right here. Which dates, and how many of you?',
    zh: '您好！我是 **Sasani**。我可以为您查询空床位和空房、报价，并直接在这里为您预订。请问您想哪几天入住，几位？',
  },
  entryTitle: { th: 'เช็คอิน หรือจองกับซาซานิ', en: 'Check in or book with Sasani', zh: '与 Sasani 办理入住或预订' },
  entrySub: {
    th: 'ตอบทีละคำถาม ส่งรูปบัตรในแชท แล้วรับ Stay Pass ได้เลยค่ะ',
    en: 'One question at a time — send your ID as a photo, and get your Stay Pass at the end.',
    zh: '逐一回答问题，在聊天中发送证件照片，最后获取您的 Stay Pass。',
  },
  fab:      { th: 'คุยกับซาซานิ', en: 'Chat with Sasani', zh: '与 Sasani 聊天' },
  close:    { th: 'ปิดแชท', en: 'Close chat', zh: '关闭聊天' },
  ph:       { th: 'พิมพ์ข้อความถึงซาซานิ…', en: 'Message Sasani…', zh: '给 Sasani 发消息…' },
  send:     { th: 'ส่ง', en: 'Send', zh: '发送' },
  typing:   { th: 'ซาซานิกำลังพิมพ์…', en: 'Sasani is typing…', zh: 'Sasani 正在输入…' },
  // What she is doing while the guest waits (see doingFor) — said, not a
  // row of dots: the owner asked that she always tell the guest.
  read:     { th: 'ซาซานิกำลังอ่านข้อความของท่านค่ะ…', en: 'Reading your message…', zh: '正在阅读您的消息…' },
  rooms:    { th: 'กำลังเช็คห้องว่างและราคาให้ค่ะ…', en: 'Checking free rooms and prices for you…', zh: '正在为您查询空房和价格…' },
  book:     { th: 'กำลังสร้างการจองให้ค่ะ…', en: 'Making your booking…', zh: '正在为您创建预订…' },
  answer:   { th: 'กำลังหาคำตอบให้ค่ะ…', en: 'Finding the answer for you…', zh: '正在为您查找答案…' },
  slowTail: { th: ' อีกสักครู่นะคะ', en: ' — one moment', zh: '，请稍候' },
  foot: {
    th: 'ซาซานิเป็น AI อาจตอบผิดได้ — ราคาและการจองมาจากระบบของเราโดยตรง',
    en: 'Sasani is an AI and can make mistakes — prices and bookings come straight from our system.',
    zh: 'Sasani 是 AI，可能会出错 — 价格和预订均直接来自我们的系统。',
  },
  sugg: {
    th: ['เตียงดอร์มคืนนี้ 1 คน', 'ห้องดับเบิล เสาร์–อาทิตย์นี้', 'Family Room 4 คน ศุกร์–อาทิตย์', 'เช็คอินกี่โมง จอดรถได้ไหม'],
    en: ['A dorm bed tonight', 'Double room this weekend', 'Family room for 4, Fri–Sun', 'Check-in time and parking?'],
    zh: ['今晚一个宿舍床位', '这个周末的双人房', '家庭房 4 人，周五到周日', '几点入住？可以停车吗？'],
  },
  card:     { th: 'การจอง', en: 'Booking', zh: '预订' },
  bookRoom: { th: 'จองห้องนี้', en: 'Book this room', zh: '预订此房' },
  bookMsg:  { th: (n: string) => `ขอจอง ${n}`, en: (n: string) => `I’d like to book the ${n}`, zh: (n: string) => `我想预订${n}` },
  pending:  { th: 'รอชำระเงิน', en: 'Awaiting payment', zh: '待付款' },
  paid:     { th: 'ยืนยันแล้ว', en: 'Confirmed', zh: '已确认' },
  pay:      { th: 'ชำระเงิน', en: 'Pay now', zh: '立即付款' },
  total:    { th: 'รวม', en: 'Total', zh: '合计' },
  nights:   { th: 'คืน', en: 'nights', zh: '晚' },
  night:    { th: 'คืน', en: 'night', zh: '晚' },
  holdTill: { th: 'กันไว้ให้ถึง {t} น. — ชำระเพื่อยืนยันการจอง', en: 'Held until {t} — pay to confirm', zh: '保留至 {t} — 付款后确认' },
  hold:     { th: 'กันไว้ให้ 30 นาที — ชำระเพื่อยืนยันการจอง', en: 'Held for 30 minutes — pay to confirm', zh: '保留 30 分钟 — 付款后确认' },
  noLink:   { th: 'ทักเราทาง WhatsApp เพื่อชำระเงินนะคะ', en: 'Please message us on WhatsApp to pay.', zh: '请通过 WhatsApp 联系我们付款。' },
  mail:     { th: 'รายละเอียดและลิงก์เช็คอินออนไลน์ส่งไปที่อีเมลแล้วค่ะ', en: 'Details and your online check-in link are in your email.', zh: '详情和在线入住链接已发送到您的邮箱。' },
  human:    { th: 'คุยกับเจ้าหน้าที่ (WhatsApp)', en: 'Talk to us on WhatsApp', zh: '通过 WhatsApp 联系我们' },
  err: {
    busy: {
      th: 'วันนี้ซาซานิคุยกับแขกเยอะมากแล้วค่ะ จองได้ที่ “วอล์กอิน · จองเลย” หรือทักเจ้าหน้าที่ทาง WhatsApp นะคะ',
      en: 'Sasani has talked with a lot of guests today. You can book with “Walk-in · book now”, or message us on WhatsApp.',
      zh: 'Sasani 今天已接待了很多客人。您可以通过“现场入住 · 立即预订”预订，或通过 WhatsApp 联系我们。',
    },
    slow_down: {
      th: 'ข้อความถี่เกินไปค่ะ รอสักหนึ่งนาทีแล้วลองใหม่นะคะ',
      en: 'That’s a lot of messages at once — please wait a minute and try again.',
      zh: '消息太频繁了，请稍等一分钟再试。',
    },
    off: {
      th: 'ตอนนี้ซาซานิไม่ว่างค่ะ จองได้ที่ “วอล์กอิน · จองเลย” หรือทักเจ้าหน้าที่ทาง WhatsApp นะคะ',
      en: 'Sasani isn’t available right now. You can book with “Walk-in · book now”, or message us on WhatsApp.',
      zh: 'Sasani 暂时无法使用。您可以通过“现场入住 · 立即预订”预订，或通过 WhatsApp 联系我们。',
    },
    refused: {
      th: 'เรื่องนี้ซาซานิช่วยไม่ได้ค่ะ ลองถามแบบอื่น หรือทักเจ้าหน้าที่นะคะ',
      en: 'I can’t help with that one — try asking another way, or message us.',
      zh: '这个问题我帮不上忙 — 请换个方式提问，或联系我们。',
    },
    error: {
      th: 'ขัดข้องชั่วคราวค่ะ ลองส่งข้อความนั้นอีกครั้งนะคะ',
      en: 'Something went wrong — please send that again.',
      zh: '出了点问题 — 请再发送一次。',
    },
  },
} as const

// ── The conversation ─────────────────────────────────────────────────────────

const STORE = 'sann_sasani_chat_v1'
const ERR_CODES: ErrCode[] = ['busy', 'slow_down', 'off', 'refused', 'error']

export interface SasaniState {
  enabled: boolean
  /** The on/off check has answered (or failed) — until then `enabled` is only a default. */
  ready: boolean
  open: boolean
  setOpen: (v: boolean) => void
  items: Item[]
  busy: boolean
  slow: boolean
  /** What she is doing for the message being answered (see doingFor). */
  doing: Doing
  draft: string
  setDraft: (v: string) => void
  send: (text: string, lang: string) => void
}

/** What the server is sent: plain turns, alternating, a booking as a line of text. */
function toHistory(items: Item[]) {
  const turns: { role: 'user' | 'assistant'; content: string }[] = []
  const push = (role: 'user' | 'assistant', content: string) => {
    const last = turns[turns.length - 1]
    if (last && last.role === role) last.content += '\n\n' + content
    else turns.push({ role, content })
  }
  for (const it of items) {
    if (it.kind === 'me') push('user', it.text)
    else if (it.kind === 'bot') push('assistant', it.text)
    else if (it.kind === 'card') {
      const c = it.card
      push('assistant', `(Booking ${c.refs.join(', ')} was created in this chat: ${c.checkIn} → ${c.checkOut}, `
        + `${c.lines.map(l => `${l.qty}× ${l.name}`).join(', ')}, total ${c.total} THB, `
        + `${c.status === 'confirmed' ? 'confirmed' : 'awaiting payment'}.)`)
    } else if (it.kind === 'rooms') {
      // So she knows what the guest is looking at when they say "that one".
      const r = it.rooms
      push('assistant', `(Room cards shown for ${r.checkIn} → ${r.checkOut}: `
        + `${r.rooms.map(x => `${x.name} [${x.unit}] ${x.total} THB`).join('; ')}.)`)
    }
  }
  while (turns.length && turns[0].role !== 'user') turns.shift()
  return turns.slice(-16)
}

export function useSasani(): SasaniState {
  const [enabled, setEnabled] = useState(false)
  const [ready, setReady] = useState(false)
  const [open, setOpenRaw] = useState(false)
  const [items, setItems] = useState<Item[]>([])
  const [busy, setBusy] = useState(false)
  const [slow, setSlow] = useState(false)
  const [doing, setDoing] = useState<Doing>('read')
  const [draft, setDraft] = useState('')
  const loaded = useRef(false)

  useEffect(() => {
    let live = true
    fetch('/api/stay/sasani').then(r => r.json()).then(j => { if (live) setEnabled(!!j?.enabled) }).catch(() => {}).finally(() => { if (live) setReady(true) })
    // A reload, or coming back from the payment page, keeps the chat — and the
    // booking card in it. Session-scoped: closing the tab forgets it.
    try {
      const raw = sessionStorage.getItem(STORE)
      if (raw) {
        const saved = JSON.parse(raw)
        if (Array.isArray(saved)) setItems(saved.filter((x: Item) => x && typeof x === 'object' && 'kind' in x))
      }
    } catch { /* storage blocked or corrupt — start fresh */ }
    loaded.current = true
    return () => { live = false }
  }, [])

  useEffect(() => {
    if (!loaded.current) return
    try { sessionStorage.setItem(STORE, JSON.stringify(items.slice(-60))) } catch { /* full or blocked */ }
  }, [items])

  const setOpen = (v: boolean) => {
    setOpenRaw(v)
    // The panel covers the page; the page behind must not scroll under a thumb.
    if (typeof document !== 'undefined') document.body.style.overflow = v ? 'hidden' : ''
  }

  function send(text: string, lang: string) {
    const said = text.trim().slice(0, 1000)
    if (!said || busy) return
    const next: Item[] = [...items, { kind: 'me', text: said }]
    setItems(next); setDraft(''); setBusy(true); setSlow(false)
    // Reading first, then what this message will have her do.
    setDoing('read')
    const topic = doingFor(said, items)
    const doingTimer = setTimeout(() => setDoing(topic), 1500)
    const slowTimer = setTimeout(() => setSlow(true), 7000)
    fetch('/api/stay/sasani', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lang: norm(lang), messages: toHistory(next) }),
      signal: AbortSignal.timeout(70_000),
    })
      .then(r => r.json().catch(() => ({})))
      .then((j: { ok?: boolean; code?: string; events?: SasaniEvent[] }) => {
        if (j?.ok && Array.isArray(j.events)) {
          // Her words first, then the room cards she is talking about, then a
          // booking card — however the tool rounds happened to interleave.
          const add: Item[] = [
            ...j.events.flatMap((e): Item[] => e.type === 'text' ? [markFresh<Item>({ kind: 'bot', text: e.text })] : []),
            ...j.events.flatMap((e): Item[] => e.type === 'rooms' ? [{ kind: 'rooms', rooms: e.rooms }] : []),
            ...j.events.flatMap((e): Item[] => e.type === 'card' ? [{ kind: 'card', card: e.card }] : []),
          ]
          setItems(prev => [...prev, ...(add.length ? add : [{ kind: 'err', code: 'error' } as Item])])
          return
        }
        const code = (ERR_CODES as string[]).includes(String(j?.code)) ? j.code as ErrCode : 'error'
        if (code === 'off') setEnabled(false)
        setItems(prev => [...prev, { kind: 'err', code }])
      })
      .catch(() => setItems(prev => [...prev, { kind: 'err', code: 'error' }]))
      .finally(() => { clearTimeout(doingTimer); clearTimeout(slowTimer); setBusy(false); setSlow(false) })
  }

  return { enabled, ready, open, setOpen, items, busy, slow, doing, draft, setDraft, send }
}

export type Doing = 'read' | 'rooms' | 'book' | 'answer'

/**
 * What Sasani is doing for this message, for the line the guest reads while
 * they wait.
 *
 * The answer arrives in one piece when she has finished, so the page cannot
 * watch her tools run; it reads the guest's message instead. A "yes" to her
 * booking summary is her making the booking; dates, rooms, beds or prices are
 * her checking what is free; anything else is her finding the answer. Each is
 * what she does for that kind of message — and "finding the answer" is true
 * of all of them, so a guess that misses still says nothing false.
 */
export function doingFor(text: string, before: { kind: string; text?: string }[]): Doing {
  const lastBot = [...before].reverse().find(x => x.kind === 'bot')?.text ?? ''
  const s = text.normalize().toLowerCase()
  const asked = /ยืนยันการจอง|shall i book|book it for you|确认预订/i.test(lastBot)
  if (asked && /^(ใช่|ยืนยัน|ได้|โอเค|ok|okay|yes|yep|sure|confirm|จอง|好|确认|是)/i.test(s.trim())) return 'book'
  if (/ว่าง|ห้อง|เตียง|ดอร์ม|ราคา|กี่บาท|คืน|พรุ่งนี้|วันนี้|เสาร์|อาทิตย์|ศุกร์|จันทร์|อังคาร|พุธ|พฤหัส|สุดสัปดาห์|จอง|\d{1,2}\s*[/.-]\s*\d{1,2}|available|free|room|bed|dorm|price|rate|night|tonight|tomorrow|weekend|book|空|房|床|价格|晚|明天|周末/i.test(s)) return 'rooms'
  return 'answer'
}

// ── Drawing ──────────────────────────────────────────────────────────────────

export const SASANI_CSS = `
.s-bob{animation:s-bob 3s ease-in-out infinite;transform-box:fill-box;transform-origin:50% 100%}
@keyframes s-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
.s-eye{animation:s-blink 4.2s infinite;transform-box:fill-box;transform-origin:center}
@keyframes s-blink{0%,92%,100%{transform:scaleY(1)}95%{transform:scaleY(.1)}}
.s-ear{animation:s-ear 5s ease-in-out infinite;transform-box:fill-box;transform-origin:50% 100%}
@keyframes s-ear{0%,80%,100%{transform:rotate(0)}84%{transform:rotate(-14deg)}88%{transform:rotate(4deg)}92%{transform:rotate(-8deg)}}
.s-tail{animation:s-tail 1.8s ease-in-out infinite;transform-box:fill-box;transform-origin:0% 100%}
@keyframes s-tail{0%,100%{transform:rotate(-8deg)}50%{transform:rotate(14deg)}}
.s-key{animation:s-key 2.6s ease-in-out infinite;transform-box:fill-box;transform-origin:50% 0%}
@keyframes s-key{0%,100%{transform:rotate(-10deg)}50%{transform:rotate(10deg)}}
.s-glow{animation:s-glow 2.2s ease-in-out infinite}
@keyframes s-glow{0%,100%{opacity:.35}50%{opacity:1}}
.s-dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--sann-muted);margin-right:4px;animation:s-dot 1.2s ease-in-out infinite}
.s-dot:nth-child(2){animation-delay:.15s}.s-dot:nth-child(3){animation-delay:.3s}
@keyframes s-dot{0%,80%,100%{opacity:.25;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}
.s-sugg::-webkit-scrollbar{display:none}
@media (prefers-reduced-motion: reduce){.s-bob,.s-eye,.s-ear,.s-tail,.s-key,.s-glow,.s-dot{animation:none}}
`

export function SasaniCat({ size = 40 }: { size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      <g className="s-bob">
        <path className="s-tail" d="M48 56 Q60 52 57 40" fill="none" stroke="#E8C9A8" strokeWidth="5" strokeLinecap="round" />
        <path className="s-ear" d="M14 26 L17 9 L28 19 Z" fill="#F3DDC6" stroke="#E8C9A8" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M50 26 L47 9 L36 19 Z" fill="#F3DDC6" stroke="#E8C9A8" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M17.5 21 L18.5 13 L24 18 Z" fill="#F6A9A0" />
        <path d="M46.5 21 L45.5 13 L40 18 Z" fill="#F6A9A0" />
        <ellipse cx="32" cy="37" rx="20" ry="18" fill="#F3DDC6" />
        <path d="M26 20 Q32 17 38 20" fill="none" stroke="#E0B994" strokeWidth="2" strokeLinecap="round" />
        <ellipse className="s-eye" cx="25" cy="35" rx="2.5" ry="3.2" fill="#1B1714" />
        <ellipse className="s-eye" cx="39" cy="35" rx="2.5" ry="3.2" fill="#1B1714" />
        <path d="M30.5 40 L33.5 40 L32 42 Z" fill="#E0857A" />
        <path d="M32 42 Q29.5 45 27.5 43.5 M32 42 Q34.5 45 36.5 43.5" fill="none" stroke="#1B1714" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M15 38 H22 M15 42 L22 40.5 M49 38 H42 M49 42 L42 40.5" stroke="#C9A584" strokeWidth="1.1" strokeLinecap="round" />
        <path d="M18 50 Q32 57 46 50" fill="none" stroke="#B23D1D" strokeWidth="3.5" strokeLinecap="round" />
        <g className="s-key">
          <circle cx="32" cy="57" r="3.4" fill="none" stroke="#E2A93B" strokeWidth="2" />
          <path d="M32 60.2 V64 M32 62.5 H34.2" stroke="#E2A93B" strokeWidth="2" strokeLinecap="round" />
          <circle className="s-glow" cx="32" cy="57" r="1.2" fill="#F8D16B" />
        </g>
      </g>
    </svg>
  )
}

/** Her words: **bold**, "- " lists and paragraphs — nothing else is rendered. */
/** Her words. A reply that has just arrived (`token` marked fresh) types
 *  itself out letter by letter — lib/typing; the rest appear whole. */
function Said({ text, token }: { text: string; token?: TypeToken }) {
  const limit = useTyping(text, token)
  const cut = typingBudget(limit)
  const blocks = text.split(/\n{2,}/)
  const inline = (s: string, k: number) => segments(s).map((sg, i) => sg.bold ? <b key={`${k}-${i}`}>{cut(sg.text)}</b> : <React.Fragment key={`${k}-${i}`}>{cut(sg.text)}</React.Fragment>)
  return (
    <>
      {limit !== Infinity && <span className="sr-only">{text.replace(/\*\*/g, '')}</span>}
      <div aria-hidden={limit !== Infinity || undefined}>
      {blocks.map((b, bi) => {
        const lines = b.split('\n').filter(l => l.trim())
        const isList = lines.length > 0 && lines.every(l => /^\s*[-•]\s+/.test(l))
        if (isList) {
          return (
            <ul key={bi} style={{ margin: bi ? '6px 0 0' : 0, paddingLeft: 18 }}>
              {lines.map((l, li) => <li key={li}>{inline(l.replace(/^\s*[-•]\s+/, ''), li)}</li>)}
            </ul>
          )
        }
        return (
          <p key={bi} style={{ margin: bi ? '6px 0 0' : 0 }}>
            {lines.map((l, li) => {
              const bullet = /^\s*[-•]\s+/.test(l)
              return (
                <React.Fragment key={li}>
                  {li > 0 && <br />}
                  {bullet ? '• ' : ''}{inline(bullet ? l.replace(/^\s*[-•]\s+/, '') : l, li)}
                </React.Fragment>
              )
            })}
          </p>
        )
      })}
      </div>
    </>
  )
}

const LOCALE: Record<L, string> ={ th: 'th-TH', en: 'en-GB', zh: 'zh-CN' }
const day = (iso: string, l: L) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString(LOCALE[l], { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })

function BookingCard({ c, l, help }: { c: SasaniCard; l: L; help: string }) {
  const pending = c.status !== 'confirmed'
  return (
    <div style={{ flex: 'none', alignSelf: 'flex-start', width: 'min(320px, 92%)', background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 18, overflow: 'hidden', boxShadow: 'var(--shadow-sm)' }}>
      <div style={{ background: 'var(--sann-ink)', color: '#fff', padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 'var(--fs-caption)', opacity: .8 }}>{COPY.card[l]}</span>
        <span style={{ fontFamily: 'var(--ff-mono)', fontWeight: 600, fontSize: 'var(--fs-small)' }}>{c.ref}</span>
      </div>
      <div style={{ padding: '12px 14px', fontSize: 'var(--fs-small)', display: 'grid', gap: 5 }}>
        <div>
          <span style={{
            display: 'inline-block', fontSize: 'var(--fs-caption)', fontWeight: 600, padding: '2px 9px', borderRadius: 999,
            background: pending ? '#FFF3D6' : '#ECFDF3', color: pending ? '#8A5A00' : '#067647',
          }}>{pending ? COPY.pending[l] : COPY.paid[l]}</span>
        </div>
        <div style={{ color: 'var(--sann-ink)' }}>
          {day(c.checkIn, l)} → {day(c.checkOut, l)} · {c.nights} {c.nights === 1 ? COPY.night[l] : COPY.nights[l]}
        </div>
        {c.lines.map((x, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, color: 'var(--sann-muted)' }}>
            <span>{x.qty > 1 ? `${x.qty}× ` : ''}{x.name}</span>
            <span style={{ fontFamily: 'var(--ff-mono)' }}>฿{x.amount.toLocaleString()}</span>
          </div>
        ))}
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, borderTop: '1px solid var(--sann-line)', paddingTop: 6, marginTop: 2, fontWeight: 600 }}>
          <span>{COPY.total[l]}</span>
          <span style={{ fontFamily: 'var(--ff-mono)' }}>฿{c.total.toLocaleString()}</span>
        </div>
      </div>
      <div style={{ padding: '0 14px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {pending && c.payUrl && (
          <a href={c.payUrl} target="_blank" rel="noopener noreferrer"
            style={{ display: 'block', textAlign: 'center', padding: '11px 14px', borderRadius: 12, background: 'var(--sann-terracotta)', color: '#fff', fontWeight: 600, fontSize: 'var(--fs-small)', textDecoration: 'none' }}>
            {COPY.pay[l]} · ฿{c.total.toLocaleString()}
          </a>
        )}
        {pending && !c.payUrl && (
          <a href={help} target="_blank" rel="noopener noreferrer" style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-terracotta)', fontWeight: 600 }}>{COPY.noLink[l]}</a>
        )}
        {pending && (
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
            {c.holdUntil ? COPY.holdTill[l].replace('{t}', clock(c.holdUntil)) : COPY.hold[l]}
          </div>
        )}
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{COPY.mail[l]}</div>
      </div>
    </div>
  )
}

/**
 * The way in, as a card among the landing page's choices. `onOpen` starts the
 * guided check-in / walk-in chat; without it the card opens the question chat.
 */
export function SasaniEntry({ s, lang, onOpen }: { s: SasaniState; lang: string; onOpen?: () => void }) {
  const l = norm(lang)
  if (!s.enabled && !s.items.length) return null
  return (
    <button type="button" onClick={() => (onOpen ? onOpen() : s.setOpen(true))}
      style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 16px', borderRadius: 'var(--r-lg)', background: 'var(--sann-card)', border: '1px solid var(--sann-line)', boxShadow: 'var(--shadow-sm)', cursor: 'pointer', textAlign: 'left', width: '100%', fontFamily: 'inherit', color: 'var(--sann-ink)' }}>
      <style>{SASANI_CSS}</style>
      <span style={{ width: 52, height: 52, borderRadius: '50%', background: '#FDF1EA', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
        <SasaniCat size={48} />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 'var(--fs-heading)', fontWeight: 600 }}>{COPY.entryTitle[l]}</span>
        <span style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.5, marginTop: 2 }}>{COPY.entrySub[l]}</span>
      </span>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--sann-terracotta)" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M4.5 12h15m-5-5 5 5-5 5" /></svg>
    </button>
  )
}

/**
 * The floating button (on screens that have no room for the entry card) and
 * the chat panel itself. `bottom` keeps the button clear of a screen's sticky
 * action bar.
 */
export function SasaniChat({ s, lang, help, bottom = 24, fab = true }: {
  s: SasaniState; lang: string; help: string; bottom?: number; fab?: boolean
}) {
  const l = norm(lang)
  const logRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [s.items.length, s.busy, s.open])

  useEffect(() => {
    if (!s.open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') s.setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [s.open, s])

  // Leaving the screen with the panel open must not leave the page unscrollable.
  useEffect(() => () => { document.body.style.overflow = '' }, [])

  if (!s.enabled && !s.items.length) return null

  // Within the 430px column /stay is drawn in, not the window's edge.
  const right = 'max(16px, calc((100vw - 430px) / 2 + 16px))'
  const said = s.items.some(i => i.kind === 'me')

  return (
    <>
      <style>{SASANI_CSS}</style>
      {fab && !s.open && (
        <button type="button" onClick={() => s.setOpen(true)} aria-haspopup="dialog" aria-label={COPY.fab[l]}
          style={{ position: 'fixed', right, bottom: `calc(${bottom}px + env(safe-area-inset-bottom, 0px))`, zIndex: 30, width: 56, height: 56, borderRadius: '50%', border: '3px solid #fff', background: '#FDF1EA', display: 'grid', placeItems: 'center', cursor: 'pointer', padding: 0, boxShadow: '0 14px 30px -12px rgba(178,61,29,.7)' }}>
          <SasaniCat size={46} />
        </button>
      )}

      {s.open && (
        <section role="dialog" aria-modal="true" aria-label={COPY.name[l]}
          style={{ position: 'fixed', top: 0, bottom: 0, left: '50%', transform: 'translateX(-50%)', width: '100%', maxWidth: 430, zIndex: 50, display: 'flex', flexDirection: 'column', background: 'var(--sann-bg)', color: 'var(--sann-ink)', fontFamily: 'var(--ff-sans)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 'calc(10px + env(safe-area-inset-top, 0px)) 14px 10px', background: 'var(--sann-card)', borderBottom: '1px solid var(--sann-line)' }}>
            <span style={{ width: 42, height: 42, borderRadius: '50%', background: '#FDF1EA', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
              <SasaniCat size={40} />
            </span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 'var(--fs-heading)', lineHeight: 1.2 }}>{COPY.name[l]}</div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{COPY.role[l]}</div>
            </div>
            <button type="button" onClick={() => s.setOpen(false)} aria-label={COPY.close[l]}
              style={{ marginLeft: 'auto', width: 36, height: 36, borderRadius: '50%', border: '1px solid var(--sann-line)', background: 'var(--sann-card)', cursor: 'pointer', fontSize: 'var(--fs-heading)', lineHeight: 1, color: 'var(--sann-ink)' }}>✕</button>
          </div>

          <div ref={logRef} aria-live="polite"
            style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', padding: 16, display: 'flex', flexDirection: 'column', gap: 10, background: 'var(--sann-bg-2)' }}>
            <Bubble bot><Said text={COPY.hi[l]} /></Bubble>
            {s.items.map((it, i) => {
              if (it.kind === 'me') return <Bubble key={i}>{it.text}</Bubble>
              if (it.kind === 'bot') return <Bubble key={i} bot><Said text={it.text} token={it} /></Bubble>
              if (it.kind === 'card') return <BookingCard key={i} c={it.card} l={l} help={help} />
              if (it.kind === 'rooms') {
                // "Book this room" is said for the guest, in their words: she
                // carries on from there and asks for whatever is missing.
                return (
                  <RoomCards key={i} lang={lang}
                    rooms={cardsFromSasani(it.rooms, lang, COPY.bookRoom[l], (_unit, name) => s.send(COPY.bookMsg[l](name), lang))} />
                )
              }
              const human = it.code === 'busy' || it.code === 'off' || it.code === 'refused'
              return (
                <Bubble key={i} bot err>
                  {COPY.err[it.code][l]}
                  {human && (
                    <div style={{ marginTop: 6 }}>
                      <a href={help} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--sann-terracotta)', fontWeight: 600 }}>{COPY.human[l]} →</a>
                    </div>
                  )}
                </Bubble>
              )
            })}
            {s.busy && (
              <Bubble bot>
                <span aria-hidden="true"><span className="s-dot" /><span className="s-dot" /><span className="s-dot" /></span>
                <span role="status" style={{ marginLeft: 6, color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)' }}>{COPY[s.doing][l]}{s.slow ? COPY.slowTail[l] : ''}</span>
              </Bubble>
            )}
          </div>

          {!said && (
            <div className="s-sugg" style={{ display: 'flex', gap: 6, overflowX: 'auto', padding: '8px 14px 0', scrollbarWidth: 'none', background: 'var(--sann-bg)' }}>
              {COPY.sugg[l].map(q => (
                <button key={q} type="button" onClick={() => s.send(q, lang)} disabled={s.busy}
                  style={{ flex: 'none', border: '1px solid var(--sann-line)', background: 'var(--sann-card)', borderRadius: 999, padding: '7px 12px', fontSize: 'var(--fs-caption)', cursor: 'pointer', whiteSpace: 'nowrap', color: 'var(--sann-ink)', fontFamily: 'inherit' }}>
                  {q}
                </button>
              ))}
            </div>
          )}

          <form onSubmit={e => { e.preventDefault(); s.send(s.draft, lang); inputRef.current?.focus() }}
            style={{ display: 'flex', gap: 8, alignItems: 'flex-end', padding: '10px 14px 6px', background: 'var(--sann-bg)' }}>
            {/* 16px, literally: iOS zooms the page into any smaller input. */}
            <textarea ref={inputRef} value={s.draft} onChange={e => s.setDraft(e.target.value)} rows={1} maxLength={1000}
              enterKeyHint="send" aria-label={COPY.ph[l]} placeholder={COPY.ph[l]}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); s.send(s.draft, lang) } }}
              style={{ flex: 1, minWidth: 0, resize: 'none', border: '1px solid var(--sann-line)', borderRadius: 20, padding: '10px 14px', fontFamily: 'inherit', fontSize: 16, lineHeight: 1.4, maxHeight: 120, background: 'var(--sann-card)', color: 'var(--sann-ink)', outline: 'none' }} />
            <button type="submit" disabled={s.busy || !s.draft.trim()}
              style={{ flex: 'none', height: 42, padding: '0 16px', borderRadius: 999, border: 0, background: 'var(--sann-ink)', color: '#fff', fontWeight: 600, fontSize: 'var(--fs-small)', cursor: 'pointer', fontFamily: 'inherit', opacity: s.busy || !s.draft.trim() ? .45 : 1 }}>
              {COPY.send[l]}
            </button>
          </form>
          <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', textAlign: 'center', padding: '0 16px calc(8px + env(safe-area-inset-bottom, 0px))', background: 'var(--sann-bg)' }}>
            {COPY.foot[l]}
          </div>
        </section>
      )}
    </>
  )
}

function Bubble({ children, bot, err }: { children: React.ReactNode; bot?: boolean; err?: boolean }) {
  return (
    <div style={{
      flex: 'none', maxWidth: '86%', padding: '10px 14px', borderRadius: 18, fontSize: 'var(--fs-body)', lineHeight: 1.55, overflowWrap: 'anywhere',
      alignSelf: bot ? 'flex-start' : 'flex-end',
      ...(bot
        ? { background: err ? '#FBEAE5' : 'var(--sann-card)', border: `1px solid ${err ? '#F2C6B8' : 'var(--sann-line)'}`, borderBottomLeftRadius: 6, color: err ? 'var(--sann-terracotta)' : 'var(--sann-ink)' }
        : { background: 'var(--sann-ink)', color: '#fff', borderBottomRightRadius: 6, whiteSpace: 'pre-wrap' }),
    }}>
      {children}
    </div>
  )
}
