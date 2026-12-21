'use client'
// The main door, shown instead of described.
//
// Three sentences had to carry the whole arrival, and the two things guests
// actually get stuck on are the two that prose hides:
//
//   · The keypad shows NOTHING until a palm touches it. A dark panel reads as a
//     broken lock, so the guest stands there with a code and no keys to press.
//   · There is no key marked #. The confirm key is the bell in the bottom-right
//     corner with a # drawn inside the bell. "Ending with #" sends a guest
//     hunting for a hash, and the only thing that looks close is a doorbell.
//
// So this draws the real IsOn keypad in the real order and presses THIS guest's
// own code — not a stand-in. A stand-in would put a second, wrong number on a
// screen whose entire job is one number.
//
// On the page it is not a GIF: a GIF is a file to host and fetch on every view
// of every pass, it cannot type the guest's own code, and it is one fixed
// resolution on a phone that is almost certainly retina.
//
// A GIF of the same drawing IS produced, for WhatsApp, which cannot render SVG
// at all. That is built by scripts/make-door-gif.mjs out of `LockFace` and
// `frameAt` below, so the picture a guest is sent and the picture on their pass
// are the same picture. Every value either of them needs is a NUMBER returned
// by frameAt — nothing is left to a CSS transition — because a filmstrip frame
// has to be exactly right at its own instant, and a transition is only ever
// on its way somewhere.
import React, { useEffect, useRef, useState } from 'react'

export type Lang = 'th' | 'en' | 'zh'

/** Where each character sits on the real keypad: [column, row], 0-indexed.
 *  Row 3 is `*  0  #`, and the # is the bell glyph — see LockFace. */
export const KEY_POS: Record<string, [number, number]> = {
  '1': [0, 0], '2': [1, 0], '3': [2, 0],
  '4': [0, 1], '5': [1, 1], '6': [2, 1],
  '7': [0, 2], '8': [1, 2], '9': [2, 2],
  '*': [0, 3], '0': [1, 3], '#': [2, 3],
}

// Column and row centres, in viewBox units. The box is far wider and taller
// than the lock body, because the handle reaches well past it and then swings
// down through the space below — and the handle has to read as a handle, or
// step three points at nothing.
const COL = [33, 56, 79]
const ROW = [34, 62, 98, 126]
/** The handle turns about its root, where it meets the escutcheon. */
const PIVOT_X = 58
const PIVOT_Y = 193.5

export const LOCK_VIEWBOX = { w: 170, h: 248 }

/** An open right palm, fingers up, on a 24 grid: wrist, thumb, then the four
 *  fingers left to right, each gap drawn as a line down into the palm. */
const PALM = 'M8.6 22V19.4C7.4 18.6 6.5 17.4 5.8 16.2L3.5 12.2A1.35 1.35 0 0 1 5.8 10.8L7.2 12.9V5A1.4 1.4 0 0 1 10 5V10.6V3.8A1.4 1.4 0 0 1 12.8 3.8V10.6V4.6A1.4 1.4 0 0 1 15.6 4.6V10.8V7A1.3 1.3 0 0 1 18.2 7V15.2C18.2 17 17.6 18.4 16.6 19.4V22'

const WAKE_MS = 1900   // palm comes in, settles, keypad lights under it
const PALM_IN_MS = 700 // how long the hand takes to arrive
const LIT_MS = 760     // the pad lights just after the hand lands, not before
const KEY_MS = 330     // one press
const HOLD_MS = 520    // the beat after # before it gives
const SWING_MS = 750   // the handle going down
const OPEN_MS = 1900   // green, handle down, door open
const REST_MS = 1000   // held open before it all starts again

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3)

export interface Frame {
  awake: boolean
  pressed: [number, number] | null
  fingerAt: [number, number] | null
  unlocked: boolean
  /** Degrees. 0 is level, 24 is fully down. */
  handleDeg: number
  /** Baseline y for the palm, or null when no hand is on screen. */
  palmY: number | null
  palmOpacity: number
  /** How many characters of the code have been pressed. */
  typed: number
  /** Which of the three captions is live: 0, 1 or 2. */
  step: number
}

/** Length of one loop, for a code of this many characters (# included). */
export const loopMs = (nKeys: number) =>
  WAKE_MS + nKeys * KEY_MS + HOLD_MS + OPEN_MS + REST_MS

/**
 * The whole animation as a pure function of time. Both the live component and
 * the GIF filmstrip read it, which is the only reason the two can be trusted to
 * show the same thing.
 */
