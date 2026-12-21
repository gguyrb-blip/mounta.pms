'use client'
// components/id-scan — what a guest sees while their ID photo is being read.
//
// Reading a passport takes five to ten seconds, and all the page used to say
// about it was one 12px line under the upload tile. Guests missed it: they
// started typing into fields the reader was about to overwrite, or decided the
// page had frozen and tapped away. And when the reader came back with nothing —
// a dark photo, a cropped card — the page said nothing at all, so a guest was
// left waiting for a form that was never going to fill itself.
//
// Three pieces, used together wherever an ID is uploaded (/stay for the lead
// guest and each extra guest, and the Hat Yai check-in form):
//
//   <IdScanOverlay />   a scan line and corner marks, laid over the real photo
//   <IdScanCard />      the same, over a drawn card — for where there is no preview
//   <IdScanStatus />    the words: please wait / filled in / could not read
//
// The copy lives here, in all three languages, rather than going through each
// page's own translator. /stay calls t(en, th, zh) and the Stay Pass calls
// t(th, en, zh), and a shared component that guessed the order would be wrong
// on one of them.
import React from 'react'

export type IdScanState = 'scanning' | 'filled' | 'failed'
/** Which document the guest was asked for; `any` where the page accepts both. */
export type IdScanDoc = 'id' | 'passport' | 'any'

type L = 'th' | 'en' | 'zh'
const norm = (lang: string): L => {
  const l = String(lang).toLowerCase()
  return l === 'th' ? 'th' : l === 'zh' ? 'zh' : 'en'
}

const DOC: Record<IdScanDoc, Record<L, string>> = {
  id:       { th: 'บัตรประชาชน', en: 'ID card', zh: '身份证' },
  passport: { th: 'หนังสือเดินทาง', en: 'passport', zh: '护照' },
  any:      { th: 'บัตรประชาชน / หนังสือเดินทาง', en: 'ID card / passport', zh: '身份证 / 护照' },
}

const COPY: Record<IdScanState, Record<L, { title: string; body: (doc: string) => string; hint: string }>> = {
  scanning: {
    th: { title: 'กรุณารอสักครู่', body: d => `เรากำลังอ่าน${d}ของท่าน`, hint: 'โดยปกติใช้เวลาไม่เกิน 10 วินาที กรุณาอย่าปิดหน้านี้' },
    en: { title: 'One moment, please', body: d => `We are reading your ${d}`, hint: 'This usually takes under 10 seconds. Please keep this page open.' },
    zh: { title: '请稍候', body: d => `我们正在读取您的${d}`, hint: '通常不超过 10 秒，请勿关闭此页面。' },
  },
  filled: {
    th: { title: 'อ่านข้อมูลเรียบร้อยแล้ว', body: () => 'เรากรอกข้อมูลให้ท่านแล้ว', hint: 'กรุณาตรวจสอบข้อมูลด้านล่างให้ถูกต้อง' },
    en: { title: 'All read', body: () => 'We have filled in your details', hint: 'Please check that everything below is correct.' },
    zh: { title: '读取完成', body: () => '已为您填写资料', hint: '请核对以下信息是否正确。' },
  },
  failed: {
    th: { title: 'อ่านเอกสารไม่สำเร็จ', body: () => 'กรุณากรอกข้อมูลด้วยตนเอง', hint: 'หรือถ่ายรูปใหม่ในที่สว่าง ให้เห็นเอกสารครบทั้งใบ' },
    en: { title: 'We could not read this photo', body: () => 'Please type your details in', hint: 'Or retake the photo in good light with the whole document in view.' },
    zh: { title: '未能读取此照片', body: () => '请手动填写资料', hint: '或在光线充足处重新拍摄，确保证件完整入镜。' },
  },
}

// One stylesheet for every instance. The line eases up and down rather than
// looping top to bottom: a reset to the top reads as a glitch on a slow phone.
// Reduced motion keeps the marks and the words and drops the movement.
const CSS = `
@keyframes sann-scan-sweep { 0% { top: 6% } 50% { top: 90% } 100% { top: 6% } }
@keyframes sann-scan-dots { 0% { width: 0 } 100% { width: 1.25em } }
.sann-scan-line { position: absolute; left: 5%; right: 5%; height: 2px; border-radius: 2px;
  background: var(--sann-terracotta, #B5452A); box-shadow: 0 0 10px 1px rgba(181,69,42,.55);
  animation: sann-scan-sweep 2.2s ease-in-out infinite; }
.sann-scan-dots { display: inline-block; overflow: hidden; vertical-align: bottom; white-space: nowrap;
  animation: sann-scan-dots 1.4s steps(4, end) infinite; }
@media (prefers-reduced-motion: reduce) {
  .sann-scan-line { animation: none; top: 50%; }
  .sann-scan-dots { animation: none; width: 1.25em; }
}`

const corner = (pos: React.CSSProperties): React.CSSProperties => ({
  position: 'absolute', width: 18, height: 18, border: '2.5px solid var(--sann-terracotta, #B5452A)', ...pos,
})

/**
 * The scan line and corner marks. Put it inside a `position: relative` box
 * that holds the photo; it fills that box and takes no clicks.
 */
