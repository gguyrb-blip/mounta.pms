'use client'
// The guest pages' Thai face (LINE Seed Sans TH — see .guest-font in
// app/globals.css).
//
// Two halves, because a page is drawn twice over:
// - the wrapper carries the class in the HTML itself, so the first paint is
//   already in the right face. `display: contents` draws no box, so the page
//   lays out exactly as it did; custom properties and font-family still
//   inherit through it to everything inside.
// - the class also goes on <body> while a guest page is open. Popups that
//   render straight into <body> (createPortal: the guest↔desk chat on the
//   Stay Pass, the add-to-home card, the room photo viewer, the push prompt)
//   sit outside the wrapper and would otherwise keep the staff face. It comes
//   off when the last guest page unmounts, so a staff screen reached in the
//   same tab is untouched.
import { useEffect } from 'react'

let mounted = 0

export function GuestFont({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    mounted++
    document.body.classList.add('guest-font')
    return () => {
      mounted = Math.max(0, mounted - 1)
      if (mounted === 0) document.body.classList.remove('guest-font')
    }
  }, [])
  return <div className="guest-font" style={{ display: 'contents' }}>{children}</div>
}