export function frameAt(t: number, keys: string[]): Frame {
  const typeEnd = WAKE_MS + keys.length * KEY_MS
  const holdEnd = typeEnd + HOLD_MS

  const awake = t >= LIT_MS
  const pressing = t >= WAKE_MS && t < typeEnd ? Math.floor((t - WAKE_MS) / KEY_MS) : -1
  const typed = t < WAKE_MS ? 0
    : t >= typeEnd ? keys.length
    : Math.min(keys.length, Math.ceil((t - WAKE_MS) / KEY_MS))
  const unlocked = t >= holdEnd

  const pressed = pressing >= 0 ? KEY_POS[keys[pressing]] : null
  // The finger rests on the key it last pressed rather than flying off, so the
  // eye has something to follow between presses.
  const fingerAt = pressed ?? (typed > 0 ? KEY_POS[keys[Math.min(typed, keys.length) - 1]] : null)

  // The hand arrives, the pad lights under it, the hand leaves. In that order:
  // a pad that lights before it is touched teaches the wrong thing.
  const onScreen = t < WAKE_MS
  const arrive = easeOut(t / PALM_IN_MS)
  const leaving = clamp01((t - (WAKE_MS - 260)) / 260)

  return {
    awake, pressed, fingerAt, unlocked, typed,
    handleDeg: unlocked ? 24 * easeOut((t - holdEnd) / SWING_MS) : 0,
    palmY: onScreen ? 162 + (104 - 162) * arrive : null,
    palmOpacity: onScreen ? Math.min(0.96, 0.3 + t / 340) * (1 - leaving) : 0,
    step: t < WAKE_MS ? 0 : t < holdEnd ? 1 : 2,
  }
}

