'use client'
// components/sasani-tag — "Sasani did this one", wherever admin shows a booking.
//
// A booking is Sasani's when she booked it or checked the guest in through the
// /stay chat: she leaves her mark in its internal notes (lib/sasani-mark), and
// the APIs that list bookings send `sasani: true` rather than the notes, which
// hold door PINs and key-box codes and never leave the booking page.
//
// `full` is the cat and her name — the booking page, the bookings list and the
// room board all use it, `size` setting the cat (20 / 18 / 16, and 13 on the
// board's one-line arrival / departure line). Without `full` it is the cat
// alone, with the words in its tooltip, for anywhere narrower still.
import React from 'react'
import { SasaniCat } from '@/components/sasani-chat'

const TITLE = 'Sasani — booked or checked in through the /stay chat'

export function SasaniTag({ full = false, size }: { full?: boolean; size?: number }) {
  if (!full) {
    const s = size ?? 18
    return (
      <span title={TITLE} aria-label="Sasani"
        style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: s + 4, height: s + 4, borderRadius: 999, background: '#FBEDE6', flexShrink: 0, verticalAlign: 'middle' }}>
        <SasaniCat size={s} />
      </span>
    )
  }
  // The word scales with the cat: a 13–14px cat sits in a one-line caption
  // (the room board's arrival / departure line), a larger one beside a pill.
  const cat = size ?? 20
  const small = cat <= 14
  return (
    <span title={TITLE}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: small ? 2 : 3,
        padding: small ? '0 6px 0 1px' : '1px 8px 1px 2px', borderRadius: 999,
        background: '#FBEDE6', color: '#B23D1D', fontSize: small ? 'var(--fs-micro)' : 'var(--fs-caption)',
        fontWeight: 700, lineHeight: 1.3, whiteSpace: 'nowrap', verticalAlign: 'middle', flexShrink: 0,
      }}>
      <SasaniCat size={cat} />Sasani
    </span>
  )
}
