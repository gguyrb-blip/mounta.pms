'use client'
// Sending a photo or video in the chat, browser side.
//
//   1. shrink a photo on the phone (a 4 MB iPhone shot becomes ~300 KB)
//   2. ask our API for a one-time upload ticket (lib/chat-media.ts)
//   3. PUT the file straight to Supabase Storage, with progress
//   4. post the chat line with the file's path
//
// Step 1 lives in lib/photo-shrink, which the laundry bill upload shares.
//
// Step 3 mirrors supabase-js uploadToSignedUrl (multipart with cacheControl,
// x-upsert: false) but over XHR, because fetch cannot report upload progress
// and a guest watching a 30 MB video go needs to see it moving. It also means
// a video never crosses a function body limit, since it does not cross one.
import { shrinkForUpload, typeOf } from '@/lib/photo-shrink'

export interface Ticket { path: string; signedUrl: string }
export interface Sent { path: string; type: string; size: number }

export function putFile(ticket: Ticket, blob: Blob, type: string, onProgress: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const form = new FormData()
    form.append('cacheControl', '3600')
    form.append('', blob.type === type ? blob : new Blob([blob], { type }))
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', ticket.signedUrl)
    xhr.setRequestHeader('x-upsert', 'false')
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    if (key) xhr.setRequestHeader('apikey', key)
    xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)) }
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`upload ${xhr.status}`)))
    xhr.onerror = () => reject(new Error('upload network error'))
    xhr.send(form)
  })
}

/**
 * Shrink, get a ticket from `ticketUrl` (posting `extra` with it), upload.
 * Returns what the chat line should carry. Throws with the API's own message.
 */
export async function uploadForChat(file: File, ticketUrl: string, extra: Record<string, unknown>, onProgress: (pct: number) => void): Promise<Sent> {
  const blob = await shrinkForUpload(file)
  const type = typeOf(file, blob)
  const r = await fetch(ticketUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...extra, type, size: blob.size }),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error ?? 'upload refused')
  await putFile(d as Ticket, blob, type, onProgress)
  return { path: d.path, type, size: blob.size }
}
