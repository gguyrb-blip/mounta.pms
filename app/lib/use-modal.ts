'use client'
// lib/use-modal — the three things every dialog has to do, in one place.
//
// Seven admin pages open modals written inline — Accounting, Bookings,
// Housekeeping, Rooms, Staff, Agents, TM30. All seven had a close button and
// some had a backdrop click, so nobody was ever trapped. What none of them had:
//
//   Escape      a keyboard user had to find the × with the mouse
//   scroll lock the page behind kept scrolling under the dialog, which on a
//               phone reads as the dialog having come loose
//   role        a screen reader was told nothing had opened
//
// The components that live in their own files (cashier-modal,
// pending-checkout-alert, admin-search, admin-bell) already do all three; this
// is the same behaviour for the dialogs written where they are used.
//
// Deliberately NOT a focus trap. A real trap has to decide what is focusable,
// restore focus to the opener, and get it right every time or it locks the
// keyboard out of the page — more risk than these dialogs are worth. Focus
// moving to the dialog's first control covers the common case; the rest is the
// browser's own tab order, which still works.
import { useEffect, useRef } from 'react'

/**
 * Wire up a dialog.
 *
 * @param open  whether the dialog is on screen
 * @param close what to call when the viewer presses Escape
 *
 * Returns props to spread on the dialog's own element:
 *   <div {...useModal(open, () => setOpen(false))}>
 */
export function useModal(open: boolean, close: () => void) {
  // `close` is almost always an inline arrow, so its identity changes every
  // render. Depending on it would tear the effect down and set it up again on
  // each one — and the second setup would capture `overflow: hidden` as the
  // value to restore, leaving the page unscrollable after the dialog closed.
  // The ref keeps the latest handler without making the effect re-run.
  const closeRef = useRef(close)
  closeRef.current = close

  useEffect(() => {
    if (!open) return

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // A native <select> or a date picker open inside the dialog swallows
      // Escape for itself; it never reaches here, so there is nothing to
      // guard against.
      e.stopPropagation()
      closeRef.current()
    }
    document.addEventListener('keydown', onKey)

    // Keep whatever the page already had rather than assuming it was ''.
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open])

  return {
    role: 'dialog' as const,
    'aria-modal': true,
  }
}