export function IdScanOverlay() {
  return (
    <div aria-hidden="true" style={{ position: 'absolute', inset: 0, background: 'rgba(181,69,42,.14)', pointerEvents: 'none' }}>
      <style>{CSS}</style>
      <span style={corner({ left: 8, top: 8, borderRight: 'none', borderBottom: 'none', borderTopLeftRadius: 5 })} />
      <span style={corner({ right: 8, top: 8, borderLeft: 'none', borderBottom: 'none', borderTopRightRadius: 5 })} />
      <span style={corner({ left: 8, bottom: 8, borderRight: 'none', borderTop: 'none', borderBottomLeftRadius: 5 })} />
      <span style={corner({ right: 8, bottom: 8, borderLeft: 'none', borderTop: 'none', borderBottomRightRadius: 5 })} />
      <span className="sann-scan-line" />
    </div>
  )
}

/**
 * A drawn ID card with the scan running over it — for a page that uploads the
 * photo without keeping a preview to lay the overlay on.
 */
export function IdScanCard({ height = 132 }: { height?: number }) {
  const bar = (s: React.CSSProperties): React.CSSProperties => ({ position: 'absolute', borderRadius: 4, background: 'var(--sann-line, #E6DED4)', ...s })
  return (
    <div aria-hidden="true" style={{
      position: 'relative', height, borderRadius: 'var(--r-md, 12px)', overflow: 'hidden',
      background: 'var(--sann-card, #fff)', border: '1px solid var(--sann-terracotta, #B5452A)',
    }}>
      <span style={bar({ left: '8%', top: '22%', width: '24%', height: '54%', borderRadius: 6 })} />
      <span style={bar({ left: '40%', top: '24%', width: '46%', height: '9%' })} />
      <span style={bar({ left: '40%', top: '43%', width: '34%', height: '7%', opacity: .7 })} />
      <span style={bar({ left: '40%', top: '58%', width: '40%', height: '7%', opacity: .7 })} />
      <span style={bar({ left: '8%', right: '8%', bottom: '9%', height: '6%', opacity: .7 })} />
      <IdScanOverlay />
    </div>
  )
}

const TONE: Record<IdScanState, { bg: string; border: string; fg: string }> = {
  scanning: { bg: 'var(--sann-bg-2, #FAF7F3)', border: 'var(--sann-terracotta, #B5452A)', fg: 'var(--sann-ink, #3A2A22)' },
  filled:   { bg: '#F0FDF4', border: '#86EFAC', fg: '#166534' },
  failed:   { bg: '#FFFBEB', border: '#FCD34D', fg: '#92400E' },
}

const ICON: Record<IdScanState, React.ReactNode> = {
  // A viewfinder with a line through it — the same picture as the overlay.
  scanning: <path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M4 12h16" />,
  filled:   <><circle cx="12" cy="12" r="9" /><path d="M8.5 12.5l2.5 2.5 4.5-5" /></>,
  failed:   <><path d="M12 4l9 15.5H3L12 4z" /><path d="M12 10v4.5M12 17.2v.3" /></>,
}

/**
 * The words. `role="status"` so a screen reader announces each change without
 * the guest having to find it — the same change a sighted guest sees happen.
 */
export function IdScanStatus({ state, lang, doc = 'any', style }: {
  state: IdScanState
  /** Any casing: /stay uses 'TH' | 'EN' | 'ZH', the check-in form 'th' | 'en'. */
  lang: string
  doc?: IdScanDoc
  style?: React.CSSProperties
}) {
  const l = norm(lang)
  const c = COPY[state][l]
  const tone = TONE[state]
  return (
    <div role="status" aria-live="polite" style={{
      display: 'flex', gap: 12, alignItems: 'flex-start', padding: '12px 14px',
      borderRadius: 'var(--r-md, 12px)', background: tone.bg, border: `1px solid ${tone.border}`, color: tone.fg,
      ...style,
    }}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"
        stroke={state === 'scanning' ? 'var(--sann-terracotta, #B5452A)' : 'currentColor'}
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 1 }}>
        {ICON[state]}
      </svg>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 'var(--fs-heading, 16px)', fontWeight: 600, lineHeight: 1.35 }}>{c.title}</div>
        <div style={{ fontSize: 'var(--fs-body, 14px)', lineHeight: 1.5, marginTop: 2 }}>
          {c.body(DOC[doc][l])}
          {state === 'scanning' && <span className="sann-scan-dots" aria-hidden="true">…</span>}
        </div>
        <div style={{ fontSize: 'var(--fs-caption, 12px)', lineHeight: 1.5, marginTop: 5, opacity: state === 'scanning' ? .72 : .9 }}>{c.hint}</div>
      </div>
    </div>
  )
}

/**
 * Whether a reader's answer is worth calling "filled in".
 *
 * The reader answers `ok` for a blank or unreadable photo too, with every
 * field null — and the page used to announce "filled from your photo" over an
 * empty form. A name or a document number is the least that counts.
 */
export function idScanGotSomething(fields: { full_name?: string | null; document_number?: string | null } | null | undefined): boolean {
  return !!(fields && (String(fields.full_name ?? '').trim() || String(fields.document_number ?? '').trim()))
}
