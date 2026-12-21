'use client'
// lib/photo-shrink — shrink a photo on the phone, before it goes anywhere.
//
// The browser half of lib/image-shrink. That one runs in the route handler and
// decides what we KEEP; this one runs on the phone and decides what we SEND,
// which is a different problem with a hard edge to it:
//
//   Vercel refuses a function request body over 4.5 MB itself, before our code
//   runs. The reply is a plain-text 413 — FUNCTION_PAYLOAD_TOO_LARGE — so a
//   route that politely checks `file.size > 10 MB` never sees the file at all,
//   and the screen shows whatever it says when an error has no JSON in it.
//
// That edge is why the laundry bill upload worked on an iPhone and failed on an
// Android. iPhones shoot HEIC at 1.5–2.5 MB; Android Chrome hands over a
// full-resolution JPEG, which on a recent sensor is 4–12 MB. Nothing was wrong
// with the photo, the phone, or the endpoint — the bytes were refused one hop
// before them.
//
// Shrinking here fixes it at the only place it can be fixed: a 1600px JPEG is
// 250–400 KB, so the request is a tenth of the cap instead of double it, and it
// also stops the housekeeper paying for 8 MB of upload on mobile data while the
// van waits.
//
// SAFETY, same rule as the server half. A file this browser cannot decode — a
// PDF, a HEIC on a desktop Chrome, something that was never an image — comes
// back untouched rather than lost. Those can still be over the cap, which is
// what MAX_UPLOAD is for: a caller checks it and says so in words, instead of
// letting the platform answer in English with a number nobody asked about.

/** Longest edge to send. Matches DOCUMENT/PASSPORT in lib/image-shrink. */
const MAX_SIDE = 1600

/**
 * The most we can put in a request body.
 *
 * Vercel's cap is 4.5 MB and multipart framing counts toward it, so the usable
 * figure is a little under. 4 MB leaves room for the boundary, the field names
 * and a long filename without having to be exact about any of them.
 */
export const MAX_UPLOAD = 4 * 1024 * 1024

/**
 * Still too big to send, after shrinking had its turn.
 *
 * Only something that could not be redrawn reaches this: a PDF, a CSV, an
 * image this browser cannot decode. A caller that can show a message should,
 * because the alternative is Vercel answering in English with an error code.
 */
export const tooBig = (b: Blob) => b.size > MAX_UPLOAD

/** A photo resized to at most 1600 px and re-encoded as JPEG. Anything this
 *  browser cannot draw — PDF, GIF, HEIC on desktop — passes through as it is. */
export async function shrinkForUpload(file: File, maxSide = MAX_SIDE, quality = 0.82): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h)
    bmp.close?.()
    const out = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/jpeg', quality))
    // A re-encode that came out bigger is a re-encode worth throwing away —
    // an already-compressed 300 KB photo can grow when it is redrawn.
    return out && out.size < file.size ? out : file
  } catch {
    return file
  }
}

/** The MIME type to declare; some phones hand over videos with none. */
export function typeOf(file: File, blob: Blob): string {
  const t = blob.type || file.type
  if (t) return t
  const ext = file.name.split('.').pop()?.toLowerCase()
  return ext === 'mov' ? 'video/quicktime' : ext === 'mp4' ? 'video/mp4' : ext === 'heic' ? 'image/heic' : 'application/octet-stream'
}
