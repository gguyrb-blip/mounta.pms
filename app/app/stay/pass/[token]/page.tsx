'use client'
// /stay/pass/<token> — the durable stay pass, both properties.
//
// Handed over at the end of check-in and good for the whole stay. Everything on
// it is read live, so a re-issued door code or a moved bed shows up here without
// the guest needing a new link — which is exactly what a screenshot cannot do.
import React, { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { segments } from '@/lib/rich-text'
import { THUNGSAO_RULES, RULES_TITLE, RULES_WELCOME, RULES_FOOTER, ruleText } from '@/lib/thungsao-rules'
import { hatyaiRules, HATYAI_WELCOME } from '@/lib/hatyai-rules'
import { HatyaiGuideSection } from '@/lib/hatyai-guide'
import { DoorGuide } from '@/components/door-guide'
import { StayChat } from '@/components/stay-chat'
import { StayAppCard } from '@/components/stay-app-card'

type Lang = 'th' | 'en' | 'zh'

/** Keyed on the English so the 42 t() calls below stay two-argument: a third
 *  language should not mean editing every line that renders a word. */
const ZH: Record<string, string> = {
  'Your stay pass': '您的入住凭证',
  'Booking': '预订编号',
  'Check-in': '入住',
  'Check-out': '退房',
  'by': '不晚于',
  'Room / bed': '房间／床位',
  'Main door code': '大门密码',
  'Copy code': '复制密码',
  'Copy password': '复制密码',
  'Copied ✓': '已复制 ✓',
  'Key boxes': '钥匙盒',
  'Box': '钥匙盒',
  'Yours': '您的',
  'the same key box you took them from': '取用时的同一个钥匙盒',
  'During your stay': '入住期间服务',
  '🧹 Request room cleaning': '🧹 申请打扫房间',
  '🛁 Request fresh towels': '🛁 申请更换毛巾',
  'Sending…': '发送中…',
  'Loading…': '加载中…',
  'Next steps': '接下来',
  'Thank you for staying with us': '感谢您的入住',
  'Have a safe trip — we hope to see you again.': '祝您旅途平安，期待与您再次相见。',
  'Our team is activating this code. If the door doesn’t open yet, message us.': '我们的团队正在为您激活此密码。若门仍无法打开，请联系我们。',
  'Message us': '联系我们',
  'Something went wrong': '操作未成功',
  'Could not reach the server': '无法连接服务器',
  '.': '。',
}

interface Unit {
  ref: string
  unitLabel: string
  keyBox: { number: string; code: string | null } | null
  items: string[]
  isMine: boolean
  /** A bed in a shared room — the only guests the locker warning is for. */
  isDorm: boolean
}
interface Pass {
  ref: string
  property: string | null
  propertySlug: string | null
  checkIn: string
  checkOut: string
  checkInTime: string
  checkOutTime: string
  doorCode: string | null
  doorCodeExpiresAt: string | null
  doorCodePending: boolean
  unitLabel: string | null
  items: string[]
  units: Unit[]
  wifi: { ssid: string | null; password: string | null }
  /** kind → when it was first asked for today, in Bangkok. */
  requests?: Record<string, string>
  /** Null until migration 082 is run. `closed` is null while the chat is open. */
  chat?: { closed: 'ended' | null; unread: number; channel: string; latest?: { id: string; body: string; at: string } | null } | null
  /** The owner's pop-ups for this guest (lib/guest-notices). Null until migration 100. */
  notices?: Notice[] | null
}
interface Notice { id: string; version: string; tone: 'info' | 'warning' | 'lock'; title: string; body: string }

const WA = 'https://wa.me/66656346834'

export default function StayPassPage() {
  const { token } = useParams<{ token: string }>()
  const [lang, setLang] = useState<Lang>('th')
  const [data, setData] = useState<Pass | null>(null)
  const [error, setError] = useState<string | null>(null)
  // A checked-out stay: the pass closes, and shows the thank-you instead.
  const [thanks, setThanks] = useState<{ title: string; thanks: string; ask: string | null; button: string; close: string; reviewUrl: string | null } | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  // Seeded from the pass itself, not held only in this page's memory: the
  // button has to still be spent after a refresh, and this page re-reads
  // itself every time the guest comes back to the tab.
  const [asked, setAsked] = useState<Record<string, string>>({})
  // Set when the guest tells us they are leaving. The booking is untouched, so
  // the pass stays readable afterwards — the thank-you is a screen, not a state.
  const [farewell, setFarewell] = useState<{ guest: string; unit: string } | null>(null)
  const [actionErr, setActionErr] = useState<string | null>(null)

  /**
   * Every one of these reaches a person — housekeeping, or the desk being told
   * a room is now empty. A thumb on a phone finds them by accident, so each
   * asks once before it sends anything.
   */
  const CONFIRM: Record<'checkout' | 'cleaning' | 'towels', [string, string]> = {
    cleaning: [
      'แจ้งทีมงานให้เข้าทำความสะอาดห้องพัก?',
      'Ask our team to clean your room?',
    ],
    towels: [
      'แจ้งทีมงานขอเปลี่ยนผ้าเช็ดตัว?',
      'Ask our team for fresh towels?',
    ],
    // Says what actually happens: the team is told. It no longer promises that
    // the door code dies, because nothing about the booking changes here.
    checkout: [
      'แจ้งทีมงานว่าท่านเช็คเอาต์แล้ว? กรุณาคืนกุญแจและคีย์การ์ดใส่กล่องกุญแจเดิมก่อนกดยืนยัน',
      'Tell our team you are checking out? Please return your key and keycard to your key box first.',
    ],
  }

  async function act(action: 'checkout' | 'cleaning' | 'towels') {
    const [th, en] = CONFIRM[action]
    if (!window.confirm(t(th, en))) return
    setBusy(action); setActionErr(null)
    try {
      const r = await fetch('/api/stay/pass/action', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: String(token), action, lang }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) { setActionErr(d.error ?? t('ทำรายการไม่สำเร็จ', 'Something went wrong')); return }
      if (d.notified) { setFarewell({ guest: d.guest, unit: d.unit }); return }
      setAsked(a => ({ ...a, [action]: d.message }))
    } catch {
      setActionErr(t('เชื่อมต่อไม่สำเร็จ', 'Could not reach the server'))
    } finally { setBusy(null) }
  }

  // Chinese looks itself up by the English; anything not yet translated reads
  // as English rather than falling back to Thai.
  const t = (th: string, en: string, zh?: string) =>
    lang === 'th' ? th : lang === 'zh' ? (zh ?? ZH[en] ?? en) : en

  const load = useCallback(() => {
    fetch(`/api/stay/pass?token=${encodeURIComponent(String(token))}&lang=${lang}`)
      .then(async r => {
        const d = await r.json()
        if (!r.ok) { setThanks(d.thanks ?? null); setError(d.error ?? 'ไม่พบข้อมูล'); return }
        setData(d); setError(null)
        const today = (d.requests ?? {}) as Record<string, string>
        if (Object.keys(today).length) {
          setAsked(a => {
            const next = { ...a }
            for (const [kind, at] of Object.entries(today)) {
              if (next[kind]) continue
              const hhmm = new Date(at).toLocaleTimeString(lang === 'th' ? 'th-TH' : lang === 'zh' ? 'zh-CN' : 'en-GB',
                { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })
              next[kind] = lang === 'th'
                ? `แจ้งแล้วเมื่อ ${hhmm} น.`
                : `Requested at ${hhmm}`
            }
            return next
          })
        }
      })
      .catch(() => setError('เชื่อมต่อไม่สำเร็จ'))
  }, [token, lang])

  useEffect(() => { load() }, [load])
  // Re-read when the guest comes back to the tab: the code may have been
  // re-issued while the page sat open in their pocket.
  useEffect(() => {
    const onFocus = () => load()
    document.addEventListener('visibilitychange', onFocus)
    return () => document.removeEventListener('visibilitychange', onFocus)
  }, [load])

  // The valuables warning, said once more as a pop-up for dorm guests. The
  // line in the key-box card is easy to scroll past; this one has to be
  // answered. "รับทราบ" is remembered on this phone for this booking, so it
  // asks once; the ✕ only puts it away for now and it comes back next time
  // the pass is opened, until someone actually acknowledges it.
  //
  // The pop-ups are now the owner's to write (Admin → Settings, migration 100):
  // each one for everyone, some room types, or some rooms / beds. They come one
  // at a time; "รับทราบ" is remembered per notice AND per version, so editing
  // the words asks again. Before the migration the API sends null and the
  // built-in valuables pop-up for dorm guests carries on as it was.
  const isDorm = !!data?.units.some(u => u.isDorm)
  const queue: Notice[] = data?.notices
    ?? (data && isDorm ? [{ id: 'valuables', version: '1', tone: 'lock', title: '', body: '' }] : [])
  const keyOf = (n: Notice) => n.id === 'valuables' && n.version === '1' && !n.title
    ? `sann_valuables_ack_${token}`
    : `sann_notice_ack_${token}_${n.id}_${n.version}`
  const [acked, setAcked] = useState<Record<string, true>>({})
  const [later, setLater] = useState<Record<string, true>>({})
  const queueKeys = queue.map(keyOf).join('|')
  useEffect(() => {
    const done: Record<string, true> = {}
    for (const k of queueKeys ? queueKeys.split('|') : []) {
      try { if (localStorage.getItem(k) === '1') done[k] = true } catch { /* storage blocked: ask */ }
    }
    setAcked(done)
  }, [queueKeys])
  const current = queue.find(n => !acked[keyOf(n)] && !later[keyOf(n)]) ?? null
  const valuablesOpen = !!current
  const ackValuables = () => {
    if (!current) return
    const k = keyOf(current)
    try { localStorage.setItem(k, '1') } catch { /* asks again next time */ }
    setAcked(a => ({ ...a, [k]: true }))
  }
  // ✕ puts it away for this visit only; it comes back next time until acknowledged.
  const laterValuables = () => { if (current) setLater(l => ({ ...l, [keyOf(current)]: true })) }

  const copy = (text: string, key: string) => {
    void navigator.clipboard?.writeText(text)
    setCopied(key); setTimeout(() => setCopied(null), 2000)
  }

  const fmtDate = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString(
    lang === 'th' ? 'th-TH' : lang === 'zh' ? 'zh-CN' : 'en-GB',
    { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })

  if (farewell) return (
    <Shell lang={lang} onLang={setLang}>
      <div style={{ ...card, padding: '36px 24px', textAlign: 'center' }}>
        <div style={{ fontSize: 42, marginBottom: 12 }}>🙏</div>
        <div style={{ ...serif, fontSize: 'var(--fs-display-sm)', lineHeight: 1.2, marginBottom: 10 }}>
          {t('ขอบคุณที่มาพักกับเรา', 'Thank you for staying with us')}
        </div>
        <div style={{ fontSize: 'var(--fs-body)', color: 'var(--sann-muted)', lineHeight: 1.65, marginBottom: 20 }}>
          {t(`แจ้งทีมงานเรียบร้อยแล้ว · ${farewell.unit}`,
             `We have told our team · ${farewell.unit}`,
             `已通知我们的团队 · ${farewell.unit}`)}
          <br />
          {t('เดินทางปลอดภัยนะครับ แล้วพบกันใหม่',
             'Have a safe trip — we hope to see you again.')}
        </div>
        <a href={WA} style={btnPrimary}>💬 {t('ติดต่อทีมงาน', 'Message us')}</a>
      </div>
    </Shell>
  )

  if (error && thanks) return (
    <Shell lang={lang} onLang={setLang}>
      <div style={{ ...card, padding: '30px 24px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
        <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="var(--sann-terracotta, #B23D1D)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
        </svg>
        <div style={{ fontSize: 'var(--fs-heading, 20px)', fontWeight: 700 }}>{thanks.title}</div>
        <div style={{ fontSize: 'var(--fs-body)', lineHeight: 1.7, color: 'var(--sann-ink)' }}>{thanks.thanks}</div>
        {thanks.reviewUrl && (
          <>
            {thanks.ask && <div style={{ fontSize: 'var(--fs-small)', lineHeight: 1.7, color: 'var(--sann-muted)' }}>{thanks.ask}</div>}
            <div aria-hidden style={{ display: 'flex', gap: 4, color: '#E0A100', marginTop: 4 }}>
              {[0, 1, 2, 3, 4].map(i => (
                <svg key={i} width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
                  <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.9z" />
                </svg>
              ))}
            </div>
            <a href={thanks.reviewUrl} target="_blank" rel="noreferrer" style={{ ...btnPrimary, width: '100%', boxSizing: 'border-box' }}>{thanks.button}</a>
          </>
        )}
        <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>{thanks.close}</div>
        <a href={WA} style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>{t('ติดต่อทีมงาน', 'Message us')}</a>
      </div>
    </Shell>
  )
  if (error) return (
    <Shell lang={lang} onLang={setLang}>
      <div style={{ ...card, padding: 28, textAlign: 'center' }}>
        <div style={{ fontSize: 34, marginBottom: 10 }}>🔍</div>
        <div style={{ fontSize: 'var(--fs-body)', marginBottom: 16 }}>{error}</div>
        <a href={WA} style={btnPrimary}>💬 {t('ติดต่อทีมงาน', 'Message us')}</a>
      </div>
    </Shell>
  )
  if (!data) return <Shell lang={lang} onLang={setLang}><div style={{ ...card, padding: 28, textAlign: 'center', color: 'var(--sann-muted)' }}>{t('กำลังโหลด…', 'Loading…')}</div></Shell>

  // Has the stay actually begun? Compared on the Bangkok calendar day, because
  // the guest's own device may be on another clock and the arrival date is a
  // date, not an instant. The server re-checks this — a hidden button is a
  // courtesy, not a rule.
  const stayStarted =
    data.checkIn <= new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())

  // Falls back to the name for passes issued before the API carried a slug, so
  // an old link in a guest's chat keeps the rules it was opened with.
  const isThungsao = data.propertySlug
    ? data.propertySlug === 'thungsao'
    : /thungsao/i.test(data.property ?? '')

  // Each property's own signage. The sections share a shape, so one component
  // renders either — what differs is a hostel's rules against a house's.
  const rules = isThungsao ? THUNGSAO_RULES : hatyaiRules(data.checkInTime, data.checkOutTime)
  const welcome = isThungsao ? RULES_WELCOME : HATYAI_WELCOME

  // Housekeeping on request is a hostel service. A Hat Yai party has the house
  // to itself and is not cleaned around mid-stay, so offering the buttons would
  // raise a job nobody is coming to do. Telling us you are leaving still
  // matters — that one is how the house gets turned around in time.
  const canRequestHousekeeping = isThungsao

  // The house guide, the same twelve sections the check-in form shows when a
  // guest finishes it there.
  //
  // The check-in email links here, not there, so a guest who arrived by email
  // got the door code and nothing about the house it opens: where the main
  // light switch is, which floor the iron is on, that the bins go by the
  // electricity pole out front. Two pages for one guest, and only one of them
  // had the guide. The lockbox code comes off this guest's own key box rather
  // than being fetched again — it is the same number the card above prints.
  const lockboxCode = (data.units.find(u => u.isMine) ?? data.units[0])?.keyBox?.code ?? null
  const showGuide = !isThungsao && !!lockboxCode

  return (
    <Shell lang={lang} onLang={setLang}>
      {current && (
        <ValuablesNotice key={keyOf(current)} lang={lang} onLang={setLang} t={t}
          notice={current.title ? current : null}
          onAck={ackValuables} onClose={laterValuables} />
      )}
      {/* Stay */}
      <div style={{ ...card, padding: 20 }}>
        <Eyebrow>{data.property ?? 'SANN'}</Eyebrow>
        <div style={{ ...serif, fontSize: 'var(--fs-display-sm)', lineHeight: 1.15, margin: '6px 0 12px' }}>
          {t('บัตรเข้าพักของท่าน', 'Your stay pass')}
        </div>
        <Row k={t('หมายเลขการจอง', 'Booking')} v={<span style={mono}>{data.ref}</span>} />
        {data.unitLabel && <Row k={t('ห้อง/เตียง', 'Room / bed')} v={data.unitLabel} />}
        <Row k={t('เช็คอิน', 'Check-in')} v={`${fmtDate(data.checkIn)} · ${data.checkInTime}`} />
        <Row k={t('เช็คเอาต์', 'Check-out')} v={`${fmtDate(data.checkOut)} · ${t('ก่อน', 'by')} ${data.checkOutTime}`} last />
      </div>

      {/* Home screen + notifications, so a chat reply from the desk reaches
          the guest with the pass closed. Only once the chat exists. */}
      {data.chat && data.chat.closed !== 'ended' && <StayAppCard token={String(token)} lang={lang} t={t} suppressAuto={valuablesOpen} />}
      {data.chat && !data.chat.closed && (
        <StayChat token={String(token)} lang={lang} t={t}
          channel={data.chat.channel} initialUnread={data.chat.unread} initialLatest={data.chat.latest ?? null} />
      )}

      {/* The key box comes first, because that is the order the stay
          actually happens in — and the property's own "next steps" list below
          starts there too. The main door code follows, where it is still on
          the same screen but no longer the first number a guest sees when the
          first thing they have to do is find a box. */}
      {/* Key boxes — the whole party, so one link serves a group */}
      {data.units.length > 0 && (
        <div style={{ ...card, padding: 20 }}>
          <Eyebrow>{t('กล่องกุญแจ', 'Key boxes')}</Eyebrow>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
            {data.units.map(u => (
              <div key={u.ref} style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
                padding: '11px 13px', borderRadius: 10,
                background: u.isMine ? 'var(--sann-terracotta-soft, #FDF3EE)' : 'var(--sann-bg-2)',
                border: u.isMine ? '1px solid var(--sann-terracotta)' : '1px solid transparent',
              }}>
                {/* Which box, then the code that opens it — the order the
                    guest does it in, and the order they read a line in. The
                    bed drops to a second line: it says which box is theirs,
                    which matters once, whereas the number and the code are
                    what they are standing in front of the boxes holding. */}
                <div style={{ minWidth: 0, flex: 1 }}>
                  {/* Two labelled numbers, not a number and a mystery. The
                      code sat on the right with nothing naming it, so the only
                      way to know which of the two opened the box was to already
                      know. Each gets its own caption above it, and the two read
                      left to right in the order they are used: find the box,
                      then punch the code. */}
                  {u.keyBox ? (
                    <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ ...mono, fontSize: 'var(--fs-micro)', letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--sann-muted)' }}>
                          {t('กล่องกุญแจหมายเลข', 'Key box no.', '钥匙盒编号')}
                        </div>
                        <div style={{ ...mono, fontSize: 'var(--fs-display-sm)', fontWeight: 700, lineHeight: 1.15, color: 'var(--sann-terracotta)' }}>
                          {u.keyBox.number}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div style={{ ...mono, fontSize: 'var(--fs-micro)', letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--sann-muted)' }}>
                          {t('รหัสกล่องกุญแจ', 'Key box code', '钥匙盒密码')}
                        </div>
                        <div style={{ ...mono, fontSize: 'var(--fs-display-sm)', fontWeight: 700, lineHeight: 1.15, color: 'var(--sann-terracotta)' }}>
                          {u.keyBox.code ?? '—'}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div style={{ fontSize: 'var(--fs-small)', fontWeight: 700 }}>{u.unitLabel}</div>
                  )}
                  {/* Unit label only. A pass link outlives the stay and can be
                      forwarded, so no guest's name is printed on it.
                      No "Yours" either: the row is already tinted and outlined
                      when it is theirs, and a word repeating what the colour
                      has said takes the line that names the bed. */}
                  {u.keyBox && (
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3, lineHeight: 1.5 }}>
                      {u.unitLabel}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
          {/* Where the key goes BACK. Said beside the box it came from, because
              that is the box the guest has to find again on the way out — and a
              key that leaves with the guest is a lock to re-key. */}
          <div style={{
            marginTop: 12, padding: '10px 12px', borderRadius: 10,
            background: 'var(--sann-bg-2)', fontSize: 'var(--fs-caption)', lineHeight: 1.6,
            color: 'var(--sann-muted)',
          }}>
            {t('🔑 เมื่อเช็คเอาต์ กรุณานำกุญแจและคีย์การ์ดกลับไปใส่ใน',
               '🔑 When you check out, please return the key and keycard to ',
               '🔑 退房时，请将钥匙与门禁卡放回')}
            <b style={{ color: 'var(--sann-ink)' }}>
              {t('กล่องกุญแจเดิมของท่าน', 'the same key box you took them from')}
            </b>
            {t('ด้วยครับ', '.')}
          </div>

          {/* Valuables, for dorm guests only.
              A guest kept cash in a bag on their bunk and it went. Everyone in
              a shared room has a locker and a key; nobody reads the house
              rules twice. So it is said here, on the screen they open while
              standing at the boxes with the locker key in their hand — and
              only to the people it applies to, because a warning shown to a
              guest with their own locked door is a warning the next dorm guest
              learns to skip. */}
          {data.units.some(u => u.isDorm) && (
            <div style={{
              marginTop: 10, padding: '12px 13px', borderRadius: 10,
              background: 'rgba(168,69,59,.07)', border: '1px solid rgba(168,69,59,.3)',
              color: 'var(--sann-danger, #A8453B)', fontSize: 'var(--fs-small)', fontWeight: 700, lineHeight: 1.65,
            }}>
              {t('⚠️ กรุณารับผิดชอบต่อทรัพย์สินมีค่าของท่าน ไม่เก็บของมีค่าไว้ตรงที่นอนของท่าน กรุณาเก็บของมีค่าไว้ในล็อกเกอร์ที่ทางที่พักจัดให้ และตรวจสอบว่าทำการล็อคแล้วทุกครั้ง',
                 '⚠️ Please take care of your valuables. Do not leave them on or around your bed — keep them in the locker provided and check that it is locked every time.',
                 '⚠️ 请妥善保管您的贵重物品。请勿将贵重物品放在床位上或周围，请存放在住宿提供的储物柜内，并每次确认已上锁。')}
            </div>
          )}
        </div>
      )}

      {/* Door code */}
      {data.doorCode && (
        <div style={{ ...card, padding: 20, textAlign: 'center', background: data.doorCodePending ? '#FFFBEB' : 'var(--sann-card)', borderColor: data.doorCodePending ? '#FDE68A' : undefined }}>
          <Eyebrow>{t('รหัสประตูหลัก', 'Main door code')}</Eyebrow>
          <div style={{ ...mono, fontSize: 38, fontWeight: 700, letterSpacing: '.12em', color: 'var(--sann-terracotta)', margin: '8px 0 4px' }}>
            {data.doorCode}#
          </div>
          {/* When it starts working, before how to use it: a guest trying the
              code at noon needs the reason it does not open, not the keypad
              instructions they have already followed correctly. */}
          <div style={{ fontSize: 'var(--fs-caption)', lineHeight: 1.65, color: 'var(--sann-ink)', fontWeight: 500 }}>
            {t(`รหัสประตูหลักของท่านจะใช้ได้ตั้งแต่เวลา ${data.checkInTime} น. เป็นต้นไป ตามเวลาเช็คอินของที่พัก`,
               `Your main door code starts working from ${data.checkInTime}, the property's check-in time.`,
               `您的大门密码将于 ${data.checkInTime} 起生效，即本住宿的入住时间。`)}
          </div>
          {/* The three sentences that used to sit here are now the three steps
              beside the keypad, played on it with this guest's own code. Prose
              could not show the two things that actually stop people: a panel
              that is dark until it is touched, and a # key that is drawn as a
              bell. */}
          <DoorGuide code={data.doorCode} lang={lang} />
          {data.doorCodePending && (
            <div style={{ fontSize: 'var(--fs-caption)', color: '#B45309', marginTop: 10, lineHeight: 1.6 }}>
              {t('ทีมงานกำลังเปิดใช้งานรหัสนี้ให้ท่าน หากกดแล้วประตูยังไม่เปิด กรุณาทักหาเรา',
                 'Our team is activating this code. If the door doesn’t open yet, message us.')}
            </div>
          )}
          <button onClick={() => copy(data.doorCode!, 'door')} style={{ ...btnGhost, marginTop: 12 }}>
            {copied === 'door' ? t('คัดลอกแล้ว ✓', 'Copied ✓') : t('คัดลอกรหัส', 'Copy code')}
          </button>
        </div>
      )}

      {/* Wi-Fi */}
      {data.wifi.ssid && (
        <div style={{ ...card, padding: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <Eyebrow>Wi-Fi</Eyebrow>
            <div style={{ ...mono, fontSize: 'var(--fs-body)', fontWeight: 600, marginTop: 3, overflowWrap: 'anywhere' }}>{data.wifi.ssid}</div>
            {data.wifi.password && <div style={{ ...mono, fontSize: 'var(--fs-heading)', fontWeight: 700, color: 'var(--sann-terracotta)' }}>{data.wifi.password}</div>}
          </div>
          {data.wifi.password && (
            <button onClick={() => copy(data.wifi.password!, 'wifi')} style={{ ...btnGhost, flexShrink: 0 }}>
              {copied === 'wifi' ? t('คัดลอกแล้ว ✓', 'Copied ✓') : t('คัดลอกรหัสผ่าน', 'Copy password')}
            </button>
          )}
        </div>
      )}

      {/* Next steps */}
      {data.items.length > 0 && (
        <div style={{ ...card, padding: 20 }}>
          <Eyebrow>{t('ขั้นตอนถัดไป', 'Next steps')}</Eyebrow>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9, marginTop: 10 }}>
            {data.items.map((it, i) => (
              <div key={i} style={{ display: 'flex', gap: 10, fontSize: 'var(--fs-small)', lineHeight: 1.55 }}>
                <span style={{ ...mono, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', width: 16, flexShrink: 0 }}>{i + 1}</span>
                <span>{segments(it).map((sg, k) => sg.bold
                  ? <b key={k} style={{ color: 'var(--sann-ink)' }}>{sg.text}</b>
                  : <React.Fragment key={k}>{sg.text}</React.Fragment>)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {showGuide && (
        <div style={{ ...card, padding: '18px 16px 20px' }}>
          <HatyaiGuideSection
            lockboxCode={lockboxCode!}
            // The guide is written in Thai and English only; Chinese reads it
            // in English rather than in the one language it is least likely to
            // be able to read.
            lang={lang === 'th' ? 'th' : 'en'}
            title={t('คู่มือบ้าน', 'House guide', '房屋指南')}
          />
        </div>
      )}

      {/* What a guest can do from here. Deliberately below the codes: this is
          for the end of a stay, not the start of one. */}
      <div style={{ ...card, padding: 20 }}>
        <Eyebrow>{canRequestHousekeeping
          ? t('บริการระหว่างเข้าพัก', 'During your stay')
          : t('เช็คเอาต์', 'Checking out', '退房')}</Eyebrow>

        {canRequestHousekeeping && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 9, marginTop: 12 }}>
          {(['cleaning', 'towels'] as const).map(k => (
            <button key={k} onClick={() => act(k)} disabled={!!busy || !!asked[k]}
              style={{
                ...btnGhost, width: '100%', textAlign: 'left',
                opacity: asked[k] ? .62 : 1,
                cursor: asked[k] || busy ? 'default' : 'pointer',
              }}>
              {busy === k ? t('กำลังส่ง…', 'Sending…')
                : asked[k] ? `✓ ${asked[k]}`
                : k === 'cleaning' ? t('🧹 ขอทำความสะอาดห้องพัก', '🧹 Request room cleaning')
                : t('🛁 ขอเปลี่ยนผ้าเช็ดตัว', '🛁 Request fresh towels')}
            </button>
          ))}
        </div>
        )}

        {/* The pass exists from the day before arrival, because check-in can be
            completed then. Leaving cannot. Until the stay starts this says so
            instead of offering a button whose only possible use is a mistake —
            one guest pressed it the morning before their stay began, and the
            notice it raised read as corrupt data for a day. */}
        <div style={canRequestHousekeeping
          ? { borderTop: '1px solid var(--sann-line)', marginTop: 16, paddingTop: 16 }
          : { marginTop: 12 }}>
          {stayStarted ? (
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.6, marginBottom: 10 }}>
            {t('เมื่อคืนกุญแจและคีย์การ์ดเข้ากล่องกุญแจเดิมเรียบร้อยแล้ว กรุณากดปุ่มด้านล่างเพื่อแจ้งทีมงาน',
               'Once your key and keycard are back in your key box, press below to let our team know.',
               '钥匙与门禁卡放回原钥匙盒后，请点击下方按钮通知我们的团队。')}
          </div>
          ) : (
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.6 }}>
            {t(`ปุ่มแจ้งเช็คเอาต์จะขึ้นในวันเช็คอิน (${fmtDate(data.checkIn)})`,
               `The check-out button appears on your arrival day (${fmtDate(data.checkIn)}).`,
               `退房通知按钮将于入住当天显示（${fmtDate(data.checkIn)}）。`)}
          </div>
          )}
          {/* Spent once it has been pressed, like the housekeeping buttons —
              and it stays spent across a reload, because the notice is read
              back from the activity log with the rest of today's requests. A
              button that looks unpressed invites a second press, and the second
              press is the one that tells the guest nothing happened. */}
          {stayStarted && (
            <button onClick={() => act('checkout')} disabled={!!busy || !!asked.checkout}
              style={{
                ...btnPrimary, width: '100%', border: 0, justifyContent: 'center',
                opacity: asked.checkout ? .62 : 1,
                cursor: busy || asked.checkout ? 'default' : 'pointer', fontFamily: 'inherit',
              }}>
              {busy === 'checkout' ? t('กำลังส่ง…', 'Sending…')
                : asked.checkout ? `✓ ${asked.checkout}`
                : t('✓ แจ้งเช็คเอาต์', '✓ I am checking out', '✓ 我要退房')}
            </button>
          )}
        </div>

        {actionErr && (
          <div style={{
            marginTop: 12, padding: '11px 13px', borderRadius: 10, fontSize: 'var(--fs-small)', lineHeight: 1.55,
            background: '#FEF2F2', color: '#B91C1C', border: '1px solid #FECACA',
          }}>{actionErr}</div>
        )}
      </div>

      {/* Our Rules — each property's own.
          Thungsao's are the hostel's printed signage (the dormitory, the shared
          kitchen, quiet hours between bunks); Hat Yai's are a house's, where
          what matters is the residential soi outside rather than the guests
          next door, because there are none. */}
      <div style={{ ...card, padding: 20 }}>
        <div style={{ ...serif, fontSize: 'var(--fs-display-sm)', letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--sann-terracotta)' }}>
          {ruleText(RULES_TITLE, lang)}
        </div>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.7, margin: '8px 0 16px' }}>
          {ruleText(welcome, lang)}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {rules.map(sec => (
            <div key={sec.title.en} style={{ borderTop: '1px solid var(--sann-line)', paddingTop: 13 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 7 }}>
                <span style={{ fontSize: 'var(--fs-heading)' }}>{sec.icon}</span>
                <span style={{ fontSize: 'var(--fs-small)', fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase', color: 'var(--sann-terracotta)' }}>
                  {ruleText(sec.title, lang)}
                </span>
              </div>
              <ul style={{ margin: 0, paddingInlineStart: 20, display: 'flex', flexDirection: 'column', gap: 5 }}>
                {sec.items.map((it, i) => (
                  <li key={i} style={{ fontSize: 'var(--fs-small)', lineHeight: 1.6 }}>{ruleText(it, lang)}</li>
                ))}
              </ul>
              {sec.note && (
                <div style={{ marginTop: 8, padding: '8px 11px', borderRadius: 8, background: 'var(--sann-bg-2)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.6 }}>
                  ⚠️ {ruleText(sec.note, lang)}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      <div style={{ textAlign: 'center', padding: '4px 0 8px' }}>
        <a href={WA} style={btnPrimary}>💬 WhatsApp · +66 65 634 6834</a>
        <div style={{ ...serif, fontSize: 'var(--fs-body)', color: 'var(--sann-muted)', marginTop: 16 }}>{ruleText(RULES_FOOTER, lang)}</div>
      </div>
    </Shell>
  )
}

// ── valuables pop-up ────────────────────────────────────────────────────
function ValuablesNotice({ lang, onLang, t, notice, onAck, onClose }: {
  lang: Lang
  onLang: (l: Lang) => void
  t: (th: string, en: string, zh?: string) => string
  /** An owner-written pop-up; null = the built-in valuables wording. */
  notice: Notice | null
  onAck: () => void
  onClose: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    // The pass scrolls behind an open sheet otherwise.
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose])

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="valuables-title"
      style={{
        position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(42,28,24,.55)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18,
      }}>
      <div style={{ ...card, width: '100%', maxWidth: 420, padding: '22px 20px 20px', position: 'relative', boxShadow: '0 24px 60px -18px rgba(42,28,24,.45)' }}>
        <button onClick={onClose} aria-label={t('ปิด', 'Close', '关闭')}
          style={{
            position: 'absolute', top: 10, right: 10, width: 44, height: 44, borderRadius: 22,
            border: 0, background: 'transparent', cursor: 'pointer', color: 'var(--sann-muted)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>

        {/* Its own language pills: the ones on the page are behind the sheet,
            and a guest who cannot read Thai has to be able to read this. */}
        <div style={{ display: 'flex', gap: 6, marginBottom: 16 }}>
          {(['th', 'en', 'zh'] as Lang[]).map(l => (
            <button key={l} onClick={() => onLang(l)} aria-pressed={lang === l}
              style={{
                padding: '5px 12px', borderRadius: 999, fontSize: 'var(--fs-caption)', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
                border: '1px solid var(--sann-line, #E7DDD3)',
                background: lang === l ? 'var(--sann-ink, #3A2A22)' : 'transparent',
                color: lang === l ? '#fff' : 'var(--sann-muted, #8A7A6D)',
              }}>{l === 'th' ? 'ไทย' : l === 'zh' ? '中文' : 'EN'}</button>
          ))}
        </div>

        {(() => {
          // The icon and its colour say what kind of notice it is.
          const tone = notice?.tone ?? 'lock'
          const pal = tone === 'info'
            ? { bg: 'rgba(37,99,235,.1)', fg: '#2563EB' }
            : { bg: 'rgba(168,69,59,.1)', fg: 'var(--sann-danger, #A8453B)' }
          return (
            <div style={{
              width: 52, height: 52, borderRadius: 26, background: pal.bg, color: pal.fg,
              display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12,
            }}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {tone === 'lock' && <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /><path d="M12 15v2" /></>}
                {tone === 'warning' && <><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4" /><path d="M12 17h.01" /></>}
                {tone === 'info' && <><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><path d="M12 8h.01" /></>}
              </svg>
            </div>
          )
        })()}
        <div id="valuables-title" style={{ fontSize: 'var(--fs-title)', fontWeight: 700, lineHeight: 1.3, marginBottom: 8 }}>
          {notice ? notice.title : t('โปรดดูแลทรัพย์สินมีค่าของท่าน', 'Please look after your valuables', '请妥善保管您的贵重物品')}
        </div>
        <div style={{ fontSize: 'var(--fs-body)', lineHeight: 1.7, color: 'var(--sann-ink)', whiteSpace: 'pre-line' }}>
          {notice ? notice.body : t('กรุณารับผิดชอบต่อทรัพย์สินมีค่าของท่าน ไม่เก็บของมีค่าไว้ตรงที่นอนของท่าน กรุณาเก็บของมีค่าไว้ในล็อกเกอร์ที่ทางที่พักจัดให้ และตรวจสอบว่าทำการล็อคแล้วทุกครั้ง',
             'Please take care of your valuables. Do not leave them on or around your bed — keep them in the locker provided and check that it is locked every time.',
             '请妥善保管您的贵重物品。请勿将贵重物品放在床位上或周围，请存放在住宿提供的储物柜内，并每次确认已上锁。')}
        </div>

        <button onClick={onAck} autoFocus
          style={{
            width: '100%', marginTop: 18, minHeight: 50, borderRadius: 12, border: 0, cursor: 'pointer',
            background: 'var(--sann-terracotta, #B23D1D)', color: '#fff', fontFamily: 'inherit',
            fontSize: 'var(--fs-body)', fontWeight: 600,
          }}>
          {t('รับทราบ เข้าใจแล้ว', 'Got it, I understand', '我已了解')}
        </button>
      </div>
    </div>
  )
}

// ── chrome ──────────────────────────────────────────────────────────────
function Shell({ children, lang, onLang }: { children: React.ReactNode; lang: Lang; onLang: (l: Lang) => void }) {
  return (
    <div style={{ minHeight: '100vh', background: 'var(--sann-bg, #FAF7F3)', color: 'var(--sann-ink, #3A2A22)' }}>
      <div style={{ maxWidth: 520, margin: '0 auto', padding: '16px 14px 96px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
          {(['th', 'en', 'zh'] as Lang[]).map(l => (
            <button key={l} onClick={() => onLang(l)}
              style={{
                padding: '5px 12px', borderRadius: 999, fontSize: 'var(--fs-caption)', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
                border: '1px solid var(--sann-line, #E7DDD3)',
                background: lang === l ? 'var(--sann-ink, #3A2A22)' : 'transparent',
                color: lang === l ? '#fff' : 'var(--sann-muted, #8A7A6D)',
              }}>{l === 'th' ? 'ไทย' : l === 'zh' ? '中文' : 'EN'}</button>
          ))}
        </div>
        {children}
      </div>
    </div>
  )
}
function Eyebrow({ children }: { children: React.ReactNode }) {
  return <div style={{ ...mono, fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', letterSpacing: '.14em', textTransform: 'uppercase' }}>{children}</div>
}
function Row({ k, v, last }: { k: string; v: React.ReactNode; last?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, padding: '9px 0', borderBottom: last ? 'none' : '1px solid var(--sann-line)' }}>
      <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{k}</span>
      <span style={{ fontSize: 'var(--fs-small)', textAlign: 'right' }}>{v}</span>
    </div>
  )
}
const mono: React.CSSProperties = { fontFamily: 'var(--ff-mono, ui-monospace, monospace)' }
const serif: React.CSSProperties = { fontFamily: 'var(--ff-serif, Georgia, serif)' }
const card: React.CSSProperties = {
  background: 'var(--sann-card, #fff)', border: '1px solid var(--sann-line, #E7DDD3)',
  borderRadius: 16, boxShadow: '0 1px 2px rgba(58,42,34,.04)',
}
const btnGhost: React.CSSProperties = {
  padding: '9px 16px', borderRadius: 10, border: '1px solid var(--sann-line, #E7DDD3)',
  background: 'transparent', color: 'var(--sann-ink, #3A2A22)', fontSize: 'var(--fs-small)', fontWeight: 500,
  cursor: 'pointer', fontFamily: 'inherit',
}
const btnPrimary: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 8, padding: '13px 24px', borderRadius: 12,
  background: 'var(--sann-terracotta, #B23D1D)', color: '#fff', fontSize: 'var(--fs-body)', fontWeight: 500, textDecoration: 'none',
}
