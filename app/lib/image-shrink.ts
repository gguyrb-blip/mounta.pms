// lib/image-shrink — make a photo small enough to keep.
//
// Every photo this system stores arrived straight off a phone camera: the
// median passport upload was 2 MB and the largest 3 MB, and 896 of them filled
// 1.5 GB — 95% of the whole Supabase project — in a few months. The public
// room-photos bucket did the same to the CDN allowance, because a booking page
// serving 2 MB images to every visitor spends 5 GB of egress quickly.
//
// None of that resolution is doing any work. A passport at 1600px wide is
// legible to a person, to the AI reader, and to Immigration; a room photo at
// 1800px fills any screen a guest is holding. Both land around 250–350 KB,
// which is five or six times smaller.
//
// SAFETY. Shrinking must never be the reason a check-in fails. An image sharp
// cannot decode — an iPhone HEIC on a build without libheif, a PDF someone
// attached, a file that is not really an image — comes back untouched and is
// stored as it arrived. A photo that is too big is a bill; a photo that never
// uploaded is a guest standing at a desk.
import sharp from 'sharp'

export interface Shrunk {
  bytes: Buffer | ArrayBuffer
  contentType: string
  /** False when the original was passed through unchanged. */
  changed: boolean
  before: number
  after: number
}

export interface ShrinkOptions {
  /** Longest edge, in pixels. Never enlarges a smaller image. */
  maxEdge?: number
  quality?: number
  /** Below this, re-encoding costs more than it saves. */
  skipUnder?: number
}

/**
 * Passport, ID and Border Pass pages.
 *
 * 1600px across the long edge keeps a machine-readable zone readable — that is
 * the row of characters the OCR and Immigration both care about — while
 * turning a 2 MB phone photo into roughly 300 KB.
 */
export const PASSPORT: ShrinkOptions = { maxEdge: 1600, quality: 80, skipUnder: 400_000 }

/** Room photos, which are decoration and are served publicly to every visitor. */
export const ROOM_PHOTO: ShrinkOptions = { maxEdge: 1800, quality: 78, skipUnder: 300_000 }

/** Bills, slips and receipts: read once by a person, kept as proof. */
export const DOCUMENT: ShrinkOptions = { maxEdge: 1600, quality: 78, skipUnder: 300_000 }

/** Is this worth handing to sharp at all? */
export const isShrinkable = (contentType: string | null | undefined) =>
  !!contentType && /^image\/(jpe?g|png|webp|heic|heif|tiff|avif)$/i.test(contentType)

export async function shrinkImage(
  input: ArrayBuffer | Buffer,
  contentType: string | null | undefined,
  opts: ShrinkOptions = PASSPORT,
): Promise<Shrunk> {
  const { maxEdge = 1600, quality = 80, skipUnder = 400_000 } = opts
  const original = Buffer.isBuffer(input) ? input : Buffer.from(input)
  const keep = (): Shrunk => ({
    bytes: original, contentType: contentType || 'image/jpeg',
    changed: false, before: original.byteLength, after: original.byteLength,
  })

  if (!isShrinkable(contentType)) return keep()
  // Already small. Re-encoding a 200 KB image mostly costs quality.
  if (original.byteLength < skipUnder) return keep()

  try {
    const out = await sharp(original, { failOn: 'none' })
      // EXIF carries the orientation a phone shot at, and stripping metadata
      // without applying it first turns portrait photos on their side.
      .rotate()
      .resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer()

    // A re-encode that came out bigger is a re-encode worth throwing away.
    if (out.byteLength >= original.byteLength) return keep()

    return {
      bytes: out, contentType: 'image/jpeg', changed: true,
      before: original.byteLength, after: out.byteLength,
    }
  } catch {
    // HEIC on a build without libheif lands here, and so does anything that
    // was never an image. Keep the original rather than lose the upload.
    return keep()
  }
}

/** '.jpg' once shrunk, otherwise whatever the file already was. */
export const extFor = (shrunk: Shrunk, fallback: string) =>
  shrunk.changed ? 'jpg' : fallback
