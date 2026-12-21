'use client'
// /stay — SANN Thungsao self check-in + walk-in (mobile web via on-site QR).
// UI implements the Claude Design mobile flow (A-variants + mobile-kit), wired to
// the real APIs: /api/stay/availability · /walkin · /find · /passport · /sign · /pay
// Guest rules: Thai guests give a national-ID photo + 13-digit ID number;
// foreigners give a passport photo + number + nationality (TM-30).
// Group walk-ins: 1 dorm bed per guest (pick N beds), rooms locked to capacity.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { segments } from '@/lib/rich-text'
import { shrinkForUpload } from '@/lib/photo-shrink'
import { DoorGuide } from '@/components/door-guide'
import { NATIONALITIES, NATIONALITY_ZH, POPULAR_NATIONALITIES, POPULAR_NATIONALITY_CODES, resolveNationality } from '@/lib/tm30/nationalities'
import { SannLoader, SannSpinner } from '@/components/sann-loader'
import { STAY_ZH } from '@/lib/stay-zh'
import { IdScanOverlay, IdScanStatus, idScanGotSomething } from '@/components/id-scan'
import { useSasani, SasaniChat } from '@/components/sasani-chat'
import { TypedRich } from '@/components/typed-rich'
import { markFresh } from '@/lib/typing'
import { ChatFrame, Bot, Me, Typing, Replies, Composer, PhotoButton, ActionButton, Welcome, DatePickCard, Ticket, IdCard, PassCard, type Reply } from '@/components/stay-chat-ui'
import { RoomCards, cardsFromSasani, type RoomCardData } from '@/components/room-cards'
import type { SasaniRooms } from '@/lib/sasani'

