// lib/inbound/pdf-text — pull the readable text out of a PDF, with no
// dependencies and no OCR.
//
// The channels print reservations in two quite different ways, and both have to
// be readable because staff save whichever one their device gives them.
//
// HEX, ONE GLYPH AT A TIME. The Booking.com extranet's "Reservation details"
// page draws text as hex codes across ~70 subset fonts:
//
//   BT /F4 12.83 Tf <F9> Tj /F5 12.83 Tf <4D> Tj … ET
//
// Copy-pasting that gives gibberish, because each subset font numbers its own
// glyphs. Every font ships a /ToUnicode CMap that maps its codes back to real
// characters, so the text is fully recoverable — exactly, not guessed the way
// an OCR pass would.
//
// LITERAL STRINGS. Printing from a phone produces the opposite shape. iOS
// writes ordinary PDF strings against fonts it names itself:
//
//   BT /TT1 1 Tf [ (Tr) -56 (i) -56 (p) -36 (c) -56 (o) -56 (m) ] TJ ET
//
// Two things there defeat a hex-only reader: the string is in parentheses, not
// angle brackets, and the font is /TT1, not /F1. A reader that only knows the
// first shape does not fail loudly on the second — it returns an empty document,
// which reads as "this PDF has no text" when in fact every word is right there.
//
// So the content stream is properly tokenised rather than pattern-matched.
// Literal strings can nest parentheses ("Dormitory Room (Male Only)") and carry
// backslash escapes, neither of which a regex can be trusted with.
import { inflateSync } from 'zlib'

/** latin1 round-trips bytes ↔ string, so regex can walk the raw file safely. */
const toBytes = (s: string) => Buffer.from(s, 'latin1')

function inflate(body: string): string {
  try { return inflateSync(toBytes(body)).toString('latin1') } catch { return body }
}

/**
 * code → character, from one font's /ToUnicode CMap, plus how many BYTES a
 * code takes. Both widths are in the wild: a simple subset numbers its glyphs
 * <F9> (one byte), while an Identity-encoded font writes <0001> (two). Reading
 * a two-byte font one byte at a time yields nothing but misses.
 */
interface FontCMap { map: Map<number, string>; codeBytes: number }

function parseCMap(cmap: string): FontCMap {
  const out = new Map<number, string>()
  let codeBytes = 1
  for (const blk of cmap.match(/beginbfchar([\s\S]*?)endbfchar/g) ?? []) {
    for (const m of blk.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      if (m[1].length > 2) codeBytes = 2
      out.set(parseInt(m[1], 16), hexToUtf16(m[2]))
    }
  }
  for (const blk of cmap.match(/beginbfrange([\s\S]*?)endbfrange/g) ?? []) {
    // Array form: <lo> <hi> [<u0> <u1> …] — one destination per code, in order.
    // Booking.com's confirmation PDF maps its whole alphabet this way, and read
    // as the range form below it yields a tidy sequence of wrong letters.
    let rest = blk
    for (const m of blk.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([^\]]*)\]/g)) {
      if (m[1].length > 2) codeBytes = 2
      const start = parseInt(m[1], 16)
      let i = 0
      for (const d of m[3].matchAll(/<([0-9A-Fa-f]+)>/g)) out.set(start + i++, hexToUtf16(d[1]))
      rest = rest.replace(m[0], ' ')
    }
    // Range form: <lo> <hi> <dstStart> — consecutive codes, consecutive glyphs.
    for (const m of rest.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      if (m[1].length > 2) codeBytes = 2
      const start = parseInt(m[1], 16), end = parseInt(m[2], 16), dst = parseInt(m[3], 16)
      for (let i = start; i <= end && i - start < 512; i++) {
        if (!out.has(i)) out.set(i, String.fromCodePoint(dst + i - start))
      }
    }
  }
  return { map: out, codeBytes }
}

function hexToUtf16(hex: string): string {
  let s = ''
  for (let i = 0; i + 3 < hex.length + 1; i += 4) s += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16))
  return s
}

/* ── Content-stream tokens ──────────────────────────────────────────────
   Only what drawing text needs: strings (both spellings), numbers, names,
   array brackets, and operators. Dictionaries and inline images are skipped
   wholesale, since nothing inside them is drawn text. */
type Token =
  | { t: 'bytes'; v: number[] }   // ( … ) or < … >, already decoded to codes
  | { t: 'num'; v: number }
  | { t: 'name'; v: string }
  | { t: 'op'; v: string }
  | { t: 'punct'; v: '[' | ']' }