/** The lock itself. Pure: every moving part is a number handed in. */
export function LockFace({ f, style }: { f: Frame; style?: React.CSSProperties }) {
  const keyFill = (c: number, r: number) => {
    const hot = !!f.pressed && f.pressed[0] === c && f.pressed[1] === r
    return !f.awake ? '#27272B' : hot ? '#FFFFFF' : '#B9B9C0'
  }
  return (
    <svg viewBox={`0 0 ${LOCK_VIEWBOX.w} ${LOCK_VIEWBOX.h}`} style={style} aria-hidden>
      <defs>
        <linearGradient id="dg-body" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#35353A" /><stop offset=".45" stopColor="#1F1F22" /><stop offset="1" stopColor="#2B2B30" />
        </linearGradient>
        <linearGradient id="dg-pad" x1="0" y1="0" x2=".6" y2="1">
          <stop offset="0" stopColor="#2A2A2E" /><stop offset="1" stopColor="#1B1B1E" />
        </linearGradient>
        <linearGradient id="dg-lever" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#53535A" /><stop offset=".4" stopColor="#35353B" /><stop offset="1" stopColor="#1E1E22" />
        </linearGradient>
        <radialGradient id="dg-knob"><stop offset="0" stopColor="#3A3A3F" /><stop offset="1" stopColor="#1C1C1F" /></radialGradient>
      </defs>

      {/* ── the lock body ───────────────────────────────────────────── */}
      <rect x="4" y="4" width="104" height="212" rx="17" fill="url(#dg-body)" />
      <rect x="4.6" y="4.6" width="102.8" height="210.8" rx="16.4" fill="none" stroke="#45454B" strokeWidth="1.2" />

      {/* Keypad. Dark until a palm wakes it — that darkness is the whole
          reason step one exists. */}
      <rect x="10" y="12" width="92" height="132" rx="11" fill="url(#dg-pad)" />
      {f.awake && f.fingerAt && (
        <circle cx={COL[f.fingerAt[0]]} cy={ROW[f.fingerAt[1]]} r={f.pressed ? 13 : 11}
          fill="#FFFFFF" opacity={f.pressed ? 0.17 : 0.07} />
      )}
      {(['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0'] as const).map(k => {
        const [c, r] = KEY_POS[k]
        const hot = !!f.pressed && f.pressed[0] === c && f.pressed[1] === r
        return (
          <text key={k} x={COL[c]} y={ROW[r] + 4.6} textAnchor="middle" fill={keyFill(c, r)}
            style={{ font: `${hot ? 700 : 400} 13px ui-sans-serif, system-ui, sans-serif` }}>{k}</text>
        )
      })}
      {/* The bell with a # inside it — drawn, not labelled, because this is
          exactly the key a guest fails to recognise. */}
      <g>
        <path d={`M${COL[2] - 6.8} ${ROW[3] + 4.2} a6.8 6.8 0 0 1 2.3 -5.1 v-2.2 a4.5 4.5 0 0 1 9 0 v2.2 a6.8 6.8 0 0 1 2.3 5.1 z`}
          fill="none" stroke={keyFill(2, 3)} strokeWidth="1.3" strokeLinejoin="round" />
        <path d={`M${COL[2] - 2} ${ROW[3] + 6.4} a2 2 0 0 0 4 0`} fill="none" stroke={keyFill(2, 3)} strokeWidth="1.3" />
        <text x={COL[2]} y={ROW[3] + 2.8} textAnchor="middle" fill={keyFill(2, 3)}
          style={{ font: '700 7.2px ui-monospace, monospace' }}>#</text>
      </g>
      <text x={COL[1]} y="80" textAnchor="middle" fill={f.awake ? '#7E7E86' : '#242428'}
        style={{ font: '700 5.4px ui-sans-serif, system-ui, sans-serif', letterSpacing: '.5px' }}>CARD</text>

      {/* The strip under the keypad: the single thing that tells a guest it
          worked. Amber while it is still thinking, green when it gives. */}
      {f.unlocked && <rect x="20" y="152" width="72" height="4" rx="2" fill="#36D96B" opacity=".6" style={{ filter: 'blur(4px)' }} />}
      <rect x="20" y="152" width="72" height="4" rx="2"
        fill={f.unlocked ? '#36D96B' : f.awake ? '#8A6A2E' : '#2A2A2E'} />

      {/* Escutcheon and fingerprint reader. */}
      <circle cx="56" cy="180" r="17" fill="url(#dg-knob)" stroke="#45454B" strokeWidth="1" />
      <circle cx="56" cy="180" r="10.5" fill="#141417" stroke="#4E4E55" strokeWidth=".9" />
      {[3, 5.5, 8].map(r => (
        <path key={r} d={`M${56 - r} 180.5 a${r} ${r} 0 0 1 ${r * 2} 0`} fill="none" stroke="#51515A" strokeWidth=".8" />
      ))}

      {/* The handle, drawn LAST of the hardware so it sits in front of the body
          and across the foot of the escutcheon — which is where it is on the
          real door. Behind the body it was a stub nobody would read as
          something to pull. */}
      <g transform={`rotate(${f.handleDeg} ${PIVOT_X} ${PIVOT_Y})`}>
        <rect x="46" y="185" width="119" height="17" rx="8.5" fill="url(#dg-lever)" />
        <rect x="49" y="187.4" width="113" height="3.4" rx="1.7" fill="#6B6B74" opacity=".55" />
        <circle cx={PIVOT_X} cy={PIVOT_Y} r="10.5" fill="#2E2E34" stroke="#4A4A51" strokeWidth="1" />
      </g>

      {/* The palm, sized to very nearly cover the keypad: the instruction is to
          lay a whole hand flat on the panel, not to tap it with a fingertip,
          and a small hand reads as a tap. Drawn in line, as the rest of the
          guest pages are — it was a ✋ emoji, which every phone paints its own
          way. A line hand also lets the keys be seen lighting up under it,
          which is the thing step one is waiting for. palmY is still where the
          emoji's baseline was, so the frames' timing and travel are unchanged:
          the hand hangs above it the way the glyph did. */}
      {f.palmY !== null && (
        <g transform={`translate(6 ${f.palmY - 96}) scale(4.6)`} opacity={f.palmOpacity}>
          <path d={PALM} fill="rgba(255,255,255,.10)" stroke="#FFFFFF" strokeWidth={0.75}
            strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
    </svg>
  )
}

export const STEPS: { th: string; en: string; zh: string }[] = [
  {
    th: 'เอาฝ่ามือแตะที่แป้นตัวเลข รอให้ตัวเลขสว่างขึ้นก่อน',
    en: 'Place your palm on the keypad and wait for the numbers to light up.',
    zh: '将手掌贴在键盘上，等数字亮起。',
  },
  {
    // The drawing already shows that the # key is a bell, so the sentence does
    // not say it twice — it just points at the corner. Naming the bell as well
    // pushed this to three lines on a phone.
    th: 'กดรหัสของท่าน แล้วปิดท้ายด้วยปุ่ม # ที่มุมขวาล่าง',
    en: 'Enter your code, then press the # key in the bottom-right corner.',
    zh: '输入您的密码，最后按右下角的 # 键。',
  },
  {
    th: 'ไฟขึ้นเป็นสีเขียว แล้วดึงคันโยกลง เปิดประตูเข้าไปได้เลย',
    en: 'The light turns green — push the handle down and open the door.',
    zh: '指示灯变为绿色后，将门把手向下压即可开门。',
  },
]

/** 20fps. The handle swing and the hand sliding in are both eased in JS, so
 *  this is the only thing deciding how smooth they look. */
const TICK_MS = 50

/**
 * Which background this is sitting on. The stay pass puts it on a white card;
 * the check-in thank-you puts it on the solid terracotta one that carries the
 * code. On terracotta the live step badge cannot also BE terracotta, and the
 * not-yet-pressed digits cannot be the pale line colour — both vanish.
 */
export type Tone = 'card' | 'onDark'

const TONES: Record<Tone, { onBadge: string; onBadgeText: string; offBadge: string; offBadgeText: string; typed: string; untyped: string }> = {
  card: {
    onBadge: 'var(--sann-terracotta, #B23D1D)', onBadgeText: '#fff',
    offBadge: 'var(--sann-line, #E7DDD3)', offBadgeText: 'var(--sann-muted, #8A7A6D)',
    typed: 'var(--sann-terracotta, #B23D1D)', untyped: 'var(--sann-line, #E7DDD3)',
  },
  onDark: {
    onBadge: '#fff', onBadgeText: 'var(--sann-terracotta, #B23D1D)',
    offBadge: 'rgba(255,255,255,.26)', offBadgeText: 'rgba(255,255,255,.8)',
    typed: '#fff', untyped: 'rgba(255,255,255,.4)',
  },
}

export function DoorGuide({ code, lang, tone = 'card' }: { code: string; lang: Lang; tone?: Tone }) {
  const c = TONES[tone]
  // The last key is always #, so the animation ends on the one key a guest
  // cannot find by looking for it.
  const keys = (code.replace(/[^0-9*#]/g, '') + '#').split('')
  const total = loopMs(keys.length)

  const boxRef = useRef<HTMLDivElement>(null)
  const [still, setStill] = useState(false)
  const [t, setT] = useState(0)

  useEffect(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (reduced?.matches) { setStill(true); return }

    let visible = true
    let onScreen = true
    let timer: ReturnType<typeof setInterval> | null = null

    const stop = () => { if (timer) { clearInterval(timer); timer = null } }
    const sync = () => {
      if (visible && onScreen) {
        if (!timer) timer = setInterval(() => setT(v => (v + TICK_MS) % total), TICK_MS)
      } else stop()
    }

    const onVis = () => { visible = !document.hidden; sync() }
    document.addEventListener('visibilitychange', onVis)

    // The pass lives in a guest's pocket all week; a loop nobody is looking at
    // is a loop that should not be running.
    const io = boxRef.current && 'IntersectionObserver' in window
      ? new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; sync() }, { threshold: 0.2 })
      : null
    if (io && boxRef.current) io.observe(boxRef.current)

    sync()
    return () => { stop(); document.removeEventListener('visibilitychange', onVis); io?.disconnect() }
  }, [total])

  // Asked for less motion: the finished state, held, rather than nothing.
  const f = still
    ? { ...frameAt(total - REST_MS / 2, keys), typed: keys.length }
    : frameAt(t, keys)

  return (
    <div ref={boxRef} style={{ display: 'flex', alignItems: 'center', gap: 14, textAlign: 'left', marginTop: 14 }}>
      <LockFace f={f} style={{ width: 'clamp(108px, 37%, 146px)', height: 'auto', flexShrink: 0 }} />

      <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 9 }}>
        {STEPS.map((s, i) => {
          const live = still || f.step === i
          return (
            <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', opacity: live ? 1 : 0.45, transition: 'opacity .3s' }}>
              <span style={{
                flexShrink: 0, width: 17, height: 17, borderRadius: 999, marginTop: 1,
                background: live ? c.onBadge : c.offBadge,
                color: live ? c.onBadgeText : c.offBadgeText,
                fontSize: 'var(--fs-micro)', fontWeight: 700, lineHeight: '17px', textAlign: 'center',
                transition: 'background .3s, color .3s',
              }}>{i + 1}</span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 'var(--fs-caption)', lineHeight: 1.55 }}>{s[lang]}</div>
                {/* The guest's own code, filling in as it is pressed, under the
                    sentence that tells them to press it. */}
                {i === 1 && (
                  <div style={{
                    fontFamily: 'var(--ff-mono, ui-monospace, monospace)', fontSize: 'var(--fs-caption)',
                    fontWeight: 700, letterSpacing: '.16em', marginTop: 3, overflowWrap: 'anywhere',
                  }}>
                    {keys.map((k, j) => (
                      <span key={j} style={{ color: j < f.typed ? c.typed : c.untyped }}>{k}</span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