// ── Icons (stroke set from the design's brand.jsx) ─────────────────────
function makeIcon(d: React.ReactNode) {
  return function Icon({ size = 18, color = 'currentColor' }: { size?: number; color?: string }) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
        {typeof d === 'string' ? <path d={d} /> : d}
      </svg>
    )
  }
}
const Ico = {
  Lock: makeIcon(<g><rect x="5" y="11" width="14" height="9.5" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3M12 15v2.5" /></g>),
  Check: makeIcon('m4.5 12 5 5 10-10'),
  ArrowR: makeIcon('M4.5 12h15m-5-5 5 5-5 5'),
  Ticket: makeIcon('M3.5 8.5a1.5 1.5 0 0 1 1.5-1.5h14a1.5 1.5 0 0 1 1.5 1.5v2a2 2 0 0 0 0 4v2a1.5 1.5 0 0 1-1.5 1.5h-14A1.5 1.5 0 0 1 3.5 16.5v-2a2 2 0 0 0 0-4v-2Z'),
  Walk: makeIcon('M14 4.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm-1.5 3 2-1 2 3 2.5.7m-9 8 1.5-4 2 2v4m-2.5-9 3-2 2 2.5'),
  Wifi: makeIcon('M2 9a16 16 0 0 1 20 0M5 12.5a11 11 0 0 1 14 0M8 16a6 6 0 0 1 8 0M12 19.5h.01'),
  Help: makeIcon(<g><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.7-2.5 2-2.5 3.5M12 16.5h.01" /></g>),
  User: makeIcon(<g><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20.5a7 7 0 0 1 14 0" /></g>),
  Users: makeIcon(<g><circle cx="9" cy="8.5" r="3.2" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 5.6a3.2 3.2 0 0 1 0 5.8M21.5 20a6.5 6.5 0 0 0-4.5-6.2" /></g>),
  Globe: makeIcon(<g><circle cx="12" cy="12" r="9" /><path d="M3.5 12h17M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></g>),
  Mail: makeIcon(<g><rect x="3" y="5.5" width="18" height="13" rx="2" /><path d="m4 7 8 5.5L20 7" /></g>),
  Phone: makeIcon('M6.5 3.5h11a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5Zm4 14h3'),
  Camera: makeIcon(<g><path d="M3 8.5a2 2 0 0 1 2-2h1.5l1.1-1.7a1 1 0 0 1 .84-.45h7.12a1 1 0 0 1 .84.45L17.5 6.5H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8.5Z" /><circle cx="12" cy="13" r="3.2" /></g>),
  Pen: makeIcon('M4 20l3-1 11-11-2-2L5 17l-1 3Zm12-12 2 2'),
  Calendar: makeIcon(<g><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 9.5h17M8 3v4M16 3v4" /></g>),
  Card: makeIcon(<g><rect x="2.5" y="6" width="19" height="12" rx="2.5" /><path d="M2.5 10h19M6 14.5h3" /></g>),
  Spark: makeIcon('M12 3v4m0 10v4M3 12h4m10 0h4M6.5 6.5l2.5 2.5m6 6 2.5 2.5m0-11-2.5 2.5m-6 6-2.5 2.5'),
  Download: makeIcon('M12 3.5v11m0 0 4-4m-4 4-4-4M5 19.5h14'),
}
const WA = 'https://wa.me/66656346834'

// ── Shared frame primitives (mobile-kit) ───────────────────────────────
const serif: React.CSSProperties = { fontFamily: 'var(--ff-serif)' }
const mono: React.CSSProperties = { fontFamily: 'var(--ff-mono)', letterSpacing: '-.01em' }
const cardS: React.CSSProperties = { background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', boxShadow: 'var(--shadow-sm)' }
// fontSize stays a literal 16 here, and on the three inputs written inline:
// iOS Safari zooms the page when a focused input's text is under 16px, and a
// guest filling this form one-handed on a phone then has to pinch back out.
// A token would work today — --fs-heading is 16px — but it is a type step
// somebody may retune to 15, which would break the form silently.
const inputS: React.CSSProperties = {
  width: '100%', padding: '12px 14px', borderRadius: 'var(--r-md)', fontSize: 'var(--fs-heading)',
  border: '1px solid var(--sann-line)', background: 'var(--sann-bg-2)',
  color: 'var(--sann-ink)', fontFamily: 'var(--ff-sans)', outline: 'none', boxSizing: 'border-box',
}

type Lang = 'TH' | 'EN' | 'ZH'

/**
 * The translator, and why Chinese arrives differently from Thai.
 *
 * Thai was written into all 242 call sites as the second argument. Adding a
 * third language that way would mean editing every one of them, so Chinese is
 * looked up by the English string instead — the call sites did not change at
 * all, and the translations live in one reviewable file.
 *
 * `zh` as an explicit third argument is for the strings that interpolate a
 * value: by the time this runs, "Guest ${n}" is already "Guest 2" and no
 * dictionary key can match it.
 *
 * A key with no translation falls back to English rather than to a blank. A
 * guest then reads a language they may not know, which is bad — but it is
 * visible and reportable, where an empty button is neither.
 */
const tt = (lang: Lang) => (en: string, th: string, zh?: string) =>
  lang === 'TH' ? th
  : lang === 'ZH' ? (zh ?? STAY_ZH[en] ?? en)
  : en

function TopBar({ url, lang, onLang, busy, busyLabel }: {
  url: string; lang: Lang; onLang: (l: Lang) => void
  /** Every screen renders a TopBar, so the waiting state lives here rather than
   *  being repeated — issuing a door code can take several seconds and a frozen
   *  screen reads as a broken one. */
  busy?: boolean
  busyLabel?: string
}) {
  return (
    <>
    {busy && (
      <div style={{
        position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(250,246,238,.92)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        backdropFilter: 'blur(2px)',
      }}>
        <SannLoader label={busyLabel ?? (lang === 'TH' ? 'กำลังดำเนินการ…' : 'Just a moment…')} />
      </div>
    )}
    <div style={{ flexShrink: 0, height: 52, display: 'flex', alignItems: 'center', gap: 8, padding: '0 12px', background: 'var(--sann-card)', borderBottom: '1px solid var(--sann-line)', position: 'sticky', top: 0, zIndex: 20 }}>
      <div style={{ flex: 1, height: 34, display: 'flex', alignItems: 'center', gap: 7, padding: '0 12px', borderRadius: 999, background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', minWidth: 0 }}>
        <Ico.Lock size={13} color="var(--sann-success)" />
        <span style={{ ...mono, fontSize: 'var(--fs-small)', color: 'var(--sann-ink)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{url}</span>
      </div>
      <div style={{ display: 'inline-flex', background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', borderRadius: 999, padding: 2, flexShrink: 0 }}>
        {(['EN', 'TH', 'ZH'] as Lang[]).map(l => {
          const active = lang === l
          return (
            <button key={l} onClick={() => onLang(l)} style={{ padding: '6px 9px', borderRadius: 999, fontSize: 'var(--fs-caption)', fontWeight: 500, border: 'none', cursor: 'pointer', background: active ? 'var(--sann-ink)' : 'transparent', color: active ? '#fff' : 'var(--sann-muted)' }}>
              {l === 'EN' ? 'EN' : l === 'TH' ? 'ไทย' : '中文'}
            </button>
          )
        })}
      </div>
    </div>
    </>
  )
}

function Progress({ flow, step, total, lang }: { flow: string; step: number; total: number; lang: Lang }) {
  const t = tt(lang)
  return (
    <div style={{ flexShrink: 0, padding: '14px 20px 12px', background: 'var(--sann-card)', borderBottom: '1px solid var(--sann-line-2)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 9 }}>
        <span style={{ fontSize: 'var(--fs-small)', fontWeight: 500 }}>{flow}</span>
        <span style={{ ...mono, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{t('Step', 'ขั้น')} {step}/{total}</span>
      </div>
      <div style={{ display: 'flex', gap: 5 }}>
        {Array.from({ length: total }).map((_, i) => (
          <div key={i} style={{ flex: 1, height: 4, borderRadius: 2, background: i < step ? 'var(--sann-terracotta)' : 'var(--sann-line)' }} />
        ))}
      </div>
    </div>
  )
}

function Body({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return <div style={{ flex: 1, padding: 20, display: 'flex', flexDirection: 'column', gap: 16, ...style }}>{children}</div>
}

function CTA({ children, note }: { children: React.ReactNode; note?: string }) {
  return (
    <div style={{ flexShrink: 0, padding: '14px 20px 22px', background: 'var(--sann-card)', borderTop: '1px solid var(--sann-line)', display: 'flex', flexDirection: 'column', gap: 10, boxShadow: '0 -8px 24px -16px rgba(74,52,46,.2)', position: 'sticky', bottom: 0, zIndex: 20 }}>
      {note && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', textAlign: 'center' }}>{note}</div>}
      <div style={{ display: 'flex', gap: 10 }}>{children}</div>
      <div style={{ height: 4, width: 120, borderRadius: 2, background: 'var(--sann-line)', alignSelf: 'center', marginTop: 2 }} />
    </div>
  )
}

function Btn({ children, primary, dark, ghost, flex = 1, small, disabled, onClick }: {
  children: React.ReactNode; primary?: boolean; dark?: boolean; ghost?: boolean; flex?: number; small?: boolean; disabled?: boolean; onClick?: () => void
}) {
  const base: React.CSSProperties = {
    flex, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
    padding: small ? '12px 16px' : '16px 20px', borderRadius: 'var(--r-md)',
    fontFamily: 'var(--ff-sans)', fontSize: small ? 14 : 16, fontWeight: 500,
    cursor: disabled ? 'default' : 'pointer', border: '1px solid transparent', opacity: disabled ? 0.55 : 1,
    whiteSpace: 'nowrap',
  }
  if (primary) return <button disabled={disabled} onClick={onClick} style={{ ...base, background: 'var(--sann-terracotta)', color: '#fff', boxShadow: '0 8px 20px -8px rgba(178,61,29,.6)' }}>{children}</button>
  if (dark) return <button disabled={disabled} onClick={onClick} style={{ ...base, background: 'var(--sann-ink)', color: '#fff' }}>{children}</button>
  if (ghost) return <button disabled={disabled} onClick={onClick} style={{ ...base, background: 'transparent', color: 'var(--sann-muted)' }}>{children}</button>
  return <button disabled={disabled} onClick={onClick} style={{ ...base, background: 'var(--sann-card)', color: 'var(--sann-ink)', border: '1px solid var(--sann-line)' }}>{children}</button>
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <div style={{ ...mono, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.14em', textTransform: 'uppercase' }}>{children}</div>
}
/** Round −/+ button, sized for a thumb on the wall-mounted tablet. */
function Stepper({ sign, onClick, disabled }: { sign: '−' | '+'; onClick: () => void; disabled?: boolean }) {
  const plus = sign === '+'
  return (
    <button onClick={onClick} disabled={disabled} aria-label={plus ? 'increase' : 'decrease'}
      style={{
        width: 42, height: 42, borderRadius: 12, fontSize: 22, cursor: disabled ? 'default' : 'pointer',
        border: plus ? 'none' : '1px solid var(--sann-line)',
        background: plus ? 'var(--sann-terracotta)' : 'var(--sann-card)',
        color: plus ? '#fff' : 'var(--sann-muted)',
        opacity: disabled ? .35 : 1, fontFamily: 'inherit', lineHeight: 1,
      }}>{sign}</button>
  )
}
/**
 * The "how many" row that opens inside a unit card once it is chosen.
 *
 * It sits INSIDE the card, so the card itself cannot be a <button> — a button
 * inside a button is invalid markup and the browser drops one of them. The card
 * is a div with a button role, and this row stops its own clicks from reaching
 * it, so adjusting the count never un-picks the room underneath.
 */
function QtyRow({ label, value, unit, note, onDec, onInc, canDec, canInc }: {
  label: string; value: number; unit: string; note?: string
  onDec: () => void; onInc: () => void; canDec: boolean; canInc: boolean
}) {
  return (
    <div onClick={e => e.stopPropagation()}
      style={{
        marginTop: 14, paddingTop: 14, borderTop: '1px dashed var(--sann-line)',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
      }}>
      <div style={{ minWidth: 0 }}>
        <Eyebrow>{label}</Eyebrow>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 7, marginTop: 3 }}>
          <span style={{ ...mono, fontSize: 'var(--fs-display-sm)', fontWeight: 600 }}>{value}</span>
          <span style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>{unit}</span>
        </div>
        {note && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3 }}>{note}</div>}
      </div>
      <div style={{ display: 'flex', gap: 9, flexShrink: 0 }}>
        <Stepper sign="−" onClick={onDec} disabled={!canDec} />
        <Stepper sign="+" onClick={onInc} disabled={!canInc} />
      </div>
    </div>
  )
}
/**
 * The dates the guest is shopping for, kept on screen while they choose.
 *
 * They were set two screens back and every price on the page depends on them,
 * so a guest comparing rooms should never have to go back to remember which
 * nights they are pricing. Takes finished strings — the caller owns the
 * language and the date formatting.
 */
function StayStrip({ inLabel, inDate, inTime, outLabel, outDate, outTime, middle }: {
  inLabel: string; inDate: string; inTime: string
  outLabel: string; outDate: string; outTime: string
  middle: string[]
}) {
  const Leg = ({ label, date, time, right }: { label: string; date: string; time: string; right?: boolean }) => (
    <div style={{ minWidth: 0, textAlign: right ? 'right' : 'left' }}>
      <Eyebrow>{label}</Eyebrow>
      <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500, marginTop: 3 }}>{date}</div>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{time}</div>
    </div>
  )
  return (
    <div style={{ ...cardS, padding: 14, background: 'var(--sann-bg-2)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Leg label={inLabel} date={inDate} time={inTime} />
        <div style={{ flex: 1, textAlign: 'center', color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)' }}>
          {middle.map((line, i) => (
            <React.Fragment key={i}>
              {i > 0 && <div style={{ height: 1, background: 'var(--sann-line)', margin: '5px 0' }} />}
              <div>{line}</div>
            </React.Fragment>
          ))}
        </div>
        <Leg label={outLabel} date={outDate} time={outTime} right />
      </div>
    </div>
  )
}
/**
 * Why we are asking for an ID, in one line — with the full legal notice one tap
 * behind it.
 *
 * The statute text runs to seven paragraphs. Printed in full above the camera
 * button it becomes a wall nobody reads, and a notice nobody reads has not been
 * given: the guest scrolls past it to get to the form, which is the opposite of
 * informed. So the sentence that answers the guest's actual question — why do
 * you want my ID — stays visible, and the paragraphs that satisfy the PDPA sit
 * under a control that says how much there is.
 *
 * Native <details>, so it works with no state, keeps the text in the page for
 * search and screen readers, and is open by default for nobody — a guest who
 * wants it opens it, and it is on the record either way.
 *
 * The Thai text is authoritative: it quotes the Acts by name and the English is
 * a reading aid, which is what the footer says.
 */
function IdNotice({ lang }: { lang: Lang }) {
  const th = lang === 'TH'
  const zh = lang === 'ZH'
  const summary = th
    ? 'ทำไมเราจึงขอบัตรประจำตัว · อ่านประกาศฉบับเต็ม'
    : zh ? '我们为何需要您的证件 · 阅读完整声明'
    : 'Why we ask for your ID · read the full notice'
  const lead = th
    ? 'เราขอบัตรประชาชนหรือหนังสือเดินทางเพื่อยืนยันตัวตนและลงทะเบียนผู้เข้าพักตามกฎหมาย และสำหรับชาวต่างชาติใช้แจ้ง ตม.30 ต่อสำนักงานตรวจคนเข้าเมือง · ข้อมูลใช้เพื่อการนี้เท่านั้น'
    : zh ? '我们需要您的身份证或护照以核实身份并依法办理住客登记；外籍客人另需据此向移民局提交 TM.30 通报。信息仅用于上述用途。'
    : 'We ask for your ID card or passport to verify who you are and to keep the guest register the law requires — and, for foreign guests, to file the TM.30 notification with Immigration. It is used for nothing else.'
  const TH = [
    'การขอข้อมูลบัตรประจำตัวประชาชนหรือหนังสือเดินทางของผู้เข้าพัก มีวัตถุประสงค์เพื่อยืนยันตัวตนและจัดทำข้อมูลทะเบียนผู้พักตามพระราชบัญญัติโรงแรม พ.ศ. 2547 และกฎหมายที่เกี่ยวข้อง',
    'สำหรับผู้เข้าพักชาวต่างชาติ ทางที่พักจำเป็นต้องขอข้อมูลจากหนังสือเดินทางเพื่อยืนยันตัวตน และใช้สำหรับการแจ้งที่พักอาศัยของคนต่างด้าว (ตม.30) ต่อสำนักงานตรวจคนเข้าเมือง ตามพระราชบัญญัติคนเข้าเมือง พ.ศ. 2522 โดยผู้ประกอบการที่พักมีหน้าที่แจ้งข้อมูลผู้เข้าพักชาวต่างชาติภายในระยะเวลาที่กฎหมายกำหนด',
    'ข้อมูลที่ใช้ในการแจ้ง ตม.30 ประกอบด้วยข้อมูล เช่น หมายเลขหนังสือเดินทาง ชื่อ–นามสกุล สัญชาติ เพศ วันเดือนปีเกิด วันที่เข้าพัก วันที่ออกจากที่พัก และข้อมูลที่เกี่ยวข้องตามที่สำนักงานตรวจคนเข้าเมืองกำหนด',
    'ข้อมูลส่วนบุคคลที่ได้รับจะใช้เฉพาะเพื่อการลงทะเบียนผู้เข้าพัก การยืนยันตัวตน การปฏิบัติตามหน้าที่ตามกฎหมาย และการนำส่งหรือแสดงข้อมูลต่อหน่วยงานราชการที่มีอำนาจตามกฎหมายเท่านั้น',
    'การเก็บรวบรวมข้อมูลดังกล่าวเป็นการดำเนินการตามหน้าที่ที่กฎหมายกำหนด จึงสามารถดำเนินการได้โดยไม่ต้องอาศัยความยินยอม ตามพระราชบัญญัติคุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562',
    'ทางที่พักจะจัดเก็บข้อมูลอย่างปลอดภัยตามระยะเวลาที่กฎหมายกำหนด และจะลบหรือทำลายข้อมูลเมื่อพ้นระยะเวลาที่จำเป็นและไม่มีเหตุทางกฎหมายให้ต้องเก็บรักษาต่อ',
  ]
  const EN = [
    'We ask to see each guest’s national ID card or passport in order to verify identity and to keep the guest register required by the Hotel Act B.E. 2547 (2004) and related law.',
    'For foreign guests, we are further required to take the details from the passport to verify identity and to file the notification of an alien’s place of stay (TM.30) with the Immigration Bureau under the Immigration Act B.E. 2522 (1979). An accommodation operator has a duty to report foreign guests within the period the law prescribes.',
    'The information used for the TM.30 notification includes, for example: passport number, full name, nationality, sex, date of birth, date of arrival at the accommodation, date of departure, and any related particulars prescribed by the Immigration Bureau.',
    'Personal data received is used solely for guest registration, verification of identity, compliance with our legal duties, and submission or presentation to government authorities empowered by law.',
    'This collection is carried out in the performance of a duty imposed by law, and may therefore proceed without consent, under the Personal Data Protection Act B.E. 2562 (2019).',
    'We store the data securely for the period the law prescribes, and will erase or destroy it once that period has passed and no legal ground requires it to be kept.',
  ]
  const ZH = [
    '我们查验每位住客的身份证或护照，用于核实身份，并依《旅馆法》佛历2547年（公元2004年）及相关法律建立住客登记资料。',
    '对于外籍住客，本住宿另须采集护照信息以核实身份，并依《移民法》佛历2522年（公元1979年）向移民局提交外国人住宿地通报（TM.30）。住宿经营者有义务在法律规定的期限内申报外籍住客信息。',
    '用于 TM.30 通报的信息包括：护照号码、姓名、国籍、性别、出生日期、入住日期、离店日期，以及移民局规定的其他相关信息。',
    '所收集的个人资料仅用于住客登记、身份核实、履行法定义务，以及向依法有权的政府机关提交或出示。',
    '上述收集系为履行法律规定的义务，依《个人资料保护法》佛历2562年（公元2019年）可无须取得同意即行处理。',
    '本住宿将按法律规定的期限安全保存相关资料，并在期限届满且无法律事由须继续保存时予以删除或销毁。',
  ]
  const paras = th ? TH : zh ? ZH : EN

  return (
    <div style={{ ...cardS, padding: 0, background: 'var(--sann-bg-2)', overflow: 'hidden' }}>
      <div style={{ padding: '12px 15px', fontSize: 'var(--fs-caption)', lineHeight: 1.7, color: 'var(--sann-ink)' }}>{lead}</div>
      <details>
        <summary style={{ cursor: 'pointer', listStyle: 'none', padding: '9px 15px', borderTop: '1px solid var(--sann-line)', fontSize: 'var(--fs-caption)', color: 'var(--sann-terracotta)', fontWeight: 500 }}>
          {summary} ▾
        </summary>
        <div style={{ padding: '4px 15px 14px' }}>
          {paras.map((p, i) => (
            <p key={i} style={{ fontSize: 'var(--fs-caption)', lineHeight: 1.75, color: 'var(--sann-muted)', margin: '10px 0 0' }}>{p}</p>
          ))}
          {!th && (
            <p style={{ fontSize: 'var(--fs-caption)', lineHeight: 1.7, color: 'var(--sann-muted)', margin: '12px 0 0', fontStyle: 'italic' }}>
              {zh ? '本声明为泰文原文的译本，以泰文版本为准。' : 'This is a translation; the Thai text is the authoritative version.'}
            </p>
          )}
        </div>
      </details>
    </div>
  )
}
function Title({ children, size = 28 }: { children: React.ReactNode; size?: number }) {
  return <div style={{ ...serif, fontSize: size, lineHeight: 1.1 }}>{children}</div>
}
function Sub({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: 'var(--fs-body)', color: 'var(--sann-muted)', marginTop: 8 }}>{children}</div>
}

function Field({ label, value, onChange, placeholder, icon: I, ok, isMono, type = 'text', inputMode }: {
  label?: string; value: string; onChange: (v: string) => void; placeholder?: string
  icon?: React.ComponentType<{ size?: number; color?: string }>; ok?: boolean; isMono?: boolean; type?: string
  inputMode?: 'numeric' | 'tel' | 'text' | 'email'
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
      {label && <Eyebrow>{label}</Eyebrow>}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderRadius: 'var(--r-md)', background: 'var(--sann-card)', border: '1px solid var(--sann-line)' }}>
        {I && <I size={18} color="var(--sann-muted)" />}
        <input type={type} inputMode={inputMode} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)}
          style={{ flex: 1, fontSize: 'var(--fs-heading)' /* iOS zooms a focused input under 16px */, color: 'var(--sann-ink)', border: 'none', outline: 'none', background: 'transparent', minWidth: 0, fontFamily: isMono ? 'var(--ff-mono)' : 'var(--ff-sans)' }} />
        {ok && <Ico.Check size={16} color="var(--sann-success)" />}
      </div>
    </div>
  )
}

// ── Nationality dropdown (ICAO codes, same convention as the TM-30 picker) ──
const NAT_SHORT: Record<string, { en: string; th: string }> = {
  THA: { en: 'Thailand', th: 'ไทย' },
  MYS: { en: 'Malaysia', th: 'มาเลเซีย' },
  SGP: { en: 'Singapore', th: 'สิงคโปร์' },
  IDN: { en: 'Indonesia', th: 'อินโดนีเซีย' },
  CHN: { en: 'China', th: 'จีน' },
}
const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s(\-/])([a-z])/g, (m, a, b) => a + b.toUpperCase())
const natLabel = (n: { code: string; en: string; th: string }, lang: Lang) =>
  lang === 'ZH' && NATIONALITY_ZH[n.code] ? NATIONALITY_ZH[n.code]
  : NAT_SHORT[n.code] ? (lang === 'TH' ? NAT_SHORT[n.code].th : NAT_SHORT[n.code].en)
  : (lang === 'TH' ? n.th : titleCase(n.en))

// The names come from the TM-30 template, which uses official long forms:
// Germany is "THE FEDERAL REPUBLIC OF GERMANY". Alphabetically that filed most
// of the world under T, so a guest scrolling a 200-row native picker on a phone
// was hunting for their own country. Two fixes, both here:
//
//   • type to search — code, English name, Thai name, all at once
//   • sort ignoring a leading "The", so browsing lands under the real initial
//
// Search is substring, which handles the long forms for free ("germany" is
// inside the official name). What it cannot handle is the short name a guest
// actually types for a country whose official name does not contain it, so
// those get an alias.
const NAT_ALIAS: Record<string, string> = {
  uk: 'GBR', britain: 'GBR', england: 'GBR', scotland: 'GBR', wales: 'GBR',
  usa: 'USA', america: 'USA', us: 'USA',
  uae: 'ARE', emirates: 'ARE',
  holland: 'NLD', dutch: 'NLD',
  korea: 'KOR', 'south korea': 'KOR',
  russia: 'RUS', burma: 'MMR', czech: 'CZE', ivory: 'CIV',
  // Listed under names that share no prefix with what a guest types:
  // "THE SWISS CONFEDERATION", "THE HELLENIC REPUBLIC". Worse, "gree" prefixes
  // GREENLAND, so without this Greece loses to it outright.
  switzerland: 'CHE', greece: 'GRC',
  // The TM-30 sheet carries a few Thai spellings that nobody types:
  // "เยอรมันนี" for Germany, "อังกฤษ" missing entirely.
  'เยอรมนี': 'DEU', 'อังกฤษ': 'GBR', 'อเมริกา': 'USA', 'เกาหลี': 'KOR', 'สหรัฐ': 'USA',
}
type Nat = { code: string; en: string; th: string }
const natSortKey = (n: Nat, lang: Lang) => natLabel(n, lang).replace(/^the\s+/i, '')

/**
 * The distinctive part of an official name.
 *
 * These are all "THE <something> OF <COUNTRY>", so the word a guest actually
 * types sits at the END: searching "china" matched "CHINA-HONG KONG" at
 * position 0 and "THE PEOPLE'S REPUBLIC OF CHINA" at position 24, and any
 * position-based ranking handed them Hong Kong. Taking the text after the last
 * "OF" turns the second into plain "CHINA" and puts the country they meant on
 * top. Same for India over British Indian Ocean Territory.
 */
const natCore = (n: Nat) =>
  n.en.replace(/^THE\s+/i, '').split(/\s+OF\s+/i).pop()!.trim().toLowerCase()

/**
 * Prefix match in both directions, for the countries this sheet does not spell
 * the way a guest types them.
 *
 * Several are listed by their adjective — Italy is "THE ITALIAN REPUBLIC", so
 * "italy" matched nothing at all. Others are shorter than what people type:
 * Laos is "THE LAO PEOPLE'S DEMOCRATIC REPUBLIC". So a hit is either a name
 * word starting with the query's first four letters, or a name word the query
 * itself starts with. Four and three are the shortest lengths that still tell
 * countries apart instead of matching everything.
 */
const natStemHit = (n: Nat, k: string) => {
  const words = n.en.toLowerCase().split(/[^a-z]+/)
  return (k.length >= 4 && words.some(w => w.startsWith(k.slice(0, 4))))
    || words.some(w => w.length >= 3 && k.startsWith(w))
}

/** Lower is better. `k` is the lower-cased query, `q` the raw one (for Thai). */
const natRank = (n: Nat, k: string, q: string, alias: string | undefined) => {
  if (n.code.toLowerCase() === k || n.code === alias) return 0
  const core = natCore(n)
  if (core === k) return 1
  if (core.startsWith(k)) return 2
  if (n.en.toLowerCase().startsWith(k)) return 3
  // A real substring hit anywhere, in either language, beats a stem guess.
  if (n.en.toLowerCase().includes(k) || n.code.toLowerCase().includes(k) || n.th.includes(q)) return 4
  return 5
}

/**
 * Sovereign states in this sheet are written "THE <form> OF <country>";
 * dependencies and territories are not ("FRANCE METROPOLITAN", "CHINA-HONG
 * KONG", "AMERICA SAMOA"). So the leading "THE" is a usable signal for which
 * of two equally-good matches is the country the guest means.
 */
const natIsSovereign = (n: Nat) => /^THE\s/i.test(n.en)

function NationalitySelect({ label, value, onChange, lang }: { label: string; value: string; onChange: (code: string) => void; lang: Lang }) {
  const t = tt(lang)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const wrapRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const selected = value ? NATIONALITIES.find(n => n.code === value) : undefined

  // Thailand stays in the list even under the Foreigner path: Thai nationals
  // travelling on a passport, and dual nationals, both end up here.
  const results = useMemo(() => {
    const q = query.trim()
    const k = q.toLowerCase()
    if (!k) {
      const popular = POPULAR_NATIONALITIES.slice()
      const rest = NATIONALITIES
        .filter(n => !(POPULAR_NATIONALITY_CODES as readonly string[]).includes(n.code))
        .slice().sort((a, b) => natSortKey(a, lang).localeCompare(natSortKey(b, lang), lang === 'TH' ? 'th' : lang === 'ZH' ? 'zh-CN' : 'en'))
      return [...popular, ...rest]
    }
    const alias = NAT_ALIAS[k]
    return NATIONALITIES
      .filter(n => n.code === alias || n.code.toLowerCase().includes(k)
        || n.en.toLowerCase().includes(k) || n.th.includes(q)
        || (NATIONALITY_ZH[n.code] ?? '').includes(q) || natStemHit(n, k))
      .sort((a, b) => natRank(a, k, q, alias) - natRank(b, k, q, alias)
        // A country outranks a territory that happens to share its name.
        || Number(natIsSovereign(b)) - Number(natIsSovereign(a))
        // Then the plainer name: "THE REPUBLIC OF KOREA" over "THE DEMOCRALIC
        // PEOPLE'S REPUBLIC OF KOREA".
        || a.en.length - b.en.length
        || natSortKey(a, lang).localeCompare(natSortKey(b, lang), lang === 'TH' ? 'th' : lang === 'ZH' ? 'zh-CN' : 'en'))
  }, [query, lang])

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) { setOpen(false); setQuery('') }
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('touchstart', onDoc)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('touchstart', onDoc) }
  }, [open])

  function pick(code: string) {
    onChange(code)
    setOpen(false); setQuery('')
    inputRef.current?.blur()
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }} ref={wrapRef}>
      <Eyebrow>{label}</Eyebrow>
      <div style={{ position: 'relative' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderRadius: 'var(--r-md)', background: 'var(--sann-card)', border: `1px solid ${open ? 'var(--sann-red, #B23D1D)' : 'var(--sann-line)'}` }}>
          <Ico.Globe size={18} color="var(--sann-muted)" />
          <input
            ref={inputRef}
            value={open ? query : (selected ? natLabel(selected, lang) : '')}
            placeholder={t('Type to search — country or code', 'พิมพ์ค้นหา — ชื่อประเทศ หรือรหัส')}
            onFocus={() => {
              setOpen(true); setQuery('')
              // The keyboard opens over the list on a phone; bring the field up
              // so the results have somewhere to be.
              setTimeout(() => wrapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150)
            }}
            onChange={e => { setQuery(e.target.value); if (!open) setOpen(true) }}
            onKeyDown={e => {
              if (e.key === 'Enter' && results[0]) { e.preventDefault(); pick(results[0].code) }
              else if (e.key === 'Escape') { setOpen(false); setQuery('') }
            }}
            autoComplete="off" autoCorrect="off" spellCheck={false}
            style={{ flex: 1, fontSize: 'var(--fs-heading)' /* iOS zooms a focused input under 16px */, color: 'var(--sann-ink)', border: 'none', outline: 'none', background: 'transparent', fontFamily: 'var(--ff-sans)', minWidth: 0 }}
          />
          {value && !open
            ? <Ico.Check size={16} color="var(--sann-success)" />
            : <span style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)' }}>{open ? '⌕' : '▾'}</span>}
        </div>

        {open && (
          <ul style={{
            position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 60,
            maxHeight: 260, overflowY: 'auto', margin: 0, padding: 4, listStyle: 'none',
            background: 'var(--sann-card, #fff)', border: '1px solid var(--sann-line)',
            borderRadius: 'var(--r-md)', boxShadow: '0 12px 32px rgba(0,0,0,.16)',
            WebkitOverflowScrolling: 'touch',
          }}>
            {results.length === 0 && (
              <li style={{ padding: '12px 12px', color: 'var(--sann-muted)', fontSize: 'var(--fs-body)' }}>
                {t('No match — try the 3-letter code', 'ไม่พบ — ลองพิมพ์รหัส 3 ตัวอักษร')}
              </li>
            )}
            {results.slice(0, 60).map(n => (
              <li key={n.code}
                onMouseDown={e => { e.preventDefault(); pick(n.code) }}
                style={{
                  display: 'flex', gap: 10, alignItems: 'baseline',
                  // 44px of tappable height: this is a phone form.
                  padding: '12px 12px', borderRadius: 8, cursor: 'pointer', fontSize: 'var(--fs-body)',
                  background: n.code === value ? 'var(--sann-cream, #F4EFE8)' : 'transparent',
                }}>
                <span style={{ fontWeight: 700, minWidth: 36, fontSize: 'var(--fs-caption)', color: 'var(--sann-red, #B23D1D)' }}>{n.code}</span>
                <span style={{ flex: 1, color: 'var(--sann-ink)' }}>{natLabel(n, lang)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function Row({ k, v, isMono, accent }: { k: string; v: React.ReactNode; isMono?: boolean; accent?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
      <span style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>{k}</span>
      {/* An amount never wraps: "฿" alone on one line and the digits on the
          next reads as two numbers. The label gives up the width instead. */}
      <span style={{ ...(isMono ? mono : {}), fontSize: 'var(--fs-body)', fontWeight: 500, color: accent ? 'var(--sann-terracotta)' : 'var(--sann-ink)', textAlign: 'right', whiteSpace: 'nowrap', flexShrink: 0 }}>{v}</span>
    </div>
  )
}

function ErrBanner({ msg }: { msg: string }) {
  if (!msg) return null
  return <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', borderRadius: 12, padding: '10px 14px', fontSize: 'var(--fs-body)' }}>{msg}</div>
}

// ── Thai / foreigner selector ────────────────────────────────────────────
type IdType = 'thai' | 'foreign'
function IdTypeSwitch({ value, onChange, lang }: { value: IdType; onChange: (v: IdType) => void; lang: Lang }) {
  const t = tt(lang)
  const opt = (v: IdType, flag: string, labelEn: string, labelTh: string, subEn: string, subTh: string) => {
    const on = value === v
    return (
      <button onClick={() => onChange(v)} style={{
        flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: '13px 8px',
        borderRadius: 'var(--r-md)', cursor: 'pointer',
        background: on ? 'var(--sann-terracotta)' : 'var(--sann-card)',
        border: `1.5px solid ${on ? 'var(--sann-terracotta)' : 'var(--sann-line)'}`,
        color: on ? '#fff' : 'var(--sann-ink)',
      }}>
        <span style={{ fontSize: 'var(--fs-title)' }}>{flag}</span>
        <span style={{ fontSize: 'var(--fs-body)', fontWeight: 600 }}>{t(labelEn, labelTh)}</span>
        <span style={{ fontSize: 'var(--fs-caption)', opacity: on ? .85 : .6 }}>{t(subEn, subTh)}</span>
      </button>
    )
  }
  return (
    <div style={{ display: 'flex', gap: 10 }}>
      {opt('thai', '🇹🇭', 'Thai citizen', 'คนไทย', 'National ID card', 'ใช้บัตรประชาชน')}
      {opt('foreign', '🌏', 'Foreigner', 'ชาวต่างชาติ', 'Passport', 'ใช้หนังสือเดินทาง')}
    </div>
  )
}

// ── Passport / ID capture tile (real) ────────────────────────────────────
function PassportTile({ preview, onPick, lang, idType, scanning }: {
  preview: string | null; onPick: (f: File) => void; lang: Lang; idType: IdType
  /** The reader is working on this photo: show it, and hold off a retake. */
  scanning?: boolean
}) {
  const t = tt(lang)
  const inputRef = useRef<HTMLInputElement>(null)
  const docName = idType === 'thai' ? t('Thai national ID card', 'บัตรประจำตัวประชาชน') : t('passport', 'หนังสือเดินทาง')
  return (
    <div>
      {/* accept="image/*" and no capture: that pair is what makes the phone
          offer BOTH the camera and the photo library when the tile is tapped.
          Naming specific image types instead filters the library, and adding
          capture sends the guest straight to the camera — either way, someone
          who already has a photo of their passport cannot send it. */}
      <input ref={inputRef} type="file" accept="image/*" style={{ display: 'none' }}
        onChange={e => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = '' }} />
      {preview ? (
        // No retake while the reader is on it: a second photo sent mid-read
        // races the first, and whichever answers last wins the form.
        <div onClick={() => { if (!scanning) inputRef.current?.click() }} style={{ position: 'relative', borderRadius: 'var(--r-md)', overflow: 'hidden', border: `1px solid ${scanning ? 'var(--sann-terracotta)' : 'var(--sann-line)'}`, cursor: scanning ? 'progress' : 'pointer' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt="document" style={{ width: '100%', height: 150, objectFit: 'cover', display: 'block' }} />
          {/* "Captured ✓" over a photo still being read says the job is done
              when it has only started — so the scan takes its place. */}
          {scanning ? <IdScanOverlay /> : (
            <div style={{ position: 'absolute', top: 10, right: 10, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 999, background: 'var(--sann-success)', color: '#fff', fontSize: 'var(--fs-caption)', fontWeight: 500 }}>
              <Ico.Check size={13} color="#fff" />{t('Captured', 'บันทึกแล้ว')}
            </div>
          )}
        </div>
      ) : (
        <div onClick={() => inputRef.current?.click()} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, height: 150, borderRadius: 'var(--r-md)', background: 'var(--sann-bg-2)', border: '1.5px dashed var(--sann-line)', cursor: 'pointer' }}>
          <div style={{ width: 48, height: 48, borderRadius: 14, background: 'var(--sann-card)', border: '1px solid var(--sann-line)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Ico.Camera size={22} color="var(--sann-terracotta)" />
          </div>
          {/* Says both ways in, because the picker offers both and the old
              wording only named the camera: a guest who had already
              photographed their passport was left looking for a way to send
              the picture they had. */}
          <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500, textAlign: 'center', padding: '0 12px', lineHeight: 1.45 }}>
            {t(`Tap to photograph your ${docName}`, `แตะเพื่อถ่ายภาพ${docName}`, `拍摄您的${docName}`)}
            <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 400, color: 'var(--sann-muted)', marginTop: 3 }}>
              {t('or choose a photo from your gallery', 'หรือเลือกรูปจากคลังภาพ', '或从相册中选择照片')}
            </div>
          </div>
          {/* TM.30 is the notification of an ALIEN's place of stay. A Thai
              guest is never reported under it — their photo is taken for the
              guest register the Hotel Act requires — so citing it to everyone
              was both wrong and the kind of wrong a guest can catch. Each is
              now told the law that actually applies to them. */}
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-terracotta)', fontWeight: 500, textAlign: 'center', padding: '0 12px', lineHeight: 1.5 }}>
            {idType === 'thai'
              ? t('Required · for the guest register (Hotel Act)', 'จำเป็น · สำหรับทะเบียนผู้พัก ตาม พ.ร.บ. โรงแรม', '必填 · 用于《旅馆法》住客登记')
              : t('Required · for the TM.30 immigration notification', 'จำเป็น · สำหรับการแจ้ง ตม.30 ต่อสำนักงานตรวจคนเข้าเมือง', '必填 · 用于向移民局提交 TM.30 通报')}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Sex and date of birth ───────────────────────────────────────────────
//
// Both are particulars the Immigration Bureau prescribes for a TM.30, and both
// are rows on the ร.ร.3 registration card the Hotel Act requires a hotel to
// keep. Hat Yai's form has asked for them since it was built; this one never
// did, so every Thungsao card printed with two boxes empty.
//
// The reader fills them from the passport, where they are printed and in the
// MRZ — most guests will never touch either control.
type Sex = '' | 'M' | 'F'

function SexSwitch({ value, onChange, lang }: { value: Sex; onChange: (v: Sex) => void; lang: Lang }) {
  const t = tt(lang)
  const opt = (v: 'M' | 'F', en: string, th: string, zh: string) => {
    const on = value === v
    return (
      <button type="button" onClick={() => onChange(v)} style={{
        flex: 1, padding: '12px 8px', borderRadius: 'var(--r-md)', cursor: 'pointer',
        fontSize: 'var(--fs-body)', fontWeight: 600, fontFamily: 'var(--ff-sans)',
        background: on ? 'var(--sann-terracotta)' : 'var(--sann-card)',
        border: `1.5px solid ${on ? 'var(--sann-terracotta)' : 'var(--sann-line)'}`,
        color: on ? '#fff' : 'var(--sann-ink)',
      }}>{t(en, th, zh)}</button>
    )
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
      <Eyebrow>{t('Gender', 'เพศ', '性别')}</Eyebrow>
      <div style={{ display: 'flex', gap: 10 }}>
        {opt('M', 'Male', 'ชาย', '男')}
        {opt('F', 'Female', 'หญิง', '女')}
      </div>
    </div>
  )
}

function DobField({ value, onChange, lang }: { value: string; onChange: (v: string) => void; lang: Lang }) {
  const t = tt(lang)
  return (
    <Field label={t('Date of birth', 'วัน/เดือน/ปีเกิด', '出生日期')} icon={Ico.Calendar}
      value={value} onChange={onChange} type="date" ok={!!value} />
  )
}

// ── Additional guest (2..N) capture block — self-contained, with AI OCR ─────
type PerGuest = {
  full_name: string; idType: IdType; passport_number: string; nationality: string
  gender: Sex; date_of_birth: string
  file: File | null; preview: string | null; scanning: boolean; filled: boolean; docType: string | null
  /** The reader finished and found nothing usable — say so, instead of going quiet. */
  failed: boolean
}
function blankGuest(idType: IdType = 'foreign'): PerGuest {
  return { full_name: '', idType, passport_number: '', nationality: idType === 'thai' ? 'THA' : '', gender: '', date_of_birth: '', file: null, preview: null, scanning: false, filled: false, docType: null, failed: false }
}

function GuestBlock({ index, value, onChange, lang, ocrEnabled, label }: {
  index: number; value: PerGuest; onChange: (patch: Partial<PerGuest>) => void; lang: Lang; ocrEnabled: boolean
  /** Overrides the auto-numbered heading — check-in names the bed or room. */
  label?: string
}) {
  const t = tt(lang)
  const g = value
  function setIdType(v: IdType) {
    onChange({ idType: v, nationality: v === 'thai' ? 'THA' : (g.nationality === 'THA' ? '' : g.nationality) })
  }
  async function pick(f: File) {
    onChange({ file: f, preview: URL.createObjectURL(f), filled: false, failed: false, docType: null })
    if (!ocrEnabled) return
    onChange({ scanning: true })
    try {
      // Shrunk first: an Android photo is 4–12 MB and Vercel drops a request
      // body over 4.5 MB before the route sees it. See lib/photo-shrink.
      const fd = new FormData(); fd.append('file', await shrinkForUpload(f), f.name)
      const r = await fetch('/api/stay/passport-ocr', { method: 'POST', body: fd })
      const d = await r.json().catch(() => ({}))
      if (!d?.ok || !idScanGotSomething(d.fields)) { onChange({ scanning: false, failed: true }); return }
      const fx = d.fields as { full_name?: string; document_number?: string; nationality?: string; document_type?: string; gender?: string; date_of_birth?: string }
      const patch: Partial<PerGuest> = { scanning: false, filled: true, docType: fx.document_type || null }
      if (fx.full_name) patch.full_name = fx.full_name
      if (fx.document_number) patch.passport_number = g.idType === 'thai'
        ? String(fx.document_number).replace(/[^0-9]/g, '').slice(0, 13) : String(fx.document_number).toUpperCase()
      if (g.idType !== 'thai' && fx.nationality) { const c = resolveNationality(fx.nationality); if (c) patch.nationality = c }
      if (fx.gender === 'M' || fx.gender === 'F') patch.gender = fx.gender
      if (fx.date_of_birth) patch.date_of_birth = fx.date_of_birth
      onChange(patch)
    } catch { onChange({ scanning: false, failed: true }) }
  }
  const mismatch = g.idType === 'foreign' && !!g.docType && g.docType !== 'passport'
  return (
    <div style={{ ...cardS, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <Eyebrow>{label ?? t(`Guest ${index + 1}`, `ผู้เข้าพักคนที่ ${index + 1}`, `客人 ${index + 1}`)}</Eyebrow>
      <IdTypeSwitch value={g.idType} onChange={setIdType} lang={lang} />
      <PassportTile preview={g.preview} onPick={pick} lang={lang} idType={g.idType} scanning={g.scanning} />
      {ocrEnabled && !g.preview && !g.scanning && (
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: -6 }}>✨ {t('Take a photo and we’ll fill it in automatically.', 'ถ่ายรูปแล้วระบบจะกรอกให้อัตโนมัติ')}</div>
      )}
      {g.scanning && <IdScanStatus state="scanning" lang={lang} doc={g.idType === 'thai' ? 'id' : 'passport'} />}
      {g.filled && !g.scanning && !mismatch && <IdScanStatus state="filled" lang={lang} />}
      {g.failed && !g.scanning && <IdScanStatus state="failed" lang={lang} />}
      {!g.scanning && mismatch && (
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-danger)', marginTop: -6, lineHeight: 1.5, padding: '8px 11px', background: 'rgba(168,69,59,.08)', border: '1px solid rgba(168,69,59,.25)', borderRadius: 'var(--r-sm)' }}>
          ⚠️ {t('Foreign guests must use a passport (not an ID card). Please photograph your passport.', 'ชาวต่างชาติต้องใช้หนังสือเดินทางเท่านั้น (ไม่ใช่บัตรประชาชน) กรุณาถ่ายรูปหน้าหนังสือเดินทาง')}
        </div>
      )}
      {/* Held still while the reader works: whatever is typed here in those
          seconds is about to be overwritten by what the document says. */}
      <div aria-busy={g.scanning} style={{ display: 'flex', flexDirection: 'column', gap: 12, opacity: g.scanning ? .45 : 1, pointerEvents: g.scanning ? 'none' : undefined, transition: 'opacity .2s' }}>
      <Field label={t('Full name', 'ชื่อ-นามสกุล')} icon={Ico.User} value={g.full_name} onChange={v => onChange({ full_name: v })}
        placeholder={g.idType === 'thai' ? t('As shown on your ID card', 'ตามบัตรประชาชน') : t('As shown in your passport', 'ตามหนังสือเดินทาง')} />
      {g.idType === 'thai' ? (
        <Field label={t('National ID number (13 digits)', 'เลขบัตรประจำตัวประชาชน (13 หลัก)')} icon={Ico.Card}
          value={g.passport_number} onChange={v => onChange({ passport_number: v.replace(/[^0-9]/g, '').slice(0, 13) })}
          isMono inputMode="numeric" ok={g.passport_number.length === 13} />
      ) : (
        <>
          <Field label={t('Passport number', 'หมายเลขหนังสือเดินทาง')} icon={Ico.Ticket}
            value={g.passport_number} onChange={v => onChange({ passport_number: v.toUpperCase() })} isMono ok={!!g.passport_number.trim()} />
          <NationalitySelect label={t('Nationality', 'สัญชาติ')} value={g.nationality} onChange={v => onChange({ nationality: v })} lang={lang} />
        </>
      )}
      <SexSwitch value={g.gender} onChange={v => onChange({ gender: v })} lang={lang} />
      <DobField value={g.date_of_birth} onChange={v => onChange({ date_of_birth: v })} lang={lang} />
      </div>
    </div>
  )
}

// ── House rules (formal hotel tone) ─────────────────────────────────────
function RuleList({ lang, coTime = '12:00' }: { lang: Lang; coTime?: string }) {
  const t = tt(lang)
  const rules: [string, string][] = [
    [t('Quiet hours 22:00–08:00', 'งดใช้เสียงดัง 22:00–08:00 น.'), t('Please take calls in the common area', 'กรุณาใช้โทรศัพท์บริเวณพื้นที่ส่วนกลาง')],
    [t('No smoking indoors', 'งดสูบบุหรี่ภายในอาคาร'), t('Including e-cigarettes', 'รวมถึงบุหรี่ไฟฟ้า')],
    [t(`Check-out by ${coTime}`, `เช็คเอาต์ภายใน ${coTime} น.`, `请于 ${coTime} 前退房`), t('Your door PIN expires at check-out', 'รหัสประตูจะหมดอายุเมื่อถึงเวลาเช็คเอาต์')],
    [t('Keep your codes private', 'เก็บรักษารหัสเป็นความลับ'), t('Please do not share your door PIN or key-box code', 'กรุณาไม่เปิดเผยรหัสประตูและรหัสกล่องกุญแจแก่ผู้อื่น')],
    [t('Respect fellow guests', 'ให้เกียรติผู้เข้าพักทุกท่าน'), t('No harassment or discrimination', 'งดพฤติกรรมคุกคามหรือเลือกปฏิบัติ')],
  ]
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {rules.map(([h, b], i) => (
        <div key={i} style={{ display: 'flex', gap: 12, padding: '12px 0', borderTop: i === 0 ? 'none' : '1px solid var(--sann-line-2)' }}>
          <span style={{ ...mono, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', paddingTop: 2, width: 18 }}>0{i + 1}</span>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>{h}</div>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 1 }}>{b}</div>
          </div>
        </div>
      ))}
    </div>
  )
}

// ── Signature pad (real canvas) ─────────────────────────────────────────
function SignPad({ lang, name, onChange }: { lang: Lang; name: string; onChange: (dataUrl: string | null) => void }) {
  const t = tt(lang)
  const ref = useRef<HTMLCanvasElement>(null)
  const [drawn, setDrawn] = useState(false)
  const drawing = useRef(false)

  useEffect(() => {
    const c = ref.current; if (!c) return
    const dpr = window.devicePixelRatio || 1
    const rect = c.getBoundingClientRect()
    c.width = rect.width * dpr; c.height = rect.height * dpr
    const ctx = c.getContext('2d')!
    ctx.scale(dpr, dpr)
    ctx.strokeStyle = '#4A342E'; ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'
  }, [])

  function pos(e: React.PointerEvent) {
    const r = ref.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  function down(e: React.PointerEvent) {
    drawing.current = true
    const ctx = ref.current!.getContext('2d')!
    const p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y)
    ref.current!.setPointerCapture(e.pointerId)
  }
  function move(e: React.PointerEvent) {
    if (!drawing.current) return
    const ctx = ref.current!.getContext('2d')!
    const p = pos(e); ctx.lineTo(p.x, p.y); ctx.stroke()
    if (!drawn) setDrawn(true)
  }
  function up() {
    if (!drawing.current) return
    drawing.current = false
    onChange(ref.current!.toDataURL('image/png'))
  }
  function clear() {
    const c = ref.current!; const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, c.width, c.height)
    setDrawn(false); onChange(null)
  }
  const today = new Date().toLocaleDateString(lang === 'TH' ? 'th-TH' : lang === 'ZH' ? 'zh-CN' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  return (
    <div style={{ position: 'relative', height: 130, borderRadius: 'var(--r-md)', background: 'var(--sann-bg-2)', border: '1.5px dashed var(--sann-line)', overflow: 'hidden', touchAction: 'none' }}>
      <canvas ref={ref} style={{ width: '100%', height: '100%', display: 'block' }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} />
      {!drawn && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, color: 'var(--sann-muted)', fontSize: 'var(--fs-small)', pointerEvents: 'none' }}>
          <Ico.Pen size={15} color="var(--sann-muted)" />{t('Please sign here with your finger', 'กรุณาลงลายมือชื่อด้วยนิ้วของท่าน')}
        </div>
      )}
      <div style={{ ...mono, position: 'absolute', bottom: 10, left: 12, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', pointerEvents: 'none' }}>{name || '—'} · {today}</div>
      {drawn && (
        <button onClick={clear} style={{ position: 'absolute', top: 8, right: 8, border: '1px solid var(--sann-line)', background: 'var(--sann-card)', borderRadius: 8, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', padding: '4px 9px', cursor: 'pointer' }}>
          {t('Clear', 'ล้าง')}
        </button>
      )}
    </div>
  )
}

// ── Code digits — ALWAYS one row (shrinks to fit) ───────────────────────
function CodeDigits({ code }: { code: string }) {
  // The keypad only accepts the code once # is pressed, so # is part of what the
  // guest has to key in — showing it as a tile is the difference between a door
  // that opens and a guest on WhatsApp at midnight.
  const digits = (code ? `${code}#` : '——————').split('')
  const n = Math.max(digits.length, 1)
  // fit within ~300px content width on small phones — the trailing # makes a
  // 6-digit code seven tiles wide, so that case gets its own step down.
  const w = n >= 7 ? 37 : n >= 6 ? 42 : 50
  const h = n >= 7 ? 50 : n >= 6 ? 56 : 64
  const fs = n >= 7 ? 24 : n >= 6 ? 28 : 34
  return (
    <div style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'nowrap' }}>
      {digits.map((d, i) => (
        <div key={i} style={{
          ...mono, width: w, height: h, borderRadius: 12, flexShrink: 1,
          background: 'var(--sann-card)', border: '1px solid var(--sann-line)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: fs, fontWeight: 600,
          boxShadow: 'inset 0 1px 0 #fff, 0 6px 16px -10px rgba(74,52,46,.3)',
        }}>{d}</div>
      ))}
    </div>
  )
}

// ── Save-slip image (vanilla canvas → PNG download) ─────────────────────
function drawSlip(opts: {
  ref: string; unitLabel: string; pin: string
  boxes: { number: string; code: string | null }[]
  validUntil: string; lang: Lang
}): string {
  const t = tt(opts.lang)
  const W = 680
  const H = 560 + opts.boxes.length * 64
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const x = c.getContext('2d')!
  x.fillStyle = '#FBF8F3'; x.fillRect(0, 0, W, H)
  x.strokeStyle = '#ECDFCF'; x.lineWidth = 3; x.strokeRect(10, 10, W - 20, H - 20)
  const cx = W / 2
  x.textAlign = 'center'
  x.fillStyle = '#B23D1D'; x.font = 'italic 54px Georgia, serif'
  x.fillText('sann', cx, 92)
  x.fillStyle = '#8B8178'; x.font = '600 17px ui-monospace, monospace'
  x.fillText('THUNGSAO HOSTEL', cx, 126)
  x.font = '15px ui-monospace, monospace'
  x.fillText(opts.ref, cx, 156)
  // divider
  x.strokeStyle = '#C9BFB1'; x.setLineDash([8, 7]); x.beginPath(); x.moveTo(48, 182); x.lineTo(W - 48, 182); x.stroke(); x.setLineDash([])
  // unit
  x.fillStyle = '#4A342E'; x.font = '600 24px -apple-system, sans-serif'
  x.fillText(opts.unitLabel, cx, 226)
  // PIN
  x.fillStyle = '#8B8178'; x.font = '600 15px ui-monospace, monospace'
  x.fillText(t('MAIN DOOR PIN', 'รหัสประตูหลัก'), cx, 282)
  x.fillStyle = '#B23D1D'; x.font = '700 84px ui-monospace, monospace'
  x.fillText(opts.pin.split('').join(' '), cx, 366)
  x.fillStyle = '#8B8178'; x.font = '15px -apple-system, sans-serif'
  x.fillText(t(`valid until ${opts.validUntil}`, `ใช้ได้ถึง ${opts.validUntil}`, `有效期至 ${opts.validUntil}`), cx, 398)
  // boxes
  x.strokeStyle = '#C9BFB1'; x.setLineDash([8, 7]); x.beginPath(); x.moveTo(48, 428); x.lineTo(W - 48, 428); x.stroke(); x.setLineDash([])
  let y = 476
  for (const b of opts.boxes) {
    x.fillStyle = '#4A342E'; x.font = '500 22px -apple-system, sans-serif'; x.textAlign = 'left'
    x.fillText(t(`Key box no. ${b.number}`, `กล่องกุญแจหมายเลข ${b.number}`, `钥匙箱编号 ${b.number}`), 60, y)
    x.fillStyle = '#B23D1D'; x.font = '700 26px ui-monospace, monospace'; x.textAlign = 'right'
    x.fillText(b.code ?? '—', W - 60, y)
    y += 64
    x.textAlign = 'center'
  }
  x.fillStyle = '#8B8178'; x.font = '14px -apple-system, sans-serif'; x.textAlign = 'center'
  x.fillText('WhatsApp +66 65 634 6834 · sannstay.com', cx, H - 44)
  return c.toDataURL('image/png')
}

// ── Data types ──────────────────────────────────────────────────────────
/** At or below this many free beds, saying so is a fact worth showing. */
const LOW_STOCK = 3

interface FreeBed { id: string; bedCode: string; position: string }
/**
 * Identical private rooms shown as one card with a count.
 *
 * Availability returns one unit per physical room, so two rooms of the same
 * type would otherwise be two cards a guest has to tick separately — and a
 * "how many rooms" stepper on a single-room card could never move off 1.
 * Rooms group only when the guest could not tell them apart: same type, same
 * size, same price.
 */
interface RoomGroup {
  key: string
  label: string
  /** Every room of this type — what the card describes. */
  rooms: Unit[]
  /** The ones actually free for these dates — what can be sold. */
  free: Unit[]
}
function groupRooms(rooms: Unit[]): RoomGroup[] {
  const out: RoomGroup[] = []
  for (const r of rooms) {
    const key = `${r.type ?? r.label}|${r.capacity}|${r.pricePerNight}`
    const hit = out.find(g => g.key === key)
    const g = hit ?? { key, label: r.label, rooms: [], free: [] }
    if (!hit) out.push(g)
    g.rooms.push(r)
    // Availability is per room and per date range. A room that exists is not a
    // room that can be sold — reading the group's length as its stock is what
    // let a booked room show as bookable.
    if (r.availableCount > 0) g.free.push(r)
  }
  return out
}
interface Unit { key: string; kind: 'dorm' | 'room'; type?: string | null; roomNumber: string; label: string; bedInfo?: string | null; description?: string | null; photos?: string[]; amenities?: string[]; pricePerNight: number; total: number; availableCount: number; capacity: number; bedCount?: number; freeBeds?: FreeBed[]; beds?: { id: string; bedCode: string; position: string; free: boolean }[] }
interface StayInfo {
  unitLabel: string; floor: number | null; doorPin: string | null; doorPinExpiresAt: string | null
  keyBox: { number: string; code: string | null } | null
  keyBoxes?: { number: string; code: string | null; unit?: string }[]
  items: string[]
}
// Channels whose guests pay the platform, not us — at check-in they should see
// where they booked and their confirmation code, never our rate.
const OTA_NAMES: Record<string, string> = {
  airbnb: 'Airbnb', booking_com: 'Booking.com', agoda: 'Agoda',
  trip_com: 'Trip.com', travel_agent: 'Travel agent',
}

interface StayDone { pinPending?: boolean; checkInTime?: string }
interface FoundUnit { bookingId: string; ref: string; guestName: string | null; unitLabel: string; numGuests?: number; capacity?: number; isBed?: boolean; total: number; paymentStatus: string }
interface Found { checkedIn?: boolean; bookingId: string; bookingIds?: string[]; units?: FoundUnit[]; groupTotal?: number; ref: string; guestName?: string | null; checkIn: string; checkOut: string; total: number; paymentStatus: string; unitLabel: string; bookingSource?: string | null; otaReservationNumber?: string | null }

const passUrl = (token: string) =>
  `${typeof window === 'undefined' ? 'https://app.sannstay.com' : window.location.origin}/stay/pass/${token}`
const THB = (n: number) => '฿ ' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 })
// Date math in UTC — mixing local Date with toISOString() drops a day in TH (UTC+7)
const todayISO = (offset = 0) => {
  const now = new Date()
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + offset))
  return d.toISOString().slice(0, 10)
}
const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

type Screen = 'lang' | 'landing' | 'find' | 'confirm' | 'details' | 'wDates' | 'wBed' | 'wReview' | 'wGuest' | 'wPay' | 'sign' | 'done'

/**
 * Where the guided chat is. Finer than Screen — one question per step — and
 * only ever a view onto it: every step writes the same state the form does and
 * moves `screen` the way the form's own buttons would, so "Use the form" lands
 * the guest on the matching screen with nothing lost.
 */
type CStep = 'start' | 'ref' | 'name' | 'arrival' | 'confirm' | 'last4' | 'count'
  | 'idtype' | 'photo' | 'check' | 'phone' | 'email' | 'book'
  | 'when' | 'nights' | 'people' | 'pick' | 'summary'
  | 'rules' | 'pay' | 'paywait' | 'done'
interface ChatLine { who: 'bot' | 'me'; text: string; /** Room cards Sasani showed with this answer. */ rooms?: SasaniRooms }

/** "Use the form instead", under the landing's big buttons: a link, not a third button. */
const FORM_LINK: React.CSSProperties = {
  border: 0, background: 'none', padding: 0, font: 'inherit', cursor: 'pointer',
  color: 'var(--sann-terracotta)', fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 3,
}

/**
 * One step of Sasani's funnel (lib/sasani-stats, migration 099): chat opened,
 * a check-in or walk-in started in the chat or the form. Each step at most
 * once per tab, so a refresh or a second tap is not a second guest. Fire and
 * forget — the count never holds up the page.
 */
function track(event: string) {
  try {
    const k = `sann_sasani_ev_${event}`
    if (sessionStorage.getItem(k)) return
    sessionStorage.setItem(k, '1')
  } catch { /* storage blocked: count it anyway */ }
  void fetch('/api/stay/sasani/event', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event }), keepalive: true,
  }).catch(() => {})
}
/**
 * What survives the trip to the payment page and back. The guest has already
 * registered and signed before paying, so coming back is a matter of waiting
 * for the money and issuing the codes — not of starting the form over.
 */
interface ChatResume { at: number; refs: string[]; bookingIds: string[]; flow: 'checkin' | 'walkin'; lang: Lang; log: ChatLine[] }
const CHAT_KEY = 'sann_stay_chat_v1'
function readChatResume(ref: string): ChatResume | null {
  try {
    const r = JSON.parse(sessionStorage.getItem(CHAT_KEY) ?? 'null') as ChatResume | null
    if (!r || !Array.isArray(r.bookingIds) || !r.bookingIds.length || !Array.isArray(r.refs)) return null
    if (Date.now() - r.at > 2 * 60 * 60 * 1000) return null
    if (!r.refs.some(x => x.toUpperCase() === ref.toUpperCase())) return null
    return r
  } catch { return null }
}


// ── Page ────────────────────────────────────────────────────────────────
export default function StayPage() {
  const [lang, setLang] = useState<Lang>('EN')
  const [langPicked, setLangPicked] = useState(false)
  const [screen, setScreen] = useState<Screen>('lang')
  const [flow, setFlow] = useState<'checkin' | 'walkin'>('checkin')
  const [busy, setBusy] = useState(false)
  // Check-in/out times come from the property record — Thungsao checks out at
  // 11:00 while Hatyai stays at 12:00, and these screens used to hardcode 12:00.
  // 11:00 is Thungsao's check-out, and this page is Thungsao's. The default was
  // 12:00 — the house's — so the first walk-in screen promised a guest an hour
  // that every later screen, once availability had loaded, took back.
  const [coTime, setCoTime] = useState('11:00')
  const [ciTime, setCiTime] = useState('15:00')
  const [error, setError] = useState('')
  const t = tt(lang)
  // ซาซานิ, the booking chat. Held here so the conversation survives moving
  // between screens; shown only where a guest is choosing what to book.
  const sasani = useSasani()
  // The guided chat (see GUIDED CHAT below).
  const [chatOn, setChatOn] = useState(false)
  const [cStep, setCStep] = useState<CStep>('start')
  /** Which guest the ID steps are on: 0 is the lead, 1.. the extra guests. */
  const [cGuest, setCGuest] = useState(0)
  const [chatLog, setChatLog] = useState<ChatLine[]>([])
  const [chatDraft, setChatDraft] = useState('')
  const [chatDate, setChatDate] = useState('')
  /** A question typed mid-flow, being answered by Sasani (questions only — no booking). */
  const [asking, setAsking] = useState(false)
  const [askTurns, setAskTurns] = useState<{ role: 'user' | 'assistant'; content: string }[]>([])
  /** What the guest typed into the ask box on the landing page. */
  const [landingDraft, setLandingDraft] = useState('')
  /** …carried into the chat as its first message, once the chat has opened. */
  const [chatFirst, setChatFirst] = useState('')
  /** A room the guest picked from Sasani's cards: chosen for them once the
   *  party size is known, if it fits. 'dorm' or 'room-<number>'. */
  const [preferUnit, setPreferUnit] = useState<string | null>(null)
  /** The read-back ID card turned into the editable form. */
  const [cEdit, setCEdit] = useState(false)
  /** What the page is waiting on while `busy`, so Sasani can say so in the
   *  chat — "finding your booking…", not three dots that could mean anything. */
  const [busyFor, setBusyFor] = useState<'find' | 'units' | 'book' | 'pay' | 'checkin' | null>(null)

  // check-in path
  const [findRef, setFindRef] = useState('')
  const [findPhone, setFindPhone] = useState('')
  const [findName, setFindName] = useState('')
  // Alternative lookup. Name + arrival date, not name + phone: OTA guests are
  // given a different reservation number from the one we receive, and the phone
  // an OTA passes us is often a relay number, not theirs.
  const [byName, setByName] = useState(false)
  const [idLast4, setIdLast4] = useState('')
  // Durable link to this stay, minted by /api/stay/pay when check-in completes.
  const [passToken, setPassToken] = useState<string | null>(null)

  /**
   * Once check-in is done, take the guest TO their stay pass.
   *
   * The done screen is built from state: refresh it and the codes are gone,
   * and a guest who has just finished a form is the least likely person to
   * click one more link — so the page that survives is the one they should be
   * holding. The pass reads the booking fresh on every visit, so it is the same
   * information with none of the ways to lose it.
   *
   * `replace`, not `assign`: Back must not return to a form whose state has
   * been thrown away.
   */
  const passRedirected = useRef(false)
  const [passCopied, setPassCopied] = useState(false)
  const [findArrival, setFindArrival] = useState(() => todayISO())
  const [found, setFound] = useState<Found | null>(null)
  // Airbnb guests sign nothing after booking (Airbnb house rules policy, Nov
  // 2026): the last step keeps only the registration Thai law requires.
  const noSign = found?.bookingSource === 'airbnb'

  // sannstay.com/checkin hands the guest over as /stay?ref=SANN00098 once it has
  // verified them, so the ref is prefilled and the language screen is skipped.
  // Beam's checkout returns here the same way with &paid=1 — which proves
  // nothing on its own, so the lookup below asks the server whether the money
  // actually arrived.
  // Coming back from a SUCCESSFUL payment must not land on a search box. The
  // guest has just paid; being asked to type their booking number again reads
  // as "it did not work", and SANN00243 is what that looks like — paid at
  // 15:57, sitting on step 1 at 16:00, no code and no check-in.
  const [returnedPaid, setReturnedPaid] = useState(false)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const ref = q.get('ref')
    if (!ref) return
    // Back from paying inside the guided chat: carry on in the conversation,
    // where the next thing is the codes, instead of a search box.
    if (q.get('paid') === '1') {
      const resume = readChatResume(ref)
      if (resume) {
        setLang(resume.lang); setLangPicked(true); setFlow(resume.flow)
        setBookingIds(resume.bookingIds); setChatLog(resume.log)
        setScreen('wPay'); setCStep('paywait'); setChatOn(true)
        return
      }
    }
    setFindRef(ref)
    setLangPicked(true)
    setFlow('checkin')
    setScreen('find')
    if (q.get('paid') === '1') setReturnedPaid(true)
    // Not back from paying: the link from the booking and pre-arrival emails.
    // Held until we know whether Sasani is on — see the effect below.
    else setLinkRef(ref)
  }, [])

  // The emails' check-in link, into Sasani's chat.
  //
  // Every confirmation and pre-arrival email, and sannstay.com/checkin, sends
  // the guest here as /stay?ref=…, and that link went straight to the form:
  // the one door nearly every guest comes in by never showed the chat. With
  // Sasani on, the same link now opens her chat already on this booking — the
  // scripted check-in steps, the same as the form's. With her off, or if the
  // check fails, it is the form exactly as before.
  const [linkRef, setLinkRef] = useState('')
  useEffect(() => {
    if (!linkRef || !sasani.ready) return
    const ref = linkRef
    setLinkRef('')
    if (!sasani.enabled) return
    startChat()
    setChatLog([{ who: 'bot', text: t(
      `Hi, I’m **Sasani**. Let’s check in booking **${ref}** — it takes about 3 minutes.`,
      `สวัสดีค่ะ **ซาซานิ**เองค่ะ มาเช็คอินการจอง **${ref}** กันเลยนะคะ ใช้เวลาราว 3 นาทีค่ะ`,
      `您好，我是 **Sasani**。我们来为预订 **${ref}** 办理入住，大约需要 3 分钟。`) }])
    setFlow('checkin'); setByName(false); setScreen('find'); setFindRef(ref); setCStep('ref')
    void doFind({ ref, byName: false }).then(d => { if (d) { setChatDate(''); setCStep(d.checkedIn ? 'last4' : 'confirm') } })
  }, [linkRef, sasani.ready, sasani.enabled]) // eslint-disable-line react-hooks/exhaustive-deps

  // With Sasani on, the landing page IS her chat: language first, then her
  // welcome (the owner's choice, design A). Whoever taps "Use the form" or a
  // form link is not pushed back into the chat for the rest of the visit — the
  // old landing, whose buttons then go to the form, is theirs.
  const [preferForm, setPreferForm] = useState(false)
  useEffect(() => {
    if (screen === 'landing' && sasani.enabled && !chatOn && !preferForm && !linkRef) startChat()
  }, [screen, sasani.enabled, chatOn, preferForm, linkRef]) // eslint-disable-line react-hooks/exhaustive-deps

  // Sasani's funnel: the chat opened; a check-in or walk-in started in the chat
  // or in the form (track() sends each once per tab). Completions are counted
  // by /api/stay/pay. Not while an email link is still deciding where to go.
  useEffect(() => { if (chatOn) track('chat_open') }, [chatOn])
  useEffect(() => {
    if (linkRef) return
    if (chatOn) { if (cStep !== 'start') track(`${flow}_start_chat`); return }
    if (screen === 'find') track('checkin_start_form')
    else if (screen === 'wDates') track('walkin_start_form')
  }, [chatOn, cStep, flow, screen, linkRef])

  // …so look the booking up ourselves and show them where they actually are.
  // Once only: doFind sets its own screen, and a retry loop on a failed lookup
  // would trap the guest.
  useEffect(() => {
    // In the chat the pass is a button the guest taps: they asked to be sent
    // the link, and a page that vanishes mid-conversation reads as a crash.
    if (chatOn || screen !== 'done' || !passToken || passRedirected.current) return
    passRedirected.current = true
    window.location.replace(passUrl(passToken))
  }, [screen, passToken, chatOn])

  const autoFound = useRef(false)
  useEffect(() => {
    if (!returnedPaid || autoFound.current || !findRef || screen !== 'find') return
    autoFound.current = true
    void doFind()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returnedPaid, findRef, screen])

  // walk-in path
  const [nights, setNights] = useState(1)
  const [guests, setGuests] = useState(1)
  const [from, setFrom] = useState(todayISO())
  const to = addDays(from, nights)
  const [units, setUnits] = useState<Unit[] | null>(null)
  const [pickedUnit, setPickedUnit] = useState<Unit | null>(null)
  // Private rooms are a basket, not a radio button: a party too big for one
  // room takes two on the same visit, and making them run the flow twice would
  // hand one arrival two references, two payments and two stay passes. A dorm
  // stays single-select — there the quantity is beds, on one card.
  const [pickedRooms, setPickedRooms] = useState<Unit[]>([])
  /** Beds wanted in the chosen dorm. 0 = no dorm in the basket. */
  const [bedQty, setBedQty] = useState(0)
  const [pickedBeds, setPickedBeds] = useState<FreeBed[]>([])

  // shared details
  const [idType, setIdType] = useState<IdType>('foreign')
  const [g, setG] = useState({ full_name: '', phone: '', email: '', nationality: '', passport_number: '', gender: '' as Sex, date_of_birth: '' })
  const [passportFile, setPassportFile] = useState<File | null>(null)
  const [passportPreview, setPassportPreview] = useState<string | null>(null)
  // AI passport/ID reader (env-gated on server) — auto-fills the fields below
  const [ocrEnabled, setOcrEnabled] = useState(false)
  const [ocrScanning, setOcrScanning] = useState(false)
  const [ocrFilled, setOcrFilled] = useState(false)
  const [ocrFailed, setOcrFailed] = useState(false)
  const [ocrDocType, setOcrDocType] = useState<string | null>(null)
  // Additional guests (2..N) for walk-in — their own details + photo + AI OCR.
  const [extraGuests, setExtraGuests] = useState<PerGuest[]>([])
  const [bookingIds, setBookingIds] = useState<string[]>([])
  const [signature, setSignature] = useState<string | null>(null)
  const [agree, setAgree] = useState(false)

  // result
  const [payState, setPayState] = useState<'idle' | 'pending' | 'paid'>('idle')
  const [qrImage, setQrImage] = useState<string | null>(null)
  // Beam Checkout — the hosted page that collects the balance by whichever
  // before a door code is worth issuing.
  const [amountDue, setAmountDue] = useState<number | null>(null)
  const [payNext, setPayNext] = useState<'sign' | 'done'>('sign')
  const [gatewayOn, setGatewayOn] = useState(false)
  // What the OTA sent is only a default: the party that actually turns up is
  // what TM-30 needs registered, so the guest confirms the number themselves.
  const [guestTotal, setGuestTotal] = useState<number | null>(null)
  const [wifi, setWifi] = useState<{ ssid: string | null; password: string | null } | null>(null)
  const [wifiOpen, setWifiOpen] = useState(false)
  const [wifiCopied, setWifiCopied] = useState(false)
  const [gatewayBusy, setGatewayBusy] = useState(false)
  const [stay, setStay] = useState<StayInfo | null>(null)
  const [emailedConfirm, setEmailedConfirm] = useState(false)
  const [doneRef, setDoneRef] = useState('')
  const [groupTotal, setGroupTotal] = useState(0)

  // ID type drives nationality: Thai citizens are THA implicitly.
  function pickIdType(v: IdType) {
    setIdType(v)
    setG(prev => ({ ...prev, nationality: v === 'thai' ? 'THA' : (prev.nationality === 'THA' ? '' : prev.nationality) }))
  }

  // Is the AI passport reader configured? (drives the "we'll fill it for you" hint)
  useEffect(() => {
    fetch('/api/stay/passport-ocr').then(r => r.json()).then(d => setOcrEnabled(!!d?.enabled)).catch(() => {})
    fetch('/api/stay/pay-link').then(r => r.json()).then(d => setGatewayOn(!!d?.enabled)).catch(() => {})
    fetch('/api/stay/wifi').then(r => r.json()).then(setWifi).catch(() => {})
  }, [])

  // Keep the additional-guest list in sync with the guest count (walk-in).
  useEffect(() => {
    setExtraGuests(prev => {
      const need = Math.max(0, guests - 1)
      if (prev.length === need) return prev
      if (prev.length < need) return [...prev, ...Array(need - prev.length).fill(0).map(() => blankGuest(idType))]
      return prev.slice(0, need)
    })
  }, [guests]) // eslint-disable-line react-hooks/exhaustive-deps

  // One bed per guest. Holding the beds here rather than in the tap handler
  // means the selection is a consequence of the party size instead of a copy of
  // it, so the two cannot drift apart however fast the stepper is pressed.
  useEffect(() => {
    if (pickedUnit?.kind !== 'dorm') { setPickedBeds([]); return }
    setPickedBeds((pickedUnit.freeBeds ?? []).slice(0, bedQty))
  }, [bedQty, pickedUnit])

  // Re-fetch availability when language changes mid-flow (unit labels are localized server-side)
  useEffect(() => {
    if (screen !== 'wBed' || !units) return
    fetch(`/api/stay/availability?from=${from}&to=${to}&lang=${lang.toLowerCase()}`)
      .then(r => r.json())
      .then(d => {
        if (!d.units) return
        setUnits(d.units)
        if (d.checkOutTime) setCoTime(d.checkOutTime)
        if (pickedUnit) {
          const u = (d.units as Unit[]).find(x => x.key === pickedUnit.key) ?? null
          setPickedUnit(u)
          if (u) setPickedBeds(prev => prev.map(pb => u.freeBeds?.find(b => b.id === pb.id)).filter((b): b is FreeBed => !!b))
          else setPickedBeds([])
        }
        // Re-point the basket at the refreshed rows so the labels follow the
        // language; anything that sold out in the meantime drops out of it.
        setPickedRooms(prev => prev
          .map(pr => (d.units as Unit[]).find(x => x.key === pr.key))
          .filter((u): u is Unit => !!u && u.availableCount > 0))
      }).catch(() => {})
  }, [lang]) // eslint-disable-line react-hooks/exhaustive-deps

  const urlFor = (): string =>
    screen === 'done' ? 'sann.stay/done'
    : flow === 'walkin' && screen !== 'landing' && screen !== 'lang' ? 'sann.stay/walk-in'
    : screen === 'landing' || screen === 'lang' ? 'sann.stay'
    : 'sann.stay/checkin'

  // Total for the current selection (dorm group = beds × per-bed total)
  const bedTotal = pickedUnit?.kind === 'dorm' ? pickedUnit.total * pickedBeds.length : 0
  const selTotal = bedTotal + pickedRooms.reduce((s, u) => s + u.total, 0)
  /** How many people the whole basket sleeps: one per bed, capacity per room. */
  const seats = pickedBeds.length + pickedRooms.reduce((s, u) => s + u.capacity, 0)
  /** Lines in the basket — each becomes its own booking. */
  const basketLines = pickedBeds.length + pickedRooms.length
  // A bed is a person and a room needs someone in it, so the party can never be
  // smaller than the basket. It is only ever pushed UP: clamping down would
  // quietly drop a guest who still has to be registered under TM-30, so a
  // basket too small for the party is refused on the screen instead.
  useEffect(() => {
    if (basketLines > 0 && guests < basketLines) setGuests(basketLines)
  }, [basketLines, guests])



  // The dorm's name says "Male" in English only; a woman reading Thai or
  // Chinese would not know until the desk turned her away (SANN00697 paid,
  // arrived and had to be refunded). Every place the dorm is named says so.
  const isMaleOnly = (label: string) => /\bmale\b/i.test(label) && !/female/i.test(label)
  const maleOnly = t('Male only', 'ห้องรวมผู้ชายเท่านั้น', '仅限男性')
  const withMaleOnly = (label: string) => isMaleOnly(label) ? `${label} (${maleOnly})` : label

  // One priced line per thing bought, so a party in beds and a room sees both
  // and what each costs — a single summed line would leave them checking the
  // arithmetic against a total they cannot break down.
  const summaryRows = [
    ...(pickedBeds.length && pickedUnit ? [{
      k: `${nights} ${t(`night${nights > 1 ? 's' : ''}`, 'คืน', '晚')} × ${pickedBeds.length} ${t(`bed${pickedBeds.length > 1 ? 's' : ''}`, 'เตียง', '个床位')} · ${withMaleOnly(pickedUnit.label)}`,
      v: pickedUnit.total * pickedBeds.length,
    }] : []),
    ...pickedRooms.map(u => ({
      k: `${nights} ${t(`night${nights > 1 ? 's' : ''}`, 'คืน', '晚')} × ${u.label}`,
      v: u.total,
    })),
  ]

  function pickPassport(f: File) {
    setPassportFile(f)
    setPassportPreview(URL.createObjectURL(f))
    setOcrFilled(false); setOcrFailed(false); setOcrDocType(null)
    // To the lead's own bed. bookingIds[0] is simply the first booking the
    // search returned, which in a party need not be the one the lead sleeps in.
    const leadBooking = regSlots[0]?.bookingId ?? bookingIds[0]
    if (leadBooking) void uploadPassport(leadBooking, f)
    void scanPassport(f) // AI: read the doc and fill the fields (best-effort)
  }

  // Read the just-picked passport/ID with AI and fill full name / number /
  // nationality. Runs silently: if OCR is off or fails, the guest just types.
  async function scanPassport(f: File) {
    if (!ocrEnabled) return
    setOcrScanning(true)
    try {
      const fd = new FormData(); fd.append('file', await shrinkForUpload(f), f.name)
      const r = await fetch('/api/stay/passport-ocr', { method: 'POST', body: fd })
      const d = await r.json().catch(() => ({}))
      // A blank or unreadable photo also answers ok, with every field empty.
      // That is a miss, and the guest is told so rather than "filled in".
      if (!d?.ok || !idScanGotSomething(d.fields)) { setOcrFailed(true); return }
      const fx = d.fields as { full_name?: string; document_number?: string; nationality?: string; document_type?: string; gender?: string; date_of_birth?: string }
      setG(prev => {
        const next = { ...prev }
        if (fx.full_name) next.full_name = fx.full_name
        if (fx.document_number) {
          next.passport_number = idType === 'thai'
            ? String(fx.document_number).replace(/[^0-9]/g, '').slice(0, 13)
            : String(fx.document_number).toUpperCase()
        }
        if (idType !== 'thai' && fx.nationality) {
          const code = resolveNationality(fx.nationality)
          if (code) next.nationality = code
        }
        if (fx.gender === 'M' || fx.gender === 'F') next.gender = fx.gender
        if (fx.date_of_birth) next.date_of_birth = fx.date_of_birth
        return next
      })
      setOcrDocType(fx.document_type || null)
      setOcrFilled(true)
    } catch { setOcrFailed(true) /* manual entry still works — but say that it is needed */ }
    finally { setOcrScanning(false) }
  }

  // TM-30: foreign guests must use a passport. If AI confidently read a non-passport
  // doc for ANY guest (lead or additional), block proceeding to payment.
  /**
   * The same document twice in one check-in.
   *
   * A guest with two beds photographed their own ID card for both of them —
   * two separate photos, eight seconds apart, of the one card. The AI read it
   * correctly both times, so two beds ended up registered to one person and
   * the second occupant reached the guest register nowhere. Nothing caught it:
   * the head-count was right, two people booked and two registrations arrived.
   *
   * Compared on digits and letters only, because the same card typed twice by
   * hand comes out spaced and punctuated differently each time.
   */
  function blockDuplicateId(): boolean {
    const norm = (x: string) => x.replace(/[^0-9A-Za-z]/g, '').toUpperCase()
    const all = [
      { label: t('you', 'ท่าน', '您'), num: norm(g.passport_number) },
      ...extraGuests.map((eg, i) => ({
        label: t(`guest ${i + 2}`, `ผู้เข้าพักคนที่ ${i + 2}`, `客人 ${i + 2}`),
        num: norm(eg.passport_number),
      })),
    ].filter(x => x.num)
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        if (all[i].num !== all[j].num) continue
        setError(t(
          `${all[i].label} and ${all[j].label} have the same document number. Every guest must be registered with their own ID card or passport — please photograph each person's own document.`,
          `${all[i].label}กับ${all[j].label} มีเลขเอกสารตรงกัน ผู้เข้าพักทุกท่านต้องลงทะเบียนด้วยบัตรหรือหนังสือเดินทางของตัวเอง กรุณาถ่ายเอกสารของแต่ละท่านครับ`,
          `${all[i].label}与${all[j].label}的证件号码相同。每位客人都必须使用本人的身份证或护照登记，请分别拍摄各自的证件。`,
        ))
        return true
      }
    }
    return false
  }

  function blockForeignNonPassport(): boolean {
    const bad = (it: IdType, dt: string | null) => it === 'foreign' && !!dt && dt !== 'passport'
    if (bad(idType, ocrDocType) || extraGuests.some(eg => bad(eg.idType, eg.docType))) {
      setError(t('Foreign guests must use a passport (not an ID card). Please photograph your passport.', 'ชาวต่างชาติต้องใช้หนังสือเดินทางเท่านั้น (ไม่ใช่บัตรประชาชน) กรุณาถ่ายรูปหน้าหนังสือเดินทาง'))
      return true
    }
    return false
  }
  async function uploadPassport(bid: string, f: File) {
    try {
      const fd = new FormData()
      fd.append('bookingId', bid); fd.append('file', await shrinkForUpload(f), f.name)
      if (g.full_name) fd.append('full_name', g.full_name)
      if (g.nationality) fd.append('nationality', g.nationality)
      if (g.passport_number) fd.append('passport_number', g.passport_number)
      if (g.gender) fd.append('gender', g.gender)
      if (g.date_of_birth) fd.append('date_of_birth', g.date_of_birth)
      await fetch('/api/stay/passport', { method: 'POST', body: fd })
    } catch { /* non-blocking */ }
  }

  // Upload one guest's doc photo to a specific booking + guest_index (walk-in group).
  /** Registers a guest against a booking. The photo is optional — the name must
   *  reach the TM-30 record either way. */
  /**
   * Register one guest, and do not come back empty-handed.
   *
   * This used to be `await fetch(...)` inside `catch { }`, which meant a failed
   * upload was indistinguishable from a successful one. Four guests checked in
   * that way — signature recorded, door code issued, and no registration at
   * all. SANN00518 is one: rules accepted at 11:34:01, checked in at 11:34:08,
   * and nothing in the register. The guest was long gone before anyone looked.
   *
   * The photo can still fail at the door — a phone that drops off the wifi
   * halfway through the upload. It no longer fails for being large: "a 12 MB
   * picture the server declines" was this comment's first example and was
   * never unavoidable, only unexplained. Vercel refuses a request body over
   * 4.5 MB, so every Android photo was over the line; lib/photo-shrink takes
   * it to ~0.5 MB before it leaves the phone, and the picture now arrives with
   * the words instead of being the thing dropped to save them.
   *
   * What must NOT fail with it is the name, the document
   * number, the date of birth and the sex — those are what the Hotel Act
   * requires on the register and what TM.30 is filed from, they are three
   * hundred bytes, and they were already typed in.
   *
   * So: send it whole, and if that fails, send the words without the picture.
   * A registration with a missing photo is a gap staff can chase while the
   * guest is still in the building. No registration at all is a legal record
   * that never existed.
   */
  async function uploadGuestPhoto(bid: string, idx: number, f: File | null, info: { full_name?: string; nationality?: string; passport_number?: string; gender?: string; date_of_birth?: string }) {
    if (!bid || !(f || info.full_name)) return
    const send = async (withFile: boolean) => {
      const fd = new FormData()
      fd.append('bookingId', bid); fd.append('guest_index', String(idx))
      if (withFile && f) fd.append('file', await shrinkForUpload(f), f.name)
      if (info.full_name) fd.append('full_name', info.full_name)
      if (info.nationality) fd.append('nationality', info.nationality)
      if (info.passport_number) fd.append('passport_number', info.passport_number)
      if (info.gender) fd.append('gender', info.gender)
      if (info.date_of_birth) fd.append('date_of_birth', info.date_of_birth)
      const r = await fetch('/api/stay/passport', { method: 'POST', body: fd })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
    }
    try {
      await send(true)
    } catch (e) {
      console.error('[checkin] passport upload failed, retrying without the photo', e)
      // Only worth a second attempt if there was a photo to drop; without one
      // the first try already carried nothing but the words.
      if (!f || !info.full_name) return
      try { await send(false) } catch (e2) {
        console.error('[checkin] registration failed entirely', e2)
      }
    }
  }

  /**
   * Look the booking up. Takes its inputs rather than only reading state, so
   * the chat can search with an answer the guest has only just typed (state
   * set in the same tick is not visible yet). Returns what it found.
   */
  async function doFind(over?: { ref?: string; name?: string; arrival?: string; byName?: boolean }): Promise<Found | null> {
    setError('')
    const useName = over?.byName ?? byName
    const ref = (over?.ref ?? findRef).trim()
    const name = (over?.name ?? findName).trim()
    const arrival = over?.arrival ?? findArrival
    if (!useName && !ref) { setError(t('Please enter your booking number', 'กรุณากรอกหมายเลขการจอง')); return null }
    if (useName && (!name || !arrival)) { setError(t('Please enter your name and arrival date', 'กรุณากรอกชื่อและวันที่เข้าพัก')); return null }
    setBusy(true); setBusyFor('find')
    try {
      const r = await fetch('/api/stay/find', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(useName
          ? { name, arrivalDate: arrival, lang: lang.toLowerCase() }
          : { ref, lang: lang.toLowerCase() }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'error')
      setFound(d)
      setGuestTotal(null)   // a new reservation starts from its own default
      setBookingIds(Array.isArray(d.bookingIds) && d.bookingIds.length ? d.bookingIds : [d.bookingId])
      setGroupTotal(Number(d.groupTotal ?? d.total) || 0)
      if (d.checkOutTime) setCoTime(d.checkOutTime)
      if (d.checkInTime) setCiTime(d.checkInTime)
      setScreen('confirm')
      return d as Found
    } catch (e) { setError((e as Error).message); return null } finally { setBusy(false) }
  }

  async function loadUnits(): Promise<Unit[] | null> {
    setError(''); setBusy(true); setBusyFor('units')
    try {
      const r = await fetch(`/api/stay/availability?from=${from}&to=${to}&lang=${lang.toLowerCase()}`)
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'error')
      setUnits(d.units); setPickedUnit(null); setPickedBeds([]); setPickedRooms([]); setBedQty(0)
      if (d.checkOutTime) setCoTime(d.checkOutTime)
      if (d.checkInTime) setCiTime(d.checkInTime)
      setScreen('wBed')
      return d.units as Unit[]
    } catch (e) { setError((e as Error).message); return null } finally { setBusy(false) }
  }

  /**
   * Take (or release) this dorm for the whole party.
   *
   * The guest used to pick bed numbers off a 10-tile grid, which meant the
   * screen had to show which tiles were taken — and a guest counting greyed-out
   * tiles knows exactly how full the hostel is. That is ours to know. The beds
   * are assigned instead, from a list the server already sorts lower bunks
   * first, and the guest picks a ROOM.
   */
  function pickDorm(dorm: Unit) {
    setError('')
    if (pickedUnit?.key === dorm.key) { setPickedUnit(null); setBedQty(0); return }
    setPickedUnit(dorm)
    // Nothing else in the basket yet → assume the whole party is in beds.
    setBedQty(pickedRooms.length ? 1 : Math.max(1, guests))
  }

  /**
   * Change how many beds this dorm booking is for.
   *
   * One bed per guest, so this is the party size — the same number the dates
   * screen asks for. Keeping it as one value rather than two means the two can
   * never disagree, and TM-30 registration always matches the beds sold.
   *
   * Deliberately NOT capped at what is free: capping would make the plus button
   * stop at the occupancy figure, which is the number this screen exists to
   * keep private. Asking for more beds than the room has is allowed, and the
   * card then says so and holds back Continue.
   */
  function changeBedCount(dorm: Unit, delta: number) {
    setError('')
    setPickedUnit(dorm)
    // Counted off the previous value rather than the rendered one: two quick
    // taps on + land in the same React batch, and reading the rendered count
    // from the closure would make the second tap repeat the first.
    setBedQty(prev => Math.min(10, Math.max(1, prev + delta)))
  }

  /** Take this room type into the basket, or put it back. */
  function pickRoom(g: RoomGroup) {
    setError('')
    if (!g.free.length) return
    setPickedRooms(prev => prev.some(x => g.free.some(r => r.key === x.key))
      ? prev.filter(x => !g.rooms.some(r => r.key === x.key))
      : [...prev, g.free[0]])
  }

  /**
   * How many rooms of this type the basket holds.
   *
   * Rooms are counted, not shared out: two identical rooms are two bookings, so
   * raising the number takes the next free room of the same type and lowering
   * it hands one back. The ceiling is how many of them are actually free, which
   * is why the plus stops on its own.
   */
  function setRoomQty(g: RoomGroup, n: number) {
    setError('')
    const next = Math.max(0, Math.min(g.free.length, n))
    setPickedRooms(prev => [
      ...prev.filter(x => !g.rooms.some(r => r.key === x.key)),
      ...g.free.slice(0, next),
    ])
  }

  /**
   * `signFirst` (the guided chat): house rules and signature come before the
   * payment page, so a guest who comes back from paying is finished — the
   * screens sign after paying, as they always have.
   */
  async function createWalkin(opts?: { signFirst?: boolean }): Promise<boolean> {
    setError('')
    if (!g.full_name.trim()) { setError(t('Please enter your full name', 'กรุณากรอกชื่อ-นามสกุล')); return false }
    if (extraGuests.some(eg => !eg.full_name.trim())) { setError(t('Please enter every guest’s full name', 'กรุณากรอกชื่อ-นามสกุลของผู้เข้าพักทุกคน')); return false }
    const missW = missingContact()
    if (missW) { setError(missW); return false }
    const missPhotoW = missingIdPhoto()
    if (missPhotoW) { setError(missPhotoW); return false }
    const missSexW = missingSexDob()
    if (missSexW) { setError(missSexW); return false }
    if (blockForeignNonPassport()) return false
    if (blockDuplicateId()) return false
    if (!pickedBeds.length && !pickedRooms.length) return false
    setBusy(true); setBusyFor('book')
    try {
      // Lead + additional guests, in order (guest 1..N).
      const leadG = { full_name: g.full_name, nationality: idType === 'thai' ? 'THA' : g.nationality, passport_number: g.passport_number, gender: g.gender, date_of_birth: g.date_of_birth, id_type: idType }
      const restG = extraGuests.map(eg => ({ full_name: eg.full_name, nationality: eg.idType === 'thai' ? 'THA' : eg.nationality, passport_number: eg.passport_number, gender: eg.gender, date_of_birth: eg.date_of_birth, id_type: eg.idType }))
      const allGuests = [leadG, ...restG]
      const r = await fetch('/api/stay/walkin', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // The guided chat marks what it does, so staff can tell (lib/sasani-mark).
          ...(chatOn ? { via: 'sasani' } : {}),
          from, to,
          // Dorm first, then the rooms — the server writes one booking per bed
          // and per room in this order, and hands the order back as guestCounts.
          unitKeys: [
            ...(pickedUnit && pickedBeds.length ? [pickedUnit.key] : []),
            ...pickedRooms.map(u => u.key),
          ],
          bedIds: pickedBeds.map(b => b.id),
          num_guests: guests,
          guest: { ...g, tm30_consent: true }, guests: allGuests, lang: lang.toLowerCase(),
        }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'error')
      setBookingIds(d.bookingIds); setDoneRef(d.ref); setGroupTotal(Number(d.total) || 0)
      // Upload each guest's doc photo to the right booking/index.
      // dorm: guest i → bed booking i (index 1) · room: all → booking[0] (index i+1)
      // One booking per bed and per room, and the server said how many people
      // it put on each; walking that list files every ID photo against the bed
      // or room that person is actually sleeping in. A server that does not
      // send the counts falls back to everyone on the first booking.
      const ids: string[] = d.bookingIds ?? []
      const counts: number[] = Array.isArray(d.guestCounts) && d.guestCounts.length
        ? d.guestCounts : [allGuests.length]
      const slots: { id: string; idx: number }[] = []
      counts.forEach((n, ri) => {
        for (let k = 0; k < n; k++) slots.push({ id: ids[ri] ?? ids[0], idx: k + 1 })
      })
      void uploadGuestPhoto(slots[0]?.id ?? ids[0], slots[0]?.idx ?? 1, passportFile, leadG)
      extraGuests.forEach((eg, i) => {
        const at = slots[i + 1] ?? { id: ids[0], idx: i + 2 }
        void uploadGuestPhoto(at.id, at.idx, eg.file, restG[i])
      })
      const due = await amountDueFor(d.bookingIds)
      if (opts?.signFirst || due <= 0) { setScreen('sign'); return true }
      setScreen('wPay')
      await loadPayInfo(d.bookingIds, 'sign')
      return true
    } catch (e) { setError((e as Error).message); return false } finally { setBusy(false) }
  }

  /** What this stay still owes, asked before deciding whether to show payment. */
  /**
   * TM-30 registers every person sleeping here, not just whoever booked. A
   * reservation for three beds needs three registrations; a Family Room for
   * four needs four. This flattens the group into one slot per person, each
   * pointing at the booking (and guest_index) it will be filed under.
   */
  const unitCaps = React.useMemo(() => (found?.units ?? []).map(u => ({
    bookingId: u.bookingId,
    unitLabel: u.unitLabel,
    // A dorm bed sleeps exactly one person; a private room sleeps its capacity.
    max: u.isBed ? 1 : Math.max(1, Number(u.capacity) || Number(u.numGuests) || 1),
    base: u.isBed ? 1 : Math.max(1, Number(u.numGuests) || 1),
  })), [found])

  const guestMin = Math.max(1, unitCaps.length)
  const guestMax = unitCaps.reduce((s, u) => s + u.max, 0) || 1
  const guestDefault = Math.min(guestMax, Math.max(guestMin, unitCaps.reduce((s, u) => s + u.base, 0)))
  const clampGuests = (n: number) => Math.min(guestMax, Math.max(guestMin, n))
  const guestCount = clampGuests(guestTotal ?? guestDefault)

  /** Seat the confirmed head-count across the units: one each, then fill up. */
  const perUnit = React.useMemo(() => {
    const counts = unitCaps.map(() => 1)
    let left = guestCount - counts.length
    for (let i = 0; i < unitCaps.length && left > 0; i++) {
      const room = unitCaps[i].max - counts[i]
      const add = Math.min(room, left)
      counts[i] += add; left -= add
    }
    return counts
  }, [unitCaps, guestCount])

  const regSlots = React.useMemo(() => {
    const out: { bookingId: string; guestIndex: number; unitLabel: string }[] = []
    unitCaps.forEach((u, ui) => {
      for (let i = 0; i < perUnit[ui]; i++) {
        out.push({ bookingId: u.bookingId, guestIndex: i + 1, unitLabel: u.unitLabel })
      }
    })
    return out
  }, [unitCaps, perUnit])

  // Keep the extra-guest forms in step with how many people must be registered.
  useEffect(() => {
    if (flow !== 'checkin') return
    const need = Math.max(0, regSlots.length - 1)   // slot 1 is the lead guest
    setExtraGuests(prev => {
      if (prev.length === need) return prev
      if (prev.length < need) return [...prev, ...Array.from({ length: need - prev.length }, () => blankGuest(idType))]
      return prev.slice(0, need)
    })
  }, [regSlots.length, flow, idType])

  /**
   * Phone and email are how every later message reaches the guest — the codes
   * email, the payment link, the cancellation notice — so both are required
   * wherever a guest is registered, not merely offered.
   */
  /**
   * Every guest must attach their document photo before check-in completes.
   * TM30 is filed from these images, so a check-in that skipped the camera
   * leaves the property owing a legal record it can no longer produce — the
   * guest is gone, and nobody knew anything was missing.
   */
  function missingIdPhoto(): string | null {
    const doc = (it: IdType) => it === 'thai'
      ? t('Thai ID card', 'บัตรประชาชน') : t('passport', 'หนังสือเดินทาง')
    if (!passportFile) {
      return t(`Please photograph your ${doc(idType)}`, `กรุณาถ่ายรูป${doc(idType)}ของคุณ`, `请拍摄您的${doc(idType)}`)
    }
    const n = extraGuests.findIndex(eg => !eg.file)
    if (n >= 0) {
      return t(`Guest ${n + 2}: please photograph their ${doc(extraGuests[n].idType)}`,
               `ผู้เข้าพักคนที่ ${n + 2}: กรุณาถ่ายรูป${doc(extraGuests[n].idType)}`, `客人 ${n + 2}：请拍摄其${doc(extraGuests[n].idType)}`)
    }
    return null
  }

  /**
   * Sex and date of birth, for every guest.
   *
   * Both are particulars the Immigration Bureau prescribes for a TM.30, and
   * both are rows on the ร.ร.3 card an officer can ask to see. Asked for at
   * the same bar as the ID photo, because a stay that has ended is a stay
   * nobody can go back and ask.
   *
   * Cheap to satisfy: the reader takes them off the passport, where both are
   * printed and in the machine-readable zone, so a guest who photographed
   * their document has already answered.
   */
  function missingSexDob(): string | null {
    const who = (n: number) => n === 0
      ? t('Please', 'กรุณา', '请')
      : t(`Guest ${n + 1}: please`, `ผู้เข้าพักคนที่ ${n + 1}: กรุณา`, `客人 ${n + 1}：请`)
    const all: { gender: Sex; date_of_birth: string }[] = [g, ...extraGuests]
    const today = new Date().toISOString().slice(0, 10)
    for (let i = 0; i < all.length; i++) {
      if (all[i].gender !== 'M' && all[i].gender !== 'F') {
        return `${who(i)} ${t('select gender', 'เลือกเพศ', '选择性别')}`
      }
      const d = all[i].date_of_birth
      if (!d) return `${who(i)} ${t('enter the date of birth', 'กรอกวันเกิด', '填写出生日期')}`
      // A date picker set to the current year is the usual slip, and a guest
      // born tomorrow is not a guest.
      if (d >= today || d < '1900-01-01') {
        return `${who(i)} ${t('check the date of birth', 'ตรวจสอบวันเกิดอีกครั้ง', '核对出生日期')}`
      }
    }
    return null
  }

  function missingContact(): string | null {
    if (!g.phone.trim()) return t('Please enter your phone number', 'กรุณากรอกหมายเลขโทรศัพท์')
    if (g.phone.replace(/\D/g, '').length < 8) return t('That phone number looks too short', 'หมายเลขโทรศัพท์สั้นเกินไป')
    if (!g.email.trim()) return t('Please enter your email', 'กรุณากรอกอีเมล')
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(g.email.trim())) return t('That email doesn’t look right', 'รูปแบบอีเมลไม่ถูกต้อง')
    return null
  }

  /** "Guest 2 · Bed 107" — the person and the unit they sleep in, in one line. */
  function guestHeading(n: number) {
    const unit = regSlots[n - 1]?.unitLabel
    const who = t(`Guest ${n}`, `ผู้เข้าพักคนที่ ${n}`, `客人 ${n}`)
    return unit ? `${who} · ${unit}` : who
  }

  async function amountDueFor(ids: string[]): Promise<number> {
    try {
      const r = await fetch(`/api/stay/pay-link?bookingIds=${ids.join(',')}`)
      const d = await r.json()
      setGatewayOn(!!d.enabled)
      setAmountDue(Number(d.amountDue) || 0)
      return Number(d.amountDue) || 0
    } catch { return 0 }
  }

  async function loadPayInfo(ids: string[], next: 'sign' | 'done') {
    setPayNext(next)
    setBusy(true); setBusyFor('pay'); setError('')
    try {
      const r = await fetch(`/api/stay/pay-link?bookingIds=${ids.join(',')}`)
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'error')
      setGatewayOn(!!d.enabled)
      setAmountDue(Number(d.amountDue) || 0)
      // Nothing owed (an OTA guest already paid) — carry straight on.
      if (!d.amountDue) { await doPay(ids, next === 'done'); return }
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  // The guest pressed a button to get to this screen, so pressing another one
  // here buys nothing — open Beam as soon as the amount and the gateway are
  // known. Fires once per visit; the button below stays for a redirect that is
  // blocked by the browser or fails outright, and for the retry after an error.
  const autoPayFired = useRef(false)
  useEffect(() => {
    if (screen !== 'wPay') { autoPayFired.current = false; return }
    // The chat shows the amount and a Pay button, and saves the conversation
    // before leaving — an automatic jump would skip both.
    if (chatOn) return
    if (autoPayFired.current || gatewayBusy) return
    // Nothing to charge, or already settled — never bounce a paid guest out to
    // a checkout page on the way to their codes.
    if (!gatewayOn || payState === 'paid') return
    if (amountDue == null || amountDue <= 0) return
    autoPayFired.current = true
    void payWithGateway()
  }, [screen, gatewayOn, payState, amountDue, chatOn])

  async function payWithGateway() {
    setGatewayBusy(true); setError('')
    try {
      const r = await fetch('/api/stay/pay-link', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingIds, lang: lang.toLowerCase() }),
      })
      const d = await r.json()
      if (!r.ok) { setError(d.error || t('Could not open the payment page', 'เปิดหน้าชำระเงินไม่สำเร็จ')); return }
      if (d.alreadyPaid) { await doPay(bookingIds, payNext === 'done'); return }
      if (!d.url) { setError(t('Could not open the payment page', 'เปิดหน้าชำระเงินไม่สำเร็จ')); return }
      window.location.href = d.url
    } catch {
      setError(t('Connection failed — please try again', 'เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่'))
    } finally { setGatewayBusy(false) }
  }

  async function doPay(ids: string[], thenDone: boolean, last4?: string): Promise<boolean> {
    setBusy(true); setBusyFor('checkin'); setError('')
    try {
      const r = await fetch('/api/stay/pay', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingIds: ids, lang: lang.toLowerCase(), idLast4: (last4 ?? idLast4).trim(), ...(chatOn ? { via: 'sasani' } : {}) }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'error')
      if (d.status === 'pending') { setPayState('pending'); setQrImage(d.qrImage ?? null); return false }
      setPayState('paid'); setStay(d.info); setDoneRef(d.ref); setEmailedConfirm(!!d.emailed)
      if (d.passToken) setPassToken(d.passToken)
      if (thenDone) setScreen('done')
      return true
    } catch (e) { setError((e as Error).message); return false } finally { setBusy(false) }
  }

  async function finalizeSign() {
    if (!agree) { setError(noSign
      ? t('Please give your consent for the guest registration to continue', 'กรุณายินยอมการลงทะเบียนผู้เข้าพักก่อนดำเนินการต่อ')
      : t('Please accept the house rules to continue', 'กรุณายอมรับระเบียบการเข้าพักก่อนดำเนินการต่อ')); return }
    // The signature pad was optional here and the tick box was not, so a
    // quarter of Thungsao check-ins arrived with nothing drawn. The ร.ร.3
    // registration card the Hotel Act requires has a line for the guest's own
    // signature; a card printed with that line blank is a card that has to be
    // chased down afterwards, which is exactly what online check-in was for.
    if (!noSign && !signature) {
      setError(t('Please sign in the box above to continue', 'กรุณาเซ็นชื่อในช่องด้านบนก่อนดำเนินการต่อ'))
      return
    }
    setBusy(true); setBusyFor('checkin'); setError('')
    try {
      // Register every guest against the unit they are actually sleeping in —
      // FIRST, before /api/stay/sign. Sign is what splits a party's Guest
      // information into one record per person, and it can only split with the
      // registrations that already exist. Calling it first (as this did until
      // Nov 2026) left everyone but the lead with nothing to split with.
      const leadG = { full_name: g.full_name, nationality: idType === 'thai' ? 'THA' : g.nationality, passport_number: g.passport_number, gender: g.gender, date_of_birth: g.date_of_birth, id_type: idType }
      const slots = regSlots.length ? regSlots : bookingIds.map(id => ({ bookingId: id, guestIndex: 1, unitLabel: '' }))
      if (slots[0]) await uploadGuestPhoto(slots[0].bookingId, slots[0].guestIndex, passportFile, leadG)
      await Promise.all(extraGuests.map((eg, i) => {
        const slot = slots[i + 1]
        if (!slot) return null
        return uploadGuestPhoto(slot.bookingId, slot.guestIndex, eg.file, {
          full_name: eg.full_name,
          nationality: eg.idType === 'thai' ? 'THA' : eg.nationality,
          passport_number: eg.passport_number,
          gender: eg.gender,
          date_of_birth: eg.date_of_birth,
        })
      }))

      // The details screen describes the lead, and the lead sleeps in slot 1.
      // Saying so outright, with the lead's booking first, is what keeps the
      // lead's name and passport off the other beds' Guest information.
      const leadBookingId = slots[0]?.bookingId ?? bookingIds[0]
      await fetch('/api/stay/sign', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingIds: [leadBookingId, ...bookingIds.filter(id => id !== leadBookingId)],
          leadBookingId, signature, guest: g, ...(chatOn ? { via: 'sasani' } : {}),
          // The head-count the guest just confirmed replaces whatever the OTA
          // sent, so Admin (and TM-30) show the party that actually arrived.
          guestCounts: unitCaps.map((u, i) => ({ bookingId: u.bookingId, numGuests: perUnit[i] })),
        }),
      })
      // Already checked in (code issued) → straight to the codes. Otherwise ask
      // what is owed BEFORE showing anything: an OTA guest who already paid must
      // never see a payment screen flash past on the way to their codes.
      if (stay) { setScreen('done'); return }
      const due = await amountDueFor(bookingIds)
      if (due <= 0) { await doPay(bookingIds, true); return }
      setScreen('wPay')
      await loadPayInfo(bookingIds, 'done')
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  function saveSlip() {
    if (!stay) return
    const boxes: { number: string; code: string | null; unit?: string }[] =
      stay.keyBoxes ?? (stay.keyBox ? [stay.keyBox] : [])
    const validUntil = stay.doorPinExpiresAt
      ? new Date(stay.doorPinExpiresAt).toLocaleDateString(lang === 'TH' ? 'th-TH' : lang === 'ZH' ? 'zh-CN' : 'en-GB', { day: 'numeric', month: 'short' }) + ' · ' + coTime
      : coTime
    const url = drawSlip({ ref: doneRef, unitLabel: stay.unitLabel, pin: stay.doorPin ?? '------', boxes, validUntil, lang })
    const a = document.createElement('a')
    a.href = url; a.download = `SANN-checkin-${doneRef}.png`
    document.body.appendChild(a); a.click(); a.remove()
  }

  const fmtD = (d?: string | null) => d ? new Date(d + 'T00:00:00').toLocaleDateString(lang === 'TH' ? 'th-TH' : lang === 'ZH' ? 'zh-CN' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '—'

  // A photo is still being read, and its answer is about to rewrite the form:
  // moving on now would submit whatever was there a moment before it landed.
  const anyScanning = ocrScanning || extraGuests.some(eg => eg.scanning)
  const readingLabel = <><SannSpinner light size={16} /> {t('Reading your document…', 'กำลังอ่านเอกสาร…')}</>

  // ── Shared: guest details fields (Thai / foreigner aware) ──
  const detailFields = (
    <>
      <IdTypeSwitch value={idType} onChange={pickIdType} lang={lang} />
      <PassportTile preview={passportPreview} onPick={pickPassport} lang={lang} idType={idType} scanning={ocrScanning} />
      {/* AI reader status */}
      {ocrEnabled && !passportPreview && !ocrScanning && (
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: -6, lineHeight: 1.5 }}>
          ✨ {t('Take a photo and we’ll fill in your details automatically.', 'ถ่ายรูปแล้วระบบจะกรอกข้อมูลให้อัตโนมัติ')}
        </div>
      )}
      {ocrScanning && <IdScanStatus state="scanning" lang={lang} doc={idType === 'thai' ? 'id' : 'passport'} />}
      {ocrFilled && !ocrScanning && !(idType === 'foreign' && ocrDocType && ocrDocType !== 'passport') && <IdScanStatus state="filled" lang={lang} />}
      {ocrFailed && !ocrScanning && <IdScanStatus state="failed" lang={lang} />}
      {!ocrScanning && idType === 'foreign' && ocrDocType && ocrDocType !== 'passport' && (
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-danger)', marginTop: -6, lineHeight: 1.5, padding: '8px 11px', background: 'rgba(168,69,59,.08)', border: '1px solid rgba(168,69,59,.25)', borderRadius: 'var(--r-sm)' }}>
          ⚠️ {t('Foreign guests must use a passport (not an ID card). Please photograph your passport.', 'ชาวต่างชาติต้องใช้หนังสือเดินทางเท่านั้น (ไม่ใช่บัตรประชาชน) กรุณาถ่ายรูปหน้าหนังสือเดินทาง')}
        </div>
      )}
      {/* The five fields the document fills are held still while it is read —
          anything typed there in those seconds would be overwritten. Phone and
          email are not on a passport, so they stay open: there is something
          useful to do while waiting. */}
      <div aria-busy={ocrScanning} style={{ display: 'flex', flexDirection: 'column', gap: 16, opacity: ocrScanning ? .45 : 1, pointerEvents: ocrScanning ? 'none' : undefined, transition: 'opacity .2s' }}>
      <Field label={t('Full name', 'ชื่อ-นามสกุล')} icon={Ico.User} value={g.full_name} onChange={v => setG({ ...g, full_name: v })}
        placeholder={idType === 'thai' ? t('As shown on your ID card', 'ตามบัตรประชาชน') : t('As shown in your passport', 'ตามหนังสือเดินทาง')} />
      {idType === 'thai' ? (
        <Field label={t('National ID number (13 digits)', 'เลขบัตรประจำตัวประชาชน (13 หลัก)')} icon={Ico.Card}
          value={g.passport_number} onChange={v => setG({ ...g, passport_number: v.replace(/[^0-9]/g, '').slice(0, 13) })}
          isMono inputMode="numeric" ok={g.passport_number.length === 13} />
      ) : (
        <>
          <Field label={t('Passport number', 'หมายเลขหนังสือเดินทาง')} icon={Ico.Ticket}
            value={g.passport_number} onChange={v => setG({ ...g, passport_number: v.toUpperCase() })} isMono ok={!!g.passport_number.trim()} />
          <NationalitySelect label={t('Nationality', 'สัญชาติ')} value={g.nationality} onChange={v => setG({ ...g, nationality: v })} lang={lang} />
        </>
      )}
      <SexSwitch value={g.gender} onChange={v => setG({ ...g, gender: v })} lang={lang} />
      <DobField value={g.date_of_birth} onChange={v => setG({ ...g, date_of_birth: v })} lang={lang} />
      </div>
      <Field label={t('Phone number *', 'หมายเลขโทรศัพท์ *')} icon={Ico.Phone} value={g.phone} onChange={v => setG({ ...g, phone: v })} type="tel" inputMode="tel" ok={g.phone.replace(/\D/g, '').length >= 8} />
      <Field label={t('Email *', 'อีเมล *')} icon={Ico.Mail} value={g.email} onChange={v => setG({ ...g, email: v })} type="email" inputMode="email" ok={/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(g.email.trim())} />
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: -4, lineHeight: 1.55 }}>
        {t('* Required — your door code and booking confirmation are sent to these.',
           '* จำเป็น — เราจะส่งรหัสเข้าพักและใบยืนยันการจองไปตามช่องทางนี้')}
      </div>
    </>
  )

  // ════════ GUIDED CHAT ════════
  //
  // ซาซานิ asking this page's questions one at a time — booking number, who is
  // staying, a photo of each ID, phone and email, house rules and a signature,
  // payment — and handing over the Stay Pass at the end.
  //
  // Nothing here checks anyone in by itself. Every answer goes into the same
  // state the form uses and through the same functions (doFind, pickPassport,
  // createWalkin, finalizeSign, doPay), so the legal parts — TM.30 for every
  // guest, one document per person, a signature on the ร.ร.3 card — hold in
  // the chat exactly as they do on the screens. The messages are fixed copy;
  // the only AI is the ID reader the form also uses.
  //
  // One deliberate difference: the chat takes the signature BEFORE payment,
  // walk-ins included. A guest who comes back from the payment page has
  // nothing left to do, so the chat waits for the money and issues the codes.

  // The handlers move `screen` themselves at the end of a step; the chat
  // follows for the two moves it does not make itself.
  useEffect(() => {
    if (!chatOn) return
    if (screen === 'done') {
      setCStep('done')
      try { sessionStorage.removeItem(CHAT_KEY) } catch { /* nothing to clear */ }
    } else if (screen === 'wPay' && cStep === 'rules') {
      setCStep('pay')
    }
  }, [screen, chatOn]) // eslint-disable-line react-hooks/exhaustive-deps

  // Back from the payment page: the webhook can land a few seconds after the
  // guest does, so ask a few times before saying the money is not there.
  // Never issue codes on a failed lookup — only on the server saying 0 is owed.
  const payPolling = useRef(false)
  useEffect(() => {
    if (!chatOn || cStep !== 'paywait' || payPolling.current || !bookingIds.length) return
    payPolling.current = true
    void (async () => {
      try {
        for (let i = 0; i < 8; i++) {
          try {
            const r = await fetch(`/api/stay/pay-link?bookingIds=${bookingIds.join(',')}`)
            const d = await r.json().catch(() => null)
            // All of them found, and nothing owed. A lookup that found nothing
            // also says 0 owed, so the count is what makes "0" mean "paid".
            if (r.ok && d && Number(d.found) === bookingIds.length) {
              setGatewayOn(!!d.enabled)
              setAmountDue(Number(d.amountDue) || 0)
              if (Number(d.amountDue) <= 0) {
                if (!(await doPay(bookingIds, true))) setCStep('pay')
                return
              }
            }
          } catch { /* try again */ }
          await new Promise(res => setTimeout(res, 2500))
        }
        setError(t('We haven’t received the payment yet. If you have paid, wait a moment and check again.',
                   'ยังไม่ได้รับการชำระเงินค่ะ หากชำระแล้ว กรุณารอสักครู่แล้วตรวจสอบอีกครั้งนะคะ',
                   '尚未收到付款。如已付款，请稍候再查看。'))
        setCStep('pay')
      } finally { payPolling.current = false }
    })()
  }, [chatOn, cStep, bookingIds]) // eslint-disable-line react-hooks/exhaustive-deps

  /** The question that was asked and what the guest answered, into the transcript. */
  const said = (q: string, a: string) => setChatLog(l => [...l, { who: 'bot', text: q }, { who: 'me', text: a }])

  function startChat() {
    setError(''); setChatLog([]); setChatDraft(''); setChatDate(''); setCGuest(0); setCStep('start'); setChatOn(true)
  }

  /** The first question, also the one a line typed on the landing page answers. */
  const startQ = t('Hi, I’m **Sasani**, the AI receptionist at SANN Thungsao Hostel. Shall I check you in, or book you a room today?',
                   'สวัสดีค่ะ **ซาซานิ**เองค่ะ พนักงานต้อนรับ AI ของ ซานน์ ทุ่งเสา โฮสเท็ลค่ะ วันนี้ให้ซาซานิช่วยเช็คอิน หรือจองห้องพักดีคะ ?',
                   '您好，我是 **Sasani**，SANN Thungsao Hostel 的 AI 前台。今天需要我为您办理入住，还是预订房间？')

  /** From the landing page's ask box (or one of its chips) into the chat. */
  function startChatWith(v: string) {
    const said = v.trim()
    if (!said) return
    startChat()
    setChatFirst(said)
  }
  useEffect(() => {
    if (!chatOn || !chatFirst || cStep !== 'start') return
    const v = chatFirst
    setChatFirst('')
    routeTyped(v)
  }, [chatOn, chatFirst, cStep]) // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * A line typed at the very start, before the guest has picked a path.
   *   a booking number           → look it up, straight into check-in
   *   a few words that name one  → "เช็คอิน", "จองห้องพัก", "book a bed"
   *   anything else              → a question for Sasani
   * Only short lines are read as a choice: "does the room have a bathroom?"
   * mentions a room and is still a question.
   */
  function routeTyped(v: string) {
    setError('')
    const code = v.replace(/\s/g, '').toUpperCase()
    const looksLikeRef = (/^[A-Z0-9-]{6,16}$/.test(code) && /\d/.test(code) && /[A-Z]/.test(code)) || /^\d{8,12}$/.test(code)
    if (looksLikeRef) {
      said(startQ, v)
      setFlow('checkin'); setByName(false); setScreen('find'); setFindRef(code); setCStep('ref')
      void doFind({ ref: code, byName: false }).then(d => { if (d) { setChatDate(''); setCStep(d.checkedIn ? 'last4' : 'confirm') } })
      return
    }
    const s = v.normalize().toLowerCase().trim()
    // A question names a room or a check-in too ("เช็คอินกี่โมง", "มีห้องว่างไหม"),
    // and Thai asks without a "?" — so question words also send it to Sasani,
    // who answers it (with room cards, when it is about what is free).
    const question = /[?？]|ไหม|มั้ย|หรือเปล่า|บ้าง|อะไร|ยังไง|อย่างไร|เท่าไ|กี่|ที่ไหน|where|what|how|when|is there|are there|do you|can i|吗|么|几|多少/.test(s)
    const short = s.length <= 24 && !question
    if (short && /เช็คอิน|เช็กอิน|check.?in|入住|มีการจอง|have a booking/.test(s)) {
      said(startQ, v); setFlow('checkin'); setByName(false); setScreen('find'); setCStep('ref')
      return
    }
    if (short && /จอง|เตียง|ห้อง|วอล์ก|walk.?in|book|bed|room|dorm|ดอร์ม|预订|预定|床|房/.test(s)) {
      said(startQ, v); setFlow('walkin'); setScreen('wDates'); setCStep('when')
      return
    }
    if (sasani.enabled) { void askSasani(v); return }
    setError(t('Please choose one of the options above.', 'กรุณาเลือกจากตัวเลือกด้านบนนะคะ', '请从上方选项中选择。'))
  }

  /** Written just before the guest leaves for the payment page. */
  function saveChatForPayment() {
    const refs = [found?.ref, doneRef, ...(found?.units ?? []).map(u => u.ref)].filter((x): x is string => !!x)
    const r: ChatResume = { at: Date.now(), refs, bookingIds, flow, lang, log: chatLog.slice(-40) }
    try { sessionStorage.setItem(CHAT_KEY, JSON.stringify(r)) } catch { /* private mode: the form path still works */ }
  }

  const nGuests = 1 + extraGuests.length
  /** Guest k as the chat sees them: the lead lives in `g`, the rest in `extraGuests`. */
  function chatGuest(k: number): PerGuest {
    if (k > 0) return extraGuests[k - 1] ?? blankGuest(idType)
    return {
      full_name: g.full_name, idType, passport_number: g.passport_number, nationality: g.nationality,
      gender: g.gender, date_of_birth: g.date_of_birth,
      file: passportFile, preview: passportPreview, scanning: ocrScanning, filled: ocrFilled, docType: ocrDocType, failed: ocrFailed,
    }
  }
  function patchGuest(k: number, patch: Partial<PerGuest>) {
    if (k > 0) { setExtraGuests(prev => prev.map((x, n) => n === k - 1 ? { ...x, ...patch } : x)); return }
    setG(prev => ({
      ...prev,
      ...(patch.full_name !== undefined ? { full_name: patch.full_name } : {}),
      ...(patch.passport_number !== undefined ? { passport_number: patch.passport_number } : {}),
      ...(patch.nationality !== undefined ? { nationality: patch.nationality } : {}),
      ...(patch.gender !== undefined ? { gender: patch.gender } : {}),
      ...(patch.date_of_birth !== undefined ? { date_of_birth: patch.date_of_birth } : {}),
    }))
  }
  function setGuestIdType(k: number, v: IdType) {
    if (k === 0) { pickIdType(v); return }
    const cur = extraGuests[k - 1]?.nationality ?? ''
    patchGuest(k, { idType: v, nationality: v === 'thai' ? 'THA' : (cur === 'THA' ? '' : cur) })
  }
  /** An extra guest's photo, read the way GuestBlock reads it. */
  async function scanExtra(i: number, f: File) {
    const it = extraGuests[i]?.idType ?? 'foreign'
    patchGuest(i + 1, { file: f, preview: URL.createObjectURL(f), filled: false, failed: false, docType: null })
    if (!ocrEnabled) return
    patchGuest(i + 1, { scanning: true })
    try {
      const fd = new FormData(); fd.append('file', await shrinkForUpload(f), f.name)
      const r = await fetch('/api/stay/passport-ocr', { method: 'POST', body: fd })
      const d = await r.json().catch(() => ({}))
      if (!d?.ok || !idScanGotSomething(d.fields)) { patchGuest(i + 1, { scanning: false, failed: true }); return }
      const fx = d.fields as { full_name?: string; document_number?: string; nationality?: string; document_type?: string; gender?: string; date_of_birth?: string }
      const patch: Partial<PerGuest> = { scanning: false, filled: true, docType: fx.document_type || null }
      if (fx.full_name) patch.full_name = fx.full_name
      if (fx.document_number) patch.passport_number = it === 'thai'
        ? String(fx.document_number).replace(/[^0-9]/g, '').slice(0, 13) : String(fx.document_number).toUpperCase()
      if (it !== 'thai' && fx.nationality) { const c = resolveNationality(fx.nationality); if (c) patch.nationality = c }
      if (fx.gender === 'M' || fx.gender === 'F') patch.gender = fx.gender
      if (fx.date_of_birth) patch.date_of_birth = fx.date_of_birth
      patchGuest(i + 1, patch)
    } catch { patchGuest(i + 1, { scanning: false, failed: true }) }
  }

  /** The same bar the form's Continue button sets, for one guest at a time. */
  function checkGuest(k: number): string | null {
    const x = chatGuest(k)
    const today = new Date().toISOString().slice(0, 10)
    if (!x.file) return t('Please send a photo of the document.', 'กรุณาส่งรูปเอกสารค่ะ', '请发送证件照片。')
    if (x.idType === 'foreign' && x.docType && x.docType !== 'passport') {
      return t('Foreign guests must use a passport (not an ID card). Please send a photo of the passport.',
               'ชาวต่างชาติต้องใช้หนังสือเดินทางเท่านั้น (ไม่ใช่บัตรประชาชน) กรุณาส่งรูปหนังสือเดินทางค่ะ',
               '外国客人必须使用护照（不能使用身份证），请发送护照照片。')
    }
    if (!x.full_name.trim()) return t('Please fill in the full name.', 'กรุณากรอกชื่อ-นามสกุลค่ะ', '请填写姓名。')
    if (x.idType === 'thai' ? x.passport_number.length !== 13 : !x.passport_number.trim()) {
      return x.idType === 'thai'
        ? t('The ID number has 13 digits.', 'เลขบัตรประชาชนต้องมี 13 หลักค่ะ', '身份证号码为 13 位数字。')
        : t('Please fill in the passport number.', 'กรุณากรอกหมายเลขหนังสือเดินทางค่ะ', '请填写护照号码。')
    }
    if (x.idType === 'foreign' && !x.nationality) return t('Please choose the nationality.', 'กรุณาเลือกสัญชาติค่ะ', '请选择国籍。')
    if (x.gender !== 'M' && x.gender !== 'F') return t('Please choose male or female.', 'กรุณาเลือกเพศค่ะ', '请选择性别。')
    if (!x.date_of_birth || x.date_of_birth >= today || x.date_of_birth < '1900-01-01') {
      return t('Please check the date of birth.', 'กรุณาตรวจสอบวันเกิดค่ะ', '请核对出生日期。')
    }
    const same = (v: string) => v.replace(/[^0-9A-Za-z]/g, '').toUpperCase()
    for (let j = 0; j < k; j++) {
      if (same(chatGuest(j).passport_number) === same(x.passport_number)) {
        return t('This document number is already registered for another guest. Every guest needs their own ID card or passport.',
                 'เลขเอกสารนี้ซ้ำกับผู้เข้าพักท่านอื่นค่ะ ผู้เข้าพักทุกท่านต้องใช้เอกสารของตัวเองนะคะ',
                 '该证件号码已用于其他客人，每位客人都需使用本人的证件。')
      }
    }
    return null
  }
  /** Only the end of a document number goes into the transcript. */
  const masked = (v: string) => v.length > 4 ? '••••' + v.slice(-4) : v
  const whoLabel = (k: number) => flow === 'checkin' && regSlots.length > 1
    ? guestHeading(k + 1)
    : t(`Guest ${k + 1}`, `ผู้เข้าพักคนที่ ${k + 1}`, `客人 ${k + 1}`)

  const consentBox = (
    <label style={{ display: 'flex', gap: 11, alignItems: 'flex-start', padding: '12px 14px', borderRadius: 12, background: 'var(--sann-bg-2)', cursor: 'pointer' }}>
      <span onClick={() => setAgree(a => !a)} style={{ width: 22, height: 22, borderRadius: 6, background: agree ? 'var(--sann-terracotta)' : 'transparent', border: '1.5px solid ' + (agree ? 'var(--sann-terracotta)' : 'var(--sann-line)'), display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        {agree && <Ico.Check size={14} color="#fff" />}
      </span>
      <span style={{ fontSize: 'var(--fs-small)', lineHeight: 1.6 }}>
        <span onClick={() => setAgree(a => !a)}>
          {noSign ? t('I acknowledge the Privacy Notice. I understand that my personal data and ID document photo will be used for the official guest register (Ror.Ror.4) and the TM.30 immigration report to Thai authorities as required by law.',
             'ข้าพเจ้ารับทราบประกาศความเป็นส่วนตัวแล้ว โดยรับทราบว่าข้อมูลและภาพถ่ายเอกสารประจำตัวของข้าพเจ้าจะถูกใช้เพื่อลงทะเบียนผู้พัก (ร.ร.4) และแจ้งที่พักคนต่างด้าว (ตม.30) ต่อหน่วยงานราชการตามที่กฎหมายกำหนด') : t('I have read and accept the house rules and acknowledge the Privacy Notice. I understand that my personal data and ID document photo will be used for the official guest register (Ror.Ror.4) and the TM.30 immigration report to Thai authorities as required by law.',
             'ข้าพเจ้าได้อ่านและยอมรับระเบียบการเข้าพัก และรับทราบประกาศความเป็นส่วนตัวแล้ว โดยรับทราบว่าข้อมูลและภาพถ่ายเอกสารประจำตัวของข้าพเจ้าจะถูกใช้เพื่อลงทะเบียนผู้พัก (ร.ร.4) และแจ้งที่พักคนต่างด้าว (ตม.30) ต่อหน่วยงานราชการตามที่กฎหมายกำหนด')}
        </span>{' '}
        <a href={lang === 'EN' ? '/privacy#en' : '/privacy'} target="_blank" rel="noopener noreferrer"
          style={{ color: 'var(--sann-terracotta)', fontWeight: 600, textDecoration: 'underline' }}
          onClick={e => e.stopPropagation()}>
          {t('Read the Privacy Notice', 'อ่านประกาศความเป็นส่วนตัว')}
        </a>
      </span>
    </label>
  )

  /**
   * A question typed in the middle of the steps ("can I park a car?"). Sasani
   * answers it in the conversation, in questions-only mode: she has no booking
   * tool here, so nothing typed mid-check-in can make a second booking beside
   * the one the steps are making. Then the step's own question comes back.
   */
  async function askSasani(v: string) {
    setError('')
    setChatLog(l => [...l, { who: 'me', text: v }])
    setAsking(true)
    const turns = [...askTurns, { role: 'user' as const, content: v }].slice(-8)
    let answer = ''
    let rooms: SasaniRooms | undefined
    try {
      const r = await fetch('/api/stay/sasani', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang: lang.toLowerCase(), mode: 'ask', messages: turns }),
        signal: AbortSignal.timeout(70_000),
      })
      const j = await r.json().catch(() => ({}))
      if (j?.ok) {
        answer = ((j.events ?? []) as { type: string; text?: string }[])
          .filter(e => e.type === 'text' && e.text).map(e => e.text).join('\n\n').trim()
        rooms = ((j.events ?? []) as { type: string; rooms?: SasaniRooms }[]).find(e => e.type === 'rooms')?.rooms
      } else if (j?.code === 'slow_down') {
        answer = t('That’s a lot of messages at once — please wait a minute and ask again.', 'ข้อความถี่เกินไปค่ะ รอสักหนึ่งนาทีแล้วถามใหม่นะคะ', '消息太频繁了，请稍等一分钟再问。')
      } else if (j?.code === 'busy' || j?.code === 'off') {
        answer = t('I can’t answer questions right now — message us on WhatsApp and we’ll help. You can carry on with the steps here.',
                   'ตอนนี้ซาซานิตอบคำถามไม่ได้ค่ะ ทักเจ้าหน้าที่ทาง WhatsApp ได้เลยนะคะ ส่วนขั้นตอนในแชทนี้ทำต่อได้ตามปกติค่ะ',
                   '我现在无法回答问题——请通过 WhatsApp 联系我们。您可以继续完成这里的步骤。')
      }
    } catch { /* answered below */ }
    if (!answer) answer = t('Sorry, something went wrong — please ask again.', 'ขออภัยค่ะ ขัดข้องชั่วคราว ลองถามอีกครั้งนะคะ', '抱歉，出了点问题——请再问一次。')
    setChatLog(l => [...l, markFresh<ChatLine>({ who: 'bot', text: answer, ...(rooms ? { rooms } : {}) })])
    // So a follow-up ("is the second one quieter?") knows what was on screen.
    const shown = rooms ? `\n(Room cards shown for ${rooms.checkIn} → ${rooms.checkOut}: ${rooms.rooms.map(x => x.name).join('; ')}.)` : ''
    setAskTurns([...turns, { role: 'assistant' as const, content: answer + shown }].slice(-8))
    setAsking(false)
  }

  // ── Walk-in helpers the chat steps share ──

  const dateLocale = lang === 'TH' ? 'th-TH' : lang === 'ZH' ? 'zh-CN' : 'en-GB'
  /** "ศ. 21" — a day, short enough for a chip. */
  const shortDay = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString(dateLocale, { timeZone: 'UTC', weekday: 'short', day: 'numeric' })
  const nightsText = (n: number) => t(`${n} night${n > 1 ? 's' : ''}`, `${n} คืน`, `${n} 晚`)
  const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000)

  /** The same as picking it on the walk-in screen. */
  function chooseDorm(d: Unit, n: number) { setPickedRooms([]); setPickedUnit(d); setBedQty(n); setScreen('wReview'); setCStep('summary') }
  function chooseRoom(r: Unit) { setPickedUnit(null); setBedQty(0); setPickedRooms([r]); setScreen('wReview'); setCStep('summary') }

  /**
   * Rooms are loaded once the party size is known. A room the guest already
   * picked from Sasani's cards is chosen for them if it still fits; otherwise
   * they see everything that does.
   */
  function afterPeople(list: Unit[] | null, n: number) {
    if (!list) return
    const want = preferUnit
    setPreferUnit(null)
    if (want) {
      if (want === 'dorm') {
        const d = list.find(u => u.kind === 'dorm' && (u.freeBeds?.length ?? u.availableCount) >= n)
        if (d) { chooseDorm(d, n); return }
      } else {
        const num = want.replace(/^room-/, '')
        const r = list.find(u => u.kind === 'room' && u.availableCount > 0 && u.capacity >= n && String(u.roomNumber).replace(/\s+/g, '') === num)
        if (r) { chooseRoom(r); return }
      }
      setChatLog(l => [...l, { who: 'bot', text: t(
        `That room can’t take ${n} ${n > 1 ? 'people' : 'person'} on these dates — here’s what can.`,
        `ห้องนั้นรับ ${n} ท่านในวันดังกล่าวไม่ได้ค่ะ ตัวเลือกที่รองรับได้มีตามนี้นะคะ`,
        `该房型在这些日期无法容纳 ${n} 位客人——以下是可选的房型。`) }])
    }
    setCStep('pick')
  }

  /** "Book this room" on a card Sasani showed: the walk-in, dates filled in. */
  function bookFromCard(found: SasaniRooms, unit: string, name: string) {
    setError('')
    setChatLog(l => [...l, { who: 'me', text: t(`Book the ${name}`, `จอง ${name}`, `预订${name}`) }])
    setFlow('walkin'); setFrom(found.checkIn); setNights(found.nights); setPreferUnit(unit)
    setScreen('wDates'); setCStep('people')
  }

  /**
   * Dates typed instead of tapped: "คืนนี้", "พรุ่งนี้ 2 คืน", "21–23 พ.ย.",
   * "21 nov 3 nights", "21/11", "11月21日". Null when it is not a stay — the line
   * then goes to Sasani as a question.
   */
  function parseStay(v: string): { from: string; nights: number } | null {
    let s = v.normalize().toLowerCase().replace(/\s+/g, ' ').trim()
    const today = todayISO()
    const nm = /(\d{1,2})\s*(คืน|nights?|晚)/.exec(s)
    let nights = nm ? Number(nm[1]) : 0
    if (nm) s = s.replace(nm[0], ' ')
    let from = ''
    if (/วันนี้|คืนนี้|tonight|today|今天|今晚/.test(s)) from = today
    else if (/พรุ่งนี้|tomorrow|明天/.test(s)) from = todayISO(1)
    else {
      const MONTHS: [string[], number][] = [
        [['มีนา', 'มี.ค', 'มีค', 'mar'], 3], [['มกรา', 'ม.ค', 'มค', 'jan'], 1], [['กุมภา', 'ก.พ', 'กพ', 'feb'], 2],
        [['เมษา', 'เม.ย', 'เมย', 'apr'], 4], [['พฤษภา', 'พ.ค', 'พค', 'may'], 5], [['มิถุนา', 'มิ.ย', 'มิย', 'jun'], 6],
        [['กรกฎา', 'ก.ค', 'กค', 'jul'], 7], [['สิงหา', 'ส.ค', 'สค', 'aug'], 8], [['กันยา', 'ก.ย', 'กย', 'sep'], 9],
        [['ตุลา', 'ต.ค', 'ตค', 'oct'], 10], [['พฤศจิกา', 'พ.ย', 'พย', 'nov'], 11], [['ธันวา', 'ธ.ค', 'ธค', 'dec'], 12],
      ]
      let month = 0
      const zh = /(\d{1,2})\s*月\s*(\d{1,2})/.exec(s)
      const slash = /(\d{1,2})\s*\/\s*(\d{1,2})/.exec(s)
      let d1 = 0, d2 = 0
      if (zh) { month = Number(zh[1]); d1 = Number(zh[2]) }
      else if (slash) { d1 = Number(slash[1]); month = Number(slash[2]) }
      else {
        for (const [names, m] of MONTHS) if (names.some(n => s.includes(n))) { month = m; break }
        const range = /(\d{1,2})\s*(?:-|–|—|~|ถึง|to|至)\s*(\d{1,2})/.exec(s)
        if (range) { d1 = Number(range[1]); d2 = Number(range[2]) }
        else { const one = /(?:^|\D)(\d{1,2})(?!\d)/.exec(s); if (one) d1 = Number(one[1]) }
      }
      if (!d1) return null
      const [ty, tm, td] = today.split('-').map(Number)
      let y = ty
      let m = month || tm
      if (!month && d1 < td) m = tm + 1                      // "the 3rd" said on the 20th
      if (m > 12) { m -= 12; y += 1 }
      const pad = (x: number) => String(x).padStart(2, '0')
      from = `${y}-${pad(m)}-${pad(d1)}`
      if (from < today) { y += 1; from = `${y}-${pad(m)}-${pad(d1)}` }  // "5 Jan" said in December
      if (isNaN(Date.parse(from + 'T00:00:00Z'))) return null
      if (d2 && !nights) nights = d2 > d1 ? d2 - d1 : daysBetween(from, `${m === 12 ? y + 1 : y}-${pad(m === 12 ? 1 : m + 1)}-${pad(d2)}`)
    }
    if (!from) return null
    if (!nights) nights = 1
    if (nights < 1 || nights > 30 || from < today) return null
    return { from, nights }
  }

  function guidedChat() {
    const k = cGuest
    let pre: React.ReactNode = null      // context shown above the question (a booking, a basket)
    let q = ''                           // the question being asked now
    let card: React.ReactNode = null     // what goes with it (a form, a photo being read)
    let replies: Reply[] | null = null
    /** A button that answers this step (send a photo, sign, pay, open the pass). */
    let action: React.ReactNode = null
    /** What the message box does on this step. There is always a box; where no
     *  typed answer is expected it takes a question, or a typed version of one
     *  of the buttons (see typedAnswer). */
    let input: { placeholder: string; onSend: (v: string) => boolean; type?: string; inputMode?: 'tel' | 'email' | 'text' | 'numeric'; mono?: boolean } | null = null
    let typing = busy || asking
    /** Buttons that answer what is typed but are not drawn (the step draws its own). */
    let hideReplies = false
    /** Draw only these, while all of `replies` still answer what is typed. */
    let shownReplies: Reply[] | null = null
    /** The step says it in a card of its own (the welcome), not a bubble. */
    let showQ = true
    // Her face goes on the first message of a run of hers.
    const firstAv = !(chatLog.length && chatLog[chatLog.length - 1].who === 'bot')

    /** A tap-to-answer that writes itself into the transcript first. */
    const reply = (label: string, fn: () => void, extra?: Partial<Reply>): Reply =>
      ({ label, ...extra, onClick: () => { setError(''); said(q, label); fn() } })
    /** One line of text; `onSend` returns false to keep the line for correcting. */
    const composer = (placeholder: string, onSend: (v: string) => boolean, extra?: { type?: string; inputMode?: 'tel' | 'email' | 'text' | 'numeric'; mono?: boolean }) =>
      ({ placeholder, onSend, ...extra })
    const dateRow = (onGo: (d: string) => void, min?: string) => (
      <form onSubmit={e => { e.preventDefault(); if (chatDate) onGo(chatDate) }} style={{ display: 'flex', gap: 8 }}>
        <input type="date" value={chatDate} min={min} onChange={e => setChatDate(e.target.value)} aria-label={t('Another date', 'วันอื่น', '其他日期')}
          style={{ flex: 1, minWidth: 0, border: '1px solid var(--sann-line)', borderRadius: 999, padding: '10px 16px', fontSize: 16, fontFamily: 'inherit', background: 'var(--sann-card)', color: 'var(--sann-ink)' }} />
        <button type="submit" disabled={!chatDate || busy}
          style={{ flexShrink: 0, height: 44, padding: '0 18px', borderRadius: 999, border: 0, background: 'var(--sann-ink)', color: '#fff', fontWeight: 600, fontSize: 'var(--fs-small)', cursor: 'pointer', fontFamily: 'inherit', opacity: chatDate ? 1 : .45 }}>
          {t('Choose', 'เลือก', '选择')}
        </button>
      </form>
    )
    const found2 = (d: Found | null) => { if (d) { setChatDate(''); setCStep(d.checkedIn ? 'last4' : 'confirm') } }
    const inOut = {
      inLabel: t('Check-in', 'เช็คอิน', '入住'), outLabel: t('Check-out', 'เช็คเอาต์', '退房'),
      inTime: t(`from ${ciTime}`, `ตั้งแต่ ${ciTime} น.`, `${ciTime} 起`), outTime: t(`by ${coTime}`, `ภายใน ${coTime} น.`, `${coTime} 前`),
    }
    /** The walk-in as it stands: dates, what is chosen, the total. */
    const basket = (
      <Bot bare avatar={firstAv}>
        <Ticket {...inOut} inDate={fmtD(from)} outDate={fmtD(to)} nights={nightsText(nights)}
          rows={[
            ...summaryRows.map(r => ({ k: r.k, v: THB(r.v), mono: true })),
            { k: t('Guests', 'ผู้เข้าพัก', '入住人数'), v: t(`${guests} guest${guests > 1 ? 's' : ''}`, `${guests} ท่าน`, `${guests} 位`) },
            { k: t('Total', 'ยอดรวมทั้งสิ้น', '合计'), v: THB(selTotal), mono: true, accent: true },
          ]} />
      </Bot>
    )

    switch (cStep) {
      case 'start': {
        // The first question is the welcome card. `replies` still answers a
        // typed "yes"/"no"; what is drawn is the three tiles.
        q = startQ
        showQ = false
        hideReplies = true
        const goCheckin = () => { setFlow('checkin'); setByName(false); setScreen('find'); setCStep('ref') }
        const goBook = () => { setFlow('walkin'); setScreen('wDates'); setCStep('when') }
        const askNow = () => setChatLog(l => [...l,
          { who: 'me', text: t('I have a question', 'มีคำถาม', '我有问题') },
          { who: 'bot', text: t('Of course — type your question in the box below.', 'ได้เลยค่ะ พิมพ์คำถามในช่องด้านล่างได้เลยนะคะ', '当然可以——请在下方输入框中输入您的问题。') }])
        replies = [
          reply(t('Yes — check me in', 'มีแล้ว — เช็คอินเลย', '有 —— 办理入住'), goCheckin, { primary: true }),
          reply(t('No — I need a bed or a room', 'ยังไม่มี — ต้องการเตียง/ห้องพัก', '没有 —— 我需要床位或房间'), goBook),
          ...(sasani.enabled ? [{ label: t('I have a question', 'มีคำถาม', '我有问题'), onClick: askNow }] : []),
        ]
        const ciTitle = t('Check in', 'เช็คอิน', '办理入住')
        const bkTitle = t('Book a room', 'จองห้องพัก', '预订房间')
        // The landing page itself when Sasani is on (see the effect that opens
        // it): the owner's words for her greeting, and on each tile what the
        // guest gets for using her rather than the form.
        card = (
          <Welcome title={t('Hi, I’m Sasani', 'สวัสดีค่ะ ซาซานิเองค่ะ', '您好，我是 Sasani')}
            sub={t('The AI receptionist at SANN Thungsao Hostel. Shall I check you in, or book you a room today?',
                   'พนักงานต้อนรับ AI ของ ซานน์ ทุ่งเสา โฮสเท็ลค่ะ วันนี้ให้ซาซานิช่วยเช็คอิน หรือจองห้องพักดีคะ ?',
                   'SANN Thungsao Hostel 的 AI 前台。今天需要我为您办理入住，还是预订房间？')}
            chips={[
              t('No waiting for staff', 'ไม่ต้องรอพนักงาน', '无需等待工作人员'),
              t('Answers 24/7', 'ตอบ 24 ชม.', '24 小时回复'),
              'ไทย · EN · 中文',
            ]}
            options={[
              { icon: 'key', title: ciTitle, sub: t('I have a booking · about 3 minutes · your door code in the chat', 'มีการจองแล้ว · ราว 3 นาที · รับรหัสประตูในแชท', '已有预订 · 约 3 分钟 · 在聊天中获取门锁密码'),
                onClick: () => { setError(''); said(q, ciTitle); goCheckin() } },
              { icon: 'bed', title: bkTitle, sub: t('Free rooms with photos and prices', 'ดูห้องว่างพร้อมรูปและราคา', '查看空房、照片和价格'),
                onClick: () => { setError(''); said(q, bkTitle); goBook() } },
              ...(sasani.enabled ? [{ icon: 'chat' as const, title: t('More questions', 'สอบถามเพิ่มเติม', '更多咨询'),
                sub: t('Parking, check-in time, getting here', 'ที่จอดรถ เวลาเช็คอิน การเดินทาง', '停车、入住时间、交通'), onClick: askNow }] : []),
            ]} />
        )
        break
      }

      // ── Check-in ──
      case 'ref': {
        q = t('What is your booking number? It’s the SANN number in your email, or the confirmation code from Booking.com or Airbnb.',
              'ขอหมายเลขการจองด้วยค่ะ เป็นเลข SANN ในอีเมล หรือรหัสยืนยันจาก Booking.com / Airbnb ค่ะ',
              '请提供您的预订号：邮件中的 SANN 编号，或 Booking.com / Airbnb 的确认码。')
        input = composer('SANN00021', v => {
          const ref = v.toUpperCase()
          said(q, ref); setFindRef(ref); setByName(false)
          void doFind({ ref, byName: false }).then(found2)
          return true
        }, { mono: true })
        replies = [
          reply(t('I booked on Trip.com or Agoda', 'จองผ่าน Trip.com / Agoda', '我通过 Trip.com / Agoda 预订'), () => { setByName(true); setCStep('name') }),
          reply(t('I don’t have the number', 'ไม่มีหมายเลขการจอง', '我没有预订号'), () => { setByName(true); setCStep('name') }),
        ]
        break
      }
      case 'name': {
        q = t('What name is the booking under?', 'การจองอยู่ในชื่ออะไรคะ?', '预订使用的是什么姓名？')
        input = composer(t('Name on the booking', 'ชื่อที่ใช้จอง', '预订姓名'), v => { said(q, v); setFindName(v); setCStep('arrival'); return true })
        replies = [reply(t('Use the booking number', 'ใช้หมายเลขการจอง', '使用预订号'), () => { setByName(false); setCStep('ref') })]
        break
      }
      case 'arrival': {
        q = t('Which day does your booking start? (Arrived after midnight? That’s yesterday’s date.)',
              'การจองเริ่มวันไหนคะ? (หากมาถึงหลังเที่ยงคืน ให้เลือกเมื่อวานค่ะ)',
              '您的预订从哪天开始？（午夜后到达请选择昨天。）')
        const go = (date: string, label: string) => {
          setError(''); said(q, label); setFindArrival(date)
          void doFind({ name: findName, arrival: date, byName: true }).then(found2)
        }
        const day = (off: number, en: string, th: string, zh: string) => {
          const d = todayISO(off), label = `${t(en, th, zh)} · ${fmtD(d)}`
          return { label, onClick: () => go(d, label) }
        }
        replies = [
          day(0, 'Today', 'วันนี้', '今天'),
          day(-1, 'Yesterday', 'เมื่อวาน', '昨天'),
          day(1, 'Tomorrow', 'พรุ่งนี้', '明天'),
          reply(t('Try another name', 'ลองชื่ออื่น', '换个姓名'), () => setCStep('name')),
        ]
        action = dateRow(d => go(d, fmtD(d)))
        break
      }
      case 'confirm': {
        if (!found) {
          // Only reachable if the booking was cleared under the chat (a
          // language switch mid-search, say): ask for it again.
          q = t('Let’s find your booking again.', 'ค้นหาการจองอีกครั้งนะคะ', '我们重新查找您的预订。')
          replies = [{ label: t('Search again', 'ค้นหาใหม่', '重新查找'), primary: true, onClick: () => setCStep(byName ? 'name' : 'ref') }]
          break
        }
        const otaName = found.bookingSource ? OTA_NAMES[found.bookingSource] ?? null : null
        const paid = found.paymentStatus === 'paid' || found.paymentStatus === 'paid_online' || !!otaName
        pre = (
          <Bot bare avatar={firstAv}>
            <Ticket {...inOut} inDate={fmtD(found.checkIn)} outDate={fmtD(found.checkOut)}
              nights={nightsText(Math.max(1, daysBetween(found.checkIn, found.checkOut)))}
              head={
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <span style={{ ...mono, fontSize: 'var(--fs-heading)', fontWeight: 600 }}>{found.ref}</span>
                  <span style={{ fontSize: 'var(--fs-caption)', fontWeight: 600, padding: '3px 9px', borderRadius: 999,
                    background: paid ? '#ECFDF3' : '#FFF3D6', color: paid ? '#067647' : '#8A5A00' }}>
                    {paid ? t('Paid', 'ชำระแล้ว', '已付款') : t('Payment due', 'รอชำระ', '待付款')}
                  </span>
                </div>
              }
              rows={[
                ...(found.guestName ? [{ k: t('Guest name', 'ชื่อผู้จอง', '预订人'), v: found.guestName }] : []),
                ...((found.units?.length ?? 0) > 1
                  ? found.units!.map(u => ({ k: u.unitLabel, v: u.ref, mono: true }))
                  : [{ k: t('Room / bed', 'ห้อง/เตียง', '房间/床位'), v: found.unitLabel }]),
                otaName
                  ? { k: t('Booked via', 'จองผ่าน', '预订渠道'), v: otaName }
                  : { k: t('Total', 'ยอดรวม', '合计'), v: THB(found.groupTotal ?? found.total), mono: true, accent: true },
              ]} />
          </Bot>
        )
        q = t('Is this your booking?', 'ใช่การจองของท่านไหมคะ?', '这是您的预订吗？')
        replies = [
          reply(t('Yes, that’s me', 'ใช่ ถูกต้อง', '是的，没错'), () => {
            setScreen('details'); setCGuest(0); setCStep(guestMax > guestMin ? 'count' : 'idtype')
          }, { primary: true }),
          reply(t('No — search again', 'ไม่ใช่ — ค้นหาใหม่', '不是 —— 重新查找'), () => { setFound(null); setScreen('find'); setCStep(byName ? 'name' : 'ref') }),
        ]
        break
      }
      case 'last4': {
        q = t('You’re already checked in. To see your door code again, type the **last 4 characters** of the ID card or passport you registered with.',
              'ท่านเช็คอินเรียบร้อยแล้วค่ะ หากต้องการดูรหัสเข้าพักอีกครั้ง กรุณาพิมพ์ **4 ตัวท้าย** ของบัตรประชาชนหรือหนังสือเดินทางที่ใช้ลงทะเบียนค่ะ',
              '您已办理入住。如需再次查看门锁密码，请输入登记时所用身份证或护照的**最后 4 位**。')
        input = composer('••••', v => {
          const l4 = v.toUpperCase().replace(/\s/g, '').slice(-4)
          said(q, '••••'); setIdLast4(l4); void doPay(bookingIds, true, l4)
          return true
        }, { mono: true })
        break
      }
      case 'count': {
        q = t('How many people are staying on this booking, including you?', 'การจองนี้มีผู้เข้าพักกี่ท่าน รวมตัวท่านด้วยคะ?', '此预订共有几位入住（包括您）？')
        replies = Array.from({ length: guestMax - guestMin + 1 }, (_, i) => guestMin + i)
          .map(n => reply(String(n), () => { setGuestTotal(n); setCGuest(0); setCStep('idtype') }))
        break
      }

      // ── Walk-in ──
      case 'when': {
        q = t('When are you staying?', 'เข้าพักช่วงไหนคะ?', '您哪天入住、住几晚？')
        const today = todayISO()
        const go = (d: string, n: number, label: string) => { setError(''); said(q, label); setFrom(d); setNights(n); setCStep('people') }
        // This weekend = Friday to Sunday. On a Saturday that is tonight and
        // tomorrow; on a Sunday it is next weekend's.
        const dow = new Date(today + 'T00:00:00Z').getUTCDay()
        const wFrom = dow === 6 ? today : todayISO(dow === 0 ? 5 : 5 - dow)
        const wNights = dow === 6 ? 1 : 2
        const tonight = t('Tonight', 'คืนนี้', '今晚')
        replies = [
          { label: `${tonight} · ${nightsText(1)}`, primary: true, onClick: () => go(today, 1, `${tonight} · ${nightsText(1)}`) },
          { label: `${tonight} · ${nightsText(2)}`, onClick: () => go(today, 2, `${tonight} · ${nightsText(2)}`) },
          { label: `${t('Tomorrow', 'พรุ่งนี้', '明天')} · ${nightsText(1)}`, onClick: () => go(todayISO(1), 1, `${t('Tomorrow', 'พรุ่งนี้', '明天')} · ${nightsText(1)}`) },
          (() => {
            const label = `${t('This weekend', 'สุดสัปดาห์นี้', '本周末')} · ${shortDay(wFrom)}–${shortDay(addDays(wFrom, wNights))}`
            return { label, onClick: () => go(wFrom, wNights, label) }
          })(),
        ]
        const days = Array.from({ length: 14 }, (_, n) => {
          const iso = todayISO(n), dt = new Date(iso + 'T00:00:00Z')
          return {
            iso,
            top: n === 0 ? t('Today', 'วันนี้', '今天') : n === 1 ? t('Tmrw', 'พรุ่งนี้', '明天') : dt.toLocaleDateString(dateLocale, { timeZone: 'UTC', weekday: 'short' }),
            num: String(dt.getUTCDate()),
            bottom: dt.toLocaleDateString(dateLocale, { timeZone: 'UTC', month: 'short' }),
          }
        })
        const picked = from >= today ? from : null
        action = (
          <DatePickCard title={t('Or choose the dates', 'หรือเลือกวันเอง', '或自行选择日期')}
            days={days} selected={picked} onSelect={setFrom}
            nights={nights} onNights={n => setNights(Math.max(1, Math.min(30, n)))}
            nightsName={t('Nights', 'จำนวนคืน', '晚数')} nightsLabel={nightsText(nights)}
            checkout={picked
              ? t(`Check-out ${fmtD(to)}, by ${coTime}`, `เช็คเอาต์ ${fmtD(to)} ภายใน ${coTime} น.`, `退房 ${fmtD(to)}，${coTime} 前`)
              : t('Choose the check-in day', 'เลือกวันเช็คอินก่อนนะคะ', '请先选择入住日期')}
            confirmLabel={t('Confirm dates', 'ยืนยันวันที่', '确认日期')}
            onConfirm={() => { if (picked) go(picked, nights, `${fmtD(picked)} · ${nightsText(nights)}`) }} />
        )
        break
      }
      case 'nights': {
        q = t('How many nights?', 'พักกี่คืนคะ?', '住几晚？')
        replies = [1, 2, 3, 4, 5, 6, 7].map(n =>
          reply(t(`${n} night${n > 1 ? 's' : ''}`, `${n} คืน`, `${n} 晚`), () => { setNights(n); setCStep('people') }))
        break
      }
      case 'people': {
        q = t('How many people, including you?', 'กี่ท่าน รวมตัวท่านด้วยคะ?', '共几位（包括您）？')
        replies = [1, 2, 3, 4, 5, 6].map(n =>
          reply(t(`${n} ${n > 1 ? 'people' : 'person'}`, `${n} ท่าน`, `${n} 位`), () => {
            setGuests(n)
            void loadUnits().then(list => afterPeople(list, n))
          }))
        break
      }
      case 'pick': {
        const dorms = (units ?? []).filter(u => u.kind === 'dorm' && (u.freeBeds?.length ?? u.availableCount) >= guests)
        const rooms = groupRooms((units ?? []).filter(u => u.kind === 'room'))
          .filter(gr => gr.free.length && gr.free[0].capacity >= guests)
        const choose = t('Choose this room', 'เลือกห้องนี้', '选择此房')
        // Never how many are left (see components/room-cards).
        const cards: RoomCardData[] = [
          ...dorms.map(d => ({
            key: d.key, title: d.label,
            tag: d.type === 'male_dorm' || isMaleOnly(d.label) ? t('Men only', 'ผู้ชายเท่านั้น', '仅限男性') : null,
            sub: [t('Shared dorm · we assign the beds', 'ห้องรวม · ทางเราจัดเตียงให้', '多人间 · 床位由我们安排'), d.bedInfo].filter(Boolean).join(' · '),
            photos: d.photos ?? [], amenities: d.amenities ?? [],
            price: THB(d.pricePerNight),
            priceNote: t(`per bed / night · ${guests} bed${guests > 1 ? 's' : ''} ${THB(d.total * guests)}`,
                         `ต่อเตียง/คืน · ${guests} เตียง รวม ${THB(d.total * guests)}`,
                         `每床每晚 · ${guests} 个床位共 ${THB(d.total * guests)}`),
            button: choose,
            onChoose: () => { setError(''); said(q, withMaleOnly(d.label)); chooseDorm(d, guests) },
          })),
          ...rooms.map(gr => {
            const r = gr.free[0]
            return {
              key: r.key, title: gr.label,
              tag: (r.amenities ?? []).includes('private_bathroom') ? t('Private bathroom', 'ห้องน้ำในตัว', '独立卫浴') : null,
              sub: [t(`Sleeps ${r.capacity}`, `พักได้ ${r.capacity} ท่าน`, `可住 ${r.capacity} 人`), r.bedInfo].filter(Boolean).join(' · '),
              photos: r.photos ?? [], amenities: r.amenities ?? [],
              price: THB(r.pricePerNight),
              priceNote: t(`per night · ${THB(r.total)} total`, `ต่อคืน · รวม ${THB(r.total)}`, `每晚 · 共 ${THB(r.total)}`),
              button: choose,
              onChoose: () => { setError(''); said(q, gr.label); chooseRoom(r) },
            }
          }),
        ]
        const range = `**${fmtD(from)}** → **${fmtD(to)}**`
        const other = reply(t('Other dates', 'เปลี่ยนวัน', '换日期'), () => setCStep('when'))
        if (cards.length) {
          q = t(`Here’s what’s free from ${range} for ${guests} ${guests > 1 ? 'people' : 'person'}.${cards.length > 1 ? ' Swipe to see them all.' : ''}`,
                `ช่วง ${range} สำหรับ ${guests} ท่าน มีที่ว่างตามนี้ค่ะ${cards.length > 1 ? ' เลื่อนดูได้เลยนะคะ' : ''}`,
                `${range}，${guests} 位客人可选以下房型。${cards.length > 1 ? '左右滑动查看。' : ''}`)
          card = <Bot bare><RoomCards rooms={cards} lang={lang} /></Bot>
          // A typed "double" or "dorm" still picks one; only "other dates" is drawn.
          replies = [...cards.map(c => ({ label: c.title, onClick: c.onChoose })), other]
          shownReplies = [other]
        } else {
          q = t(`Nothing free from ${range} fits ${guests} ${guests > 1 ? 'people' : 'person'} in one dorm or room. The booking form can combine beds and rooms — or try other dates.`,
                `ช่วง ${range} ไม่มีห้องหรือดอร์มเดียวที่รองรับ ${guests} ท่านได้ค่ะ แบบฟอร์มจองเลือกเตียงและห้องรวมกันได้ หรือลองเปลี่ยนวันนะคะ`,
                `${range} 没有能容纳 ${guests} 位客人的单个宿舍或房间。预订表单可以组合床位与房间，或尝试其他日期。`)
          replies = [
            { label: t('Open the booking form', 'เปิดแบบฟอร์มจอง', '打开预订表单'), primary: true, onClick: () => setChatOn(false) },
            other,
          ]
        }
        break
      }
      case 'summary': {
        pre = basket
        q = t('Shall I go ahead with this? Next I’ll need everyone’s ID.', 'ยืนยันตามนี้ไหมคะ? ต่อไปขอเอกสารของผู้เข้าพักทุกท่านค่ะ', '确认吗？接下来需要每位客人的证件。')
        replies = [
          reply(t('Yes, continue', 'ยืนยัน ดำเนินการต่อ', '确认，继续'), () => { setScreen('wGuest'); setCGuest(0); setCStep('idtype') }, { primary: true }),
          reply(t('Choose something else', 'เลือกใหม่', '重新选择'), () => { setScreen('wBed'); setCStep('pick') }),
        ]
        break
      }

      // ── Everyone's ID, one guest at a time ──
      case 'idtype': {
        q = k === 0
          ? (nGuests > 1
            ? t(`Next, everyone’s ID — Thai law requires it for all **${nGuests} guests**. Let’s start with you: a Thai ID card, or a passport?`,
                `ต่อไปขอเอกสารของผู้เข้าพักทั้ง **${nGuests} ท่าน** ตามที่กฎหมายกำหนดค่ะ เริ่มจากท่านก่อนนะคะ ใช้บัตรประชาชน หรือหนังสือเดินทางคะ?`,
                `接下来需要全部 **${nGuests} 位客人**的证件（泰国法律要求）。先从您开始：使用泰国身份证还是护照？`)
            : t('Next, your ID — Thai law requires it. Are you using a Thai ID card or a passport?',
                'ต่อไปขอเอกสารประจำตัวตามที่กฎหมายกำหนดค่ะ ท่านใช้บัตรประชาชน หรือหนังสือเดินทางคะ?',
                '接下来需要您的证件（泰国法律要求）。您使用泰国身份证还是护照？'))
          : t(`Now **${whoLabel(k)}**: a Thai ID card, or a passport?`, `ต่อไป **${whoLabel(k)}** ค่ะ ใช้บัตรประชาชน หรือหนังสือเดินทางคะ?`, `下一位：**${whoLabel(k)}**，使用泰国身份证还是护照？`)
        const thai = reply(t('Thai ID card', 'บัตรประชาชน', '泰国身份证'), () => { setGuestIdType(k, 'thai'); setCStep('photo') })
        const pass = reply(t('Passport', 'หนังสือเดินทาง', '护照'), () => { setGuestIdType(k, 'foreign'); setCStep('photo') })
        replies = lang === 'TH' ? [thai, pass] : [pass, thai]
        break
      }
      case 'photo': {
        const x = chatGuest(k)
        const yours = k === 0
        q = x.idType === 'thai'
          ? t(`Please send a photo of ${yours ? 'your' : 'their'} Thai ID card — the whole card, flat and in good light.${ocrEnabled ? ' I’ll read the details from it.' : ''}`,
              `กรุณาส่งรูปบัตรประชาชน${yours ? 'ของท่าน' : ''}ค่ะ ให้เห็นครบทั้งใบ วางราบ และมีแสงพอนะคะ${ocrEnabled ? ' ซาซานิจะอ่านข้อมูลให้เองค่ะ' : ''}`,
              `请发送${yours ? '您的' : ''}泰国身份证照片——完整、平放、光线充足。${ocrEnabled ? '我会自动读取信息。' : ''}`)
          : t(`Please send a photo of ${yours ? 'your' : 'their'} passport photo page — the whole page, flat and in good light.${ocrEnabled ? ' I’ll read the details from it.' : ''}`,
              `กรุณาส่งรูปหน้าหนังสือเดินทางที่มีรูปถ่าย${yours ? 'ของท่าน' : ''}ค่ะ ให้เห็นครบทั้งหน้า วางราบ และมีแสงพอนะคะ${ocrEnabled ? ' ซาซานิจะอ่านข้อมูลให้เองค่ะ' : ''}`,
              `请发送${yours ? '您的' : ''}护照照片页——完整、平放、光线充足。${ocrEnabled ? '我会自动读取信息。' : ''}`)
        action = (
          <PhotoButton label={t('Take or choose a photo', 'ถ่ายรูป หรือเลือกจากคลังภาพ', '拍照或从相册选择')} disabled={busy}
            onPick={f => {
              setError(''); said(q, t('Photo sent', 'ส่งรูปแล้ว', '已发送照片'))
              if (k === 0) pickPassport(f); else void scanExtra(k - 1, f)
              setCEdit(false); setCStep('check')
            }} />
        )
        replies = [{ label: t('Change document type', 'เปลี่ยนประเภทเอกสาร', '更换证件类型'), onClick: () => setCStep('idtype') }]
        break
      }
      case 'check': {
        const x = chatGuest(k)
        const preview = x.preview ? (
          <div style={{ position: 'relative', borderRadius: 12, overflow: 'hidden', border: '1px solid var(--sann-line)' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={x.preview} alt="" style={{ width: '100%', height: x.scanning ? 150 : 96, objectFit: 'cover', display: 'block' }} />
            {x.scanning && <IdScanOverlay />}
          </div>
        ) : null
        if (x.scanning) {
          card = (
            <Bot wide>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {preview}
                <IdScanStatus state="scanning" lang={lang} doc={x.idType === 'thai' ? 'id' : 'passport'} />
              </div>
            </Bot>
          )
          typing = false
          break
        }
        const mismatch = x.idType === 'foreign' && !!x.docType && x.docType !== 'passport'
        if (mismatch) {
          q = t('That looks like an ID card. Foreign guests must register with a **passport** — please send a photo of the passport photo page.',
                'รูปนี้น่าจะเป็นบัตรประชาชนค่ะ ชาวต่างชาติต้องลงทะเบียนด้วย**หนังสือเดินทาง** กรุณาส่งรูปหน้าหนังสือเดินทางที่มีรูปถ่ายนะคะ',
                '这看起来是身份证。外国客人必须使用**护照**登记——请发送护照照片页。')
          replies = [{ label: t('Send a passport photo', 'ส่งรูปหนังสือเดินทาง', '发送护照照片'), primary: true, onClick: () => { setError(''); setCStep('photo') } }]
          break
        }
        // Read cleanly: show it as the document it came off. The form only
        // opens when the guest asks to edit, or when something is missing.
        if (x.filled && !cEdit) {
          q = t('Here’s what I read from the document. Is it right?', 'ซาซานิอ่านจากเอกสารได้ตามนี้ค่ะ ถูกต้องไหมคะ?', '以下是我从证件读取到的信息，正确吗？')
          const num = x.passport_number.replace(/\s/g, '')
          const sex = x.gender === 'M' ? t('Male', 'ชาย', '男') : x.gender === 'F' ? t('Female', 'หญิง', '女') : '—'
          const dob = x.date_of_birth && !isNaN(Date.parse(x.date_of_birth + 'T00:00:00Z'))
            ? new Date(x.date_of_birth + 'T00:00:00Z').toLocaleDateString(dateLocale, { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' })
            : '—'
          card = (
            <Bot bare>
              <IdCard passport={x.idType !== 'thai'} preview={x.preview}
                band={x.idType === 'thai' ? t('THAI NATIONAL ID CARD', 'บัตรประจำตัวประชาชน', '泰国身份证') : `PASSPORT · ${x.nationality || '—'}`}
                name={x.full_name.trim() || '—'}
                line1={`${t('No.', 'เลขที่', '号码')} ${num ? masked(num) : '—'} · ${sex}`}
                line2={`${t('Born', 'เกิด', '出生')} ${dob}`} />
            </Bot>
          )
          replies = [
            { label: t('Edit', 'แก้ไข', '修改'), onClick: () => { setError(''); setCEdit(true) } },
            {
              label: t('That’s right', 'ถูกต้อง', '正确'), primary: true,
              onClick: () => {
                const bad = checkGuest(k)
                // Something the reader missed (sex, a date): open the form on it.
                if (bad) { setError(bad); setCEdit(true); return }
                setError(''); said(q, `${x.full_name.trim()} · ${masked(num)}`)
                if (k + 1 < nGuests) { setCGuest(k + 1); setCStep('idtype') } else setCStep('phone')
              },
            },
          ]
          break
        }
        q = x.filled
          ? t('Here’s what I read. Please check it, and correct anything that’s wrong.', 'ซาซานิอ่านได้ตามนี้ค่ะ กรุณาตรวจสอบ และแก้ไขหากไม่ถูกต้องนะคะ', '以下是我读取到的信息，请核对，如有错误请更正。')
          : t('I couldn’t read that one clearly. Please type the details as they appear on the document — or send a clearer photo.',
              'ซาซานิอ่านรูปนี้ได้ไม่ชัดค่ะ กรุณากรอกข้อมูลตามเอกสาร หรือส่งรูปที่ชัดกว่านี้นะคะ',
              '这张照片我没能读清楚。请按证件内容填写信息，或发送一张更清晰的照片。')
        card = (
          <Bot wide>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {preview}
              <Field label={t('Full name', 'ชื่อ-นามสกุล')} icon={Ico.User} value={x.full_name} onChange={v => patchGuest(k, { full_name: v })}
                placeholder={x.idType === 'thai' ? t('As shown on the ID card', 'ตามบัตรประชาชน') : t('As shown in the passport', 'ตามหนังสือเดินทาง')} />
              {x.idType === 'thai' ? (
                <Field label={t('National ID number (13 digits)', 'เลขบัตรประจำตัวประชาชน (13 หลัก)')} icon={Ico.Card}
                  value={x.passport_number} onChange={v => patchGuest(k, { passport_number: v.replace(/[^0-9]/g, '').slice(0, 13) })}
                  isMono inputMode="numeric" ok={x.passport_number.length === 13} />
              ) : (
                <>
                  <Field label={t('Passport number', 'หมายเลขหนังสือเดินทาง')} icon={Ico.Ticket}
                    value={x.passport_number} onChange={v => patchGuest(k, { passport_number: v.toUpperCase() })} isMono ok={!!x.passport_number.trim()} />
                  <NationalitySelect label={t('Nationality', 'สัญชาติ')} value={x.nationality} onChange={v => patchGuest(k, { nationality: v })} lang={lang} />
                </>
              )}
              <SexSwitch value={x.gender} onChange={v => patchGuest(k, { gender: v })} lang={lang} />
              <DobField value={x.date_of_birth} onChange={v => patchGuest(k, { date_of_birth: v })} lang={lang} />
            </div>
          </Bot>
        )
        replies = [
          { label: t('Send another photo', 'ส่งรูปใหม่', '重新发送照片'), onClick: () => { setError(''); setCStep('photo') } },
          {
            label: t('Looks right', 'ถูกต้องแล้ว', '信息无误'), primary: true,
            onClick: () => {
              const bad = checkGuest(k)
              if (bad) { setError(bad); return }
              setError(''); setCEdit(false); said(q, `${x.full_name.trim()} · ${masked(x.passport_number.replace(/\s/g, ''))}`)
              if (k + 1 < nGuests) { setCGuest(k + 1); setCStep('idtype') } else setCStep('phone')
            },
          },
        ]
        break
      }

      // ── Contact ──
      case 'phone': {
        q = t('What’s your phone number? We only use it about this stay.', 'ขอเบอร์โทรศัพท์ของท่านด้วยค่ะ ใช้ติดต่อเรื่องการเข้าพักครั้งนี้เท่านั้นค่ะ', '请提供您的电话号码，仅用于本次入住的联系。')
        input = composer(t('Phone number', 'เบอร์โทรศัพท์', '电话号码'), v => {
          if (v.replace(/\D/g, '').length < 8) { setError(t('That phone number looks too short', 'หมายเลขโทรศัพท์สั้นเกินไปค่ะ', '电话号码太短')); return false }
          setError(''); said(q, v); setG(prev => ({ ...prev, phone: v })); setCStep('email')
          return true
        }, { type: 'tel', inputMode: 'tel' })
        break
      }
      case 'email': {
        q = t('And your email? Your confirmation and door code are sent there too.', 'ขออีเมลด้วยค่ะ ใบยืนยันและรหัสเข้าพักจะส่งไปที่อีเมลนี้ด้วยค่ะ', '请提供您的邮箱，确认信和门锁密码也会发送到这里。')
        input = composer('name@example.com', v => {
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { setError(t('That email doesn’t look right', 'รูปแบบอีเมลไม่ถูกต้องค่ะ', '邮箱格式不正确')); return false }
          setError(''); said(q, v); setG(prev => ({ ...prev, email: v }))
          if (flow === 'walkin') setCStep('book'); else { setScreen('sign'); setCStep('rules') }
          return true
        }, { type: 'email', inputMode: 'email' })
        break
      }
      case 'book': {
        pre = basket
        q = t('Everything’s ready. Shall I book it? Then come the house rules and payment.',
              'ข้อมูลครบแล้วค่ะ ยืนยันการจองเลยไหมคะ? จากนั้นจะเป็นระเบียบการเข้าพักและการชำระเงินค่ะ',
              '信息已齐全。现在为您预订吗？之后是入住守则和付款。')
        replies = [
          { label: t('Use the form to change something', 'แก้ไขในแบบฟอร์ม', '在表单中修改'), onClick: () => setChatOn(false) },
          reply(t('Book it', 'ยืนยันการจอง', '确认预订'), () => {
            void createWalkin({ signFirst: true }).then(ok => { if (ok) setCStep('rules') })
          }, { primary: true }),
        ]
        break
      }

      // ── Rules, payment, done ──
      case 'rules': {
        q = noSign
          ? t('Last step: your consent for the guest registration Thai law requires.', 'ขั้นตอนสุดท้ายค่ะ: ความยินยอมสำหรับการลงทะเบียนผู้เข้าพักตามที่กฎหมายกำหนด', '最后一步：同意泰国法律要求的住客登记。')
          : t('Last step: please read the house rules, then sign below.', 'ขั้นตอนสุดท้ายค่ะ กรุณาอ่านระเบียบการเข้าพัก แล้วเซ็นชื่อด้านล่างนะคะ', '最后一步：请阅读入住守则，然后在下方签名。')
        card = (
          <Bot wide>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {!noSign && (
                <>
                  <RuleList lang={lang} coTime={coTime} />
                  <SignPad lang={lang} name={g.full_name} onChange={setSignature} />
                </>
              )}
              {consentBox}
            </div>
          </Bot>
        )
        action = (
          <ActionButton disabled={busy || !agree || (!noSign && !signature)}
            onClick={() => { setError(''); said(q, noSign ? t('I agree', 'ยินยอม', '我同意') : t('Signed', 'เซ็นแล้ว', '已签名')); void finalizeSign() }}>
            {noSign ? t('Agree and continue', 'ยินยอมและดำเนินการต่อ', '同意并继续') : t('Sign and continue', 'เซ็นและดำเนินการต่อ', '签名并继续')}
          </ActionButton>
        )
        break
      }
      case 'pay': {
        const due = amountDue ?? groupTotal
        q = t(`The balance for your stay is **${THB(due)}**. Tap below to pay securely — you’ll come straight back here afterwards.`,
              `ยอดที่ต้องชำระ **${THB(due)}** ค่ะ กดปุ่มด้านล่างเพื่อชำระเงินอย่างปลอดภัย แล้วจะกลับมาที่หน้านี้อัตโนมัติค่ะ`,
              `您需支付 **${THB(due)}**。点击下方按钮安全付款，完成后会自动返回此页面。`)
        if (gatewayOn) {
          action = (
            <ActionButton disabled={busy || gatewayBusy} onClick={() => { saveChatForPayment(); void payWithGateway() }}>
              {gatewayBusy ? t('Opening the payment page…', 'กำลังเปิดหน้าชำระเงิน…', '正在打开付款页面…') : `${t('Pay', 'ชำระเงิน', '付款')} ${THB(due)}`}
            </ActionButton>
          )
        } else {
          card = (
            <Bot err>
              {t('Online payment is unavailable right now — please message us and we’ll help you finish.', 'ระบบชำระเงินออนไลน์ขัดข้องชั่วคราวค่ะ กรุณาติดต่อเจ้าหน้าที่ เราจะช่วยดำเนินการให้นะคะ', '在线付款暂时不可用——请联系我们，我们会协助您完成。')}
              <div style={{ marginTop: 6 }}><a href={WA} style={{ color: 'var(--sann-terracotta)', fontWeight: 600 }}>WhatsApp →</a></div>
            </Bot>
          )
        }
        if (error) replies = [{ label: t('I’ve paid — check again', 'ชำระแล้ว — ตรวจสอบอีกครั้ง', '我已付款——再次查看'), onClick: () => { setError(''); setCStep('paywait') } }]
        break
      }
      case 'paywait': {
        q = t('Welcome back! Checking your payment…', 'ยินดีต้อนรับกลับค่ะ กำลังตรวจสอบการชำระเงิน…', '欢迎回来！正在确认您的付款…')
        typing = true
        break
      }
      case 'done': {
        q = t('All done — you’re checked in! Your **Stay Pass** has your door code, key box and Wi-Fi, and everything else about your stay.',
              'เรียบร้อยแล้วค่ะ เช็คอินสำเร็จ! รหัสประตู กล่องกุญแจ Wi-Fi และข้อมูลการเข้าพักทั้งหมดอยู่ใน **Stay Pass** ค่ะ',
              '全部完成，您已成功入住！门锁密码、钥匙盒、Wi-Fi 及所有入住信息都在您的 **Stay Pass** 中。')
        if (passToken) {
          // Dates only where they are known for certain: after coming back
          // from paying, the walk-in's own dates are not in this page any more.
          const unitName = stay?.unitLabel || found?.unitLabel || pickedRooms[0]?.label || pickedUnit?.label || ''
          const dates = found ? `${fmtD(found.checkIn)} → ${fmtD(found.checkOut)}`
            : (pickedUnit || pickedRooms.length) ? `${fmtD(from)} → ${fmtD(to)}` : ''
          card = (
            <Bot bare>
              <PassCard href={passUrl(passToken)} eyebrow="STAY PASS"
                title={unitName || t('Your stay', 'การเข้าพักของท่าน', '您的住宿')}
                sub={[dates, doneRef || found?.ref].filter(Boolean).join(' · ')}
                tiles={[
                  { k: t('Door code', 'รหัสประตู', '门锁密码'), v: '••••••', mono: true },
                  { k: 'Wi-Fi', v: t('Tap to see', 'แตะเพื่อดู', '点击查看') },
                ]} />
            </Bot>
          )
        }
        action = passToken
          // A new tab: the guest keeps the chat to come back to, and the pass
          // is a page worth keeping open (codes, Wi-Fi, check-out time).
          ? <ActionButton href={passUrl(passToken)} newTab>{t('Open my Stay Pass', 'เปิด Stay Pass', '打开我的 Stay Pass')}</ActionButton>
          : <ActionButton onClick={() => setChatOn(false)}>{t('Show my codes', 'ดูรหัสเข้าพัก', '查看我的密码')}</ActionButton>
        break
      }
    }

    // Five stages either way; the bar under the header shows which one.
    const STAGE: Partial<Record<CStep, number>> = flow === 'walkin'
      ? { when: 1, nights: 1, people: 2, pick: 2, summary: 2, idtype: 3, photo: 3, check: 3, phone: 4, email: 4, book: 4, rules: 5, pay: 5, paywait: 5, done: 5 }
      : { ref: 1, name: 1, arrival: 1, confirm: 1, last4: 1, count: 2, idtype: 2, photo: 2, check: 2, phone: 3, email: 3, rules: 4, pay: 5, paywait: 5, done: 5 }
    const stage = cStep === 'start' ? 0 : STAGE[cStep] ?? 0
    const flowName = flow === 'walkin' ? t('Booking a stay', 'จองห้องพัก', '预订住宿') : t('Check-in', 'เช็คอิน', '入住')
    const role = cStep === 'start'
      ? t('Online · answers right away, 24/7', 'ออนไลน์ · ตอบทันที 24 ชม.', '在线 · 24 小时即时回复')
      : cStep === 'done' ? `${flowName} · ${t('done', 'เสร็จแล้ว', '已完成')}`
      : stage ? `${flowName} · ${t(`step ${stage}/5`, `ขั้น ${stage}/5`, `第 ${stage}/5 步`)}` : flowName
    // While the money is being confirmed there is no form to fall back to that
    // would not send the guest to the payment page a second time.
    const formOk = cStep !== 'paywait'

    /**
     * Something typed where the step offers buttons. A number answers the
     * number questions — any number, not only the ones with a button ("10
     * nights"). Text that names one button presses it. Anything else is a
     * question for Sasani.
     */
    const typedAnswer = (v: string): boolean => {
      const num = /^\s*(\d{1,2})(\s*\D{0,16})?\s*$/.exec(v)
      if (num) {
        const n = Number(num[1])
        if (cStep === 'nights' && n >= 1 && n <= 30) { setError(''); said(q, v); setNights(n); setCStep('people'); return true }
        if (cStep === 'people' && n >= 1 && n <= 20) {
          setError(''); said(q, v); setGuests(n)
          void loadUnits().then(list => afterPeople(list, n))
          return true
        }
        if (cStep === 'count' && n >= guestMin && n <= guestMax) { setError(''); said(q, v); setGuestTotal(n); setCGuest(0); setCStep('idtype'); return true }
      }
      if (cStep === 'when') {
        const stay = parseStay(v)
        if (stay) { setError(''); said(q, v); setFrom(stay.from); setNights(stay.nights); setCStep('people'); return true }
      }
      const norm = (x: string) => x.normalize().toLowerCase().replace(/\s+/g, ' ').trim()
      const tv = norm(v)
      const hits = (replies ?? []).filter(r => !r.disabled && (norm(r.label) === tv || (tv.length >= 2 && norm(r.label).startsWith(tv))))
      if (hits.length === 1) { hits[0].onClick(); return true }
      if (cStep === 'start') { routeTyped(v); return true }
      if (sasani.enabled) { void askSasani(v); return true }
      setError(t('Please choose one of the options above.', 'กรุณาเลือกจากตัวเลือกด้านบนนะคะ', '请从上方选项中选择。'))
      return false
    }
    const box = input ?? {
      placeholder: replies
        ? t('Type an answer or a question…', 'พิมพ์คำตอบ หรือคำถาม…', '输入回答或问题…')
        : t('Type a question…', 'พิมพ์คำถาม…', '输入问题…'),
      onSend: typedAnswer,
    }
    return (
      <ChatFrame
        name={t('Sasani', 'ซาซานิ', 'Sasani')} role={role} live={cStep === 'start'}
        formLabel={formOk ? t('Use the form', 'ใช้แบบฟอร์ม', '使用表单') : undefined}
        onForm={formOk ? () => { setError(''); setPreferForm(true); setChatOn(false); if (cStep === 'start') setScreen('landing') } : undefined}
        footer={
          // Always there, like any chat. It only jumps into focus where a
          // typed answer is what the step wants: on a phone the keyboard would
          // otherwise cover the buttons on every other step.
          <>
            <Composer value={chatDraft} onChange={setChatDraft} placeholder={box.placeholder} sendLabel={t('Send', 'ส่ง', '发送')}
              disabled={busy || asking || cStep === 'paywait'} type={box.type} inputMode={box.inputMode} mono={box.mono} autoFocus={!!input}
              onSend={() => { const v = chatDraft.trim(); if (v && box.onSend(v)) setChatDraft('') }} />
            {/* On the welcome, which is now the landing page: the form is one
                tap away for whoever prefers it. */}
            {cStep === 'start' && (
              <div style={{ textAlign: 'center', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 8, lineHeight: 1.6 }}>
                {t('Prefer a form?', 'ถนัดแบบฟอร์มมากกว่า?', '更喜欢填写表单？')}{' '}
                <button type="button" style={FORM_LINK}
                  onClick={() => { setError(''); setPreferForm(true); setChatOn(false); setFlow('checkin'); setScreen('find') }}>
                  {t('Check in with the form', 'เช็คอินด้วยแบบฟอร์ม', '用表单办理入住')}</button>
                {' · '}
                <button type="button" style={FORM_LINK}
                  onClick={() => { setError(''); setPreferForm(true); setChatOn(false); setFlow('walkin'); setScreen('wDates') }}>
                  {t('Book with the form', 'จองด้วยแบบฟอร์ม', '用表单预订')}</button>
              </div>
            )}
          </>
        }
        scrollKey={`${chatLog.length}|${cStep}|${k}|${busy}|${asking}|${error}|${chatGuest(k).scanning}|${cEdit}`}
        progress={stage ? { step: cStep === 'done' ? 5 : stage, total: 5 } : null}
        top={<TopBar url={urlFor()} lang={lang} onLang={setLang} />}>
        {chatLog.map((m, i) => m.who === 'bot'
          ? (
            <React.Fragment key={i}>
              <Bot animate={false} avatar={i === 0 || chatLog[i - 1].who !== 'bot'}><TypedRich text={m.text} token={m} /></Bot>
              {m.rooms && (
                <Bot bare animate={false}>
                  <RoomCards lang={lang}
                    rooms={cardsFromSasani(m.rooms, lang, t('Book this room', 'จองห้องนี้', '预订此房'), (unit, name) => bookFromCard(m.rooms!, unit, name))} />
                </Bot>
              )}
            </React.Fragment>
          )
          : <Me key={i}>{m.text}</Me>)}
        {pre}
        {q && showQ && <Bot avatar={firstAv && !pre}><TypedRich text={q} token={`q:${q}`} /></Bot>}
        {card}
        {error && !busy && !asking && <Bot err>{error}</Bot>}
        {/* While anything is being read or saved, Sasani says what she is
            doing — the owner asked that the guest is never left looking at a
            silent wait. A question asked mid-flow (asking) is her reading it and
            looking up the answer; the answer then types itself out. */}
        {typing && <Typing label={
          asking ? t('Sasani is reading your question and checking for you…', 'ซาซานิกำลังอ่านคำถามและเช็คข้อมูลให้นะคะ…', 'Sasani 正在阅读您的问题并为您查询…')
          : cStep === 'paywait' ? t('Sasani is checking your payment…', 'ซาซานิกำลังตรวจสอบการชำระเงินให้นะคะ…', 'Sasani 正在确认您的付款…')
          : busyFor === 'find' ? t('Sasani is finding your booking…', 'ซาซานิกำลังค้นหาการจองของท่านนะคะ…', 'Sasani 正在查找您的预订…')
          : busyFor === 'units' ? t('Sasani is checking what’s free…', 'ซาซานิกำลังเช็คห้องว่างให้นะคะ…', 'Sasani 正在查询空房…')
          : busyFor === 'book' ? t('Sasani is making your booking…', 'ซาซานิกำลังทำการจองให้นะคะ…', 'Sasani 正在为您预订…')
          : busyFor === 'pay' ? t('Sasani is getting your payment ready…', 'ซาซานิกำลังเตรียมยอดชำระให้นะคะ…', 'Sasani 正在准备付款…')
          : busyFor === 'checkin' ? t('Sasani is completing your check-in and door code…', 'ซาซานิกำลังบันทึกการเช็คอินและออกรหัสประตูให้นะคะ…', 'Sasani 正在完成入住并生成门锁密码…')
          : t('Sasani is typing…', 'ซาซานิกำลังพิมพ์…', 'Sasani 正在输入…')} />}
        {replies && !typing && !hideReplies && <Replies items={shownReplies ?? replies} />}
        {action && !busy && !asking && <div className="s-in" style={{ flex: 'none', paddingLeft: 34 }}>{action}</div>}
      </ChatFrame>
    )
  }

  // ════════ SCREENS ════════

  // An email link, for the moment it takes to learn whether Sasani is on —
  // rather than flashing the form and then swapping it for the chat.
  if (linkRef) {
    return (
      <>
        <TopBar url="sann.stay" lang={lang} onLang={setLang} />
        <Body style={{ justifyContent: 'center', alignItems: 'center' }}>
          <Sub>{t('Opening your booking…', 'กำลังเปิดการจองของท่าน…', '正在打开您的预订…')}</Sub>
        </Body>
      </>
    )
  }

  if (chatOn && screen !== 'lang') return guidedChat()

  // 0 · Language picker
  if (screen === 'lang') {
    return (
      <>
        <TopBar url="sann.stay" lang={lang} onLang={setLang} />
        <Body style={{ justifyContent: 'center', gap: 20, padding: '32px 24px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/logo.png" alt="SANN" style={{ height: 30, width: 'auto', display: 'block' }} />
            <div style={{ ...mono, fontSize: 'var(--fs-micro)', letterSpacing: '.28em', color: 'var(--sann-muted)', textAlign: 'center' }}>THUNGSAO&nbsp;HOSTEL</div>
          </div>
          <div style={{ ...serif, fontSize: 'var(--fs-display)', lineHeight: 1.08, textAlign: 'center', marginTop: 10 }}>
            เลือกภาษา<br /><span style={{ color: 'var(--sann-muted)' }}>Choose your language</span>
            <br /><span style={{ color: 'var(--sann-muted)' }}>选择语言</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
            <button onClick={() => { setLang('TH'); setLangPicked(true); setScreen('landing'); setIdType('thai'); setG(prev => ({ ...prev, nationality: 'THA' })) }}
              style={{ display: 'flex', alignItems: 'center', gap: 14, padding: 18, borderRadius: 'var(--r-lg)', background: 'var(--sann-terracotta)', border: 0, cursor: 'pointer', textAlign: 'left', color: '#fff', boxShadow: '0 10px 24px -10px rgba(178,61,29,.6)' }}>
              <div style={{ width: 44, height: 44, borderRadius: 12, background: 'rgba(255,255,255,.18)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>🇹🇭</div>
              <div style={{ flex: 1 }}><div style={{ fontSize: 'var(--fs-heading)', fontWeight: 500 }}>ภาษาไทย</div><div style={{ fontSize: 'var(--fs-caption)', opacity: .85 }}>ดำเนินการต่อเป็นภาษาไทย</div></div>
              <Ico.ArrowR size={20} color="#fff" />
            </button>
            <button onClick={() => { setLang('EN'); setLangPicked(true); setScreen('landing'); setIdType('foreign') }}
              style={{ display: 'flex', alignItems: 'center', gap: 14, padding: 18, borderRadius: 'var(--r-lg)', background: 'var(--sann-card)', border: '1px solid var(--sann-line)', cursor: 'pointer', textAlign: 'left' }}>
              <div style={{ width: 44, height: 44, borderRadius: 12, background: 'var(--sann-bg-2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>🇬🇧</div>
              <div style={{ flex: 1 }}><div style={{ fontSize: 'var(--fs-heading)', fontWeight: 500 }}>English</div><div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>Continue in English</div></div>
              <Ico.ArrowR size={20} color="var(--sann-muted)" />
            </button>
            {/* Chinese sits with English, not under it: a guest arriving from
                the mainland is choosing a language, not opting out of the
                default one. Picking it also presets the foreign-passport path,
                the same way the Thai button presets the ID-card one. */}
            <button onClick={() => { setLang('ZH'); setLangPicked(true); setScreen('landing'); setIdType('foreign') }}
              style={{ display: 'flex', alignItems: 'center', gap: 14, padding: 18, borderRadius: 'var(--r-lg)', background: 'var(--sann-card)', border: '1px solid var(--sann-line)', cursor: 'pointer', textAlign: 'left' }}>
              <div style={{ width: 44, height: 44, borderRadius: 12, background: 'var(--sann-bg-2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>🇨🇳</div>
              <div style={{ flex: 1 }}><div style={{ fontSize: 'var(--fs-heading)', fontWeight: 500 }}>中文</div><div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>以中文继续</div></div>
              <Ico.ArrowR size={20} color="var(--sann-muted)" />
            </button>
          </div>
        </Body>
      </>
    )
  }

  // 1 · Landing
  if (screen === 'landing') {
    const formCheckin = () => { setFlow('checkin'); setScreen('find'); setError('') }
    const formWalkin = () => { setFlow('walkin'); setScreen('wDates'); setError('') }
    const heroBtn =(img: string, icon: React.ReactNode, tag: string, label: string, onClick: () => void) => (
      <button onClick={onClick} style={{ position: 'relative', padding: 0, border: 0, borderRadius: 'var(--r-lg)', overflow: 'hidden', cursor: 'pointer', textAlign: 'left', boxShadow: 'var(--shadow-md)', width: '100%' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={img} alt="" style={{ width: '100%', height: 150, objectFit: 'cover', display: 'block' }} />
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(20,12,8,0) 30%, rgba(20,12,8,.72) 100%)' }} />
        <div style={{ position: 'absolute', left: 18, right: 18, bottom: 16, color: '#F8F6F2' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>{icon}<span style={{ fontSize: 'var(--fs-caption)', opacity: .85 }}>{tag}</span></div>
          <div style={{ ...serif, fontSize: 'var(--fs-display-sm)', lineHeight: 1.05 }}>{label}</div>
        </div>
        <div style={{ position: 'absolute', top: 14, right: 14, width: 34, height: 34, borderRadius: '50%', background: 'rgba(255,255,255,.95)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Ico.ArrowR size={18} color="var(--sann-terracotta)" />
        </div>
      </button>
    )
    return (
      <>
        <TopBar url={urlFor()} lang={lang} onLang={setLang} busy={busy} />
        <Body style={{ gap: 18, padding: '24px 20px' }}>
          <div>
            <Eyebrow>{t('Sawadee · Welcome', 'สวัสดี · ยินดีต้อนรับ')}</Eyebrow>
            <Title size={32}>{t('Welcome to', 'ยินดีต้อนรับสู่')} <i>Sann</i>.</Title>
            <Sub>{t('How may we assist you today?', 'กรุณาเลือกบริการที่ต้องการ')}</Sub>
          </div>
          {/* With Sasani on, the two big buttons start the same steps in her
              chat — the scripted check-in and walk-in, not a model's guess —
              and the form is one line under them for whoever prefers it. A
              week with her switched on had seen no check-in through the chat:
              these buttons, the first thing on the page, went to the form. */}
          {heroBtn('/images/stay/hero-room.jpg', <Ico.Ticket size={16} color="#fff" />, t('Have a reservation', 'มีการจองแล้ว'), t('Check in', 'เช็คอิน'),
            sasani.enabled && !preferForm ? () => startChatWith(t('Check in', 'เช็คอิน', '办理入住')) : formCheckin)}
          {heroBtn('/images/stay/hero-room.jpg', <Ico.Walk size={16} color="#fff" />, t('No booking yet', 'ยังไม่มีการจอง'), t('Walk-in · book now', 'วอล์กอิน · จองเลย'),
            sasani.enabled && !preferForm ? () => startChatWith(t('Book a room', 'จองห้องพัก', '预订房间')) : formWalkin)}
          {sasani.enabled && !preferForm && (
            <div style={{ textAlign: 'center', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: -6, lineHeight: 1.7 }}>
              {t('Prefer a form?', 'ถนัดแบบฟอร์มมากกว่า?', '更喜欢填写表单？')}{' '}
              <button type="button" onClick={formCheckin} style={FORM_LINK}>{t('Check in with the form', 'เช็คอินด้วยแบบฟอร์ม', '用表单办理入住')}</button>
              {' · '}
              <button type="button" onClick={formWalkin} style={FORM_LINK}>{t('Book with the form', 'จองด้วยแบบฟอร์ม', '用表单预订')}</button>
            </div>
          )}
          {/* Sasani's ask box: type a booking number, "check in", "a bed
              tonight" or a question, and the chat opens already answering it. */}
          {sasani.enabled && (
            <div style={{ marginTop: 34 }}>
              <Composer hero autoFocus={false} value={landingDraft} onChange={setLandingDraft}
                placeholder={t('Want Sasani… to check you in, or to book you a room?', 'ให้ซาซานิ...ช่วยเช็คอินหรือให้ช่วยจองห้องให้ไหม ?', '需要 Sasani……帮您办理入住，还是帮您预订房间？')}
                sendLabel={t('Send', 'ส่ง', '发送')}
                onSend={() => { startChatWith(landingDraft); setLandingDraft('') }} onEmpty={startChat} />
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center', marginTop: 10 }}>
                {[t('Check in', 'เช็คอิน', '办理入住'), t('Book a room', 'จองห้องพัก', '预订房间'), t('Is there parking?', 'จอดรถได้ไหม', '可以停车吗？')].map(c => (
                  <button key={c} type="button" onClick={() => startChatWith(c)}
                    style={{ border: '1px solid var(--sann-line)', background: 'var(--sann-card)', borderRadius: 999, padding: '6px 12px', fontSize: 'var(--fs-caption)', cursor: 'pointer', color: 'var(--sann-ink)', fontFamily: 'inherit' }}>
                    {c}
                  </button>
                ))}
              </div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', textAlign: 'center', marginTop: 8 }}>
                {t('Sasani (AI) checks free rooms, checks you in and books — right here.', 'ซาซานิ (AI) เช็คห้องว่าง เช็คอิน และจองให้ในแชทนี้', 'Sasani（AI）可在此查询空房、办理入住和预订。')}
              </div>
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
            {/* A browser cannot join a network for you — no such API exists —
                so the next best thing is one tap to copy the password. */}
            <button onClick={() => setWifiOpen(v => !v)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 999, background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', fontSize: 'var(--fs-caption)', fontWeight: 500, color: 'var(--sann-ink)', cursor: 'pointer', fontFamily: 'inherit' }}>
              <Ico.Wifi size={13} color="var(--sann-muted)" />{wifi?.ssid ?? 'Wi-Fi'}
            </button>
            <a href={WA} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 999, background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', fontSize: 'var(--fs-caption)', fontWeight: 500, color: 'var(--sann-ink)', textDecoration: 'none' }}>
              <Ico.Help size={13} color="var(--sann-muted)" />{t('Need assistance?', 'ติดต่อเจ้าหน้าที่')}
            </a>
          </div>
          {wifiOpen && wifi?.ssid && (
            <div style={{ ...cardS, padding: 16, display: 'flex', flexDirection: 'column', gap: 12, marginTop: 10 }}>
              <div>
                <Eyebrow>{t('Network', 'ชื่อเครือข่าย')}</Eyebrow>
                <div style={{ ...mono, fontSize: 'var(--fs-heading)', fontWeight: 600, marginTop: 2 }}>{wifi.ssid}</div>
              </div>
              {wifi.password && (
                <div>
                  <Eyebrow>{t('Password', 'รหัสผ่าน')}</Eyebrow>
                  <div style={{ ...mono, fontSize: 'var(--fs-title)', fontWeight: 700, marginTop: 2, color: 'var(--sann-terracotta)', letterSpacing: '.5px' }}>{wifi.password}</div>
                </div>
              )}
              {wifi.password && (
                <Btn primary onClick={() => {
                  void navigator.clipboard?.writeText(wifi.password ?? '')
                  setWifiCopied(true); setTimeout(() => setWifiCopied(false), 2000)
                }}>
                  {wifiCopied
                    ? <>{t('Password copied', 'คัดลอกรหัสผ่านแล้ว')} <Ico.Check size={17} color="#fff" /></>
                    : t('Copy password', 'คัดลอกรหัสผ่าน')}
                </Btn>
              )}
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.6 }}>
                {wifi.password
                  ? t('Then open your Wi-Fi settings, choose this network and paste the password.',
                      'จากนั้นเปิดหน้าตั้งค่า Wi-Fi ของเครื่อง เลือกเครือข่ายนี้ แล้ววางรหัสผ่าน')
                  : t('Open your Wi-Fi settings and choose this network.',
                      'เปิดหน้าตั้งค่า Wi-Fi ของเครื่อง แล้วเลือกเครือข่ายนี้')}
              </div>
            </div>
          )}
        </Body>
        <SasaniChat s={sasani} lang={lang} help={WA} fab={false} />
      </>
    )
  }

  // ── CHECK-IN 1/4 · Find booking ──
  if (screen === 'find') {
    return (
      <>
        <TopBar url={urlFor()} lang={lang} onLang={setLang} busy={busy} />
        <Progress flow={t('Check-in', 'เช็คอิน')} step={1} total={4} lang={lang} />
        <Body>
          <div>
            <Title>{t('Find your', 'ค้นหา')} <i>{t('booking', 'การจอง')}</i></Title>
            <Sub>{t('Enter your booking number, or find it with your name and arrival date.', 'กรอกหมายเลขการจอง หรือค้นหาด้วยชื่อและวันที่เข้าพัก')}</Sub>
          </div>
          <ErrBanner msg={error} />
          {!byName ? (
            <>
              <Field label={t('Booking number', 'หมายเลขการจอง')} icon={Ico.Ticket} value={findRef} onChange={v => setFindRef(v.toUpperCase())} placeholder="SANN00021 / HMRCXHXC2A" isMono ok={!!findRef.trim()} />
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: -4, lineHeight: 1.5 }}>
                {t('Our SANN number, or the confirmation code from Booking.com / Airbnb. Booked on Trip.com or Agoda? Use your name and arrival date below — their number is different from ours.',
                   'เลข SANN ของเรา หรือรหัสยืนยันจาก Booking.com / Airbnb · หากจองผ่าน Trip.com หรือ Agoda กรุณาใช้ชื่อและวันที่เข้าพักด้านล่าง เพราะเลขที่ท่านได้รับเป็นคนละเลขกับที่โรงแรมได้รับ')}
              </div>
            </>
          ) : (
            <>
              <Field label={t('Full name', 'ชื่อ-นามสกุล')} icon={Ico.User} value={findName} onChange={setFindName} placeholder={t('Name used for the booking', 'ชื่อที่ใช้ในการจอง')} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                <Eyebrow>{t('Arrival date', 'วันที่เข้าพัก')}</Eyebrow>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderRadius: 'var(--r-md)', background: 'var(--sann-card)', border: '1px solid var(--sann-line)' }}>
                  <Ico.Calendar size={18} color="var(--sann-muted)" />
                  <input type="date" value={findArrival} onChange={e => setFindArrival(e.target.value)}
                    style={{ flex: 1, fontSize: 'var(--fs-heading)' /* iOS zooms a focused input under 16px */, border: 'none', outline: 'none', background: 'transparent', fontFamily: 'var(--ff-sans)', color: 'var(--sann-ink)', minWidth: 0 }} />
                </div>
              </div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: -4, lineHeight: 1.5 }}>
                {t('The name exactly as it appears on your booking.', 'กรุณากรอกชื่อตามที่ปรากฏในการจองของท่าน')}
              </div>
            </>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>
            <div style={{ height: 1, background: 'var(--sann-line)', flex: 1 }} />{t('or', 'หรือ')}<div style={{ height: 1, background: 'var(--sann-line)', flex: 1 }} />
          </div>
          <button onClick={() => { setByName(!byName); setError('') }}
            style={{ display: 'flex', alignItems: 'center', gap: 14, padding: 16, borderRadius: 'var(--r-md)', background: 'var(--sann-card)', border: '1px solid var(--sann-line)', cursor: 'pointer', textAlign: 'left' }}>
            <div style={{ width: 42, height: 42, borderRadius: 11, background: 'var(--sann-bg-2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {byName ? <Ico.Ticket size={20} color="var(--sann-terracotta)" /> : <Ico.User size={20} color="var(--sann-terracotta)" />}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>{byName ? t('Use booking number', 'ใช้หมายเลขการจอง') : t('Find by name + arrival date', 'ค้นหาด้วยชื่อ + วันที่เข้าพัก')}</div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{byName ? t('e.g. SANN00021', 'เช่น SANN00021') : t('For Trip.com / Agoda bookings', 'สำหรับการจองผ่าน Trip.com / Agoda')}</div>
            </div>
            <Ico.ArrowR size={18} color="var(--sann-muted)" />
          </button>
        </Body>
        <CTA>
          <Btn ghost flex={0} onClick={() => setScreen('landing')}>{t('Back', 'ย้อนกลับ')}</Btn>
          <Btn primary flex={2} disabled={busy} onClick={() => void doFind()}>{busy ? <><SannSpinner light size={16} /> {t('Searching…', 'กำลังค้นหา…')}</> : <>{t('Continue', 'ดำเนินการต่อ')} <Ico.ArrowR size={18} color="#fff" /></>}</Btn>
        </CTA>
      </>
    )
  }

  // ── CHECK-IN 2/4 · Confirm ──
  if (screen === 'confirm' && found) {
    const otaName = found.bookingSource ? OTA_NAMES[found.bookingSource] ?? null : null
    // paid_online = the guest paid the OTA; the money reaches us on their payout
    // cycle, but there is nothing for the guest to settle at check-in.
    const paid = found.paymentStatus === 'paid' || found.paymentStatus === 'paid_online' || !!otaName
    return (
      <>
        <TopBar url={urlFor()} lang={lang} onLang={setLang} busy={busy} />
        <Progress flow={t('Check-in', 'เช็คอิน')} step={2} total={4} lang={lang} />
        <Body>
          <div>
            <Title>{t('Confirm your', 'ยืนยัน')} <i>{t('booking', 'การจอง')}</i></Title>
            <Sub>{t('Please review your stay details before continuing.', 'กรุณาตรวจสอบรายละเอียดการเข้าพักของท่านก่อนดำเนินการต่อ')}</Sub>
          </div>
          <ErrBanner msg={error} />
          {found.checkedIn && (
            <div style={{ ...cardS, padding: 16, display: 'flex', flexDirection: 'column', gap: 12, background: 'var(--sann-bg-2)' }}>
              <div style={{ display: 'flex', gap: 11, alignItems: 'center' }}>
                <div style={{ width: 30, height: 30, borderRadius: '50%', background: 'var(--sann-success)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Ico.Check size={17} color="#fff" />
                </div>
                <div style={{ fontSize: 'var(--fs-caption)', lineHeight: 1.6 }}>
                  {t('You are already checked in — no need to fill anything in again.',
                     'ท่านเช็คอินเรียบร้อยแล้ว ไม่ต้องกรอกข้อมูลใหม่')}
                </div>
              </div>
              {/* Codes are only reshown to someone who can name the document they
                  registered with — a name and a date are not proof of identity. */}
              <Field label={t('Last 4 of your ID / passport', 'เลข 4 ตัวท้ายบัตรประชาชน/พาสปอร์ต')}
                icon={Ico.Card} value={idLast4} onChange={v => setIdLast4(v.toUpperCase().slice(0, 4))}
                isMono placeholder="••••" ok={idLast4.trim().length === 4} />
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.55 }}>
                {t('The document you uploaded at check-in — this keeps your door code private.',
                   'เอกสารที่ท่านใช้ตอนเช็คอิน — เพื่อความปลอดภัยของรหัสเข้าห้องพักของท่าน')}
              </div>
            </div>
          )}
          <div style={{ ...cardS, padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ ...mono, fontSize: 'var(--fs-heading)' }}>{found.ref}</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 999, background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', fontSize: 'var(--fs-caption)', fontWeight: 500, color: paid ? 'var(--sann-success)' : 'var(--sann-warning)' }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'currentColor' }} />
                {paid ? t('Paid', 'ชำระแล้ว') : t('Payment due', 'รอชำระ')}
              </span>
            </div>
            <div style={{ height: 1, background: 'var(--sann-line)' }} />
            {found.guestName && <Row k={t('Guest name', 'ชื่อผู้จอง')} v={found.guestName} />}
            <Row k={t('Check-in', 'เช็คอิน')} v={`${fmtD(found.checkIn)} · ${t(`from ${ciTime}`, `ตั้งแต่ ${ciTime} น.`, `${ciTime} 起`)}`} />
            <Row k={t('Check-out', 'เช็คเอาต์')} v={`${fmtD(found.checkOut)} · ${t(`by ${coTime}`, `ภายใน ${coTime} น.`, `${coTime} 前`)}`} />
            <div style={{ height: 1, background: 'var(--sann-line)' }} />
            {/* One OTA confirmation number often covers several beds — show them
                all, so the guest can see nothing is missing before continuing. */}
            {(found.units?.length ?? 0) > 1 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                  {t(`This reservation covers ${found.units!.length} units`, `การจองนี้มีทั้งหมด ${found.units!.length} รายการ`, `本次预订包含 ${found.units!.length} 个单元`)}
                </div>
                {found.units!.map(u => (
                  <div key={u.bookingId} style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, padding: '8px 10px', background: 'var(--sann-bg-2)', borderRadius: 'var(--r-sm)' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 'var(--fs-small)', fontWeight: 600, color: 'var(--sann-ink)' }}>{u.guestName ?? '—'}</div>
                      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{u.unitLabel}</div>
                    </div>
                    <span style={{ ...mono, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', flexShrink: 0 }}>{u.ref}</span>
                  </div>
                ))}
              </div>
            ) : (
              <Row k={t('Room / bed', 'ห้อง/เตียง')} v={found.unitLabel} />
            )}
            {otaName ? (
              <>
                <Row k={t('Booked via', 'จองผ่าน')} v={otaName} />
                {found.otaReservationNumber && (
                  <Row k={t('Confirmation no.', 'เลขที่ยืนยัน')} v={found.otaReservationNumber} isMono />
                )}
              </>
            ) : (
              <Row k={t('Total', 'ยอดรวม')} v={THB(found.groupTotal ?? found.total)} isMono />
            )}
          </div>
          <div style={{ ...cardS, padding: 16, display: 'flex', alignItems: 'center', gap: 12, background: 'var(--sann-bg-2)' }}>
            <div style={{ width: 34, height: 34, borderRadius: 9, background: 'var(--sann-terracotta-soft)', color: 'var(--sann-terracotta)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Ico.Spark size={17} /></div>
            <div style={{ flex: 1, fontSize: 'var(--fs-caption)' }}>
              {otaName
                ? <>{t(`Paid through ${otaName} — nothing to pay on arrival.`, `ชำระผ่าน ${otaName} เรียบร้อยแล้ว — ไม่มียอดต้องชำระที่นี่`, `已通过 ${otaName} 支付 —— 入住时无需付款。`)}</>
                : <><b>{t('Balance due', 'ยอดค้างชำระ')}:</b> {paid ? `฿ 0.00 — ${t('fully paid', 'ชำระครบถ้วนแล้ว')}` : `${THB(found.total)} — ${t('payable at the final step', 'ชำระในขั้นตอนสุดท้าย')}`}</>}
            </div>
          </div>
        </Body>
        <CTA>
          <Btn onClick={() => setScreen('find')}>{t('Back', 'ย้อนกลับ')}</Btn>
          {found.checkedIn
            ? <Btn primary flex={2} disabled={busy || idLast4.trim().length < 4}
                onClick={() => { setError(''); void doPay(bookingIds, true) }}>
                {t('View my codes', 'ดูรหัสเข้าพัก')} <Ico.ArrowR size={18} color="#fff" />
              </Btn>
            : <Btn primary flex={2} onClick={() => { setScreen('details'); setError('') }}>
                {t('Confirm & continue', 'ยืนยันและดำเนินการต่อ')} <Ico.ArrowR size={18} color="#fff" />
              </Btn>}
        </CTA>
      </>
    )
  }

  // ── CHECK-IN 3/4 · Identity verification ──
  if (screen === 'details') {
    return (
      <>
        <TopBar url={urlFor()} lang={lang} onLang={setLang} busy={busy} />
        <Progress flow={t('Check-in', 'เช็คอิน')} step={3} total={4} lang={lang} />
        <Body>
          <div>
            <Title>{t('Identity', 'ตรวจสอบ')} <i>{t('verification', 'เอกสาร')}</i></Title>
            <Sub>{t('Please photograph the passport or ID card of everyone staying.',
                    'กรุณาถ่ายภาพหนังสือเดินทางหรือบัตรประชาชนของผู้เข้าพักทุกท่าน',
                    '请为每位入住者拍摄护照或身份证照片')}</Sub>
          </div>
          <IdNotice lang={lang} />
          <ErrBanner msg={error} />
          {/* The OTA fills the party size in for the guest and it is often wrong,
              so the number of registrations is confirmed here — and the forms
              below follow it exactly. Fixed when the units decide it (one dorm
              bed = one person), adjustable when a room can sleep more. */}
          <div style={{ ...cardS, padding: 16, background: 'var(--sann-bg-2)', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <Eyebrow>{t('Guests staying', 'จำนวนผู้เข้าพัก')}</Eyebrow>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3, lineHeight: 1.5 }}>
                  {guestMax > guestMin
                    ? t('How many people are staying on this reservation?', 'การจองนี้มีผู้เข้าพักกี่ท่าน')
                    : t('Every guest must be registered.', 'ต้องลงทะเบียนผู้เข้าพักทุกท่าน')}
                </div>
              </div>
              {guestMax > guestMin ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                  {/* Functional updates: two quick taps must move two steps, not
                      both compute from the same rendered value. */}
                  <Stepper sign="−" disabled={guestCount <= guestMin}
                    onClick={() => setGuestTotal(v => clampGuests((v ?? guestDefault) - 1))} />
                  <div style={{ ...mono, fontSize: 'var(--fs-title)', fontWeight: 700, minWidth: 26, textAlign: 'center' }}>{guestCount}</div>
                  <Stepper sign="+" disabled={guestCount >= guestMax}
                    onClick={() => setGuestTotal(v => clampGuests((v ?? guestDefault) + 1))} />
                </div>
              ) : (
                <div style={{ ...mono, fontSize: 'var(--fs-title)', fontWeight: 700, flexShrink: 0 }}>{guestCount}</div>
              )}
            </div>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.6, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <Ico.Users size={15} color="var(--sann-terracotta)" />
              <span>
                {t(`Thai immigration (TM-30) requires every guest to be registered — ${guestCount} ${guestCount === 1 ? 'form' : 'forms'} below.`,
                   `ตามข้อกำหนด ตม.30 ต้องลงทะเบียนผู้เข้าพักทุกท่าน — กรอกข้อมูล ${guestCount} ท่านด้านล่าง`, `泰国移民局（TM-30）要求登记每一位客人 —— 下方共 ${guestCount} 份表格。`)}
              </span>
            </div>
          </div>
          {regSlots.length > 1 && <Eyebrow>{guestHeading(1)}</Eyebrow>}
          {detailFields}
          {extraGuests.map((eg, i) => (
            <GuestBlock key={i} index={i + 1} value={eg} lang={lang} ocrEnabled={ocrEnabled}
              label={guestHeading(i + 2)}
              onChange={patch => setExtraGuests(prev => prev.map((x, n) => n === i ? { ...x, ...patch } : x))} />
          ))}
        </Body>
        <CTA>
          <Btn onClick={() => setScreen('confirm')}>{t('Back', 'ย้อนกลับ')}</Btn>
          <Btn primary flex={2} disabled={anyScanning} onClick={() => {
            if (anyScanning) return
            setError('')
            if (!g.full_name.trim()) { setError(t('Please enter the guest name', 'กรุณากรอกชื่อผู้เข้าพัก')); return }
            if (extraGuests.some(eg => !eg.full_name.trim())) {
              setError(t('Please enter every guest’s full name', 'กรุณากรอกชื่อ-นามสกุลของผู้เข้าพักทุกท่าน')); return
            }
            const miss = missingContact()
            if (miss) { setError(miss); return }
            const missPhoto = missingIdPhoto()
            if (missPhoto) { setError(missPhoto); return }
            const missSex = missingSexDob()
            if (missSex) { setError(missSex); return }
            if (blockForeignNonPassport()) return
            if (blockDuplicateId()) return
            setScreen('sign')
          }}>{anyScanning ? readingLabel : <>{t('Continue', 'ดำเนินการต่อ')} <Ico.ArrowR size={18} color="#fff" /></>}</Btn>
        </CTA>
      </>
    )
  }

  // ── WALK-IN 1/5 · Dates + guests ──
  if (screen === 'wDates') {
    return (
      <>
        <TopBar url={urlFor()} lang={lang} onLang={setLang} busy={busy} />
        <Progress flow={t('Walk-in', 'วอล์กอิน')} step={1} total={6} lang={lang} />
        <Body>
          <div>
            <Title>{t('Plan your', 'ระยะเวลา')} <i>{t('stay', 'เข้าพัก')}</i></Title>
            <Sub>{t('No reservation required — select your dates and number of guests.', 'ไม่ต้องจองล่วงหน้า กรุณาเลือกวันที่เข้าพักและจำนวนผู้เข้าพัก')}</Sub>
          </div>
          <ErrBanner msg={error} />
          <div style={{ ...cardS, padding: 18, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <Eyebrow>{t('Nights', 'จำนวนคืน')}</Eyebrow>
              <div style={{ ...mono, fontSize: 'var(--fs-display-md)', fontWeight: 600, marginTop: 4 }}>{nights}</div>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button onClick={() => setNights(n => Math.max(1, n - 1))} style={{ width: 48, height: 48, borderRadius: 12, border: '1px solid var(--sann-line)', background: 'var(--sann-card)', fontSize: 24, color: 'var(--sann-muted)', cursor: 'pointer' }}>−</button>
              <button onClick={() => setNights(n => Math.min(30, n + 1))} style={{ width: 48, height: 48, borderRadius: 12, border: 'none', background: 'var(--sann-terracotta)', color: '#fff', fontSize: 24, cursor: 'pointer' }}>+</button>
            </div>
          </div>
          <div style={{ ...cardS, padding: 18, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <Eyebrow>{t('Guests', 'จำนวนผู้เข้าพัก')}</Eyebrow>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 4 }}>
                <span style={{ ...mono, fontSize: 'var(--fs-display-md)', fontWeight: 600 }}>{guests}</span>
                <span style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>{t(guests > 1 ? 'guests' : 'guest', 'ท่าน')}</span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button onClick={() => { setGuests(n => Math.max(1, n - 1)); setPickedUnit(null); setPickedBeds([]); setPickedRooms([]); setBedQty(0) }} style={{ width: 48, height: 48, borderRadius: 12, border: '1px solid var(--sann-line)', background: 'var(--sann-card)', fontSize: 24, color: 'var(--sann-muted)', cursor: 'pointer' }}>−</button>
              <button onClick={() => { setGuests(n => Math.min(10, n + 1)); setPickedUnit(null); setPickedBeds([]); setPickedRooms([]); setBedQty(0) }} style={{ width: 48, height: 48, borderRadius: 12, border: 'none', background: 'var(--sann-terracotta)', color: '#fff', fontSize: 24, cursor: 'pointer' }}>+</button>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={{ ...cardS, padding: 16, position: 'relative' }}>
              {/* The date is OURS to render, the picker is the browser's.
                  A bare <input type="date"> prints whatever the device locale
                  says — 12/09/2026 on this phone — beside a check-out we format
                  as "อาทิตย์ 13 ก.ย.", so the two halves of one stay looked
                  like they came from different places. The real input is still
                  here, laid invisibly over the card: tapping anywhere opens the
                  native picker, and it keeps its keyboard and screen-reader
                  behaviour. Only the painted text is ours. */}
              <Eyebrow>{t('Check-in', 'เช็คอิน')}</Eyebrow>
              <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500, marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                {fmtD(from)}
                <Ico.Calendar size={14} color="var(--sann-muted)" />
              </div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{t('from 15:00', 'ตั้งแต่ 15:00 น.')}</div>
              <input type="date" value={from} min={todayISO()} onChange={e => setFrom(e.target.value)}
                aria-label={t('Check-in date', 'วันที่เช็คอิน', '入住日期')}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer', border: 'none', padding: 0, margin: 0 }} />
            </div>
            <div style={{ ...cardS, padding: 16 }}>
              <Eyebrow>{t('Check-out', 'เช็คเอาต์')}</Eyebrow>
              <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500, marginTop: 6 }}>{fmtD(to)}</div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{t(`by ${coTime}`, `ภายใน ${coTime} น.`, `${coTime} 前`)}</div>
            </div>
          </div>
          <div style={{ ...cardS, padding: 16, display: 'flex', alignItems: 'center', gap: 12, background: 'var(--sann-bg-2)' }}>
            <Ico.Users size={18} color="var(--sann-terracotta)" />
            <div style={{ flex: 1, fontSize: 'var(--fs-small)' }}>
              {t(`${guests} guest${guests > 1 ? 's' : ''} · ${nights} night${nights > 1 ? 's' : ''} · ${fmtD(from)} → ${fmtD(to)}`,
                 `${guests} ท่าน · ${nights} คืน · ${fmtD(from)} → ${fmtD(to)}`, `${guests} 位客人 · ${nights} 晚 · ${fmtD(from)} → ${fmtD(to)}`)}
            </div>
          </div>
        </Body>
        <CTA>
          <Btn ghost flex={0} onClick={() => setScreen('landing')}>{t('Back', 'ย้อนกลับ')}</Btn>
          <Btn primary flex={2} disabled={busy} onClick={loadUnits}>{busy ? <><SannSpinner light size={16} /> {t('Loading…', 'กำลังโหลด…')}</> : <>{t('Select a room', 'เลือกห้องพัก')} <Ico.ArrowR size={18} color="#fff" /></>}</Btn>
        </CTA>
        <SasaniChat s={sasani} lang={lang} help={WA} bottom={124} />
      </>
    )
  }

  // ── WALK-IN 2/5 · Pick bed(s) / room — capacity-aware ──
  if (screen === 'wBed') {
    const dorms = (units ?? []).filter(u => u.kind === 'dorm')
    const roomGroups = groupRooms((units ?? []).filter(u => u.kind === 'room'))
    const bedCount = pickedBeds.length
    const roomCount = pickedRooms.length
    // Ready when the basket has something in it and the party fits: every bed
    // and room takes one person, and the rooms hold the rest.
    const ready = basketLines > 0 && guests >= basketLines && guests <= seats
    // Bed numbers are settled the moment a dorm is picked but are not printed
    // here — see pickDorm. The guest is told what they are buying; the bed
    // number itself reaches them on the Stay Pass, once it is theirs.
    const parts = [
      bedCount ? t(`${bedCount} bed${bedCount > 1 ? 's' : ''}`, `${bedCount} เตียง`, `${bedCount} 个床位`) : '',
      roomCount ? t(`${roomCount} room${roomCount > 1 ? 's' : ''}`, `${roomCount} ห้อง`, `${roomCount} 间`) : '',
    ].filter(Boolean)
    const selNote = !basketLines
      ? t('Please select a bed or room', 'กรุณาเลือกเตียงหรือห้องพัก')
      : guests < basketLines
      ? t(`${basketLines} beds/rooms for ${guests} guest${guests > 1 ? 's' : ''} — remove one, or add a guest`, `เลือกไว้ ${basketLines} ที่ แต่มี ${guests} ท่าน กรุณาลดจำนวนหรือเพิ่มผู้เข้าพัก`, `已选 ${basketLines} 处，但只有 ${guests} 位客人 —— 请减少或增加人数`)
      : guests > seats
      ? t(`Sleeps ${seats} — add another bed or room for ${guests} guests`, `ที่เลือกพักได้ ${seats} ท่าน · สำหรับ ${guests} ท่าน กรุณาเลือกเพิ่ม`, `所选可住 ${seats} 人 —— ${guests} 位客人请再加选`)
      : `${parts.join(' + ')} · ${t(`${guests} guest${guests > 1 ? 's' : ''}`, `${guests} ท่าน`, `${guests} 位客人`)} · ${THB(selTotal)}`
    return (
      <>
        <TopBar url={urlFor()} lang={lang} onLang={setLang} busy={busy} />
        <Progress flow={t('Walk-in', 'วอล์กอิน')} step={2} total={6} lang={lang} />
        <Body>
          <div>
            <Title>{t('Select your', 'เลือก')} <i>{t('room', 'ห้องพัก')}</i></Title>
            <Sub>{t(`For ${guests} guest${guests > 1 ? 's' : ''} — pick beds and rooms, pay once. Dorm beds are assigned at check-in.`,
                    `สำหรับ ${guests} ท่าน · เลือกเตียงและห้องรวมกันได้ ชำระครั้งเดียว · เตียง Dorm ทางเราจัดให้`,
                    `${guests} 位客人 · 床位与房间可一起选，一次付款 · 宿舍床位由我们安排`)}</Sub>
          </div>
          <StayStrip
            inLabel={t('Check-in', 'เช็คอิน', '入住')} inDate={fmtD(from)} inTime={t(`from ${ciTime}`, `ตั้งแต่ ${ciTime} น.`, `${ciTime} 起`)}
            outLabel={t('Check-out', 'เช็คเอาต์', '退房')} outDate={fmtD(to)} outTime={t(`by ${coTime}`, `ภายใน ${coTime} น.`, `${coTime} 前`)}
            middle={[t(`${nights} night${nights > 1 ? 's' : ''}`, `${nights} คืน`, `${nights} 晚`), t(`${guests} guest${guests > 1 ? 's' : ''}`, `${guests} ท่าน`, `${guests} 位`)]} />
          <ErrBanner msg={error} />
          {dorms.map(dorm => {
            const enough = dorm.availableCount >= Math.max(1, pickedBeds.length)
            const mine = pickedUnit?.key === dorm.key
            // Said only when it is true. A "last few" line that shows on a room
            // with eight beds free is a lie the guest can catch by coming back
            // tomorrow, and it costs more trust than it wins bookings — so the
            // urgency appears exactly when there is some.
            const nearlyGone = enough && dorm.availableCount <= LOW_STOCK
            return (
              <div key={dorm.key} role="button" tabIndex={0} onClick={() => pickDorm(dorm)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickDorm(dorm) } }}
                style={{
                  ...cardS, padding: 16, width: '100%', textAlign: 'left', font: 'inherit',
                  cursor: 'pointer', opacity: enough || mine ? 1 : .55,
                  border: `1.5px solid ${mine ? 'var(--sann-terracotta)' : 'var(--sann-line)'}`,
                  background: mine ? 'var(--sann-bg-2)' : 'var(--sann-card)',
                }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>
                    {dorm.label}
                    {isMaleOnly(dorm.label) && (
                      <span style={{ color: 'var(--sann-terracotta)', fontWeight: 600 }}> ({maleOnly})</span>
                    )}
                  </div>
                  {dorm.bedInfo && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>{dorm.bedInfo}</div>}
                  {!enough ? (
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-danger)', marginTop: 3 }}>
                      {dorm.availableCount < 1
                        ? t('Fully booked', 'เต็มแล้ว', '已订满')
                        : t(`Only ${dorm.availableCount} bed${dorm.availableCount === 1 ? '' : 's'} left`,
                            `เหลือ ${dorm.availableCount} เตียง`,
                            `仅剩 ${dorm.availableCount} 个床位`)}
                    </div>
                  ) : nearlyGone ? (
                    <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 600, color: 'var(--sann-terracotta)', marginTop: 3 }}>
                      🔥 {t(`Last ${dorm.availableCount} bed${dorm.availableCount === 1 ? '' : 's'}`,
                             `เหลือ ${dorm.availableCount} เตียงสุดท้าย`,
                             `仅剩最后 ${dorm.availableCount} 个床位`)}
                    </div>
                  ) : (
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-success, #2F6B3F)', marginTop: 3 }}>
                      {t('Available now · we pick your bed', 'ว่าง · ทางเราจัดเตียงให้', '有空位 · 由我们为您安排床位')}
                    </div>
                  )}
                  {/* The guest gave up choosing a bed when the grid went away,
                      so say what they get for it: the assignment is not random,
                      and a lower bunk is the one they would have picked. Hedged
                      on purpose — the promise is real only while one is free,
                      and claiming otherwise would be a promise we break on a
                      full night. */}
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 5, lineHeight: 1.55 }}>
                    {t('We always give you a lower bunk first, whenever one is free that night.',
                       'ทางเราจัดเตียงชั้นล่างให้ท่านก่อนเสมอ หากคืนนั้นยังมีเตียงชั้นล่างว่าง',
                       '只要当晚仍有下铺空位，我们都会优先为您安排下铺。')}
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ ...mono, fontSize: 'var(--fs-heading)', fontWeight: 600, color: 'var(--sann-terracotta)' }}>{THB(dorm.pricePerNight)}</div>
                  <div style={{ ...mono, fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }}>{t('night/bed', 'คืน/เตียง', '每晚/床位')}</div>
                </div>
                </div>
                {mine && (
                  <QtyRow
                    label={t('Beds', 'จำนวนเตียง', '床位数量')}
                    value={bedQty}
                    unit={t(bedQty > 1 ? 'beds' : 'bed', 'เตียง', '个床位')}
                    note={t('One bed per guest', 'ท่านละ 1 เตียง', '每位客人 1 个床位')}
                    canDec={bedQty > 1} canInc={bedQty < 10}
                    onDec={() => changeBedCount(dorm, -1)}
                    onInc={() => changeBedCount(dorm, +1)} />
                )}
              </div>
            )
          })}
          {roomGroups.map(gr => {
            const stock = gr.free.length
            const taken = pickedRooms.filter(x => gr.free.some(r => r.key === x.key)).length
            const u = gr.rooms[0]
            const soldOut = stock < 1
            const sel = taken > 0
            return (
              <div key={gr.key} role="button" tabIndex={soldOut ? -1 : 0}
                onClick={() => !soldOut && pickRoom(gr)}
                onKeyDown={e => { if (!soldOut && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pickRoom(gr) } }}
                style={{ ...cardS, padding: 16, width: '100%', textAlign: 'left', cursor: soldOut ? 'default' : 'pointer', opacity: soldOut ? .55 : 1, border: sel ? '1.5px solid var(--sann-terracotta)' : '1px solid var(--sann-line)', background: sel ? '#FDF3EE' : 'var(--sann-card)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 12 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: 6 }}>
                      {sel && <span style={{ color: 'var(--sann-terracotta)' }}>✓</span>}{gr.label}
                    </div>
                    {u.bedInfo && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>{u.bedInfo}</div>}
                    <div style={{ fontSize: 'var(--fs-caption)', marginTop: 2, color: soldOut ? 'var(--sann-muted)' : 'var(--sann-success)' }}>
                      {soldOut ? t('Fully booked', 'เต็มแล้ว', '已订满')
                        : t(`Available · sleeps up to ${u.capacity} · 3F`, `ว่าง · พักได้สูงสุด ${u.capacity} ท่าน · ชั้น 3`, `可入住 · 最多 ${u.capacity} 人 · 3 楼`)}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{ ...mono, fontSize: 'var(--fs-heading)', fontWeight: 600, color: 'var(--sann-terracotta)' }}>{THB(u.total)}</div>
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{THB(u.pricePerNight)}/{t('night', 'คืน')}</div>
                  </div>
                </div>
                {sel && (
                  <QtyRow
                    label={t('Rooms', 'จำนวนห้อง', '房间数量')}
                    value={taken}
                    unit={t(taken > 1 ? 'rooms' : 'room', 'ห้อง', '间')}
                    note={stock > 1
                      ? t(`${stock} of this room type available`, `ห้องแบบนี้ว่าง ${stock} ห้อง`, `此房型有 ${stock} 间可订`)
                      : t('Only one of this room — pick another type to add more', 'ห้องแบบนี้มีห้องเดียว · เลือกห้องแบบอื่นเพื่อเพิ่ม', '此房型仅 1 间 · 需要更多请选其他房型')}
                    canDec={taken > 0} canInc={taken < stock}
                    onDec={() => setRoomQty(gr, taken - 1)}
                    onInc={() => setRoomQty(gr, taken + 1)} />
                )}
              </div>
            )
          })}
        </Body>
        <CTA note={selNote}>
          <Btn ghost flex={0} onClick={() => setScreen('wDates')}>{t('Back', 'ย้อนกลับ')}</Btn>
          <Btn primary flex={2} disabled={!ready} onClick={() => { setScreen('wReview'); setError('') }}>
            {t('Continue', 'ดำเนินการต่อ')} <Ico.ArrowR size={18} color="#fff" />
          </Btn>
        </CTA>
        <SasaniChat s={sasani} lang={lang} help={WA} bottom={selNote ? 150 : 124} />
      </>
    )
  }

  // ── WALK-IN 3/6 · Review the basket before asking for anything ──
  //
  // The guest has been choosing; this is the first screen that only tells them
  // what they chose. Putting it before the ID photos and the passport numbers
  // means a wrong date or a room too few is caught while going back still costs
  // one tap, rather than after five minutes of typing.
  if (screen === 'wReview' && (pickedBeds.length || pickedRooms.length)) {
    return (
      <>
        <TopBar url={urlFor()} lang={lang} onLang={setLang} busy={busy} />
        <Progress flow={t('Walk-in', 'วอล์กอิน')} step={3} total={6} lang={lang} />
        <Body>
          <div>
            <Title>{t('Booking', 'สรุป', '预订')} <i>{t('summary', 'การจอง', '摘要')}</i></Title>
            <Sub>{t('Please check this is right before we take your details.', 'กรุณาตรวจสอบความถูกต้อง ก่อนกรอกข้อมูลผู้เข้าพัก', '请先核对以下信息，然后填写入住人资料')}</Sub>
          </div>
          <ErrBanner msg={error} />
          <StayStrip
            inLabel={t('Check-in', 'เช็คอิน', '入住')} inDate={fmtD(from)} inTime={t(`from ${ciTime}`, `ตั้งแต่ ${ciTime} น.`, `${ciTime} 起`)}
            outLabel={t('Check-out', 'เช็คเอาต์', '退房')} outDate={fmtD(to)} outTime={t(`by ${coTime}`, `ภายใน ${coTime} น.`, `${coTime} 前`)}
            middle={[t(`${nights} night${nights > 1 ? 's' : ''}`, `${nights} คืน`, `${nights} 晚`), t(`${guests} guest${guests > 1 ? 's' : ''}`, `${guests} ท่าน`, `${guests} 位`)]} />

          <Eyebrow>{t('What you are booking', 'รายการที่จอง', '预订内容')}</Eyebrow>
          {pickedBeds.length > 0 && pickedUnit && (
            <div style={{ ...cardS, padding: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>
                  {pickedUnit.label}
                  {isMaleOnly(pickedUnit.label) && (
                    <span style={{ color: 'var(--sann-terracotta)', fontWeight: 600 }}> ({maleOnly})</span>
                  )}
                </div>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>
                  {t(`${pickedBeds.length} bed${pickedBeds.length > 1 ? 's' : ''} · assigned at check-in`,
                     `${pickedBeds.length} เตียง · ทางเราจัดเตียงให้ตอนเช็คอิน`,
                     `${pickedBeds.length} 个床位 · 入住时为您安排`)}
                </div>
              </div>
              <div style={{ ...mono, fontSize: 'var(--fs-heading)', fontWeight: 600, flexShrink: 0 }}>{THB(pickedUnit.total * pickedBeds.length)}</div>
            </div>
          )}
          {pickedRooms.map(u => (
            <div key={u.key} style={{ ...cardS, padding: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>{u.label}</div>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>
                  {t(`1 room · sleeps up to ${u.capacity}`, `1 ห้อง · พักได้สูงสุด ${u.capacity} ท่าน`, `1 间 · 最多可住 ${u.capacity} 人`)}
                </div>
              </div>
              <div style={{ ...mono, fontSize: 'var(--fs-heading)', fontWeight: 600, flexShrink: 0 }}>{THB(u.total)}</div>
            </div>
          ))}

          <div style={{ ...cardS, padding: 16, display: 'flex', flexDirection: 'column', gap: 10, background: 'var(--sann-bg-2)' }}>
            <Eyebrow>{t('Price summary', 'สรุปค่าใช้จ่าย', '费用明细')}</Eyebrow>
            {summaryRows.map((r, i) => <Row key={i} k={r.k} v={THB(r.v)} isMono />)}
            <div style={{ height: 1, background: 'var(--sann-line)' }} />
            <Row k={t('Total', 'ยอดรวมทั้งสิ้น', '合计')} v={THB(selTotal)} isMono accent />
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
              {t('Payment is taken on the next steps.', 'ชำระเงินในขั้นตอนถัดไป', '将在后续步骤付款')}
            </div>
          </div>
        </Body>
        <CTA>
          <Btn ghost flex={0} onClick={() => setScreen('wBed')}>{t('Back', 'ย้อนกลับ')}</Btn>
          <Btn primary flex={2} onClick={() => { setScreen('wGuest'); setError('') }}>
            {t('Confirm & continue', 'ยืนยัน · ดำเนินการต่อ', '确认并继续')} <Ico.ArrowR size={18} color="#fff" />
          </Btn>
        </CTA>
      </>
    )
  }

  // ── WALK-IN 4/6 · Details + price ──
  if (screen === 'wGuest' && (pickedBeds.length || pickedRooms.length)) {
    return (
      <>
        <TopBar url={urlFor()} lang={lang} onLang={setLang} busy={busy} />
        <Progress flow={t('Walk-in', 'วอล์กอิน')} step={4} total={6} lang={lang} />
        <Body>
          <div>
            <Title>{t('Guest', 'ข้อมูล')} <i>{t('details', 'ผู้เข้าพัก')}</i></Title>
            {/* The instruction only. Why we need the ID is the notice's job
                below, which says it once and says all of it — three versions of
                "TM-30 requires this" before the first field was two too many. */}
            <Sub>{t('The lead guest’s details, and an ID photo for everyone staying.',
                    'กรอกข้อมูลผู้จองหลัก และถ่ายภาพเอกสารของผู้เข้าพักทุกท่าน',
                    '请填写主客人资料，并为每位入住者拍摄证件照片')}</Sub>
          </div>
          <IdNotice lang={lang} />
          <ErrBanner msg={error} />
          {extraGuests.length > 0 && <Eyebrow>{t('Guest 1', 'ผู้เข้าพักคนที่ 1')}</Eyebrow>}
          {detailFields}
          {/* Additional guests (2..N) — TM-30 requires registering everyone */}
          {extraGuests.map((eg, i) => (
            <GuestBlock key={i} index={i + 1} value={eg} lang={lang} ocrEnabled={ocrEnabled}
              onChange={patch => setExtraGuests(prev => prev.map((x, idx) => idx === i ? { ...x, ...patch } : x))} />
          ))}
          <div style={{ ...cardS, padding: 16, display: 'flex', flexDirection: 'column', gap: 10, background: 'var(--sann-bg-2)' }}>
            <Eyebrow>{t('Price summary', 'สรุปค่าใช้จ่าย')}</Eyebrow>
            {summaryRows.map((r, i) => <Row key={i} k={r.k} v={THB(r.v)} isMono />)}
            <Row k={t(`${guests} guest${guests > 1 ? 's' : ''}`, `${guests} ท่าน`, `${guests} 位客人`)} v="" />
            <div style={{ height: 1, background: 'var(--sann-line)' }} />
            <Row k={t('Total', 'ยอดรวมทั้งสิ้น')} v={THB(selTotal)} isMono accent />
          </div>
        </Body>
        <CTA>
          <Btn ghost flex={0} onClick={() => setScreen('wReview')}>{t('Back', 'ย้อนกลับ')}</Btn>
          <Btn primary flex={2} disabled={busy || anyScanning} onClick={() => { if (!anyScanning) void createWalkin() }}>{busy ? <><SannSpinner light size={16} /> {t('Processing…', 'กำลังดำเนินการ…')}</> : anyScanning ? readingLabel : <>{`${t('Pay', 'ชำระเงิน')} ${THB(selTotal)}`} <Ico.ArrowR size={18} color="#fff" /></>}</Btn>
        </CTA>
      </>
    )
  }

  // ── WALK-IN 4/5 · Payment ──
  if (screen === 'wPay') {
    const paid = payState === 'paid'
    const due = amountDue ?? (groupTotal || selTotal)
    const amount = THB(due)

    return (
      <>
        <TopBar url={urlFor()} lang={lang} onLang={setLang} busy={busy} />
        <Progress flow={flow === 'walkin' ? t('Walk-in', 'วอล์กอิน') : t('Check-in', 'เช็คอิน')} step={flow === 'walkin' ? 5 : 4} total={flow === 'walkin' ? 6 : 5} lang={lang} />
        <Body>
          <div>
            <Title>
              {paid ? t('Payment', 'การชำระเงิน') : t('Complete your', 'ชำระ')} <i>{paid ? t('received', 'เสร็จสมบูรณ์') : t('payment', 'ค่าที่พัก')}</i>
            </Title>
            <Sub>
              {paid
                ? t('Payment confirmed — one final step before your access codes.', 'ยืนยันการชำระเงินแล้ว · อีกหนึ่งขั้นตอนก่อนรับรหัสเข้าพัก')
                // Which methods are live is negotiated with Beam and shown as
                // chips below; naming a subset here would go stale the day one
                // is switched on or off.
                : t('Pay securely to receive your access codes.', 'ชำระเงินอย่างปลอดภัย เพื่อรับรหัสเข้าพัก')}
            </Sub>
          </div>
          <ErrBanner msg={error} />

          {paid ? (
            <div style={{ ...cardS, padding: '26px 18px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
              <div style={{ width: 72, height: 72, borderRadius: '50%', background: 'var(--sann-success)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 12px 28px -10px rgba(92,122,79,.5)' }}>
                <Ico.Check size={34} color="#fff" />
              </div>
              <div style={{ textAlign: 'center' }}>
                <div style={{ ...serif, fontSize: 'var(--fs-display-sm)' }}>{t('Payment received', 'รับชำระเงินเรียบร้อย')}</div>
                <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)', marginTop: 4 }}>{amount} · {t('confirmed', 'ยืนยันแล้ว')}</div>
              </div>
            </div>
          ) : gatewayOn ? (
            <div style={{ ...cardS, padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ textAlign: 'center' }}>
                <Eyebrow>{t('Amount due', 'ยอดที่ต้องชำระ')}</Eyebrow>
                <div style={{ ...mono, fontSize: 'var(--fs-display)', fontWeight: 600, marginTop: 4 }}>{amount}</div>
              </div>
              {/* No list of methods here on purpose.
                  Beam accepts our request to enable a method without promising
                  to display it — card acquiring can be requested, accepted and
                  still absent from the checkout page — so anything we print is
                  a guess that goes stale silently. Beam's own page is the only
                  thing that knows, and the guest is one tap from reading it. */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                <Ico.Lock size={15} color="var(--sann-success)" />
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.6 }}>
                  {t('You will be taken to our secure payment page. Your access codes appear automatically once the payment clears.',
                     'ระบบจะพาไปหน้าชำระเงินที่ปลอดภัย เมื่อชำระเสร็จจะได้รับรหัสเข้าพักโดยอัตโนมัติ')}
                </div>
              </div>
            </div>
          ) : (
            // No gateway configured — there is nothing a guest can do alone here.
            <div style={{ ...cardS, padding: 20, display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <Ico.Help size={18} color="var(--sann-warning)" />
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.6 }}>
                {t('Online payment is temporarily unavailable — please contact our staff to complete your check-in.',
                   'ระบบชำระเงินออนไลน์ขัดข้องชั่วคราว กรุณาติดต่อเจ้าหน้าที่เพื่อดำเนินการเช็คอิน')}
              </div>
            </div>
          )}
        </Body>
        <CTA>
          {paid ? (
            <Btn primary disabled={busy} onClick={() => { setScreen(payNext === 'done' ? 'done' : 'sign'); setError('') }}>
              {t('Continue', 'ดำเนินการต่อ')} <Ico.ArrowR size={18} color="#fff" />
            </Btn>
          ) : (
            <>
              {gatewayOn && (
                <Btn primary disabled={gatewayBusy || busy} onClick={payWithGateway}>
                  {gatewayBusy
                    ? <><SannSpinner light size={16} /> {t('Opening the payment page…', 'กำลังเปิดหน้าชำระเงิน…')}</>
                    : <>{t('Pay', 'ชำระเงิน')} {amount} <Ico.ArrowR size={18} color="#fff" /></>}
                </Btn>
              )}
              <Btn ghost onClick={() => setScreen(flow === 'walkin' ? 'wGuest' : 'sign')}>{t('Back', 'ย้อนกลับ')}</Btn>
            </>
          )}
        </CTA>
      </>
    )
  }

  // ── Shared · House rules + signature ──
  if (screen === 'sign') {
    const step = flow === 'walkin' ? 6 : 4
    const total = flow === 'walkin' ? 6 : 4
    return (
      <>
        <TopBar url={urlFor()} lang={lang} onLang={setLang} busy={busy} />
        <Progress flow={flow === 'walkin' ? t('Walk-in', 'วอล์กอิน') : t('Check-in', 'เช็คอิน')} step={step} total={total} lang={lang} />
        <Body>
          <div>
            {noSign ? (
              <>
                <Title>{t('Guest', 'ลงทะเบียน')} <i>{t('registration', 'ผู้เข้าพัก')}</i></Title>
                <Sub>{t('Required by Thai law. Your house rules are the ones on your Airbnb listing.', 'ตามที่กฎหมายไทยกำหนด กฎการเข้าพักของท่านเป็นไปตามประกาศบน Airbnb')}</Sub>
              </>
            ) : (
              <>
                <Title>{t('House', 'ระเบียบ')} <i>{t('rules', 'การเข้าพัก')}</i></Title>
                <Sub>{t('Please review and sign — for the comfort of all our guests.', 'กรุณาอ่านและลงนามยอมรับ เพื่อความเรียบร้อยของผู้เข้าพักทุกท่าน')}</Sub>
              </>
            )}
          </div>
          <ErrBanner msg={error} />
          {!noSign && (
            <>
              <div style={{ ...cardS, padding: '4px 16px' }}>
                <RuleList lang={lang} coTime={coTime} />
              </div>
              <Eyebrow>{t('Digital signature', 'ลายเซ็นดิจิทัล')}</Eyebrow>
              <SignPad lang={lang} name={g.full_name} onChange={setSignature} />
            </>
          )}
          {consentBox}
        </Body>
        <CTA>
          <Btn primary disabled={busy || !agree || (!noSign && !signature)} onClick={finalizeSign}>
            {busy ? <><SannSpinner light size={16} /> {t('Processing…', 'กำลังดำเนินการ…')}</> : <>{t('Receive access codes', 'รับรหัสเข้าพัก')} <Ico.ArrowR size={18} color="#fff" /></>}
          </Btn>
        </CTA>
      </>
    )
  }

  // ── DONE · Access codes ──
  if (screen === 'done' && stay) {
    const boxes: { number: string; code: string | null; unit?: string }[] =
      stay.keyBoxes ?? (stay.keyBox ? [stay.keyBox] : [])
    // Only dorms have a bed to sleep in the wrong one of. A private room's
    // occupant cannot take somebody else's bed by mistake.
    const isDormStay = pickedUnit?.kind === 'dorm' || !!found?.units?.some(u => u.isBed)
    return (
      <>
        <TopBar url="sann.stay/done" lang={lang} onLang={setLang} busy={busy} />
        <Body style={{ gap: 18 }}>
          <div style={{ textAlign: 'center', paddingTop: 6 }}>
            <div style={{ width: 56, height: 56, borderRadius: '50%', background: 'var(--sann-success)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12, boxShadow: '0 10px 24px -10px rgba(92,122,79,.5)' }}>
              <Ico.Check size={28} color="#fff" />
            </div>
            <Title size={30}>{t('Check-in', 'เช็คอิน')} <i>{t('complete', 'เรียบร้อย')}</i></Title>
            <div style={{ fontSize: 'var(--fs-body)', color: 'var(--sann-muted)', marginTop: 6 }}>{stay.unitLabel}</div>
            <div style={{ ...mono, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>{doneRef}</div>
          </div>

          {stay.doorPin ? (
            <div style={{ ...cardS, padding: '22px 14px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, background: (stay as StayDone).pinPending ? '#FFFBEB' : 'var(--sann-bg-2)', borderColor: (stay as StayDone).pinPending ? '#FDE68A' : undefined }}>
              <Eyebrow>{(stay as StayDone).pinPending ? t('Main door PIN · being activated', 'รหัสประตูหลัก · กำลังเปิดใช้งาน') : t('Main door PIN', 'รหัสประตูหลัก')}</Eyebrow>
              <CodeDigits code={stay.doorPin} />
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-ink)', textAlign: 'center', lineHeight: 1.65, fontWeight: 500 }}>
                {(() => {
                  const ci = (stay as StayDone).checkInTime ?? '15:00'
                  return t(`Your main door code starts working from ${ci}, the property's check-in time.`,
                           `รหัสประตูหลักของท่านจะใช้ได้ตั้งแต่เวลา ${ci} น. เป็นต้นไป ตามเวลาเช็คอินของที่พัก`, `您的大门密码将从 ${ci}（本住宿的入住时间）开始生效。`)
                })()}
              </div>
              {/* The third door-code card in the app, and now the same drawing
                  as the other two. Prose could not show the dark keypad or the
                  # key being a bell; see components/door-guide. */}
              <div style={{ width: '100%' }}>
                <DoorGuide code={stay.doorPin} lang={lang === 'TH' ? 'th' : lang === 'ZH' ? 'zh' : 'en'} />
              </div>
              {(stay as StayDone).pinPending && (
                <div style={{ fontSize: 'var(--fs-caption)', color: '#B45309', textAlign: 'center', lineHeight: 1.6, borderTop: '1px solid #FDE68A', paddingTop: 12, width: '100%' }}>
                  {t('Our team is activating this code right now. If the door does not open yet, message us and we will enable it immediately.',
                     'ทีมงานกำลังเปิดใช้งานรหัสนี้ให้ท่าน หากกดแล้วประตูยังไม่เปิด กรุณาทักหาเรา ทีมงานจะเปิดให้ทันที')}
                  <a href={WA} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, marginTop: 10, padding: '9px 18px', borderRadius: 'var(--r-md)', background: 'var(--sann-terracotta)', color: '#fff', fontSize: 'var(--fs-small)', fontWeight: 500, textDecoration: 'none' }}>
                    💬 WhatsApp
                  </a>
                </div>
              )}
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', textAlign: 'center' }}>{t(`Main-door keypad · valid until check-out ${coTime}`, `แป้นประตูหลัก · ใช้ได้ถึงเวลาเช็คเอาต์ ${coTime} น.`, `大门键盘 · 有效至退房时间 ${coTime}`)}</div>
            </div>
          ) : (
            (stay as StayDone).pinPending ? (
            // The lock refused to mint a code. The guest is checked in and their
            // key box is below — only the front door is missing, and staff have
            // already been alerted, so say exactly that instead of an error.
            <div style={{ ...cardS, padding: '22px 16px', textAlign: 'center', background: '#FFFBEB', borderColor: '#FDE68A' }}>
              <div style={{ fontSize: 30 /* emoji glyph, not type */, marginBottom: 8 }}>🔔</div>
              <Eyebrow>{t('Door PIN on its way', 'รหัสประตูกำลังจัดส่ง')}</Eyebrow>
              <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-ink)', marginTop: 8, lineHeight: 1.6 }}>
                {t('Your check-in is complete. The door PIN needs to be issued by our team — we have already been notified and will send it to you right away. Please message us if you are waiting at the door.',
                   'เช็คอินของท่านเรียบร้อยแล้ว เหลือเพียงรหัสประตูที่ทีมงานต้องออกให้ ระบบแจ้งทีมงานแล้ว และจะส่งรหัสให้ท่านทันที หากท่านรออยู่หน้าประตู กรุณาทักหาเราได้เลย')}
              </div>
              <a href={WA} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 14, padding: '11px 20px', borderRadius: 'var(--r-md)', background: 'var(--sann-terracotta)', color: '#fff', fontSize: 'var(--fs-body)', fontWeight: 500, textDecoration: 'none' }}>
                💬 {t('Message us on WhatsApp', 'ทักหาทีมงานทาง WhatsApp')}
              </a>
            </div>
            ) : (
            <div style={{ ...cardS, padding: '22px 16px', textAlign: 'center', background: 'var(--sann-bg-2)' }}>
              <div style={{ fontSize: 30 /* emoji glyph, not type */, marginBottom: 8 }}>📧</div>
              <Eyebrow>{t('Booking confirmed', 'ยืนยันการจองแล้ว')}</Eyebrow>
              <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-ink)', marginTop: 8, lineHeight: 1.55 }}>
                {emailedConfirm
                  ? t('This is an advance booking — we’ve emailed your confirmation. Your door PIN is issued the day before you arrive.',
                      'เป็นการจองล่วงหน้า เราส่งอีเมลยืนยันให้แล้ว — รหัสประตูจะออกให้ก่อนวันเข้าพัก 1 วัน')
                  : t('Your door PIN is issued the day before you arrive.',
                      'รหัสประตูจะออกให้ก่อนวันเข้าพัก 1 วัน')}
              </div>
            </div>
            )
          )}

          {boxes.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {boxes.map((k, i) => (
                <div key={i} style={{ ...cardS, padding: '14px 16px', background: 'var(--sann-bg-2)' }}>
                  {/* Whose box this is comes first — in a group everyone is
                      looking for their own name, not a box number. */}

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <div style={{ minWidth: 0 }}>
                      <Eyebrow>{t('Key box no.', 'กล่องกุญแจหมายเลข')}</Eyebrow>
                      <div style={{ ...serif, fontSize: 'var(--fs-display-md)', lineHeight: 1.1, marginTop: 2 }}>{k.number}</div>
                      {k.unit && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>{k.unit}</div>}
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <Eyebrow>{t('Box code', 'รหัสกล่อง')}</Eyebrow>
                      <div style={{ ...mono, fontSize: 'var(--fs-display-sm)', fontWeight: 600, marginTop: 4, color: 'var(--sann-terracotta)' }}>{k.code ?? '—'}</div>
                    </div>
                  </div>
                </div>
              ))}
              {/* Said now, while the guest is looking at the box number they
                  will have to find again on the way out. */}
              <div style={{ fontSize: 'var(--fs-caption)', lineHeight: 1.6, color: 'var(--sann-muted)', padding: '0 4px' }}>
                {t('🔑 When you check out, please return the key and keycard to the same key box you took them from.',
                   '🔑 เมื่อเช็คเอาต์ กรุณานำกุญแจและคีย์การ์ดกลับไปใส่ในกล่องกุญแจเดิมของท่านด้วยครับ')}
              </div>
              {/* Guests have been found sleeping in beds that were not theirs.
                  Said here because this is where they are looking at their own
                  number, and led with the reason rather than the penalty: every
                  other bed belongs to somebody who paid for it, which is the
                  part that actually persuades. The charge is stated once, at
                  the end, without dwelling on it. */}
              {isDormStay && (
                <div style={{ ...cardS, padding: '13px 15px', background: '#FFFBEB', borderColor: '#FDE68A', fontSize: 'var(--fs-caption)', lineHeight: 1.65, color: 'var(--sann-ink)' }}>
                  {t('This bed is reserved in your name. Please sleep only in the bed shown above — every other bed belongs to another guest who has paid for it. Using a bed that is not yours may be charged for.',
                     'เตียงนี้จัดไว้ให้ท่านโดยเฉพาะ กรุณาพักเฉพาะเตียงหมายเลขของท่านตามด้านบน เตียงอื่นเป็นของผู้เข้าพักท่านอื่นที่ชำระเงินไว้แล้วเช่นกัน หากพักผิดเตียง ทางเราขอสงวนสิทธิ์ในการเรียกเก็บค่าปรับ',
                     '此床位以您的名义预留。请只睡在上方显示的床位——其他床位均属于已付费的其他客人。若使用非本人床位，我们保留收取费用的权利。')}
                </div>
              )}
            </div>
          )}

          {/* The guest is standing in the building by now — this is the moment
              they actually want the network, so it repeats here as well. */}
          {wifi?.ssid && (
            <div style={{ ...cardS, padding: '14px 16px', background: 'var(--sann-bg-2)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <Eyebrow>{t('Wi-Fi', 'ไวไฟ')}</Eyebrow>
                <div style={{ ...mono, fontSize: 'var(--fs-body)', fontWeight: 600, marginTop: 3, overflowWrap: 'anywhere' }}>{wifi.ssid}</div>
                {wifi.password && <div style={{ ...mono, fontSize: 'var(--fs-heading)', fontWeight: 700, color: 'var(--sann-terracotta)', marginTop: 2 }}>{wifi.password}</div>}
              </div>
              {wifi.password && (
                <button onClick={() => {
                  void navigator.clipboard?.writeText(wifi.password ?? '')
                  setWifiCopied(true); setTimeout(() => setWifiCopied(false), 2000)
                }}
                  style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 999, border: '1px solid var(--sann-line)', background: 'var(--sann-card)', color: 'var(--sann-ink)', fontSize: 'var(--fs-caption)', fontWeight: 500, fontFamily: 'inherit', cursor: 'pointer' }}>
                  {wifiCopied ? t('Copied', 'คัดลอกแล้ว') : t('Copy password', 'คัดลอกรหัสผ่าน')}
                </button>
              )}
            </div>
          )}

          <div>
            <Eyebrow>{t('Next steps', 'ขั้นตอนถัดไป')}</Eyebrow>
            <div style={{ ...cardS, padding: 16, marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {stay.items.map((it, i) => (
                <div key={i} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <span style={{ ...mono, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', width: 18, paddingTop: 2 }}>{i + 1}</span>
                  <div style={{ fontSize: 'var(--fs-small)', lineHeight: 1.55 }}>{segments(it).map((sg, k) => sg.bold
                    ? <b key={k}>{sg.text}</b>
                    : <React.Fragment key={k}>{sg.text}</React.Fragment>)}</div>
                </div>
              ))}
            </div>
          </div>

          {/* A link beats a screenshot: re-issue the code or move the guest to
              another bed and this page is right the next time they open it. */}
          {passToken && (
            <div style={{ ...cardS, padding: 16, display: 'flex', flexDirection: 'column', gap: 10, background: 'var(--sann-bg-2)' }}>
              <Eyebrow>{t('Your stay pass', 'บัตรเข้าพักของท่าน')}</Eyebrow>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.6 }}>
                {t('Open this link any time during your stay — codes, key box, Wi-Fi and house rules, always up to date.',
                   'เปิดลิงก์นี้ได้ตลอดการเข้าพัก — รหัสประตู กล่องกุญแจ Wi-Fi และกฎการเข้าพัก อัปเดตให้อัตโนมัติเสมอ')}
              </div>
              <div style={{ ...mono, fontSize: 'var(--fs-caption)', padding: '9px 11px', background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-sm)', overflowWrap: 'anywhere' }}>
                {passUrl(passToken)}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <Btn onClick={() => { void navigator.clipboard?.writeText(passUrl(passToken)); setPassCopied(true); setTimeout(() => setPassCopied(false), 2000) }}>
                  {passCopied ? t('Link copied', 'คัดลอกลิงก์แล้ว') : t('Copy link', 'คัดลอกลิงก์')}
                </Btn>
                <a href={passUrl(passToken)} target="_blank" rel="noreferrer"
                  style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '16px 20px', borderRadius: 'var(--r-md)', background: 'var(--sann-terracotta)', color: '#fff', fontSize: 'var(--fs-body)', fontWeight: 500, textDecoration: 'none' }}>
                  {t('Open', 'เปิดดู')} <Ico.ArrowR size={17} color="#fff" />
                </a>
              </div>
            </div>
          )}

          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', textAlign: 'center' }}>
            💡 {t('Tip: save the slip below or take a screenshot of this page so you don’t lose your codes.', 'แนะนำ: กดบันทึกรูปด้านล่าง หรือแคปหน้าจอนี้เก็บไว้ เพื่อป้องกันการลืมรหัส')}
          </div>
        </Body>
        <CTA>
          <Btn onClick={saveSlip}><Ico.Download size={17} /> {t('Save image', 'บันทึกรูป')}</Btn>
          <a href={WA} style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '16px 20px', borderRadius: 'var(--r-md)', background: 'var(--sann-terracotta)', color: '#fff', fontSize: 'var(--fs-heading)', fontWeight: 500, textDecoration: 'none', boxShadow: '0 8px 20px -8px rgba(178,61,29,.6)' }}>
            💬 WhatsApp
          </a>
        </CTA>
      </>
    )
  }

  // fallback → landing
  return (
    <>
      <TopBar url="sann.stay" lang={lang} onLang={setLang} />
      <Body style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Btn primary onClick={() => setScreen(langPicked ? 'landing' : 'lang')}>{t('Start', 'เริ่มต้น')}</Btn>
      </Body>
    </>
  )
}