const WS = ' \t\r\n\f\0'
const DELIM = '()<>[]{}/%'

function tokenize(s: string): Token[] {
  const out: Token[] = []
  let i = 0
  const n = s.length
  while (i < n) {
    const c = s[i]
    if (WS.includes(c)) { i++; continue }

    if (c === '%') { while (i < n && s[i] !== '\n' && s[i] !== '\r') i++; continue }

    // Literal string. Parentheses nest, and a backslash escapes the next
    // character — including \( and \), which must NOT change the depth.
    if (c === '(') {
      i++
      let depth = 1
      const v: number[] = []
      while (i < n && depth > 0) {
        const ch = s[i]
        if (ch === '\\') {
          const e = s[i + 1]
          i += 2
          if (e >= '0' && e <= '7') {            // \ddd octal, up to three digits
            let oct = e
            while (oct.length < 3 && s[i] >= '0' && s[i] <= '7') oct += s[i++]
            v.push(parseInt(oct, 8) & 0xff)
          } else if (e === 'n') v.push(10)
          else if (e === 'r') v.push(13)
          else if (e === 't') v.push(9)
          else if (e === 'b') v.push(8)
          else if (e === 'f') v.push(12)
          else if (e === '\n') { /* line continuation: nothing */ }
          else if (e === '\r') { if (s[i] === '\n') i++ }
          else if (e !== undefined) v.push(e.charCodeAt(0) & 0xff)
          continue
        }
        if (ch === '(') depth++
        else if (ch === ')') { depth--; if (!depth) { i++; break } }
        v.push(ch.charCodeAt(0) & 0xff)
        i++
      }
      out.push({ t: 'bytes', v })
      continue
    }

    if (c === '<') {
      if (s[i + 1] === '<') {          // dictionary — not drawn text
        i += 2; continue
      }
      i++
      let hex = ''
      while (i < n && s[i] !== '>') { if (/[0-9A-Fa-f]/.test(s[i])) hex += s[i]; i++ }
      i++                              // closing '>'
      if (hex.length % 2) hex += '0'   // PDF pads an odd final digit with zero
      const v: number[] = []
      for (let k = 0; k + 1 < hex.length; k += 2) v.push(parseInt(hex.slice(k, k + 2), 16))
      out.push({ t: 'bytes', v })
      continue
    }

    if (c === '>') { i += s[i + 1] === '>' ? 2 : 1; continue }

    if (c === '/') {
      i++
      let name = ''
      while (i < n && !WS.includes(s[i]) && !DELIM.includes(s[i])) name += s[i++]
      out.push({ t: 'name', v: name })
      continue
    }

    if (c === '[' || c === ']') { out.push({ t: 'punct', v: c }); i++; continue }
    if (c === '{' || c === '}') { i++; continue }

    if (/[-+.\d]/.test(c)) {
      let num = ''
      while (i < n && /[-+.\d]/.test(s[i])) num += s[i++]
      const v = Number(num)
      out.push({ t: 'num', v: Number.isFinite(v) ? v : 0 })
      continue
    }

    let op = ''
    while (i < n && !WS.includes(s[i]) && !DELIM.includes(s[i])) op += s[i++]
    if (!op) { i++; continue }
    out.push({ t: 'op', v: op })
    // An inline image's binary payload is not tokenisable — skip to EI.
    if (op === 'BI') {
      const end = s.indexOf('EI', i)
      i = end === -1 ? n : end + 2
    }
  }
  return out
}

/**
 * Text of a PDF, one drawn run per line, in drawing order.
 * Returns '' for a PDF whose text is not recoverable — a scan, or glyphs
 * converted to outlines. The caller must treat that as unreadable rather than
 * as an empty document.
 */
