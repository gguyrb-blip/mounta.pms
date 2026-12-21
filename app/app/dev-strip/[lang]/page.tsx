'use client'
// The filmstrip that scripts/make-door-gif.mjs screenshots.
//
// DEVELOPMENT ONLY — it 404s in a production build (see below). It is kept
// rather than thrown away because the wording on these cards has already
// changed once, and when it changes again the GIFs have to be made afresh from
// the same source the stay pass draws from. Without this the next edit means
// rebuilding the whole pipeline from memory.
//
// Every frame of the WhatsApp card, laid out as a grid so a single headless
// Chrome screenshot carries the whole loop. Chrome does the rendering because
// it is the only thing to hand that gets Thai, Chinese and a colour emoji
// right; librsvg would give us boxes.
//
// The grid carries its own dimensions as data- attributes, so the script reads
// them off the served HTML instead of keeping a second copy of these numbers
// that could quietly drift.
import React from 'react'
import { useParams, notFound } from 'next/navigation'
import { LockFace, STEPS, frameAt, loopMs, LOCK_VIEWBOX, type Lang } from '@/components/door-guide'
import { BRAND_NAME, SITE_HOST } from '@/lib/brand'

const W = 600
// Tall enough for English, which wraps to two lines where Thai and Chinese take
// one. The footer is pushed down by margin:auto, so the other two just carry a
// little more air rather than floating in the middle of an empty card.
const H = 700
const FRAME_MS = 110
const COLS = 8

/** A demo sequence, not a code — and shown as dots for the same reason: a
 *  number printed on this card is a number some guest will try on the door. */
const DEMO = ['2', '7', '4', '9', '1', '6', '#']

const TITLE: Record<Lang, string> = {
  th: 'วิธีเปิดประตูหลัก',
  en: 'How to open the main door',
  zh: '如何打开大门',
}
const CODE_LABEL: Record<Lang, string> = {
  th: 'รหัสของท่าน',
  en: 'your code',
  zh: '您的密码',
}

const INK = '#3A2A22'
const MUTED = '#8A7A6D'
const LINE = '#E7DDD3'
const TERRA = '#B23D1D'
const BG = '#FAF7F3'

function Poster({ lang, t }: { lang: Lang; t: number }) {
  const f = frameAt(t, DEMO)
  return (
    <div style={{
      width: W, height: H, background: BG, color: INK, boxSizing: 'border-box',
      padding: '34px 38px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center',
    }}>
      <div style={{ fontSize: 33, fontWeight: 700, lineHeight: 1.25, textAlign: 'center' }}>{TITLE[lang]}</div>

      {/* The lock is the subject, so it gets the room. Sent on WhatsApp this
          card is looked at about 320px wide, which halves everything here. */}
      <LockFace f={f} style={{ height: 352, width: 352 * LOCK_VIEWBOX.w / LOCK_VIEWBOX.h, margin: '10px 0 2px' }} />

      <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 13, marginTop: 4 }}>
        {STEPS.map((s, i) => {
          const live = f.step === i
          return (
            <div key={i} style={{ display: 'flex', gap: 11, alignItems: 'flex-start', opacity: live ? 1 : 0.42 }}>
              <span style={{
                flexShrink: 0, width: 27, height: 27, borderRadius: 999,
                background: live ? TERRA : LINE, color: live ? '#fff' : MUTED,
                fontSize: 15, fontWeight: 700, lineHeight: '27px', textAlign: 'center',
              }}>{i + 1}</span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 21, lineHeight: 1.5 }}>{s[lang]}</div>
                {i === 1 && (
                  <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '.22em', marginTop: 5, fontFamily: 'ui-monospace, monospace' }}>
                    {DEMO.map((k, j) => (
                      <span key={j} style={{ color: j < f.typed ? TERRA : LINE }}>{k === '#' ? '#' : '●'}</span>
                    ))}
                    <span style={{ fontSize: 14, fontWeight: 500, letterSpacing: 0, color: MUTED, marginInlineStart: 12, fontFamily: 'inherit' }}>
                      {CODE_LABEL[lang]}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <div style={{ marginTop: 'auto', paddingTop: 12, fontSize: 13, color: MUTED, letterSpacing: '.2em' }}>
        {BRAND_NAME} · {SITE_HOST.toUpperCase()}
      </div>
    </div>
  )
}

export default function DevStrip() {
  // NODE_ENV is inlined at build time, so this whole page is a 404 on the
  // deployed site — it is a build tool, not something a guest should find.
  if (process.env.NODE_ENV !== 'development') notFound()
  const p = useParams<{ lang: string }>()
  const lang = (['th', 'en', 'zh'].includes(p.lang) ? p.lang : 'th') as Lang
  const n = Math.ceil(loopMs(DEMO.length) / FRAME_MS)
  const rows = Math.ceil(n / COLS)

  return (
    <div id="strip"
      data-w={W} data-h={H} data-cols={COLS} data-rows={rows} data-frames={n} data-delay={FRAME_MS}
      style={{ display: 'grid', gridTemplateColumns: `repeat(${COLS}, ${W}px)`, width: COLS * W, background: BG }}>
      {Array.from({ length: n }, (_, i) => <Poster key={i} lang={lang} t={i * FRAME_MS} />)}
      {/* The last row is padded out so the grid is a clean rectangle and the
          slicer can work from (col, row) alone. */}
      {Array.from({ length: rows * COLS - n }, (_, i) => (
        <div key={`pad${i}`} style={{ width: W, height: H, background: BG }} />
      ))}
    </div>
  )
}
