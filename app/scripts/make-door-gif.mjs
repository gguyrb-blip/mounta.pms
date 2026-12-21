// Builds the WhatsApp GIFs of the door guide, one per language.
//
// WhatsApp cannot render SVG, so the thing that is right on the stay pass is
// the wrong file to send in a chat. This rasterises the SAME drawing — the GIF
// and the page both come from LockFace/frameAt in components/door-guide.tsx —
// so the two can never drift apart.
//
// Headless Chrome does the drawing because it is the only renderer here that
// gets Thai, Chinese and a colour emoji right; librsvg would give us boxes.
// One screenshot per language carries the whole loop as a grid, because
// launching Chrome seventy times would take minutes.
//
// Re-run this whenever the wording in STEPS changes, or the GIFs a guest is
// sent will say something the pass no longer says. Needs `npm run dev` up:
//
//   node scripts/make-door-gif.mjs [baseUrl]
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'

const BASE = process.argv[2] ?? 'http://localhost:3000'
const OUT = path.resolve('public/door-guide')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const LANGS = ['th', 'en', 'zh']

/** The grid's own dimensions, read off the page so there is only one copy. */
async function spec(lang) {
  const html = await fetch(`${BASE}/dev-strip/${lang}`).then(r => {
    if (!r.ok) throw new Error(`${r.status} from /dev-strip/${lang} — is npm run dev up?`)
    return r.text()
  })
  const tag = html.match(/id="strip"[^>]*/)?.[0]
  if (!tag) throw new Error('no #strip in the page — did the route change?')
  const num = k => {
    const m = tag.match(new RegExp(`data-${k}="(\\d+)"`))
    if (!m) throw new Error(`#strip is missing data-${k}`)
    return Number(m[1])
  }
  return { w: num('w'), h: num('h'), cols: num('cols'), rows: num('rows'), frames: num('frames'), delay: num('delay') }
}

const sleep = ms => new Promise(r => setTimeout(r, ms))
const sizeOf = async p => stat(p).then(s => s.size, () => -1)

/**
 * Chrome writes the PNG and then does NOT exit — its updater and crash-handler
 * children keep the process group alive, so waiting for it to close hangs
 * forever. So: wait for the file to appear and stop growing, then kill it.
 */
async function shoot(lang, s, dir) {
  const png = path.join(dir, `strip-${lang}.png`)
  await rm(png, { force: true })
  const child = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--no-first-run', '--no-default-browser-check',
    // Nothing that phones home, and its own throwaway profile: this must not
    // touch the user's real Chrome.
    '--disable-background-networking', '--disable-component-update',
    '--disable-sync', '--disable-default-apps', '--mute-audio',
    `--user-data-dir=${path.join(dir, `profile-${lang}`)}`,
    `--window-size=${s.cols * s.w},${s.rows * s.h}`,
    '--virtual-time-budget=25000',
    `--screenshot=${png}`,
    `${BASE}/dev-strip/${lang}`,
  ], { stdio: 'ignore', detached: true })

  try {
    for (let i = 0; i < 120; i++) {
      const a = await sizeOf(png)
      if (a > 0) {
        await sleep(900)
        if (await sizeOf(png) === a) return png
      }
      await sleep(1000)
    }
    throw new Error(`Chrome never wrote ${png}`)
  } finally {
    try { process.kill(-child.pid, 'SIGKILL') } catch { child.kill('SIGKILL') }
  }
}

/** Cut the grid back into frames, one band of rows at a time so a 4800x6750
 *  image never has to sit in memory all at once. */
async function slice(png, s) {
  const frames = []
  for (let row = 0; row < s.rows && frames.length < s.frames; row++) {
    const band = await sharp(png)
      .extract({ left: 0, top: row * s.h, width: s.cols * s.w, height: s.h })
      .ensureAlpha().raw().toBuffer()
    for (let col = 0; col < s.cols && frames.length < s.frames; col++) {
      const out = Buffer.alloc(s.w * s.h * 4)
      for (let y = 0; y < s.h; y++) {
        const from = (y * s.cols * s.w + col * s.w) * 4
        band.copy(out, y * s.w * 4, from, from + s.w * 4)
      }
      frames.push(await sharp(out, { raw: { width: s.w, height: s.h, channels: 4 } }).png().toBuffer())
    }
  }
  return frames
}

const kb = n => `${(n / 1024).toFixed(0)} KB`

await mkdir(OUT, { recursive: true })
const dir = await mkdtemp(path.join(tmpdir(), 'doorgif-'))
try {
  for (const lang of LANGS) {
    const s = await spec(lang)
    process.stdout.write(`${lang}: ${s.frames} frames, ${s.w}x${s.h}, ${s.delay}ms … `)
    const png = await shoot(lang, s, dir)
    const frames = await slice(png, s)
    if (frames.length !== s.frames) throw new Error(`got ${frames.length} frames, wanted ${s.frames}`)
    const out = path.join(OUT, `${lang}.gif`)
    await sharp(frames, { join: { across: 1, animated: true } })
      .gif({ loop: 0, delay: new Array(s.frames).fill(s.delay) })
      .toFile(out)
    const { size } = await stat(out)
    const back = await sharp(out, { pages: -1 }).metadata()
    console.log(`${kb(size)}, ${back.pages} frames back`)
  }
} finally {
  await rm(dir, { recursive: true, force: true })
}
console.log(`\n→ ${OUT}`)