export function pdfToText(buf: Buffer): string {
  const raw = buf.toString('latin1')

  const objects = new Map<number, string>()
  for (const m of raw.matchAll(/(\d+)\s+0\s+obj([\s\S]*?)endobj/g)) {
    objects.set(Number(m[1]), m[2])
  }

  const streamOf = (n: number): string => {
    const body = objects.get(n)
    if (!body) return ''
    const m = /stream\r?\n([\s\S]*?)\r?\nendstream/.exec(body)
    return m ? inflate(m[1]) : ''
  }

  // Every font that can be decoded, and the resource names pointing at it.
  const cmapByObj = new Map<number, FontCMap>()
  for (const [num, body] of objects) {
    const m = /\/ToUnicode\s+(\d+)\s+0\s+R/.exec(body)
    if (m) cmapByObj.set(num, parseCMap(streamOf(Number(m[1]))))
  }
  // Any resource name, not just /F1: iOS names its fonts /TT1, and a reader
  // that only recognised /F\d+ silently drew nothing at all from those pages.
  const objByName = new Map<string, number>()
  for (const [, body] of objects) {
    for (const m of body.matchAll(/\/([A-Za-z][A-Za-z0-9.+-]*)\s+(\d+)\s+0\s+R/g)) {
      if (!objByName.has(m[1])) objByName.set(m[1], Number(m[2]))
    }
  }

  const lines: string[] = []
  for (const [, body] of objects) {
    const m = /stream\r?\n([\s\S]*?)\r?\nendstream/.exec(body)
    if (!m) continue
    const content = inflate(m[1])
    if (!content.includes('BT')) continue

    let font: FontCMap | undefined
    let buffer = ''

    /**
     * Codes → text.
     *
     * The fallback is per FONT, never per character. A subset font numbers its
     * glyphs arbitrarily, so a code its CMap does not list is a glyph we cannot
     * name — dropping it is the honest answer, and printing the raw byte
     * instead yields confident nonsense. (Doing it per character turned every
     * Booking.com and Trip.com PDF into mojibake that no longer even matched
     * its own channel marker.)
     *
     * A font with no CMap at all is the opposite case: nothing was subset, the
     * encoding is a simple Latin one, and the bytes ARE the text — which is how
     * a PDF printed from a phone is written.
     */
    const draw = (codes: number[]) => {
      if (!font || font.map.size === 0) {
        for (const code of codes) buffer += String.fromCharCode(code)
        return
      }
      if (font.codeBytes === 2) {
        for (let i = 0; i + 1 < codes.length; i += 2) {
          buffer += font.map.get((codes[i] << 8) | codes[i + 1]) ?? ''
        }
        return
      }
      for (const code of codes) buffer += font.map.get(code) ?? ''
    }

    // Pushed untrimmed. Booking.com draws one WORD per run, each ending in a
    // space, and its parser rejoins the lines without adding one — trimming
    // here silently welds "Booking number:" into "Bookingnumber:" and every
    // field on the page stops matching.
    // Pushed untrimmed. Booking.com draws one WORD per run, each ending in a
    // space, and its parser rejoins the lines without adding one — trimming
    // here silently welds "Booking number:" into "Bookingnumber:" and every
    // field on the page stops matching.
    const flush = () => { if (buffer.trim()) lines.push(buffer); buffer = '' }

    const toks = tokenize(content)
    // Operands seen since the last operator. PDF is postfix, so an operator
    // reads backwards from here.
    let stack: Token[] = []
    for (const tk of toks) {
      if (tk.t !== 'op') { stack.push(tk); continue }
      switch (tk.v) {
        case 'Tf': {
          const name = [...stack].reverse().find(x => x.t === 'name') as { v: string } | undefined
          font = name ? cmapByObj.get(objByName.get(name.v) ?? -1) : undefined
          break
        }
        case 'Tj':
        case "'":
        case '"': {
          const s = [...stack].reverse().find(x => x.t === 'bytes') as { v: number[] } | undefined
          if (tk.v !== 'Tj') flush()      // ' and " begin a new line first
          if (s) draw(s.v)
          break
        }
        case 'TJ': {
          // The array is on the stack between its brackets; kerning numbers sit
          // between the strings, and a big negative one is how PDF writes a
          // space it never drew.
          let open = -1
          for (let i = stack.length - 1; i >= 0; i--) {
            if (stack[i].t === 'punct' && (stack[i] as { v: string }).v === '[') { open = i; break }
          }
          for (const item of stack.slice(open + 1)) {
            if (item.t === 'bytes') draw(item.v)
            else if (item.t === 'num' && item.v <= -150) buffer += ' '
          }
          break
        }
        // Only ET ends a line. Td/TD/T* merely move the pen, and Booking.com's
        // app confirmation moves it several times inside one BT…ET block —
        // breaking there splits "Check-in" from its date.
        //
        // Grouping runs by their baseline instead was tried and reverted: a
        // phone's runs share a baseline, but so do two columns of a table, and
        // it welded every other channel's PDF into unparseable lines.
        case 'ET':
          flush()
          break
      }
      stack = []
    }
    flush()
  }
  return lines.join('\n')
}
